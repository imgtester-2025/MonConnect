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
