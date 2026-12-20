// Applies the migrations to a throwaway local PostgreSQL database and checks the
// security model: role escalation, guest writes, audit immutability, demo/live
// isolation, account bootstrap and moderation controls.
// Usage: DATABASE_ADMIN_URL=postgres://postgres@localhost/postgres node scripts/db-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const adminUrl = process.env.DATABASE_ADMIN_URL ?? "postgres://postgres@localhost:5432/postgres";
const dbName = `mon_connect_test_${Date.now()}`;
const root = new URL("..", import.meta.url).pathname;

const admin = new pg.Client({ connectionString: adminUrl });
await admin.connect();
await admin.query(`create database ${dbName}`);

const testUrl = new URL(adminUrl);
testUrl.pathname = `/${dbName}`;
const db = new pg.Client({ connectionString: testUrl.toString() });
await db.connect();

let failures = 0;
const results = [];
async function test(name, fn) {
  await db.query("begin");
  try {
    await fn();
    results.push(`  ✓ ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`  ✗ ${name}\n      ${err.message}`);
  } finally {
    await db.query("rollback");
  }
}
async function expectError(sql, params, pattern) {
  await db.query("savepoint s");
  try {
    await db.query(sql, params);
  } catch (err) {
    await db.query("rollback to savepoint s");
    if (pattern && !pattern.test(err.message)) throw new Error(`Unexpected error: ${err.message}`);
    return;
  }
  throw new Error(`Expected an error from: ${sql}`);
}
async function as(role, uid) {
  await db.query("reset role");
  await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? ""]);
  await db.query(`set local role ${role}`);
}
async function asOwner() {
  await db.query("reset role");
  await db.query(`select set_config('request.jwt.claim.sub', '', true)`);
}
async function createUser(meta = {}) {
  await asOwner();
  const { rows } = await db.query(
    "insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id",
    [`user${Math.random().toString(36).slice(2)}@example.test`, meta],
  );
  return rows[0].id;
}

try {
  const migrationsDir = join(root, "supabase/migrations");
  await db.query(readFileSync(join(root, "supabase/tests/auth_shim.sql"), "utf8"));
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.query(readFileSync(join(migrationsDir, file), "utf8"));
  }
  await db.query(readFileSync(join(root, "supabase/seed/reference.sql"), "utf8"));
  await db.query("insert into public.launch_state (environment, stage) values ('demo', 'demo')");
  results.push("  ✓ migrations and reference seed apply cleanly");

  await test("new account gets a profile, member role, moderation row and consents", async () => {
    const uid = await createUser({ display_name: "Siân", locality: "llangefni", terms_version: "2026-12", role: "admin" });
    const { rows } = await db.query(
      `select p.display_name, l.slug, array(select role::text from user_roles where user_id = p.id) roles,
              (select status from user_moderation_settings where user_id = p.id) status,
              (select count(*) from consents where user_id = p.id)::int consents
         from profiles p left join locations l on l.id = p.locality_id where p.id = $1`, [uid]);
    const r = rows[0];
    if (r.display_name !== "Siân" || r.slug !== "llangefni") throw new Error(JSON.stringify(r));
    if (r.roles.join() !== "member") throw new Error(`metadata must not grant roles: ${r.roles}`);
    if (r.status !== "active" || r.consents !== 2) throw new Error(JSON.stringify(r));
  });

  await test("a member cannot grant themselves the admin role", async () => {
    const uid = await createUser();
    await as("authenticated", uid);
    await expectError("insert into user_roles (user_id, role) values ($1, 'admin')", [uid], /row-level security/);
  });

  await test("a member cannot lift their own moderation restriction", async () => {
    const uid = await createUser();
    await asOwner();
    await db.query("update user_moderation_settings set status = 'approval_required', reason = 'spam' where user_id = $1", [uid]);
    await as("authenticated", uid);
    const res = await db.query("update user_moderation_settings set status = 'active' where user_id = $1", [uid]);
    if (res.rowCount !== 0) throw new Error("member updated their own status");
  });

  await test("a moderator can restrict a member and the change is audited", async () => {
    const mod = await createUser();
    const member = await createUser();
    await asOwner();
    await db.query("insert into user_roles (user_id, role) values ($1, 'moderator')", [mod]);
    await as("authenticated", mod);
    const res = await db.query(
      "update user_moderation_settings set status = 'approval_required', reason = 'repeated spam', set_by = $1 where user_id = $2",
      [mod, member]);
    if (res.rowCount !== 1) throw new Error("moderator could not restrict member");
    await asOwner();
    const { rows } = await db.query(
      "select actor_id from audit_logs where entity_type = 'user_moderation_settings' and entity_id = $1", [member]);
    if (rows.length !== 1 || rows[0].actor_id !== mod) throw new Error(JSON.stringify(rows));
  });

  await test("temporary restrictions lapse at their expiry", async () => {
    const uid = await createUser();
    await asOwner();
    await db.query(
      "update user_moderation_settings set status = 'suspended', reason = 'cooling off', expires_at = now() - interval '1 minute' where user_id = $1", [uid]);
    const { rows } = await db.query("select app.member_status($1) s", [uid]);
    if (rows[0].s !== "active") throw new Error(rows[0].s);
  });

  await test("guests cannot create organisations", async () => {
    await as("anon");
    await expectError("insert into organisations (name, created_by) values ('Guest Co', null)", [], /permission denied|row-level security/);
  });

  await test("suspended members cannot create organisations", async () => {
    const uid = await createUser();
    await asOwner();
    await db.query("update user_moderation_settings set status = 'suspended', reason = 'abuse' where user_id = $1", [uid]);
    await as("authenticated", uid);
    await expectError("insert into organisations (name, created_by) values ('Blocked Co', $1)", [uid], /row-level security/);
  });

  await test("only organisation owners manage team members", async () => {
    const owner = await createUser();
    const editor = await createUser();
    const outsider = await createUser();
    await asOwner();
    const { rows } = await db.query("insert into organisations (name, created_by) values ('Demo Bakery', $1) returning id", [owner]);
    const org = rows[0].id;
    await db.query("insert into organisation_members values ($1, $2, 'owner'), ($1, $3, 'editor')", [org, owner, editor]);
    await as("authenticated", editor);
    await expectError("insert into organisation_members (organisation_id, user_id) values ($1, $2)", [org, outsider], /row-level security/);
    await as("authenticated", owner);
    await db.query("insert into organisation_members (organisation_id, user_id) values ($1, $2)", [org, outsider]);
  });

  await test("audit logs cannot be edited or deleted, even by the table owner", async () => {
    await asOwner();
    await db.query("insert into audit_logs (action, entity_type) values ('test', 'test')");
    await expectError("update audit_logs set action = 'changed'", [], /append-only/);
    await expectError("delete from audit_logs", [], /append-only/);
  });

  await test("guests cannot read the interest registry", async () => {
    await asOwner();
    await db.query("insert into interest_registrations (email, interest_type, consent_text_version) values ('a@example.test', 'resident', 'v1')");
    await as("anon");
    await expectError("select * from interest_registrations", [], /permission denied/);
    const uid = await createUser();
    await as("authenticated", uid);
    const { rowCount } = await db.query("select * from interest_registrations");
    if (rowCount !== 0) throw new Error("member could read registrations");
  });

  await test("only administrators change the launch stage", async () => {
    const uid = await createUser();
    await as("authenticated", uid);
    const res = await db.query("update launch_state set maintenance_mode = true");
    if (res.rowCount !== 0) throw new Error("member changed launch state");
  });

  await test("demo databases cannot be moved to a live stage", async () => {
    await asOwner();
    await expectError("update launch_state set stage = 'soft_launch'", [], /demo_env_only_demo_stage/);
  });

  await test("a live database rejects demonstration records", async () => {
    await asOwner();
    await db.query("update launch_state set environment = 'live', stage = 'private_beta'");
    await expectError("insert into organisations (name, origin) values ('Fictional Café', 'demo')", [], /cannot be stored in the live environment/);
    const { rows } = await db.query("insert into organisations (name) values ('Genuine Café') returning origin");
    if (rows[0].origin !== "genuine") throw new Error(rows[0].origin);
  });

  await test("records created in the demo database default to demo origin", async () => {
    await asOwner();
    const { rows } = await db.query("insert into organisations (name) values ('Sample Studio') returning origin");
    if (rows[0].origin !== "demo") throw new Error(rows[0].origin);
  });
  await test("guests can search places by Welsh name and alias", async () => {
    await as("anon");
    const welsh = await db.query("select slug from search_locations('Caergybi')");
    if (welsh.rows[0]?.slug !== "holyhead") throw new Error(JSON.stringify(welsh.rows));
    const alias = await db.query("select slug from search_locations('llanfair pg')");
    if (alias.rows[0]?.slug !== "llanfairpwll") throw new Error(JSON.stringify(alias.rows));
    const fuzzy = await db.query("select slug from search_locations('Porthaethwy')");
    if (fuzzy.rows[0]?.slug !== "menai-bridge") throw new Error(JSON.stringify(fuzzy.rows));
  });
} catch (err) {
  failures += 1;
  results.push(`  ✗ setup failed: ${err.message}`);
} finally {
  await db.end();
  await admin.query(`drop database ${dbName}`);
  await admin.end();
}

console.log(`Database security tests\n${results.join("\n")}`);
console.log(failures ? `\n${failures} failed` : `\nAll passed`);
process.exit(failures ? 1 : 0);
