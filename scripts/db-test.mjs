// Applies the migrations to a throwaway local PostgreSQL database and checks the
// security model: role escalation, guest writes, audit immutability, demo/live
// isolation, account bootstrap and moderation controls.
// Usage: DATABASE_ADMIN_URL=postgres://postgres@localhost/postgres node scripts/db-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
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
await db.query("set statement_timeout = 10000");

let failures = 0;
const results = [];
async function test(name, fn) {
  if (process.env.DEBUG_TESTS) console.error("» " + name);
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
async function as(role, uid, aal = "aal1") {
  await db.query("reset role");
  await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? ""]);
  await db.query(`select set_config('request.jwt.claims', $1, true)`, [uid ? JSON.stringify({ sub: uid, aal }) : ""]);
  await db.query(`set local role ${role}`);
}
async function asOwner() {
  await db.query("reset role");
  await db.query(`select set_config('request.jwt.claim.sub', '', true)`);
  await db.query(`select set_config('request.jwt.claims', '', true)`);
}
async function makeStaff(role) {
  const uid = await createUser();
  await asOwner();
  await db.query("insert into user_roles (user_id, role) values ($1, $2)", [uid, role]);
  return uid;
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
    await as("authenticated", mod, "aal2");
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
  // ---------------------------------------------------------------- Phase 2
  await test("staff privileges need two-factor sign-in", async () => {
    const mod = await makeStaff("moderator");
    const member = await createUser();
    await as("authenticated", mod, "aal1");
    await expectError("select moderation_set_member_status($1, 'approval_required', 'spam links')", [member], /two-factor/);
    const res = await db.query("update user_moderation_settings set status = 'suspended', reason = 'x' where user_id = $1", [member]);
    if (res.rowCount !== 0) throw new Error("moderator without MFA changed a status");
    await expectError("select admin_dashboard()", [], /two-factor/);
  });

  await test("moderators restrict members with a reason, recorded as a moderation action", async () => {
    const mod = await makeStaff("moderator");
    const member = await createUser();
    await as("authenticated", mod, "aal2");
    await expectError("select moderation_set_member_status($1, 'approval_required', '')", [member], /reason is required/);
    await db.query("select moderation_set_member_status($1, 'approval_required', 'Repeated spam listings', now() + interval '7 days')", [member]);
    const { rows } = await db.query("select actor_id, action, reason, detail->>'to' as to from moderation_actions where target_user_id = $1", [member]);
    if (rows.length !== 1 || rows[0].actor_id !== mod || rows[0].to !== "approval_required") throw new Error(JSON.stringify(rows));
    await asOwner();
    const s = await db.query("select app.member_status($1) s", [member]);
    if (s.rows[0].s !== "approval_required") throw new Error(s.rows[0].s);
  });

  await test("moderators cannot ban, trust, restrict staff or themselves", async () => {
    const mod = await makeStaff("moderator");
    const otherMod = await makeStaff("moderator");
    const member = await createUser();
    await as("authenticated", mod, "aal2");
    await expectError("select moderation_set_member_status($1, 'banned', 'abuse')", [member], /Only administrators/);
    await expectError("select moderation_set_member_status($1, 'trusted', 'helpful')", [member], /Only administrators/);
    await expectError("select moderation_set_member_status($1, 'suspended', 'disagree')", [otherMod], /restrict staff/);
    await expectError("select moderation_set_member_status($1, 'active', 'self')", [mod], /your own status/);
  });

  await test("administrators can ban members and restrict moderators", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const member = await createUser();
    await as("authenticated", admin, "aal2");
    await db.query("select moderation_set_member_status($1, 'banned', 'Fraudulent listings confirmed')", [member]);
    await db.query("select moderation_set_member_status($1, 'suspended', 'Under investigation', now() + interval '1 day')", [mod]);
  });

  await test("only administrators manage roles, and cannot remove their own admin role", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const member = await createUser();
    await as("authenticated", mod, "aal2");
    await expectError("select admin_set_role($1, 'moderator', true, 'helper')", [member], /Administrator access/);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_set_role($1, 'moderator', true, 'New volunteer moderator')", [member]);
    await expectError("select admin_set_role($1, 'admin', false, 'oops')", [admin], /your own administrator role/);
    await expectError("select admin_set_role($1, 'member', false, 'remove')", [member], /member role cannot be removed/);
    await asOwner();
    const { rows } = await db.query("select role from user_roles where user_id = $1 order by role", [member]);
    if (rows.map((r) => r.role).join() !== "member,moderator") throw new Error(JSON.stringify(rows));
  });

  await test("launch-stage changes need typed confirmation, a reason and are audited", async () => {
    const admin = await makeStaff("admin");
    await asOwner();
    await db.query("update launch_state set environment = 'live', stage = 'private_beta'");
    await as("authenticated", admin, "aal2");
    await expectError("select admin_set_launch_stage('soft_launch', 'soft', 'ready')", [], /Type the stage name/);
    await expectError("select admin_set_launch_stage('soft_launch', 'soft_launch', '')", [], /reason is required/);
    await db.query("select admin_set_launch_stage('soft_launch', 'soft_launch', 'Readiness checklist complete')");
    await asOwner();
    const { rows } = await db.query("select actor_id, reason from audit_logs where action = 'launch_stage_change'");
    if (rows.length !== 1 || rows[0].actor_id !== admin) throw new Error(JSON.stringify(rows));
    const st = await db.query("select stage from launch_state");
    if (st.rows[0].stage !== "soft_launch") throw new Error(st.rows[0].stage);
  });

  await test("members can report other members once, but not themselves", async () => {
    const reporter = await createUser();
    const target = await createUser();
    await as("authenticated", reporter);
    await db.query("insert into reports (target_profile_id, reason, details) values ($1, 'scam', 'Asked for bank details')", [target]);
    await expectError("insert into reports (target_profile_id, reason) values ($1, 'scam')", [target], /reports_one_open_per_profile/);
    await expectError("insert into reports (target_profile_id, reason) values ($1, 'spam')", [reporter], /report_not_self/);
    const other = await createUser();
    await as("authenticated", other);
    const { rowCount } = await db.query("select * from reports");
    if (rowCount !== 0) throw new Error("member read someone else's report");
  });

  await test("guests cannot report", async () => {
    const target = await createUser();
    await as("anon");
    await expectError("insert into reports (target_profile_id, reason) values ($1, 'spam')", [target], /permission denied|row-level security/);
  });

  await test("staff resolve reports with a note; resolved reports cannot be reopened", async () => {
    const reporter = await createUser();
    const target = await createUser();
    const mod = await makeStaff("moderator");
    await as("authenticated", reporter);
    const { rows } = await db.query("insert into reports (target_profile_id, reason) values ($1, 'spam') returning id", [target]);
    await as("authenticated", reporter);
    await expectError("update reports set status = 'dismissed' where id = $1", [rows[0].id], /permission denied/);
    await as("authenticated", mod, "aal2");
    await db.query("select moderation_claim_report($1)", [rows[0].id]);
    await expectError("select moderation_resolve_report($1, 'dismissed', '')", [rows[0].id], /reason is required/);
    await db.query("select moderation_resolve_report($1, 'actioned', 'Member set to approval required')", [rows[0].id]);
    await expectError("select moderation_resolve_report($1, 'dismissed', 'second go')", [rows[0].id], /already resolved/);
  });

  await test("queue decisions are staff-only and rejections need a reason", async () => {
    const owner = await createUser();
    const mod = await makeStaff("moderator");
    await asOwner();
    const org = await db.query("insert into organisations (name, created_by) values ('Sample Garage', $1) returning id", [owner]);
    const item = await db.query("insert into moderation_queue (content_kind, organisation_id, submitted_by, reasons) values ('business', $1, $2, '{global_approval}') returning id", [org.rows[0].id, owner]);
    const id = item.rows[0].id;
    await as("authenticated", owner);
    await expectError("select moderation_decide($1, 'approved')", [id], /two-factor/);
    const mine = await db.query("select status from moderation_queue where id = $1", [id]);
    if (mine.rowCount !== 1) throw new Error("submitter cannot see their own queue item");
    await as("authenticated", mod, "aal2");
    await expectError("select moderation_decide($1, 'rejected', '')", [id], /reason is required/);
    await db.query("select moderation_decide($1, 'approved')", [id]);
    await expectError("select moderation_decide($1, 'rejected', 'changed mind')", [id], /already been decided/);
  });

  await test("moderation actions and audit logs are append-only", async () => {
    await asOwner();
    await db.query("insert into moderation_actions (actor_id, action, reason) values (gen_random_uuid(), 'claim_report', 'test')");
    await expectError("update moderation_actions set reason = 'edited'", [], /append-only/);
    await expectError("delete from moderation_actions", [], /append-only/);
  });

  await test("dashboard shows real counts; interest numbers only to admins", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    await asOwner();
    await db.query("insert into interest_registrations (email, interest_type, consent_text_version) values ('x@example.test', 'resident', 'v1')");
    const truth = await db.query("select count(*)::int n from profiles where deleted_at is null");
    await as("authenticated", mod, "aal2");
    const m = (await db.query("select admin_dashboard() d")).rows[0].d;
    if (m.interest_total !== null) throw new Error("moderator saw interest registry count");
    if (Number(m.members_total) !== truth.rows[0].n) throw new Error(`members ${m.members_total} vs ${truth.rows[0].n}`);
    await as("authenticated", admin, "aal2");
    const a = (await db.query("select admin_dashboard() d")).rows[0].d;
    if (Number(a.interest_total) !== 1) throw new Error(JSON.stringify(a));
  });

  await test("member search hides email addresses from moderators", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    await createUser({ display_name: "Searchable Person" });
    await as("authenticated", mod, "aal2");
    const m = await db.query("select display_name, email from admin_search_members('searchable')");
    if (m.rowCount !== 1 || m.rows[0].email !== null) throw new Error(JSON.stringify(m.rows));
    const byEmail = await db.query("select * from admin_search_members('example.test')");
    if (byEmail.rowCount !== 0) throw new Error("moderator could search by email");
    await as("authenticated", admin, "aal2");
    const a = await db.query("select email from admin_search_members('searchable')");
    if (!a.rows[0].email) throw new Error("admin cannot see email");
    await as("anon");
    await expectError("select * from admin_search_members('')", [], /permission denied/);
  });

  await test("settings changes need an administrator with two-factor sign-in", async () => {
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal1");
    const r1 = await db.query("update feature_flags set enabled = true where key = 'module.travel'");
    if (r1.rowCount !== 0) throw new Error("admin without MFA changed a flag");
    await as("authenticated", admin, "aal2");
    const r2 = await db.query("update feature_flags set enabled = false where key = 'module.travel'");
    if (r2.rowCount !== 1) throw new Error("admin with MFA could not change a flag");
    await asOwner();
    const { rows } = await db.query("select actor_id from audit_logs where entity_type = 'feature_flags' and entity_id = 'module.travel' order by id");
    if (rows.at(-1)?.actor_id !== admin) throw new Error(JSON.stringify(rows));
  });

  // ---------------------------------------------------------------- Phase 3
  const sha = (v) => createHash("sha256").update(v).digest("hex");
  const token = () => randomBytes(32).toString("hex");
  async function register(email, opts = {}) {
    await asOwner();
    await db.query("set local role service_role");
    const v = opts.verify ?? token();
    const u = opts.unsub ?? token();
    const { rows } = await db.query(
      `select register_interest_internal($1, 'llangefni', $2, 'resident', 'cy', true, false, '2026-12-draft', $3, $4, $5) r`,
      [email, opts.topics ?? ["travel", "freebay", "nonsense"], opts.ip ?? "ip-a", sha(v), sha(u)],
    );
    await asOwner();
    return { result: rows[0].r, v, u };
  }

  await test("interest registration stores only token hashes and filters topics", async () => {
    const { result, v } = await register("Person@Example.test");
    if (result !== "send_verification") throw new Error(result);
    const { rows } = await db.query("select email, topics, verification_token_hash from interest_registrations");
    if (rows[0].email !== "person@example.test") throw new Error(rows[0].email);
    if (rows[0].topics.join() !== "freebay,travel" && rows[0].topics.join() !== "travel,freebay") throw new Error(rows[0].topics);
    if (rows[0].verification_token_hash === v || rows[0].verification_token_hash !== sha(v)) throw new Error("token not hashed");
  });

  await test("only the server function can register interest directly", async () => {
    await as("anon");
    await expectError("select register_interest_internal('a@b.test','llangefni','{}','resident','en',false,false,'v','ip','h1','h2')", [], /permission denied/);
    const uid = await createUser();
    await as("authenticated", uid);
    await expectError("select register_interest_internal('a@b.test','llangefni','{}','resident','en',false,false,'v','ip','h1','h2')", [], /permission denied/);
  });

  await test("verification links work once and expire", async () => {
    const { v } = await register("verify@example.test");
    await as("anon");
    const bad = await db.query("select verify_interest($1) r", [token()]);
    if (bad.rows[0].r !== "invalid") throw new Error(bad.rows[0].r);
    const ok = await db.query("select verify_interest($1) r", [v]);
    if (ok.rows[0].r !== "verified") throw new Error(ok.rows[0].r);
    const again = await db.query("select verify_interest($1) r", [v]);
    if (again.rows[0].r !== "invalid") throw new Error("token reusable");
    const { v: v2 } = await register("late@example.test");
    await asOwner();
    await db.query("update interest_registrations set verification_expires_at = now() - interval '1 minute' where email = 'late@example.test'");
    await as("anon");
    const late = await db.query("select verify_interest($1) r", [v2]);
    if (late.rows[0].r !== "expired") throw new Error(late.rows[0].r);
  });

  await test("registration is rate limited by address and by email", async () => {
    for (let i = 0; i < 5; i++) await register(`burst${i}@example.test`, { ip: "ip-burst" });
    const sixth = await register("burst6@example.test", { ip: "ip-burst" });
    if (sixth.result !== "rate_limited") throw new Error(sixth.result);
    await register("repeat@example.test", { ip: "ip-1" });
    await register("repeat@example.test", { ip: "ip-2" });
    await register("repeat@example.test", { ip: "ip-3" });
    const fourth = await register("repeat@example.test", { ip: "ip-4" });
    if (fourth.result !== "rate_limited") throw new Error(fourth.result);
  });

  await test("unsubscribe and deletion honour the emailed token", async () => {
    const a = await register("leave@example.test");
    const b = await register("erase@example.test");
    await as("anon");
    if (!(await db.query("select unsubscribe_interest($1) r", [a.u])).rows[0].r) throw new Error("unsubscribe failed");
    if (!(await db.query("select delete_interest($1) r", [b.u])).rows[0].r) throw new Error("delete failed");
    if ((await db.query("select delete_interest($1) r", [token()])).rows[0].r) throw new Error("random token deleted something");
    await asOwner();
    const { rows } = await db.query("select email, unsubscribed_at, marketing_consent from interest_registrations where email in ('leave@example.test','erase@example.test')");
    if (rows.length !== 1 || !rows[0].unsubscribed_at || rows[0].marketing_consent) throw new Error(JSON.stringify(rows));
  });

  await test("demo data seeds fictional, labelled, registered records", async () => {
    await asOwner();
    const { rows } = await db.query("select app.seed_demo_data() n");
    if (rows[0].n < 10) throw new Error(`seeded ${rows[0].n}`);
    const names = await db.query("select display_name, origin from profiles where display_name like 'Demo – %'");
    if (names.rowCount !== 6 || names.rows.some((r) => r.origin !== "demo")) throw new Error(JSON.stringify(names.rows));
    const orgs = await db.query("select name from organisations where origin = 'demo'");
    if (orgs.rows.some((r) => !r.name.startsWith("Demo:"))) throw new Error(JSON.stringify(orgs.rows));
    const reg = await db.query("select count(*)::int n from demo_data_registry");
    if (reg.rows[0].n < 10) throw new Error(`registry ${reg.rows[0].n}`);
  });

  await test("demo data cannot be seeded or reset in a live database", async () => {
    await asOwner();
    await db.query("update launch_state set environment = 'live', stage = 'private_beta'");
    await expectError("select app.seed_demo_data()", [], /only be seeded in the demo environment/);
    await expectError("select app.reset_demo_data()", [], /only be reset in the demo environment/);
  });

  await test("demo reset replaces samples, keeps genuine sign-ups and staff accounts", async () => {
    const admin = await makeStaff("admin");
    await register("genuine@example.test");
    await asOwner();
    await db.query("select app.seed_demo_data()");
    const visitorOrg = await db.query("insert into organisations (name) values ('Visitor-made demo org') returning id");
    await as("authenticated", admin, "aal2");
    await expectError("select admin_reset_demo_data('reset', 'nightly')", [], /reset demo/);
    await db.query("select admin_reset_demo_data('reset demo', 'Clearing visitor changes')");
    await asOwner();
    const gone = await db.query("select 1 from organisations where id = $1", [visitorOrg.rows[0].id]);
    if (gone.rowCount !== 0) throw new Error("visitor demo record survived reset");
    const members = await db.query("select count(*)::int n from profiles where display_name like 'Demo – %'");
    if (members.rows[0].n !== 6) throw new Error(`demo members after reset: ${members.rows[0].n}`);
    const genuine = await db.query("select 1 from interest_registrations where email = 'genuine@example.test'");
    if (genuine.rowCount !== 1) throw new Error("reset removed a genuine registration");
    const staff = await db.query("select 1 from profiles where id = $1", [admin]);
    if (staff.rowCount !== 1) throw new Error("reset removed a staff account");
    const run = await db.query("select status from migration_runs where kind = 'demo_reset'");
    if (run.rows[0]?.status !== "succeeded") throw new Error(JSON.stringify(run.rows));
  });

  await test("moderators cannot reset demo data or read the interest summary", async () => {
    const mod = await makeStaff("moderator");
    await as("authenticated", mod, "aal2");
    await expectError("select admin_reset_demo_data('reset demo', 'trying')", [], /Administrator access/);
    await expectError("select admin_interest_summary()", [], /Administrator access/);
  });

  // ---------------------------------------------------------------------------
  // Phase 4: marketplace
  // ---------------------------------------------------------------------------
  async function category(module, slug = "furniture") {
    await asOwner();
    const { rows } = await db.query("select id from categories where module = $1 and slug = $2", [module, slug]);
    return rows[0].id;
  }
  async function locality(slug = "llangefni") {
    await asOwner();
    return (await db.query("select id from locations where slug = $1", [slug])).rows[0].id;
  }
  async function draft(uid, opts = {}) {
    const kind = opts.kind ?? "freebay";
    const cat = await category(kind, opts.category ?? "furniture");
    const loc = await locality();
    await as("authenticated", uid);
    const { rows } = await db.query(
      `insert into marketplace_listings (kind, category_id, title, description, condition, price_pence, price_type, locality_id)
       values ($1, $2, $3, $4, 'good', $5, $6, $7) returning id`,
      [kind, cat, opts.title ?? `Item ${Math.random().toString(36).slice(2, 8)}`,
       opts.description ?? "A perfectly ordinary item in good order.",
       kind === "for_sale" ? (opts.price ?? 1500) : null, kind === "for_sale" ? "fixed" : null, loc]);
    return rows[0].id;
  }
  async function published(uid, opts = {}) {
    const id = await draft(uid, opts);
    await as("authenticated", uid);
    const { rows } = await db.query("select marketplace_submit_listing($1) s", [id]);
    if (rows[0].s !== "published") throw new Error(`expected published, got ${rows[0].s}`);
    return id;
  }
  async function setPolicy(policy) {
    await asOwner();
    await db.query("update site_settings set value = $1 where key = 'moderation.policy'", [policy]);
  }

  await test("guests cannot create listings or message sellers", async () => {
    const seller = await createUser();
    const listing = await published(seller);
    const cat = await category("freebay");
    const loc = await locality();
    await as("anon");
    await expectError(
      "insert into marketplace_listings (kind, category_id, title, description, condition, locality_id) values ('freebay', $1, 'Free chair', 'A chair that is free.', 'good', $2)",
      [cat, loc], /permission denied|row-level security/);
    await expectError("select marketplace_contact_seller($1, 'hello')", [listing], /permission denied/);
    const visible = await db.query("select 1 from marketplace_listings where id = $1", [listing]);
    if (visible.rowCount !== 1) throw new Error("guests should see published listings");
  });

  await test("Freebay stays free and For Sale needs a price in its own categories", async () => {
    const uid = await createUser();
    const freebayCat = await category("freebay");
    const saleCat = await category("for_sale");
    const loc = await locality();
    await as("authenticated", uid);
    const insert = "insert into marketplace_listings (kind, category_id, title, description, condition, price_pence, price_type, locality_id) values ($1, $2, 'Garden bench', 'Wooden bench, sturdy.', 'good', $3, $4, $5)";
    await expectError(insert, ["freebay", freebayCat, 500, "fixed", loc], /freebay_is_free/);
    await expectError(insert, ["for_sale", saleCat, null, null, loc], /for_sale_has_price/);
    await expectError(insert, ["for_sale", freebayCat, 500, "fixed", loc], /category from this marketplace/);
    await db.query(insert, ["for_sale", saleCat, 500, "fixed", loc]);
  });

  await test("drafts are private and members cannot publish by editing the status", async () => {
    const seller = await createUser();
    const other = await createUser();
    const id = await draft(seller);
    await as("anon");
    if ((await db.query("select 1 from marketplace_listings where id = $1", [id])).rowCount) throw new Error("draft visible to guests");
    await as("authenticated", other);
    if ((await db.query("select 1 from marketplace_listings where id = $1", [id])).rowCount) throw new Error("draft visible to others");
    await as("authenticated", seller);
    await expectError("update marketplace_listings set status = 'published' where id = $1", [id], /listing actions/);
    await expectError("update marketplace_listings set expires_at = now() + interval '1 year' where id = $1", [id], /cannot be changed/);
    await expectError("insert into marketplace_listings (kind, category_id, title, description, condition, locality_id, status) select kind, category_id, title, description, condition, locality_id, 'published' from marketplace_listings where id = $1", [id], /start as drafts/);
  });

  await test("restricted members' listings go to the queue and a moderator decision is audited", async () => {
    const seller = await createUser();
    const mod = await makeStaff("moderator");
    await asOwner();
    await db.query("update user_moderation_settings set status = 'approval_required', reason = 'spam' where user_id = $1", [seller]);
    const id = await draft(seller);
    await as("authenticated", seller);
    const r = await db.query("select marketplace_submit_listing($1) s", [id]);
    if (r.rows[0].s !== "awaiting_approval") throw new Error(r.rows[0].s);
    await as("anon");
    if ((await db.query("select 1 from marketplace_listings where id = $1", [id])).rowCount) throw new Error("pending listing is public");
    await as("authenticated", mod, "aal2");
    const q = await db.query("select id, reasons from moderation_queue where listing_id = $1 and status = 'pending'", [id]);
    if (!q.rows[0]?.reasons.includes("member_approval_required")) throw new Error(JSON.stringify(q.rows));
    await db.query("select moderation_decide($1, 'approved')", [q.rows[0].id]);
    await asOwner();
    const after = await db.query("select status, expires_at > now() live from marketplace_listings where id = $1", [id]);
    if (after.rows[0].status !== "published" || !after.rows[0].live) throw new Error(JSON.stringify(after.rows));
    const act = await db.query("select actor_id from moderation_actions where listing_id = $1", [id]);
    if (act.rows[0]?.actor_id !== mod) throw new Error("decision not recorded");
    const note = await db.query("select 1 from notifications where user_id = $1 and kind = 'listing_decision'", [seller]);
    if (note.rowCount !== 1) throw new Error("seller not told the outcome");
  });

  await test("suspended members cannot create or submit listings", async () => {
    const seller = await createUser();
    const id = await draft(seller);
    await asOwner();
    await db.query("update user_moderation_settings set status = 'suspended', reason = 'abuse' where user_id = $1", [seller]);
    await as("authenticated", seller);
    await expectError("select marketplace_submit_listing($1)", [id], /cannot do this/);
    await expectError("insert into marketplace_listings (kind, category_id, title, description, condition, locality_id) select kind, category_id, 'Another', description, condition, locality_id from marketplace_listings where id = $1", [id], /cannot create listings/);
  });

  await test("trusted members skip routine approval but not automated flags", async () => {
    const seller = await createUser();
    await asOwner();
    await db.query("update user_moderation_settings set status = 'trusted', reason = 'long-standing member' where user_id = $1", [seller]);
    await setPolicy({ global_approval: true, module_approval: { listing: true } });
    await published(seller);
    const linky = await draft(seller, { description: "Details at https://example.com/item please" });
    await as("authenticated", seller);
    const r = await db.query("select marketplace_submit_listing($1) s", [linky]);
    if (r.rows[0].s !== "awaiting_approval") throw new Error(r.rows[0].s);
    await asOwner();
    const q = await db.query("select reasons from moderation_queue where listing_id = $1", [linky]);
    if (q.rows[0].reasons.join() !== "flag:link") throw new Error(q.rows[0].reasons.join());
  });

  await test("rewording a live listing returns it to approval when the policy requires it", async () => {
    const seller = await createUser();
    const id = await published(seller);
    await setPolicy({ global_approval: true });
    await as("authenticated", seller);
    await db.query("update marketplace_listings set price_pence = null, condition = 'fair' where id = $1", [id]);
    let s = (await db.query("select status from marketplace_listings where id = $1", [id])).rows[0].status;
    if (s !== "published") throw new Error(`minor edit changed status to ${s}`);
    await db.query("update marketplace_listings set title = 'Completely different item' where id = $1", [id]);
    s = (await db.query("select status from marketplace_listings where id = $1", [id])).rows[0].status;
    if (s !== "awaiting_approval") throw new Error(s);
    await asOwner();
    const q = await db.query("select reasons from moderation_queue where listing_id = $1 and status = 'pending'", [id]);
    if (!q.rows[0]?.reasons.includes("edited_after_publication")) throw new Error(JSON.stringify(q.rows));
  });

  await test("messages are private to the two members; staff see one only when it is reported", async () => {
    const seller = await createUser();
    const buyer = await createUser();
    const stranger = await createUser();
    const mod = await makeStaff("moderator");
    const listing = await published(seller);
    await as("authenticated", buyer);
    const conv = (await db.query("select marketplace_contact_seller($1, 'Is this still available?') c", [listing])).rows[0].c;
    await as("authenticated", seller);
    await db.query("select marketplace_send_message($1, 'Yes, come by on Saturday.')", [conv]);
    const msgs = await db.query("select id, sender_id from messages where conversation_id = $1 order by created_at", [conv]);
    if (msgs.rowCount !== 2) throw new Error(`seller sees ${msgs.rowCount}`);
    await as("authenticated", stranger);
    if ((await db.query("select 1 from messages where conversation_id = $1", [conv])).rowCount) throw new Error("stranger read messages");
    await expectError("select marketplace_send_message($1, 'hi')", [conv], /Conversation not found/);
    await expectError("insert into messages (conversation_id, body) values ($1, 'sneaky')", [conv], /permission denied/);
    await as("authenticated", mod, "aal2");
    if ((await db.query("select 1 from messages where conversation_id = $1", [conv])).rowCount) throw new Error("staff read unreported messages");
    const sellerMsg = msgs.rows.find((m) => m.sender_id === seller).id;
    await as("authenticated", stranger);
    await expectError("insert into reports (reporter_id, target_message_id, reason) values ($1, $2, 'scam')", [stranger, sellerMsg], /row-level security/);
    await as("authenticated", buyer);
    await db.query("insert into reports (reporter_id, target_message_id, reason) values ($1, $2, 'scam')", [buyer, sellerMsg]);
    await as("authenticated", mod, "aal2");
    const seen = await db.query("select id from messages where conversation_id = $1", [conv]);
    if (seen.rowCount !== 1 || seen.rows[0].id !== sellerMsg) throw new Error(`staff see ${seen.rowCount} messages`);
    await as("authenticated", buyer);
    const read = await db.query("select marketplace_mark_read($1) n", [conv]);
    if (read.rows[0].n !== 1) throw new Error(`marked ${read.rows[0].n}`);
  });

  await test("blocking stops messages in both directions", async () => {
    const seller = await createUser();
    const buyer = await createUser();
    const listing = await published(seller);
    await as("authenticated", buyer);
    const conv = (await db.query("select marketplace_contact_seller($1, 'Hello there') c", [listing])).rows[0].c;
    await as("authenticated", seller);
    await db.query("select marketplace_set_block($1, true)", [buyer]);
    await expectError("select marketplace_send_message($1, 'reply')", [conv], /can't message/);
    await as("authenticated", buyer);
    await expectError("select marketplace_send_message($1, 'are you there?')", [conv], /can't message/);
    await expectError("select marketplace_contact_seller($1, 'again')", [listing], /can't message/);
  });

  await test("the same message sent to many sellers is stopped as mass messaging", async () => {
    const buyer = await createUser();
    for (let i = 0; i < 3; i++) {
      const seller = await createUser();
      const listing = await published(seller);
      await as("authenticated", buyer);
      await db.query("select marketplace_contact_seller($1, 'Cheap watches at my site')", [listing]);
    }
    const seller = await createUser();
    const listing = await published(seller);
    await as("authenticated", buyer);
    await expectError("select marketplace_contact_seller($1, 'Cheap watches at my site')", [listing], /same message sent to many/);
  });

  await test("an item can be handed over once; the receiver confirms or disputes", async () => {
    const seller = await createUser();
    const buyer = await createUser();
    const other = await createUser();
    const stranger = await createUser();
    const listing = await published(seller, { kind: "for_sale" });
    await as("authenticated", buyer);
    await db.query("select marketplace_contact_seller($1, 'I''ll take it')", [listing]);
    await as("authenticated", other);
    await db.query("select marketplace_contact_seller($1, 'Me too please')", [listing]);
    await as("authenticated", seller);
    await expectError("select marketplace_record_exchange($1, $2)", [listing, stranger], /messaged you/);
    const ex = (await db.query("select marketplace_record_exchange($1, $2) e", [listing, buyer])).rows[0].e;
    const st = (await db.query("select status from marketplace_listings where id = $1", [listing])).rows[0].status;
    if (st !== "sold") throw new Error(st);
    await expectError("select marketplace_record_exchange($1, $2)", [listing, other], /already been handed over/);
    await asOwner();
    await expectError("insert into marketplace_exchanges (listing_id, seller_id, receiver_id) values ($1, $2, $3)", [listing, seller, other], /exchanges_one_per_listing/);
    await as("authenticated", other);
    await expectError("select marketplace_respond_exchange($1, true)", [ex], /not found/);
    await as("authenticated", buyer);
    await db.query("select marketplace_respond_exchange($1, true)", [ex]);
    await as("authenticated", seller);
    await expectError("select marketplace_cancel_exchange($1, 'changed my mind')", [ex], /unanswered/);
    await as("authenticated", stranger);
    const profile = (await db.query("select confirmed_exchanges from marketplace_member_profile($1)", [seller])).rows[0];
    if (profile.confirmed_exchanges !== 1) throw new Error(JSON.stringify(profile));
  });

  await test("a disputed hand-over needs a note and is not counted as confirmed", async () => {
    const seller = await createUser();
    const buyer = await createUser();
    const listing = await published(seller);
    await as("authenticated", buyer);
    await db.query("select marketplace_contact_seller($1, 'Can I collect?')", [listing]);
    await as("authenticated", seller);
    const ex = (await db.query("select marketplace_record_exchange($1, $2) e", [listing, buyer])).rows[0].e;
    if ((await db.query("select status from marketplace_listings where id = $1", [listing])).rows[0].status !== "collected") throw new Error("Freebay item should be collected");
    await as("authenticated", buyer);
    await expectError("select marketplace_respond_exchange($1, false, '')", [ex], /reason is required/);
    await db.query("select marketplace_respond_exchange($1, false, 'I never received it')", [ex]);
    const n = (await db.query("select confirmed_exchanges n from marketplace_member_profile($1)", [seller])).rows[0].n;
    if (n !== 0) throw new Error(`counted ${n}`);
  });

  await test("a cancelled hand-over puts the item back on the market", async () => {
    const seller = await createUser();
    const buyer = await createUser();
    const listing = await published(seller);
    await as("authenticated", buyer);
    await db.query("select marketplace_contact_seller($1, 'Can I collect?')", [listing]);
    await as("authenticated", seller);
    const ex = (await db.query("select marketplace_record_exchange($1, $2) e", [listing, buyer])).rows[0].e;
    await db.query("select marketplace_cancel_exchange($1, 'They did not turn up')", [ex]);
    if ((await db.query("select status from marketplace_listings where id = $1", [listing])).rows[0].status !== "published") throw new Error("not republished");
    await db.query("select marketplace_record_exchange($1, $2)", [listing, buyer]);
  });

  await test("expired listings disappear from public view until renewed", async () => {
    const seller = await createUser();
    const listing = await published(seller);
    await asOwner();
    await db.query("update marketplace_listings set expires_at = now() - interval '1 minute' where id = $1", [listing]);
    await as("anon");
    if ((await db.query("select 1 from marketplace_listings where id = $1", [listing])).rowCount) throw new Error("expired listing public");
    await asOwner();
    const n = (await db.query("select app.expire_listings() n")).rows[0].n;
    if (n < 1) throw new Error("expiry job did nothing");
    await as("authenticated", seller);
    const r = (await db.query("select marketplace_renew_listing($1) s", [listing])).rows[0].s;
    if (r !== "published") throw new Error(r);
    await as("anon");
    if (!(await db.query("select 1 from marketplace_listings where id = $1", [listing])).rowCount) throw new Error("renewed listing hidden");
  });

  await test("a moderator can remove a listing, with a reason, and the seller cannot restore it", async () => {
    const seller = await createUser();
    const mod = await makeStaff("moderator");
    const listing = await published(seller);
    await as("authenticated", mod, "aal1");
    await expectError("select moderation_remove_listing($1, 'prohibited item')", [listing], /two-factor/);
    await as("authenticated", mod, "aal2");
    await expectError("select moderation_remove_listing($1, '')", [listing], /reason is required/);
    await db.query("select moderation_remove_listing($1, 'Prohibited item')", [listing]);
    await as("authenticated", seller);
    await expectError("update marketplace_listings set status = 'withdrawn' where id = $1", [listing], /no longer be changed/);
    await expectError("select marketplace_renew_listing($1)", [listing], /Only live or expired/);
  });

  await test("photos must live in the seller's folder, within the configured limit", async () => {
    const seller = await createUser();
    const other = await createUser();
    const listing = await draft(seller);
    await as("authenticated", other);
    await expectError("insert into listing_images (listing_id, storage_path) values ($1, $2)", [listing, `${other}/a.jpg`], /row-level security|seller's folder/);
    await as("authenticated", seller);
    await expectError("insert into listing_images (listing_id, storage_path) values ($1, $2)", [listing, `${other}/a.jpg`], /seller's folder/);
    for (let i = 0; i < 5; i++) {
      await db.query("insert into listing_images (listing_id, storage_path, position) values ($1, $2, $3)", [listing, `${seller}/p${i}.jpg`, i]);
    }
    await expectError("insert into listing_images (listing_id, storage_path, position) values ($1, $2, 5)", [listing, `${seller}/p5.jpg`], /maximum number of photos/);
  });

  await test("favourites and saved searches belong to their member", async () => {
    const seller = await createUser();
    const a = await createUser();
    const b = await createUser();
    const listing = await published(seller);
    await as("authenticated", a);
    await db.query("insert into favourites (listing_id) values ($1)", [listing]);
    await db.query("insert into saved_searches (kind, name, query) values ('freebay', 'Chairs', '{\"q\": \"chair\"}')");
    await expectError("insert into favourites (user_id, listing_id) values ($1, $2)", [b, listing], /row-level security/);
    await as("authenticated", b);
    const seen = await db.query("select (select count(*) from favourites)::int f, (select count(*) from saved_searches)::int s");
    if (seen.rows[0].f || seen.rows[0].s) throw new Error(JSON.stringify(seen.rows[0]));
  });

  await test("demo listings are refused by a live database and removed by the demo reset", async () => {
    const seller = await createUser();
    await asOwner();
    await db.query("select app.seed_demo_data()");
    const seeded = await db.query("select title, origin from marketplace_listings where origin = 'demo'");
    if (seeded.rowCount < 5 || seeded.rows.some((r) => !r.title.startsWith("Demo:"))) throw new Error(JSON.stringify(seeded.rows));
    const visitor = await published(seller);
    await asOwner();
    await db.query("select app.reset_demo_data()");
    if ((await db.query("select 1 from marketplace_listings where id = $1", [visitor])).rowCount) throw new Error("visitor demo listing survived reset");
    const again = await db.query("select count(*)::int n from marketplace_listings where origin = 'demo'");
    if (again.rows[0].n !== seeded.rowCount) throw new Error(`reseeded ${again.rows[0].n}`);
    await db.query("delete from marketplace_listings");
    await db.query("update launch_state set environment = 'live', stage = 'private_beta'");
    const cat = await category("freebay");
    const loc = await locality();
    await asOwner();
    await expectError(
      "insert into marketplace_listings (seller_id, kind, category_id, title, description, condition, locality_id, origin) values ($1, 'freebay', $2, 'Demo: chair', 'Fictional chair listing.', 'good', $3, 'demo')",
      [seller, cat, loc], /cannot be stored in the live environment/);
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
