// Applies the migrations to a throwaway local PostgreSQL database and checks the
// security model: role escalation, guest writes, audit immutability, demo/live
// isolation, account bootstrap and moderation controls.
// Usage: DATABASE_ADMIN_URL=postgres://postgres@localhost/postgres node scripts/db-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import crypto, { createHash, randomBytes } from "node:crypto";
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
async function expectErrorAs(admin, sql, pattern) {
  await as("authenticated", admin, "aal2");
  await expectError(sql, [], pattern);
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
// Card orders only open with payments switched on and a price set.
async function openCardOrders(pence = 1000) {
  await asOwner();
  await db.query("update feature_flags set enabled = true where key = 'billing.enabled'");
  await db.query("update pass_options set amount_pence = $1", [pence]);
}
async function payForCard(order, pence = 1000) {
  await asOwner();
  await db.query("select pass_mark_paid($1, $2, $3)", [order, `cs_${order}`, pence]);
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
  await db.query("insert into public.launch_state (environment, stage) values ('demo', 'demo') on conflict (id) do nothing");
  results.push("  ✓ migrations and reference seed apply cleanly");
  await test("puffin card starts as coming soon", async () => {
    if ((await db.query("select app.puffin_card_on() o")).rows[0].o) throw new Error("the card is open");
  });
  await test("charity section starts off, and only admins can switch it", async () => {
    const m = await createUser();
    const adminId = await makeStaff("admin");
    const flip = () => db.query("update feature_flags set enabled = true where key = 'module.charity'");
    await as("anon");
    if ((await db.query("select enabled from feature_flags where key = 'module.charity'")).rows[0]?.enabled !== false) throw new Error("visitors can't read the switch, or it is on");
    await as("authenticated", m);
    if ((await flip()).rowCount) throw new Error("a member changed the switch");
    await as("authenticated", adminId, "aal2");
    if ((await flip()).rowCount !== 1) throw new Error("admin couldn't change the switch");
  });
  await test("new accounts wait for approval from the start, and only admins can switch that", async () => {
    const m = await createUser();
    const adminId = await makeStaff("admin");
    const moderator = await makeStaff("moderator");
    const off = () => db.query("update feature_flags set enabled = false where key = 'signups.approval'");
    await as("authenticated", m);
    const { rows } = await db.query("select user_id, state from signup_approvals");
    if (rows.length !== 1 || rows[0].user_id !== m || rows[0].state !== "waiting") throw new Error(JSON.stringify(rows));
    if ((await off()).rowCount) throw new Error("a member changed the switch");
    await as("authenticated", moderator, "aal2");
    if ((await off()).rowCount) throw new Error("a moderator changed the switch");
    await as("authenticated", adminId, "aal2");
    if ((await off()).rowCount !== 1) throw new Error("admin couldn't change the switch");
    const later = await createUser();
    await asOwner();
    const held = (await db.query("select user_id from signup_approvals where user_id = any($1)", [[m, later]])).rows.map((r) => r.user_id);
    if (held.join() !== m) throw new Error("switching off should leave those waiting and hold nobody new");
    if ((await db.query("select app.member_status($1) s", [later])).rows[0].s !== "active") throw new Error("not active");
  });
  await test("a held account can't post, message, order or approve itself, but can write to the team", async () => {
    const m = await createUser();
    await as("authenticated", m);
    await expectError("select marketplace_contact_seller($1, 'hello')", [m], /waiting for approval/);
    await expectError("select event_save(null, '{}')", [], /waiting for approval/);
    await expectError("insert into organisations (name, slug, created_by) values ('X', 'x', $1)", [m], /cannot do this|row-level security/);
    await expectError(`insert into marketplace_listings (kind, category_id, title, description, condition, locality_id)
      values ('freebay', (select id from categories where module = 'freebay' limit 1), 'Table', 'A small table', 'good', (select id from locations where slug = 'llangefni'))`, [], /cannot create listings/);
    await expectError("select admin_decide_signup($1, true)", [m], /Staff access/);
    await expectError("select admin_signups()", [], /Staff access/);
    await expectError("update signup_approvals set state = 'approved'", [], /permission denied/);
    await expectError("delete from signup_approvals", [], /permission denied/);
    await expectError("select decided_by from signup_approvals", [], /permission denied/);
    await db.query("select support_start('My account', 'When will it be approved?')");
    await asOwner();
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [m]);
    await expectError("insert into pass_orders (user_id) values ($1)", [m], /approved first/);
    await expectError("insert into resident_applications (user_id) values ($1)", [m], /approved first/);
  });
  await test("staff approve or turn down a new account, the member is told, and it is audited", async () => {
    const yes = await createUser({ display_name: "Siân", locale: "cy", locality: "llangefni" });
    const no = await createUser();
    const unconfirmed = await createUser();
    const adminId = await makeStaff("admin");
    const moderator = await makeStaff("moderator");
    await db.query("delete from signup_approvals where user_id = any($1)", [[adminId, moderator]]);
    await db.query("update auth.users set email_confirmed_at = null where id = $1", [unconfirmed]);

    await as("authenticated", adminId, "aal1");
    await expectError("select admin_decide_signup($1, true)", [yes], /Staff access/);
    await as("authenticated", moderator, "aal2");
    const mod = (await db.query("select admin_signups() s")).rows[0].s;
    if (mod.total !== 2 || mod.unconfirmed !== 1 || mod.rows.some((r) => r.email)) throw new Error(JSON.stringify(mod));
    const counts = (await db.query("select admin_dashboard() d")).rows[0].d;
    if (counts.signups_waiting !== 2 || counts.members_restricted !== 0) throw new Error(JSON.stringify(counts));
    await as("authenticated", adminId, "aal2");
    const list = (await db.query("select admin_signups() s")).rows[0].s;
    if (list.rows.length !== 2 || !list.rows.every((r) => r.email)) throw new Error(JSON.stringify(list));

    await db.query("select admin_decide_signup($1, true)", [yes]);
    await expectError("select admin_decide_signup($1, false, 'changed my mind')", [yes], /already decided/);
    await expectError("select admin_decide_signup($1, false, '')", [no], /reason/i);
    await db.query("select admin_decide_signup($1, false, 'Looks like a duplicate account')", [no]);
    const row = (await db.query("select signup, signup_reason from admin_search_members() where id = $1", [no])).rows[0];
    if (row.signup !== "declined" || row.signup_reason !== "Looks like a duplicate account") throw new Error(JSON.stringify(row));

    await as("authenticated", no);
    await expectError("select event_save(null, '{}')", [], /cannot do this/);
    await as("authenticated", yes);
    if ((await db.query("select my_moderation() ->> 'status' s")).rows[0].s !== "active") throw new Error("still held");
    await asOwner();
    const told = (await db.query("select t.member_id, t.subject, m.body from support_threads t join support_messages m on m.thread_id = t.id")).rows;
    if (told.length !== 2 || !/gymeradwyo/.test(told.find((r) => r.member_id === yes).subject)
        || !told.find((r) => r.member_id === no).body.includes("duplicate account")) throw new Error(JSON.stringify(told));
    const log = (await db.query("select actor_id, action from audit_logs where entity_type = 'signup_approvals' order by action")).rows;
    if (log.map((r) => r.action).join() !== "signup_approved,signup_declined" || log.some((r) => r.actor_id !== adminId)) throw new Error(JSON.stringify(log));

    // A person turned down can still be let in, and a ban counts whatever the approval says.
    await as("authenticated", adminId, "aal2");
    await db.query("select admin_decide_signup($1, true)", [no]);
    await asOwner();
    if ((await db.query("select app.member_status($1) s", [no])).rows[0].s !== "active") throw new Error("not let in");
    await db.query("update user_moderation_settings set status = 'banned', reason = 'scams' where user_id = $1", [unconfirmed]);
    if ((await db.query("select app.member_status($1) s", [unconfirmed])).rows[0].s !== "banned") throw new Error("ban hidden");
  });
  await test("someone who joins with an invitation link isn't held", async () => {
    const adminId = await makeStaff("admin");
    await as("authenticated", adminId, "aal2");
    const { token } = (await db.query("select admin_create_invitation('Siop Prawf') i")).rows[0].i;
    const invited = await createUser({ invite: token });
    const reused = await createUser({ invite: token });
    const faked = await createUser({ invited: true, invite: "made-up" });
    const held = (await db.query("select user_id from signup_approvals where user_id = any($1)", [[invited, reused, faked]])).rows.map((r) => r.user_id);
    if (held.includes(invited) || held.length !== 2) throw new Error("wrong accounts held");
  });
  await test("a new member is welcomed once, by name and in their language, when they are approved", async () => {
    const early = await createUser({ display_name: "Early \\1 Bird" });
    const welsh = await createUser({ display_name: "Siân", locale: "cy" });
    const nameless = await createUser();
    const adminId = await makeStaff("admin");
    const welcomes = async () => {
      await asOwner();
      return (await db.query(`select w.user_id, w.outcome, t.subject, m.body from welcome_messages w
        left join support_threads t on t.id = w.thread_id left join support_messages m on m.thread_id = t.id order by w.created_at`)).rows;
    };
    const threads = async (id) => { await asOwner(); return (await db.query("select subject from support_threads where member_id = $1", [id])).rows; };
    const approve = async (id) => { await as("authenticated", adminId, "aal2"); await db.query("select admin_decide_signup($1, true)", [id]); };
    const turn = async (on) => { await as("authenticated", adminId, "aal2"); return (await db.query("select admin_set_welcome($1) n", [on])).rows[0].n; };

    // Off to start with: approval works as before and nobody is welcomed.
    await approve(early);
    if ((await welcomes()).length) throw new Error("sent while off");
    if ((await threads(early))[0].subject !== "Your account has been approved") throw new Error("no approval message");

    // Switching on reaches the approved member, and not staff or people still waiting.
    if ((await turn(true)) !== 1) throw new Error("wrong number sent");
    let sent = await welcomes();
    if (sent.length !== 1 || sent[0].user_id !== early || !sent[0].body.startsWith("Hello Early \\1 Bird,")) throw new Error(JSON.stringify(sent));

    // Approval sends the welcome in place of the approval message.
    await approve(welsh);
    await approve(nameless);
    sent = await welcomes();
    const cy = sent.find((r) => r.user_id === welsh), plain = sent.find((r) => r.user_id === nameless);
    if (cy.subject !== "Croeso i Helo Môn, Siân" || !cy.body.startsWith("Helo Siân,")) throw new Error(JSON.stringify(cy));
    if (plain.subject !== "Welcome to Hello Anglesey" || !plain.body.startsWith("Hello,")) throw new Error(JSON.stringify(plain));
    if ((await threads(welsh)).length !== 1) throw new Error("two messages on approval");

    // Nothing sends it twice: running again, off and on, or new wording.
    if (await turn(true)) throw new Error("sent again");
    await turn(false);
    await db.query("update site_settings set value = value || '{\"subject_en\": \"Hiya {name}\"}' where key = 'members.welcome'");
    if (await turn(true)) throw new Error("sent again after a change");
    if ((await welcomes()).length !== 3 || (await threads(early)).length !== 2) throw new Error("duplicate");
  });
  await test("without approval the welcome waits for a confirmed email, and a failure never blocks joining", async () => {
    await db.query("update feature_flags set enabled = (key = 'members.welcome') where key in ('members.welcome', 'signups.approval')");
    const count = async (id) => (await db.query("select count(*)::int n from support_threads where member_id = $1", [id])).rows[0].n;
    const { rows } = await db.query("insert into auth.users (email, email_confirmed_at) values ('later@example.test', null) returning id");
    const m = rows[0].id;
    if (await count(m)) throw new Error("sent before the email was confirmed");
    await db.query("update auth.users set email_confirmed_at = now() where id = $1", [m]);
    await db.query("update auth.users set email_confirmed_at = now() + interval '1 minute' where id = $1", [m]);
    if ((await count(m)) !== 1) throw new Error("not sent once");
    if ((await count(await createUser())) !== 1) throw new Error("confirmed account not welcomed");
    const banned = await createUser();
    await db.query("delete from welcome_messages where user_id = $1", [banned]);
    await db.query("update user_moderation_settings set status = 'banned', reason = 'scams' where user_id = $1", [banned]);
    if ((await db.query("select app.welcome_due($1) d", [banned])).rows[0].d) throw new Error("banned member due a welcome");

    await db.query("delete from site_settings where key = 'members.welcome'");
    const missed = await createUser();
    if ((await count(missed)) || !(await db.query("select app.welcome_due($1) d", [missed])).rows[0].d) throw new Error("a failure should leave the member due");
  });
  await test("only administrators see or run the welcome message, and they can skip someone", async () => {
    const m = await createUser();
    const adminId = await makeStaff("admin");
    const moderator = await makeStaff("moderator");
    await db.query("update signup_approvals set state = 'approved'");
    for (const [id, aal] of [[m, "aal1"], [moderator, "aal2"], [adminId, "aal1"]]) {
      await as("authenticated", id, aal);
      await expectError("select admin_welcome()", [], /Administrator access/);
      await expectError("select admin_set_welcome(true)", [], /Administrator access/);
      await expectError("select admin_skip_welcome($1)", [m], /Administrator access/);
      await expectError("select * from welcome_messages", [], /permission denied/);
      await expectError("insert into welcome_messages (user_id, outcome) values ($1, 'skipped')", [m], /permission denied/);
      await expectError("select app.send_welcome($1)", [m], /permission denied/);
      if ((await db.query("select 1 from site_settings where key = 'members.welcome'")).rowCount) throw new Error("wording visible");
    }
    await as("authenticated", adminId, "aal2");
    const { rows } = await db.query("select admin_support_start($1, 'Hello', 'Thanks for joining')", [m]);
    if (!rows.length) throw new Error("not written to");
    const state = async () => (await db.query("select admin_welcome() w")).rows[0].w;
    let w = await state();
    if (w.enabled || w.due_total !== 1 || w.due[0].id !== m || !w.due[0].written_at) throw new Error(JSON.stringify(w));
    await db.query("select admin_skip_welcome($1)", [m]);
    if ((await db.query("select admin_set_welcome(true) n")).rows[0].n !== 0) throw new Error("sent to someone skipped");
    w = await state();
    if (!w.enabled || w.due_total || w.done[0].outcome !== "skipped") throw new Error(JSON.stringify(w));
    await expectError("select admin_skip_welcome($1)", [m], /isn't waiting/);
    await expectError(`update site_settings set value = value || '{"body_cy": ""}' where key = 'members.welcome'`, [], /both languages/);
  });
  await test("confirming an emailed code approves a waiting account, only while switched on, and never one turned down", async () => {
    const join = async (sent = true) => (await db.query(
      `insert into auth.users (email, email_confirmed_at, confirmation_sent_at) values ($1, null, ${sent ? "now()" : "null"}) returning id`,
      [`code${Math.random()}@example.test`])).rows[0].id;
    const confirm = (id) => db.query("update auth.users set email_confirmed_at = now() where id = $1", [id]);
    const state = async (id) => (await db.query("select state, by_email from signup_approvals where user_id = $1", [id])).rows[0];
    const adminId = await makeStaff("admin");
    const m = await createUser();
    const flip = () => db.query("update feature_flags set enabled = true where key = 'signups.email_approval'");

    const before = await join();
    await confirm(before);
    if ((await state(before)).state !== "waiting") throw new Error("approved while off");

    await as("authenticated", m);
    if ((await flip()).rowCount) throw new Error("a member changed the switch");
    await expectError("select by_email from signup_approvals", [], /permission denied/);
    await expectError("update auth.users set email_confirmed_at = now()", [], /permission denied/);
    await as("authenticated", adminId, "aal2");
    if ((await flip()).rowCount !== 1) throw new Error("admin couldn't change the switch");
    await db.query("select admin_set_welcome(true)");
    await asOwner();
    if ((await state(before)).state !== "waiting") throw new Error("switching on approved someone already waiting");

    const yes = await join();
    if ((await db.query("select app.member_status($1) s", [yes])).rows[0].s !== "suspended") throw new Error("in before the code");
    await confirm(yes);
    const s = await state(yes);
    if (s.state !== "approved" || !s.by_email) throw new Error(JSON.stringify(s));
    if ((await db.query("select app.member_status($1) s", [yes])).rows[0].s !== "active") throw new Error("not let in");
    if ((await db.query("select 1 from welcome_messages where user_id = $1", [yes])).rowCount !== 1) throw new Error("not welcomed");
    const log = (await db.query("select actor_id from audit_logs where action = 'signup_approved_by_email' and entity_id = $1", [yes])).rows;
    if (log.length !== 1 || log[0].actor_id) throw new Error(JSON.stringify(log));

    const unproven = await join(false);
    await confirm(unproven);
    if ((await state(unproven)).state !== "waiting") throw new Error("approved with no email sent");
    const no = await join();
    await as("authenticated", adminId, "aal2");
    await db.query("select admin_decide_signup($1, false, 'Looks like a duplicate account')", [no]);
    await asOwner();
    await confirm(no);
    if ((await state(no)).state !== "declined") throw new Error("a code undid a refusal");
  });
  // One member who approved themselves by email, and a way to make and publish listings.
  const selfApproved = async () => {
    await asOwner();
    await db.query("update feature_flags set enabled = true where key = 'signups.email_approval'");
    const { rows } = await db.query("insert into auth.users (email, email_confirmed_at, confirmation_sent_at) values ($1, null, now()) returning id", [`self${Math.random()}@example.test`]);
    await db.query("update auth.users set email_confirmed_at = now() where id = $1", [rows[0].id]);
    return rows[0].id;
  };
  const newDraft = async (uid, title) => {
    await as("authenticated", uid);
    return (await db.query(`insert into marketplace_listings (kind, category_id, title, description, condition, locality_id)
      values ('freebay', (select id from categories where module = 'freebay' and not requires_approval and not prohibited limit 1), $1, 'In good order, collect only', 'good',
              (select id from locations where slug = 'llangefni')) returning id`, [title])).rows[0].id;
  };
  const submitDraft = async (id) => (await db.query("select marketplace_submit_listing($1) s", [id])).rows[0].s;
  const issueCode = async (uid, id, code) => { await asOwner(); return (await db.query("select listing_code_issue($1, $2, $3) r", [uid, id, code])).rows[0].r; };
  const confirmCode = async (uid, id, code) => { await as("authenticated", uid); return (await db.query("select marketplace_confirm_listing($1, $2) r", [id, code])).rows[0].r; };
  await test("a self-approved member needs an emailed code for each listing, until an admin authenticates them", async () => {
    const adminId = await makeStaff("admin");
    const byStaff = await createUser();
    const m = await selfApproved();
    await as("authenticated", adminId, "aal2");
    await db.query("select admin_decide_signup($1, true)", [byStaff]);
    if ((await submitDraft(await newDraft(byStaff, "Oak table"))) !== "published") throw new Error("a member staff approved needed a code");

    const first = await newDraft(m, "Pine table");
    await expectError("select marketplace_submit_listing($1)", [first], /code we email you/);
    await expectError("select listing_code_issue($1, $2, '123456')", [m, first], /permission denied/);
    await expectError("select * from listing_codes", [], /permission denied/);
    await expectError("insert into listing_codes (listing_id, user_id, code_hash, confirmed_at) values ($1, $2, 'x', now())", [first, m], /permission denied/);
    if ((await issueCode(byStaff, first, "123456")).status !== "not_found") throw new Error("sent for someone else's listing");
    const sent = await issueCode(m, first, "123456");
    if (sent.status !== "send" || !sent.email.startsWith("self") || sent.title !== "Pine table") throw new Error(JSON.stringify(sent));
    if ((await issueCode(m, first, "222222")).status !== "too_soon") throw new Error("sent twice in a minute");
    if (await confirmCode(m, first, "999999")) throw new Error("wrong code accepted");
    await expectError("select marketplace_submit_listing($1)", [first], /code we email you/);
    if (await confirmCode(byStaff, first, "123456")) throw new Error("another member used the code");
    if (!(await confirmCode(m, first, "123456"))) throw new Error("right code refused");
    if ((await submitDraft(first)) !== "published") throw new Error("not published after the code");

    const second = await newDraft(m, "Garden chair");
    await expectError("select marketplace_submit_listing($1)", [second], /code we email you/);
    await as("authenticated", adminId, "aal2");
    const list = (await db.query("select admin_signups() s")).rows[0].s;
    if (!list.rows.find((r) => r.id === m)?.by_email || list.rows.some((r) => r.id === byStaff)) throw new Error(JSON.stringify(list));
    await expectError("select admin_decide_signup($1, false, 'Not sure about them')", [m], /already decided/);
    await db.query("select admin_decide_signup($1, true)", [m]);
    await expectError("select admin_decide_signup($1, true)", [m], /already decided/);
    if ((await db.query("select admin_signups() s")).rows[0].s.rows.some((r) => r.id === m)) throw new Error("still listed");
    await as("authenticated", m);
    if ((await submitDraft(second)) !== "published") throw new Error("still asked for a code");
    await asOwner();
    if ((await db.query("select actor_id from audit_logs where action = 'member_authenticated' and entity_id = $1", [m])).rows[0]?.actor_id !== adminId) throw new Error("not audited");
    if (!(await db.query("select 1 from support_threads where member_id = $1 and subject = 'Your account has been authenticated'", [m])).rowCount) throw new Error("not told");
  });
  await test("listing codes run out, allow five tries, and are limited each day", async () => {
    const m = await selfApproved();
    const older = () => db.query("update listing_codes set created_at = created_at - interval '2 minutes'");
    const id = await newDraft(m, "Pine table");
    await issueCode(m, id, "111111");
    await db.query("update listing_codes set expires_at = now() where listing_id = $1", [id]);
    if (await confirmCode(m, id, "111111")) throw new Error("old code accepted");
    await asOwner(); await older();
    await issueCode(m, id, "222222");
    if (await confirmCode(m, id, "111111")) throw new Error("replaced code accepted");
    for (let i = 0; i < 4; i++) await confirmCode(m, id, "000000");
    if (await confirmCode(m, id, "222222")) throw new Error("accepted after five wrong tries");
    await asOwner(); await older();
    await db.query("update site_settings set value = '2' where key = 'signups.listing_codes_per_day'");
    if ((await issueCode(m, id, "333333")).status !== "too_many") throw new Error("no daily limit");
    await db.query("update site_settings set value = '10' where key = 'signups.listing_codes_per_day'");
    await db.query("update site_settings set value = '2' where key = 'signups.listing_codes_all_per_day'");
    if ((await issueCode(m, id, "333333")).status !== "too_many") throw new Error("no limit for everyone");
    await db.query("update site_settings set value = '60' where key = 'signups.listing_codes_all_per_day'");
    const failed = await issueCode(m, id, "333333");
    await db.query("select listing_code_failed($1)", [failed.id]);
    if ((await issueCode(m, id, "444444")).status !== "send") throw new Error("a failed email blocked the next");
  });
  await test("a reported member's new listings wait for staff, until the report is dismissed", async () => {
    const adminId = await makeStaff("admin");
    const m = await createUser(), other = await createUser();
    await db.query("update signup_approvals set state = 'approved' where user_id = any($1)", [[m, other]]);
    const live = await newDraft(m, "Oak table");
    if ((await submitDraft(live)) !== "published") throw new Error("held with no report");
    await as("authenticated", other);
    await db.query("insert into reports (target_listing_id, reason) values ($1, 'scam')", [live]);
    const held = await newDraft(m, "Garden chair");
    if ((await submitDraft(held)) !== "awaiting_approval") throw new Error("a reported member posted freely");
    if ((await submitDraft(await newDraft(other, "Bookcase"))) !== "published") throw new Error("the person reporting was held");
    await asOwner();
    const q = (await db.query("select id, reasons from moderation_queue where listing_id = $1", [held])).rows[0];
    if (q.reasons.join() !== "flag:reported") throw new Error(JSON.stringify(q));
    if (!(await db.query("select 1 from moderation_alerts where queue_id = $1", [q.id])).rowCount) throw new Error("no email alert");
    const report = (await db.query("select id from reports where target_listing_id = $1", [live])).rows[0].id;
    await as("authenticated", adminId, "aal2");
    await db.query("select moderation_resolve_report($1, 'dismissed', 'Nothing wrong with it')", [report]);
    if ((await submitDraft(await newDraft(m, "Coat stand"))) !== "published") throw new Error("still held after the report was dismissed");
  });
  // The other tests are about members who are already in.
  await db.query("update feature_flags set enabled = false where key = 'signups.approval'");
  // The donation tests are about the section once it is on.
  await db.query("update feature_flags set enabled = true where key = 'module.charity'");
  // The other Puffin Card tests are about the card once it has opened.
  await db.query("update feature_flags set enabled = false where key = 'module.puffin_coming_soon'");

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

  await test("new records are genuine; only the sample-data function marks records demo", async () => {
    await asOwner();
    const add = () => db.query("insert into organisations (name) values ('Real Bakery') returning origin");
    if ((await add()).rows[0].origin !== "genuine") throw new Error("new record marked demo");
    await db.query("select app.seed_demo_data()");
    if ((await add()).rows[0].origin !== "genuine") throw new Error("records after seeding marked demo");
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
  await test("site search finds every section's public records, in both languages, and nothing hidden", async () => {
    const seller = await createUser();
    await asOwner();
    await db.query("delete from signup_approvals where user_id = $1", [seller]);
    await db.query(`insert into places (kind, type, name, point, community_id, address, osm_ref, hidden, hidden_reason)
      select 'eat_drink', 'cafe', n.name, 'SRID=4326;POINT(-4.09 53.26)', c.id, 'Castle Street, Beaumaris', n.name, n.hidden, case when n.hidden then 'Closed for good' end
        from (values ('Zebra Tearoom', false), ('Zebra Hidden', true)) n (name, hidden), communities c where c.slug = 'beaumaris'`);
    await db.query("update places set community_id = (select id from communities where slug = 'beaumaris') where name like 'Zebra%'");
    await db.query(`insert into organisations (name, slug, directory_status, summary) values
      ('Zebra Plumbing', 'zebra-plumbing', 'published', 'Boilers'), ('Zebra Draft', 'zebra-draft', 'draft', null)`);
    await db.query(`insert into events (title_en, title_cy, category, starts_at, recurrence, moderation, submitted_by) values
      ('Zebra Fair', 'Ffair Sebra', 'market', now() + interval '1 day', 'weekly', 'published', $1),
      ('Zebra Waiting', null, 'market', now() + interval '1 day', 'none', 'awaiting_approval', $1),
      ('Zebra Past', null, 'market', now() - interval '9 days', 'none', 'published', $1)`, [seller]);
    await db.query(`insert into marketplace_listings (seller_id, kind, category_id, title, description, condition, price_pence, price_type, locality_id, status, published_at, expires_at)
      select $1, k.module::listing_kind, k.id, 'Zebra ' || v.title, 'A striped thing to collect', 'good', case when k.module = 'for_sale' then 500 end,
             case when k.module = 'for_sale' then 'fixed'::price_type end, (select id from locations where slug = 'llangefni'), v.status::listing_status, now(), now() + v.lasts::interval
        from (select distinct on (module) id, module from categories where module in ('freebay', 'for_sale') and not prohibited and active order by module, sort_order) k,
             (values ('rug', 'published', '9 days'), ('expired', 'published', '-1 day'), ('removed', 'removed', '9 days')) v (title, status, lasts)`, [seller]);
    await db.query(`insert into jobs (source, title, employer, description, category, closes_on, apply_email, moderation, submitted_by) values
      ('member', 'Zebra keeper', 'Zoo', 'Looking after the zebras every day', 'other', current_date + 9, 'a@example.test', 'published', $1),
      ('member', 'Zebra secret', 'Zoo', 'Looking after the zebras every day', 'other', current_date + 9, 'a@example.test', 'awaiting_approval', $1)`, [seller]);

    const search = async (...args) => (await db.query(`select site_search(${args.map((_, i) => `$${i + 1}`).join()}) r`, args)).rows[0].r;
    const names = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.rows.map((x) => x.name ?? x.title ?? x.title_en).join()]));
    const expected = { eat_drink: "Zebra Tearoom", events: "Zebra Fair", businesses: "Zebra Plumbing", freebay: "Zebra rug", for_sale: "Zebra rug", jobs: "Zebra keeper" };
    const same = (got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(JSON.stringify(got)); };
    // The seller and administrators can read more elsewhere, but search shows them what everyone sees.
    const boss = await makeStaff("admin");
    for (const [role, uid] of [["anon", null], ["authenticated", seller], ["authenticated", boss]]) {
      await as(role, uid, "aal2");
      const r = await search("zébra");
      same(Object.fromEntries(Object.keys(expected).map((k) => [k, names(r)[k]])), expected);
      if (Object.keys(r).length !== 6 || r.eat_drink.total !== 1 || r.jobs.total !== null || r.events.total !== 1) throw new Error(JSON.stringify(r));
    }
    await as("anon");
    // Every word counts, wherever it is: kind of place, town by its Welsh name, plurals, joining words.
    for (const q of ["zebra cafes in Beaumaris", "caffi Zebra Biwmares"]) same(names(await search(q)), { eat_drink: "Zebra Tearoom" });
    same(names(await search("ffair sebra")), { events: "Zebra Fair" });
    if ((await search("Caergybi")).towns.rows[0].slug !== "holyhead") throw new Error("Welsh town name");
    if ((await search("llanfair pg")).towns.rows[0].slug !== "llanfair-pwllgwyngyll") throw new Error("alias");
    // One section at a time, a page at a time.
    const more = await search("zebra", "businesses", 1, 1);
    if (Object.keys(more).length) throw new Error(JSON.stringify(more));
    if (!(await search("Beaumarris")).suggestions.includes("Beaumaris")) throw new Error("no suggestion for a misspelling");
    if (JSON.stringify(await search("%%")) !== "{}" || JSON.stringify(await search("z")) !== "{}") throw new Error("too short");
    await expectError("select site_search('zebra', 'members')", [], /Unknown section/);
    await expectError("select title from jobs", [], /permission denied/);
    // A banned member's things go.
    await asOwner();
    await db.query("update user_moderation_settings set status = 'banned', reason = 'Scams' where user_id = $1", [seller]);
    await as("anon");
    same(names(await search("zebra")), { eat_drink: "Zebra Tearoom", businesses: "Zebra Plumbing" });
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

  await test("demo/live switch: administrators only, typed confirmation and reason, audited, and reversible", async () => {
    const adminId = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    await as("anon");
    await expectError("select admin_set_site_live(true, 'live', 'Launch day')", [], /permission denied/);
    await as("authenticated", mod, "aal2");
    await expectError("select admin_set_site_live(true, 'live', 'Launch day')", [], /Administrator/);
    await as("authenticated", adminId, "aal1");
    await expectError("select admin_set_site_live(true, 'live', 'Launch day')", [], /two-factor/);
    await as("authenticated", adminId, "aal2");
    await expectError("select admin_set_site_live(true, 'yes', 'Launch day')", [], /Type live/);
    await expectError("select admin_set_site_live(true, null, 'Launch day')", [], /Type live/);
    await expectError("select admin_set_site_live(true, 'live', '')", [], /reason is required/);
    await expectError("select admin_set_site_live(false, 'demo', 'Already there')", [], /already demo/);
    const state = async () => {
      const r = (await db.query("select environment || '/' || stage s from launch_state")).rows[0].s;
      return r;
    };
    await db.query("select admin_set_site_live(true, 'live', 'Launch day')");
    if (await state() !== "live/public_live") throw new Error(await state());
    await db.query("select admin_set_site_live(false, 'demo', 'Paused')");
    if (await state() !== "demo/demo") throw new Error(await state());
    await asOwner();
    const n = (await db.query("select count(*)::int n from audit_logs where action = 'site_live_change' and actor_id = $1", [adminId])).rows[0].n;
    if (n !== 2) throw new Error(`audited ${n} times`);
  });

  await test("test payments never count as charity revenue on a live site", async () => {
    await asOwner();
    await db.query("update feature_flags set enabled = true where key = 'charity.tally_public'");
    await db.query("update launch_state set environment = 'live', stage = 'public_live'");
    await db.query("insert into payments (stripe_invoice_id, amount_pence, status, paid_at) values ('in_test', 5000, 'paid', now())");
    await as("anon");
    const before = (await db.query("select charity_tally() t")).rows[0].t.revenue_pence;
    await asOwner();
    await db.query("insert into payments (stripe_invoice_id, amount_pence, status, paid_at, livemode) values ('in_real', 700, 'paid', now(), true)");
    await as("anon");
    const after = (await db.query("select charity_tally() t")).rows[0].t.revenue_pence;
    if (before !== 0 || after !== 700) throw new Error(`${before} then ${after}`);
  });

  await test("puffin card switched off: no orders, payments, offers or partner discount, but issued cards still work", async () => {
    const m = await createUser();
    const owner = await createUser();
    const adminId = await makeStaff("admin");
    await openCardOrders();
    const org = (await db.query("insert into organisations (name, created_by, directory_status) values ('Switch Café', $1, 'published') returning id", [owner])).rows[0].id;
    await db.query("insert into organisation_members values ($1, $2, 'owner') on conflict do nothing", [org, owner]);
    await db.query("update site_settings set value = '20' where key = 'pass.partner_discount_percent'");
    await as("authenticated", owner);
    await db.query("insert into pass_offers (organisation_id, category_code, title) values ($1, 'drinks', 'Free coffee')", [org]);
    const scanner = (await db.query("select business_pass_scanner($1) s", [org])).rows[0].s;
    await as("authenticated", m);
    const create = "select pass_create_order('everything', 'clifftop', 'Ann Jones', '1 High St', null, 'Llangefni', 'LL77 7AA') id";
    const paid = (await db.query(create)).rows[0].id;
    const unpaid = (await db.query(create)).rows[0].id;
    await payForCard(paid);
    const token = (await db.query("select verify_token t from passes where order_id = $1", [paid])).rows[0].t;

    const flip = (on) => db.query("update feature_flags set enabled = $1 where key = 'module.puffin_card'", [on]);
    await as("authenticated", m);
    if ((await flip(false)).rowCount) throw new Error("a member turned the section off");
    await as("authenticated", adminId, "aal2");
    if ((await flip(false)).rowCount !== 1) throw new Error("admin couldn't turn the section off");

    await as("authenticated", m);
    await expectError(create, [], /not open yet/);
    await asOwner();
    if ((await db.query("select pass_checkout_context($1, $2) c", [unpaid, m])).rows[0].c.billing_enabled) throw new Error("unpaid order could still be paid");
    await as("anon");
    if ((await db.query("select pass_offers_list() l")).rows[0].l.length) throw new Error("offers still listed");
    if ((await db.query("select pass_catalogue() c")).rows[0].c.ordering !== "closed") throw new Error("ordering open");
    if (!(await db.query("select pass_verify($1) v", [token])).rows[0].v.valid) throw new Error("issued card stopped working");
    if (!(await db.query("select pass_scan($1, $2) v", [scanner, token])).rows[0].v.valid) throw new Error("scanner stopped working");
    await as("authenticated", owner);
    const d = (await db.query("select pass_partner_discount($1) d", [org])).rows[0].d;
    if (d.eligible || d.percent !== 0) throw new Error(JSON.stringify(d));

    await as("authenticated", adminId, "aal2");
    await flip(true);
    await as("anon");
    if (!(await db.query("select pass_offers_list() l")).rows[0].l.some((o) => o.business === "Switch Café")) throw new Error("offers didn't come back");
  });

  await test("search engine switch starts on, anyone can read it, and only admins can change it", async () => {
    const m = await createUser();
    const adminId = await makeStaff("admin");
    const flip = (on) => db.query("update feature_flags set enabled = $1 where key = 'site.search_engines'", [on]);
    await as("anon");
    if (!(await db.query("select enabled from feature_flags where key = 'site.search_engines'")).rows[0]?.enabled) throw new Error("the deploy can't read the switch, or it is off");
    await as("authenticated", m);
    if ((await flip(false)).rowCount) throw new Error("a member changed the switch");
    await as("authenticated", adminId, "aal2");
    if ((await flip(false)).rowCount !== 1) throw new Error("admin couldn't change the switch");
  });

  await test("puffin card coming soon: closed to orders, applications and offers, and only admins can switch it", async () => {
    const m = await createUser();
    const adminId = await makeStaff("admin");
    await openCardOrders();
    await db.query("update feature_flags set enabled = true where key = 'pass.resident_card'");
    await as("authenticated", m);
    const paid = (await db.query("select pass_create_order('everything', 'clifftop', 'Ann Jones', '1 High St', null, 'Llangefni', 'LL77 7AA') id")).rows[0].id;
    await payForCard(paid);
    const token = (await db.query("select verify_token t from passes where order_id = $1", [paid])).rows[0].t;
    const flip = (on) => db.query("update feature_flags set enabled = $1 where key = 'module.puffin_coming_soon'", [on]);
    await as("authenticated", m);
    if ((await flip(true)).rowCount) throw new Error("a member changed the switch");
    await as("authenticated", adminId, "aal2");
    if ((await flip(true)).rowCount !== 1) throw new Error("admin couldn't change the switch");

    await as("anon");
    if (!(await db.query("select enabled from feature_flags where key = 'module.puffin_coming_soon'")).rows[0]?.enabled) throw new Error("visitors can't read the switch");
    const closed = (await db.query("select pass_catalogue() c")).rows[0].c;
    if (closed.ordering !== "closed" || closed.resident.state !== "closed") throw new Error(JSON.stringify(closed));
    if (!(await db.query("select pass_verify($1) v", [token])).rows[0].v.valid) throw new Error("issued card stopped working");
    await as("authenticated", m);
    await expectError("select pass_create_order('everything', 'clifftop', 'Ann Jones', '1 High St', null, 'Llangefni', 'LL77 7AA')", [], /not open yet/);

    await as("authenticated", adminId, "aal2");
    await flip(false);
    await as("anon");
    const open = (await db.query("select pass_catalogue() c")).rows[0].c;
    if (open.ordering !== "checkout" || open.resident.state !== "open") throw new Error(JSON.stringify(open));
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

  await test("dashboard counts work waiting for administrators and hides it from moderators", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const keys = ["radio_waiting", "residents_waiting", "card_orders_waiting", "feeds_failing", "booking_links_waiting"];
    await as("authenticated", admin, "aal2");
    const before = (await db.query("select admin_dashboard() d")).rows[0].d;
    await asOwner();
    const feed = `insert into feed_sources (name, kind, url, content, active, last_status) values ($1, 'rss', $2, 'news', $3, 'error')`;
    await db.query(feed, ["Broken feed", "https://example.test/a", true]);
    await db.query(feed, ["Switched-off feed", "https://example.test/b", false]);
    const applicant = `insert into resident_applications (user_id, proof, design_code, name_on_card, address_line1, town, postcode, letter_sent_at)
                       values ($1, $2, (select code from pass_designs limit 1), 'Test Resident', '1 Test Street', 'Llangefni', 'LL77 7AA', $3)`;
    await db.query(applicant, [await createUser(), "in_person", null]);
    await db.query(applicant, [await createUser(), "letter", new Date()]);
    await as("authenticated", admin, "aal2");
    const after = (await db.query("select admin_dashboard() d")).rows[0].d;
    for (const k of keys) if (typeof after[k] !== "number") throw new Error(`${k}: ${after[k]}`);
    if (after.feeds_failing !== before.feeds_failing + 1) throw new Error(`feeds ${after.feeds_failing}`);
    if (after.residents_waiting !== before.residents_waiting + 1) throw new Error(`residents ${after.residents_waiting}`);
    await as("authenticated", mod, "aal2");
    const m = (await db.query("select admin_dashboard() d")).rows[0].d;
    for (const k of keys) if (m[k] !== null) throw new Error(`moderator saw ${k}`);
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

  await test("demo data cannot be seeded in a live database", async () => {
    await asOwner();
    await db.query("update launch_state set environment = 'live', stage = 'private_beta'");
    await expectError("select app.seed_demo_data()", [], /only be seeded in the demo environment/);
  });

  await test("removing demo content deletes every sample and keeps everything real", async () => {
    const admin = await makeStaff("admin");
    await register("genuine@example.test");
    await asOwner();
    await db.query("select app.seed_demo_data()");
    // Before this change real records were marked demo by default, so the removal can't rely on origin alone.
    await db.query("update profiles set origin = 'demo' where id = $1", [admin]);
    await db.query("insert into organisations (name, origin) values ('Real Bakery', 'demo')");
    await db.query("insert into business_prospects (name, category_id, source, source_ref, source_licence, origin) select 'Real Garage', id, 'openstreetmap', 'node/1', 'ODbL', 'demo' from categories where module = 'businesses' limit 1");
    // A moderator's decision about a sample stays in the log and doesn't block the removal.
    await db.query("insert into moderation_actions (actor_id, action, listing_id, reason) select $1, 'remove_listing', id, 'Trying it out' from marketplace_listings where origin = 'demo' limit 1", [admin]);
    await db.query("select app.remove_demo_data()");
    await db.query("select app.remove_demo_data()");
    const tables = (await db.query("select c.relname from pg_attribute a join pg_class c on c.oid = a.attrelid where a.attname = 'origin' and a.atttypid = 'data_origin'::regtype and c.relkind = 'r' and c.relnamespace = 'public'::regnamespace")).rows.map((r) => r.relname);
    if (tables.length < 25) throw new Error(`checked only ${tables.length} tables`);
    for (const table of tables) {
      const left = await db.query(`select 1 from ${table} t where origin = 'demo' or t::text ~* '(^|[("])demo( [a-z]+)?( \\(fictional\\))?( –|:)'`);
      if (left.rowCount) throw new Error(`demo record left in ${table}`);
    }
    const kept = (await db.query(`select (select count(*) from profiles where id = $1)::int staff,
      (select count(*) from organisations where name = 'Real Bakery')::int org,
      (select count(*) from business_prospects where name = 'Real Garage')::int prospect,
      (select count(*) from interest_registrations where email = 'genuine@example.test')::int interest,
      (select count(*) from moderation_actions where listing_id is null and reason = 'Trying it out')::int log,
      (select count(*) from demo_data_registry)::int registry`, [admin])).rows[0];
    if (JSON.stringify(kept) !== JSON.stringify({ staff: 1, org: 1, prospect: 1, interest: 1, log: 1, registry: 0 })) throw new Error(JSON.stringify(kept));
    await expectError("update moderation_actions set reason = 'changed'", [], /append-only/);
    await expectError("delete from moderation_actions", [], /append-only/);
  });

  await test("nobody can bring the demo content back from the site", async () => {
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    await expectError("select admin_reset_demo_data('reset demo', 'trying')", [], /does not exist/);
    await expectError("select app.seed_demo_data()", [], /permission denied/);
    await expectError("select app.remove_demo_data()", [], /permission denied/);
  });

  await test("moderators cannot read the interest summary", async () => {
    const mod = await makeStaff("moderator");
    await as("authenticated", mod, "aal2");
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

  await test("a For Sale seller can say they are a business, buyers see it, and nobody else can change it", async () => {
    const seller = await createUser();
    const other = await createUser();
    const sale = await published(seller, { kind: "for_sale" });
    await db.query("update marketplace_listings set business_seller = true where id = $1", [sale]);
    await as("authenticated", other);
    await db.query("update marketplace_listings set business_seller = false where id = $1", [sale]);
    await as("anon");
    const { rows } = await db.query("select business_seller, status from marketplace_listings where id = $1", [sale]);
    if (rows[0]?.business_seller !== true || rows[0].status !== "published") throw new Error("buyers should see a live business listing");
    const free = await draft(seller);
    await expectError("update marketplace_listings set business_seller = true where id = $1", [free], /business_sells/);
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

  await test("demo listings are refused by a live database and removed with the other samples", async () => {
    const seller = await createUser();
    await asOwner();
    await db.query("select app.seed_demo_data()");
    const seeded = await db.query("select title, origin from marketplace_listings where origin = 'demo'");
    if (seeded.rowCount < 5 || seeded.rows.some((r) => !r.title.startsWith("Demo:"))) throw new Error(JSON.stringify(seeded.rows));
    const real = await published(seller);
    await asOwner();
    await db.query("select app.remove_demo_data()");
    const left = await db.query("select id from marketplace_listings");
    if (left.rowCount !== 1 || left.rows[0].id !== real) throw new Error("removal should keep only the real listing");
    await db.query("delete from marketplace_listings");
    await db.query("update launch_state set environment = 'live', stage = 'private_beta'");
    const cat = await category("freebay");
    const loc = await locality();
    await asOwner();
    await expectError(
      "insert into marketplace_listings (seller_id, kind, category_id, title, description, condition, locality_id, origin) values ($1, 'freebay', $2, 'Demo: chair', 'Fictional chair listing.', 'good', $3, 'demo')",
      [seller, cat, loc], /cannot be stored in the live environment/);
  });

  // ---------------------------------------------------------------------------
  // Phase 5: businesses, plans, billing and advertising
  // ---------------------------------------------------------------------------
  async function bizCategory(slug = "plumbers") {
    await asOwner();
    return (await db.query("select id from categories where module = 'businesses' and slug = $1", [slug])).rows[0].id;
  }
  async function createBusiness(owner, opts = {}) {
    const cat = await bizCategory();
    const loc = await locality();
    await as("authenticated", owner);
    const { rows } = await db.query(
      "insert into organisations (name, created_by, category_id, locality_id, summary) values ($1, $2, $3, $4, 'Local plumbing and heating.') returning id",
      [opts.name ?? `Test Business ${Math.random().toString(36).slice(2, 7)}`, owner, cat, loc]);
    return rows[0].id;
  }
  async function publishedBusiness(owner) {
    const org = await createBusiness(owner);
    await asOwner();
    await db.query("update organisations set directory_status = 'published', published_at = now() where id = $1", [org]);
    return org;
  }
  async function grantPlan(org, plan, until = "2099-01-01") {
    await asOwner();
    await db.query(
      "insert into subscriptions (organisation_id, plan_code, status, source, current_period_end) values ($1, $2, 'complimentary', 'manual', $3)",
      [org, plan, until]);
  }

  await test("a member's new business is theirs, private until approved, then public", async () => {
    const owner = await createUser();
    const mod = await makeStaff("moderator");
    const org = await createBusiness(owner);
    await asOwner();
    const m = await db.query("select member_role from organisation_members where organisation_id = $1 and user_id = $2", [org, owner]);
    if (m.rows[0]?.member_role !== "owner") throw new Error("creator is not owner");
    if (!(await db.query("select 1 from user_roles where user_id = $1 and role = 'business'", [owner])).rowCount) throw new Error("no business role");
    await as("anon");
    if ((await db.query("select 1 from organisations where id = $1", [org])).rowCount) throw new Error("draft business is public");
    await as("authenticated", owner);
    await expectError("update organisations set directory_status = 'published' where id = $1", [org], /business actions/);
    await expectError("update organisations set last_verified_at = now() where id = $1", [org], /cannot be changed/);
    const r = (await db.query("select business_submit($1) s", [org])).rows[0].s;
    if (r !== "pending") throw new Error(`expected pending (business approval is on), got ${r}`);
    await as("authenticated", mod, "aal2");
    const q = (await db.query("select id from moderation_queue where organisation_id = $1 and status = 'pending'", [org])).rows[0].id;
    await db.query("select moderation_decide($1, 'approved')", [q]);
    await as("anon");
    const page = (await db.query("select business_page(o.slug) p from organisations o where o.id = $1", [org])).rows[0];
    if (page?.p?.status !== "published") throw new Error(JSON.stringify(page));
  });

  await test("plan features are enforced: Basic can't add a logo or services, Premium can within limits", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await as("authenticated", owner);
    await expectError("update organisations set logo_path = $1 || '/logo.png' where id = $1", [org], /Enhanced plan/);
    await expectError("update organisations set description = 'A long description of our services.' where id = $1", [org], /Enhanced plan/);
    await expectError("insert into business_services (organisation_id, name) values ($1, 'Boiler service')", [org], /Premium plan/);
    await grantPlan(org, "enhanced");
    await as("authenticated", owner);
    await db.query("update organisations set logo_path = $1 || '/logo.png', social_links = '{\"facebook\": \"https://facebook.com/x\"}' where id = $1", [org]);
    await expectError("update organisations set social_links = '{\"facebook\": \"javascript:alert(1)\"}' where id = $1", [org], /social_links_https/);
    await expectError("insert into business_offers (organisation_id, title) values ($1, 'Winter deal')", [org], /Premium plan/);
    await grantPlan(org, "premium");
    await as("authenticated", owner);
    await db.query("insert into business_services (organisation_id, name, price_text) values ($1, 'Boiler service', '£80')", [org]);
    for (let i = 0; i < 5; i++) await db.query("insert into business_offers (organisation_id, title) values ($1, $2)", [org, `Offer number ${i}`]);
    await expectError("insert into business_offers (organisation_id, title) values ($1, 'One too many')", [org], /limit/);
  });

  await test("public pages hide paid sections once a plan lapses", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await grantPlan(org, "premium");
    await as("authenticated", owner);
    await db.query("update organisations set logo_path = $1 || '/logo.png' where id = $1", [org]);
    await db.query("insert into business_services (organisation_id, name) values ($1, 'Repairs')", [org]);
    await asOwner();
    await db.query("update subscriptions set current_period_end = now() - interval '1 day' where organisation_id = $1", [org]);
    await as("anon");
    const page = (await db.query("select business_page(slug) p from organisations where id = $1", [org])).rows[0].p;
    if (page.logo_path !== null || page.takes_enquiries) throw new Error(JSON.stringify(page));
    if ((await db.query("select 1 from business_services where organisation_id = $1", [org])).rowCount) throw new Error("services still public");
  });

  await test("ownership claims can't be spoofed and only administrators approve them", async () => {
    const claimant = await createUser();
    const mod = await makeStaff("moderator");
    const admin = await makeStaff("admin");
    await asOwner();
    const org = (await db.query(
      "insert into organisations (name, directory_status, imported_source) values ('Imported Garage', 'published', 'test import') returning id")).rows[0].id;
    await as("authenticated", claimant);
    await expectError("insert into organisation_members (organisation_id, user_id, member_role) values ($1, $2, 'owner')", [org, claimant], /row-level security/);
    await expectError("insert into business_claims (organisation_id, claimant_id, evidence, status) values ($1, $2, 'I own it honestly', 'approved')", [org, claimant], /permission denied/);
    const claim = (await db.query("select business_claim($1, 'I run this garage; utility bill available.') c", [org])).rows[0].c;
    await expectError("select business_claim($1, 'Second claim for the same garage.')", [org], /already have a claim/);
    await as("authenticated", mod, "aal2");
    await expectError("select admin_decide_claim($1, true, 'looks fine')", [claim], /Administrator access/);
    await as("authenticated", admin, "aal1");
    await expectError("select admin_decide_claim($1, true, 'looks fine')", [claim], /two-factor/);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_decide_claim($1, true, 'Checked utility bill')", [claim]);
    await asOwner();
    const role = await db.query("select member_role from organisation_members where organisation_id = $1 and user_id = $2", [org, claimant]);
    if (role.rows[0]?.member_role !== "owner") throw new Error("claim approval did not grant ownership");
    const audit = await db.query("select 1 from audit_logs where action = 'claim_approved' and entity_id = $1", [claim]);
    if (!audit.rowCount) throw new Error("not audited");
  });

  await test("only the verified webhook path changes paid plans, idempotently and in order", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await asOwner();
    await db.query("update plan_prices set stripe_price_id = 'price_test_premium' where plan_code = 'premium' and billing_interval = 'month'");
    await as("authenticated", owner);
    await expectError("insert into subscriptions (organisation_id, plan_code, status, source) values ($1, 'premium', 'complimentary', 'manual')", [org], /permission denied/);
    await expectError("select billing_apply_subscription(now(), 'sub_1', 'cus_1', $1, 'price_test_premium', 'active', now() + interval '30 days', false)", [org], /permission denied/);
    await as("service_role");
    const first = (await db.query("select billing_record_event('evt_1', 'customer.subscription.created', now(), '{}') r")).rows[0].r;
    const retry = (await db.query("select billing_record_event('evt_1', 'customer.subscription.created', now(), '{}') r")).rows[0].r;
    await db.query("select billing_mark_event('evt_1')");
    const again = (await db.query("select billing_record_event('evt_1', 'customer.subscription.created', now(), '{}') r")).rows[0].r;
    if (!first || !retry || again) throw new Error(`event recording not idempotent: ${first} ${retry} ${again}`);
    await db.query("select billing_apply_subscription(now(), 'sub_1', 'cus_1', $1, 'price_test_premium', 'active', now() + interval '30 days', false)", [org]);
    let has = (await db.query("select app.org_has($1, 'enquiries') h", [org])).rows[0].h;
    if (!has) throw new Error("active subscription did not grant Premium");
    const stale = (await db.query("select billing_apply_subscription(now() - interval '1 hour', 'sub_1', 'cus_1', $1, 'price_test_premium', 'canceled', now(), false) r", [org])).rows[0].r;
    if (stale !== "stale") throw new Error(`older event applied: ${stale}`);
    has = (await db.query("select app.org_has($1, 'enquiries') h", [org])).rows[0].h;
    if (!has) throw new Error("stale event removed entitlement");
    await db.query("select billing_apply_subscription(now() + interval '1 minute', 'sub_1', 'cus_1', $1, 'price_test_premium', 'canceled', now(), false)", [org]);
    has = (await db.query("select app.org_has($1, 'enquiries') h", [org])).rows[0].h;
    if (has) throw new Error("cancellation kept entitlement");
    await expectError("select billing_apply_subscription(now(), 'sub_2', 'cus_1', $1, 'price_unknown', 'active', now(), false)", [org], /Unknown Stripe price/);
  });

  await test("a changed plan price keeps working for businesses already paying the old one", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await asOwner();
    const price = (await db.query("select id from plan_prices where plan_code = 'premium' and billing_interval = 'month'")).rows[0].id;
    await as("authenticated", owner);
    await expectError("select billing_set_plan_price($1, 'price_x')", [price], /permission denied/);
    await expectError("insert into stripe_plan_prices (stripe_price_id, plan_code) values ('price_x', 'premium')", [], /permission denied|row-level security/);
    await as("service_role");
    await db.query("select billing_set_plan_price($1, 'price_first')", [price]);
    await db.query("select billing_set_plan_price($1, 'price_second')", [price]);
    await db.query("select billing_apply_subscription(now(), 'sub_old', 'cus_1', $1, 'price_first', 'active', now() + interval '30 days', false)", [org]);
    await asOwner();
    if ((await db.query("select stripe_price_id s from plan_prices where id = $1", [price])).rows[0].s !== "price_second") throw new Error("price not updated");
    if (!(await db.query("select app.org_has($1, 'enquiries') h", [org])).rows[0].h) throw new Error("old price no longer grants the plan");
  });

  await test("the site's current name is the one in the settings and in database messages", async () => {
    const { value } = (await db.query("select value from site_settings where key = 'brand.name'")).rows[0];
    if (value.en !== "Hello Anglesey" || value.cy !== "Helo Môn") throw new Error(`brand.name is ${JSON.stringify(value)}`);
    const old = await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('app', 'public') and (p.prosrc like '%Môn Connect%' or p.prosrc like '%Cyswllt Môn%')`);
    if (old.rowCount) throw new Error(`an earlier name is still used by ${old.rows.map((r) => r.proname).join(", ")}`);
  });

  await test("the operator details are public, checked and changed only by an administrator", async () => {
    await as("anon");
    if ((await db.query("select value from site_settings where key = 'legal.operator'")).rowCount !== 1) throw new Error("operator details not public");
    const admin = await makeStaff("admin");
    const member = await createUser();
    await as("authenticated", member);
    const denied = await db.query("update site_settings set value = '{}' where key = 'legal.operator'");
    if (denied.rowCount) throw new Error("a member changed the operator details");
    await as("authenticated", admin, "aal2");
    await expectError("update site_settings set value = '\"text\"' where key = 'legal.operator'", [], /operator/i);
    await expectError("update site_settings set value = '{\"email\": 5}' where key = 'legal.operator'", [], /operator/i);
    await db.query("update site_settings set value = '{\"name\": \"Example Ltd\", \"email\": \"a@example.org\"}' where key = 'legal.operator'");
  });

  await test("the social links are public, checked and changed only by an administrator", async () => {
    const set = (value) => db.query("update site_settings set value = $1 where key = 'social.links'", [JSON.stringify(value)]);
    await as("anon");
    if ((await db.query("select value from site_settings where key = 'social.links'")).rowCount !== 1) throw new Error("social links not public");
    const admin = await makeStaff("admin");
    await as("authenticated", await createUser());
    if ((await set({})).rowCount) throw new Error("a member changed the social links");
    await as("authenticated", admin, "aal2");
    for (const bad of ["text", { myspace: "" }, { facebook: 5 }, { facebook: "http://facebook.com/a" }, { facebook: "https://facebook.com.example/a" },
      { facebook: "https://notfacebook.com/a" }, { tiktok: "https://www.instagram.com/a" }, { x: "javascript:alert(1)" }]) {
      await expectError("update site_settings set value = $1 where key = 'social.links'", [JSON.stringify(bad)], /social link/i);
    }
    const good = { facebook: "https://www.facebook.com/example", instagram: "https://www.instagram.com/example/", x: "https://x.com/example", linkedin: "", tiktok: "https://www.tiktok.com/@example", youtube: "https://www.youtube.com/@example" };
    if ((await set(good)).rowCount !== 1) throw new Error("an administrator could not change the social links");
  });

  await test("the main menu is public, checked and changed only by an administrator", async () => {
    const set = (value) => db.query("update site_settings set value = $1 where key = 'menu.main'", [JSON.stringify(value)]);
    await as("anon");
    if ((await db.query("select value from site_settings where key = 'menu.main'")).rowCount !== 1) throw new Error("the menu is not public");
    const admin = await makeStaff("admin");
    const moderator = await makeStaff("moderator");
    for (const [uid, aal] of [[await createUser(), "aal2"], [moderator, "aal2"], [admin, "aal1"]]) {
      await as("authenticated", uid, aal);
      if ((await set({})).rowCount) throw new Error("someone other than a signed-in administrator changed the menu");
    }
    await as("authenticated", admin, "aal2");
    const page = { page: "travel" };
    for (const bad of ["text", [], { entries: [] }, { entries: {} }, { entries: [5] }, { entries: [{}] }, { entries: [page], more: 1 }, { entries: [page, page] },
      { entries: [{ page: "https://example.org" }] }, { entries: [{ page: 5 }] }, { entries: [{ ...page, en: "x".repeat(41) }] }, { entries: [{ ...page, en: " " }] }, { entries: [{ ...page, hidden: "yes" }] },
      { entries: [{ ...page, url: "x" }] }, { entries: [{ group: "explore" }] }, { entries: [{ group: "explore", items: [5] }] }, { entries: [{ group: "explore", items: [{ group: "more", items: [] }] }] },
      { entries: [page, { group: "explore", items: [page] }] }, { entries: [{ ...page, items: [] }] }, { entries: [{ ...page, photo: "none" }] }, { entries: [{ group: "explore", photo: "https://example.org/a.jpg", items: [] }] }]) {
      await expectError("update site_settings set value = $1 where key = 'menu.main'", [JSON.stringify(bad)], /menu/i);
    }
    for (const good of [{}, { entries: [{ ...page, en: "Getting about", cy: "Mynd o gwmpas" }, { group: "group-1", en: "More", cy: "Mwy", own: true, hidden: true, items: [{ page: "account/listings/edit", hidden: true }] }, { group: "empty", photo: "none", items: [] }] }]) {
      if ((await set(good)).rowCount !== 1) throw new Error("an administrator could not change the menu");
    }
  });

  await test("a failed payment keeps the plan for a 7-day grace period only", async () => {
    const org = await publishedBusiness(await createUser());
    await asOwner();
    await db.query("insert into subscriptions (organisation_id, plan_code, status, source, stripe_subscription_id, current_period_end) values ($1, 'premium', 'past_due', 'stripe', 'sub_grace', now() - interval '3 days')", [org]);
    if (!(await db.query("select app.org_has($1, 'offers') h", [org])).rows[0].h) throw new Error("grace period not honoured");
    await db.query("update subscriptions set current_period_end = now() - interval '10 days' where stripe_subscription_id = 'sub_grace'");
    if ((await db.query("select app.org_has($1, 'offers') h", [org])).rows[0].h) throw new Error("grace period too long");
  });

  await test("complimentary access is an audited administrator decision", async () => {
    const org = await publishedBusiness(await createUser());
    const mod = await makeStaff("moderator");
    const admin = await makeStaff("admin");
    await as("authenticated", mod, "aal2");
    await expectError("select admin_grant_complimentary($1, 'premium', null, 'founding business')", [org], /Administrator access/);
    await as("authenticated", admin, "aal2");
    await expectError("select admin_grant_complimentary($1, 'premium', null, '')", [org], /reason is required/);
    const sid = (await db.query("select admin_grant_complimentary($1, 'premium', now() + interval '90 days', 'Founding business offer') s", [org])).rows[0].s;
    await asOwner();
    if (!(await db.query("select app.org_has($1, 'gallery') h", [org])).rows[0].h) throw new Error("not granted");
    if (!(await db.query("select 1 from audit_logs where action = 'complimentary_granted' and entity_id = $1", [sid])).rowCount) throw new Error("not audited");
  });

  async function campaign(owner, org, placement = "sidebar", days = 30, [width, height] = [300, 250]) {
    await as("authenticated", owner);
    const c = (await db.query(
      "insert into advertising_campaigns (organisation_id, name, placement_code, starts_at, ends_at, status, weight) values ($1, 'Winter campaign', $2, now() - interval '1 hour', now() + make_interval(days => $3), 'approved', 10) returning id, status, weight",
      [org, placement, days])).rows[0];
    if (c.status !== "draft" || c.weight !== 1) throw new Error(`members set campaign fields: ${JSON.stringify(c)}`);
    await db.query("insert into advertisements (campaign_id, image_path, width, height, alt_text, destination_url) values ($1, $2, $3, $4, 'Our winter offer', 'https://example.com/offer')",
      [c.id, `${org}/ad.png`, width, height]);
    return c.id;
  }

  await test("adverts need the right plan, safe links, the right size and administrator approval", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const c = await campaign(owner, org);
    await expectError("insert into advertisements (campaign_id, image_path, width, height, alt_text, destination_url) values ($1, $2, 300, 250, 'Alt text', 'http://example.com')", [c, `${org}/b.png`], /destination_url/);
    await expectError("insert into advertisements (campaign_id, image_path, width, height, alt_text, destination_url) values ($1, $2, 300, 250, 'Alt text', 'javascript:alert(1)')", [c, `${org}/b.png`], /destination_url/);
    await expectError("insert into advertisements (campaign_id, image_path, width, height, alt_text, destination_url) values ($1, $2, 500, 500, 'Alt text', 'https://example.com')", [c, `${org}/b.png`], /must be 300 × 250/);
    await expectError("select campaign_submit($1)", [c], /Island Advertiser/);
    await grantPlan(org, "island_advertiser");
    await as("authenticated", owner);
    await db.query("select campaign_submit($1)", [c]);
    await expectError("update advertising_campaigns set name = 'Changed after submit' where id = $1", [c], /draft or rejected/);
    await as("authenticated", mod, "aal2");
    await expectError("select admin_campaign_action($1, 'approve')", [c], /Administrator access/);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_campaign_action($1, 'approve')", [c]);
    await as("anon");
    const ads = await db.query("select organisation_name from ads_for_placement('sidebar')");
    if (ads.rowCount !== 1) throw new Error(`served ${ads.rowCount}`);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_campaign_action($1, 'pause', 'Creative needs updating')", [c]);
    await as("anon");
    if ((await db.query("select 1 from ads_for_placement('sidebar')")).rowCount) throw new Error("paused campaign served");
  });

  await test("a full space makes the next advert wait, and gives it the place when one comes free", async () => {
    const admin = await makeStaff("admin");
    await asOwner();
    await db.query("update placements set max_active = 1 where code = 'sidebar'");
    const ownerA = await createUser();
    const ownerB = await createUser();
    const a = await publishedBusiness(ownerA);
    const b = await publishedBusiness(ownerB);
    await grantPlan(a, "island_advertiser");
    await grantPlan(b, "island_advertiser");
    const ca = await campaign(ownerA, a, "sidebar");
    const cb = await campaign(ownerB, b, "sidebar");
    for (const [o, c] of [[ownerA, ca], [ownerB, cb]]) {
      await as("authenticated", o);
      await db.query("select campaign_submit($1)", [c]);
    }
    await as("authenticated", admin, "aal2");
    await db.query("select admin_campaign_action($1, 'approve')", [ca]);
    await db.query("select admin_campaign_action($1, 'approve')", [cb]);
    const serving = async () => (await db.query("select organisation_name n from ads_for_placement('sidebar', null, null, 4)")).rowCount;
    const waiting = async (c) => (await db.query("select waiting_since is not null w from advertising_campaigns where id = $1", [c])).rows[0].w;
    if (await serving() !== 1 || await waiting(ca) || !(await waiting(cb))) throw new Error("space overbooked");
    await db.query("select admin_campaign_action($1, 'end', 'Asked to stop')", [ca]);
    if (await serving() !== 1 || await waiting(cb)) throw new Error("the waiting advert didn't start");
  });

  await test("ad statistics count each visitor once an hour and leave out bots", async () => {
    const owner = await createUser();
    const admin = await makeStaff("admin");
    const stranger = await createUser();
    const org = await publishedBusiness(owner);
    await grantPlan(org, "island_advertiser");
    const c = await campaign(owner, org, "in_content");
    await as("authenticated", owner);
    await db.query("select campaign_submit($1)", [c]);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_campaign_action($1, 'approve')", [c]);
    await as("anon");
    const ad = (await db.query("select advertisement_id from ads_for_placement('in_content')")).rows[0].advertisement_id;
    const v1 = "visitor-token-aaaaaaaaaaaaaaaa", v2 = "visitor-token-bbbbbbbbbbbbbbbb", bot = "visitor-token-cccccccccccccccc";
    await db.query("select record_ad_event($1, 'impression', $2)", [ad, v1]);
    await db.query("select record_ad_event($1, 'impression', $2)", [ad, v1]);
    await db.query("select record_ad_event($1, 'impression', $2)", [ad, v2]);
    await db.query("select record_ad_event($1, 'click', $2)", [ad, v1]);
    await db.query("select record_ad_event($1, 'impression', $2, true)", [ad, bot]);
    if ((await db.query("select record_ad_event($1, 'impression', 'short')", [ad])).rows[0].record_ad_event) throw new Error("accepted a junk visitor token");
    await expectError("select * from ad_events", [], /permission denied/);
    await as("authenticated", stranger);
    await expectError("select * from campaign_stats($1)", [c], /not found/);
    await as("authenticated", owner);
    const s = (await db.query("select * from campaign_stats($1)", [c])).rows[0];
    if (Number(s.impressions) !== 2 || Number(s.clicks) !== 1 || Number(s.ctr) !== 50 || Number(s.bot_events) !== 1) throw new Error(JSON.stringify(s));
  });

  await test("enquiries reach only Premium businesses and stay between the two parties", async () => {
    const owner = await createUser();
    const sender = await createUser();
    const other = await createUser();
    const org = await publishedBusiness(owner);
    await as("authenticated", sender);
    await expectError("select business_send_enquiry($1, 'Do you cover Holyhead for boiler repairs?')", [org], /does not take enquiries/);
    await grantPlan(org, "premium");
    await as("authenticated", sender);
    const e = (await db.query("select business_send_enquiry($1, 'Do you cover Holyhead for boiler repairs?') e", [org])).rows[0].e;
    await as("authenticated", other);
    if ((await db.query("select 1 from business_enquiries where id = $1", [e])).rowCount) throw new Error("third party read enquiry");
    await as("authenticated", owner);
    await db.query("select business_reply_enquiry($1, 'Yes, we cover the whole island.')", [e]);
    await as("authenticated", sender);
    const r = (await db.query("select reply from business_enquiries where id = $1", [e])).rows[0];
    if (!r?.reply) throw new Error("sender can't see reply");
  });

  await test("administrators can merge duplicates, but not while the duplicate has a live plan", async () => {
    const admin = await makeStaff("admin");
    const ownerA = await createUser();
    const ownerB = await createUser();
    const keep = await publishedBusiness(ownerA);
    const dup = await publishedBusiness(ownerB);
    await grantPlan(dup, "enhanced");
    await as("authenticated", admin, "aal2");
    await expectError("select admin_merge_organisations($1, $2, 'Same plumber listed twice')", [keep, dup], /live plan/);
    await asOwner();
    await db.query("delete from subscriptions where organisation_id = $1", [dup]);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_merge_organisations($1, $2, 'Same plumber listed twice')", [keep, dup]);
    await asOwner();
    const m = await db.query("select 1 from organisation_members where organisation_id = $1 and user_id = $2", [keep, ownerB]);
    const d = await db.query("select merged_into from organisations where id = $1", [dup]);
    if (!m.rowCount || d.rows[0].merged_into !== keep) throw new Error("merge incomplete");
  });

  await test("administrators create audited discount codes for repeat advertisers; businesses see only their own", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const owner = await createUser();
    const stranger = await createUser();
    const org = await publishedBusiness(owner);
    await asOwner();
    for (const status of ["ended", "approved"]) {
      await db.query(
        "insert into advertising_campaigns (organisation_id, name, placement_code, status, starts_at, ends_at) values ($1, 'Spring', 'sidebar', $2, now() - interval '40 days', now() - interval '10 days')",
        [org, status],
      );
    }
    await as("authenticated", admin, "aal2");
    const repeat = await db.query("select organisation_id, campaigns_run from admin_repeat_advertisers()");
    if (!repeat.rows.some((r) => r.organisation_id === org && Number(r.campaigns_run) === 2)) throw new Error(JSON.stringify(repeat.rows));
    await expectError("select admin_create_promo_code($1, 20, 'advertising', 'once', null, 1, null, '')", [org], /reason/i);
    await expectError("select admin_create_promo_code($1, 120, 'advertising', 'once', null, 1, null, 'Thanks for advertising')", [org], /check/);
    await expectError("select admin_create_promo_code($1, 20, 'advertising', 'repeating', null, 1, null, 'Thanks for advertising')", [org], /promo_repeating_months/);
    const code = (await db.query("select admin_create_promo_code($1, 20, 'advertising', 'once', null, 1, now() + interval '30 days', 'Thanks for advertising') c", [org])).rows[0].c;
    if (!/^MON-[0-9A-F]{8}$/.test(code)) throw new Error(code);
    await asOwner();
    const audit = await db.query("select 1 from audit_logs where action = 'promo_code_created' and entity_id = $1", [code]);
    const note = await db.query("select 1 from notifications where user_id = $1 and kind = 'discount_code'", [owner]);
    if (!audit.rowCount || !note.rowCount) throw new Error("not audited or not notified");
    await as("authenticated", owner);
    if ((await db.query("select 1 from promo_codes where code = $1", [code])).rowCount !== 1) throw new Error("owner can't see their code");
    await expectError("update promo_codes set percent_off = 100 where code = $1", [code], /permission denied/);
    await as("authenticated", stranger);
    if ((await db.query("select 1 from promo_codes where code = $1", [code])).rowCount) throw new Error("stranger saw code");
    await expectError("insert into promo_codes (code, percent_off) values ('FREE-ALL', 100)", [], /permission denied/);
    await as("authenticated", mod, "aal2");
    await expectError("select admin_create_promo_code(null, 50, 'any', 'forever', null, null, null, 'Just because')", [], /Administrator/);
    await as("authenticated", admin, "aal1");
    await expectError("select admin_create_promo_code(null, 50, 'any', 'forever', null, null, null, 'Just because')", [], /Administrator/);
  });

  await test("only administrators delete discount codes, with a reason, a log entry and no leftover notification", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await as("authenticated", admin, "aal2");
    const code = (await db.query("select admin_create_promo_code($1, 20, 'any', 'once', null, 1, null, 'Made by mistake') c", [org])).rows[0].c;
    await expectError("select admin_delete_promo_code($1, '')", [code], /reason/i);
    await as("authenticated", owner);
    await expectError("select admin_delete_promo_code($1, 'Not mine to delete')", [code], /Administrator/);
    await as("authenticated", mod, "aal2");
    await expectError("select admin_delete_promo_code($1, 'Not mine to delete')", [code], /Administrator/);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_delete_promo_code($1, 'Made by mistake')", [code]);
    await expectError("select admin_delete_promo_code($1, 'Made by mistake')", [code], /not found/i);
    await asOwner();
    if ((await db.query("select 1 from promo_codes where code = $1", [code])).rowCount) throw new Error("code still there");
    if ((await db.query("select 1 from notifications where payload ->> 'code' = $1", [code])).rowCount) throw new Error("notification left");
    const log = await db.query("select before_data from audit_logs where action = 'promo_code_deleted' and entity_id = $1", [code]);
    if (log.rows[0]?.before_data.percent_off !== 20) throw new Error("not logged");
  });

  await test("checkout accepts a discount code only for its business, plan type, dates and limit", async () => {
    const admin = await makeStaff("admin");
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    const other = await publishedBusiness(await createUser());
    await as("authenticated", admin, "aal2");
    const code = (await db.query("select admin_create_promo_code($1, 15, 'advertising', 'once', null, 1, null, 'Repeat advertiser') c", [org])).rows[0].c;
    const open = (await db.query("select admin_create_promo_code(null, 10, 'directory', 'repeating', 3, null, null, 'Founding offer') c")).rows[0].c;
    await as("authenticated", owner);
    await expectError("select billing_promo_for_checkout($1, $2, 'island_advertiser')", [org, code], /permission denied/);
    await asOwner();
    const check = async (o, c, plan) => (await db.query("select billing_promo_for_checkout($1, $2, $3) r", [o, c, plan])).rows[0].r;
    let r = await check(org, code.toLowerCase(), "island_advertiser");
    if (!r.ok || r.percent_off !== 15) throw new Error(JSON.stringify(r));
    if ((await check(other, code, "island_advertiser")).error !== "promo_invalid") throw new Error("other business used code");
    if ((await check(org, code, "premium")).error !== "promo_wrong_plan") throw new Error("advertising code on directory plan");
    if (!(await check(other, open, "premium")).ok) throw new Error("open directory code refused");
    await db.query("select billing_set_promo_stripe($1, 'co_test', 'promo_test')", [code]);
    await db.query("select billing_record_promo_redemption('promo_test')");
    if ((await check(org, code, "island_advertiser")).error !== "promo_used_up") throw new Error("limit not enforced");
    await as("authenticated", admin, "aal2");
    await db.query("select admin_set_promo_active($1, false, 'Offer withdrawn')", [open]);
    await asOwner();
    if ((await check(other, open, "premium")).error !== "promo_invalid") throw new Error("disabled code accepted");
    await db.query("update promo_codes set active = true, expires_at = now() - interval '1 minute' where code = $1", [open]);
    if ((await check(other, open, "premium")).error !== "promo_expired") throw new Error("expired code accepted");
  });

  await test("the charity tally is hidden until switched on and counts only recorded live money", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    await asOwner();
    await db.query("insert into charity_years (year, name_en, name_cy) values (extract(year from now())::int, 'Example Charity', 'Elusen Enghreifftiol')");
    await db.query("insert into payments (stripe_invoice_id, amount_pence, status, paid_at, livemode) values ('in_1', 10000, 'paid', now(), true), ('in_2', 5000, 'failed', null, true)");
    await as("anon");
    if ((await db.query("select charity_tally() t")).rows[0].t !== null) throw new Error("tally visible while switched off");
    await expectError("select * from charity_donations", [], /permission denied/);
    if ((await db.query("select name_en from charity_years")).rowCount !== 1) throw new Error("charity not public");
    await as("authenticated", admin, "aal2");
    let t = (await db.query("select charity_tally() t")).rows[0].t;
    if (t.revenue_pence !== 0 || t.environment !== "demo") throw new Error("demo environment reported revenue: " + JSON.stringify(t));
    await asOwner();
    await db.query("update launch_state set environment = 'live', stage = 'private_beta'");
    await as("authenticated", admin, "aal2");
    await db.query("insert into offline_revenue (received_on, amount_pence, description) values (current_date, 2000, 'Standalone banner booking')");
    await db.query("insert into charity_donations (charity_year, amount_pence, paid_on, reference) values (extract(year from now())::int, 1000, current_date, 'BACS 0001')");
    await db.query("update feature_flags set enabled = true where key = 'charity.tally_public'");
    await as("authenticated", mod, "aal2");
    await expectError("insert into charity_donations (charity_year, amount_pence, paid_on, reference) values (extract(year from now())::int, 99999, current_date, 'fake')", [], /row-level security/);
    await as("anon");
    t = (await db.query("select charity_tally() t")).rows[0].t;
    if (t.revenue_pence !== 12000 || t.pledged_pence !== 3000 || t.donated_pence !== 1000 || Number(t.percent) !== 25 || t.charity.name_en !== "Example Charity") {
      throw new Error(JSON.stringify(t));
    }
    await asOwner();
    const audit = await db.query("select 1 from audit_logs where entity_type = 'charity_donations'");
    if (!audit.rowCount) throw new Error("donation not audited");
  });

  await test("donations open only for a charity that has agreed and connected, and pay the charity the donor saw", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const page = async () => (await db.query("select donation_page() p")).rows[0].p;
    const start = async (pence, ip = null) => (await db.query("select donation_start($1, $2) d", [pence, ip])).rows[0].d;
    const paid = (id, account, payment, pence, livemode = true) =>
      db.query("select donation_mark_paid($1, $2, $3, $4, $5, 35, 0, now()) k", [id, account, livemode, payment, pence]).then((r) => r.rows[0].k);
    await asOwner();
    await db.query("update launch_state set environment = 'live', stage = 'public_live'");
    await as("authenticated", admin, "aal2");
    await db.query("insert into charity_years (year, name_en, name_cy) select y, 'Charity ' || y, 'Elusen ' || y from (values (extract(year from now() at time zone 'Europe/London')::int), (extract(year from now() at time zone 'Europe/London')::int + 1)) v(y)");
    const year = (await db.query("select min(year) y from charity_years")).rows[0].y;
    await expectError("select admin_donation_setup($1)", [year], /date it agreed/);
    await db.query("update charity_years set registered_number = '1234567', agreed_on = current_date where year = $1", [year]);
    await db.query("update feature_flags set enabled = true where key = 'donations.open'");
    const token = (await db.query("select admin_donation_setup($1) k", [year])).rows[0].k;
    await expectError("select setup_token_hash from donation_accounts", [], /permission denied/);
    await as("authenticated", mod, "aal2");
    await expectError("select admin_donation_setup($1)", [year], /Administrator access/);
    if ((await db.query("select id from donation_accounts")).rowCount) throw new Error("moderator saw the Stripe account");
    await as("anon");
    if ((await db.query("select year from charity_years")).rows.some((r) => r.year > year)) throw new Error("next year's charity is public early");
    if ((await page()).charity) throw new Error("open before Stripe is ready");
    await expectError("select donation_start(1000, null)", [], /permission denied/);
    await expectError("insert into donations (charity_year, stripe_account_id, livemode, amount_pence) values ($1, 'acct_x', true, 5)", [year], /permission denied/);
    await asOwner();
    const connected = await db.query("update donation_accounts set stripe_account_id = 'acct_one', ready = true where setup_token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')", [token]);
    if (connected.rowCount !== 1) throw new Error("set-up link doesn't match");

    await as("service_role");
    if ((await start(199)).error !== "amount" || (await start(50001)).error !== "amount") throw new Error("amount limits");
    const one = await start(1000);
    if (one.account !== "acct_one" || one.registered_number !== "1234567") throw new Error(JSON.stringify(one));
    if (await paid(one.id, "acct_other", "pi_1", 1000)) throw new Error("another account's payment accepted");
    if (!(await paid(one.id, "acct_one", "pi_1", 1000)) || !(await paid(one.id, "acct_one", "pi_1", 1000))) throw new Error("payment not recorded");
    const two = await start(2000);
    await paid(two.id, "acct_one", "pi_2", 2000);
    await db.query("select donation_set_refunded('pi_2', 'acct_one', 500), donation_set_refunded('pi_2', 'acct_one', 200)");
    if ((await db.query("select donation_set_refunded('pi_theirs', 'acct_one', 500) k")).rows[0].k) throw new Error("the charity's own refund counted");
    await asOwner();
    await db.query("update feature_flags set enabled = false where key = 'module.charity'");
    await as("service_role");
    if ((await start(1000)).error !== "closed" || (await page()).charity) throw new Error("donations open while the charity section is off");
    await asOwner();
    await db.query("update feature_flags set enabled = true where key = 'module.charity'");
    await as("service_role");
    for (let i = 0; i < 10; i++) await start(500, "same");
    if ((await start(500, "same")).error !== "rate_limited") throw new Error("no hourly limit");
    const late = await start(700);

    // The next charity takes over: the late donation still belongs to the first one.
    await as("authenticated", admin, "aal2");
    await expectError("update charity_years set registered_number = '7654321' where year = $1", [year], /already been taken/);
    await db.query("update charity_years set name_en = 'Charity, renamed' where year = $1", [year]);
    await asOwner();
    await db.query("update charity_years set year = year - 1 where year = $1", [year]);
    await db.query("update charity_years set year = $1 where year = $1 + 1", [year]);
    await as("service_role");
    if ((await start(1000)).error !== "closed") throw new Error("open for a charity that hasn't agreed");
    await paid(late.id, "acct_one", "pi_3", 700);
    await as("anon");
    const p = await page();
    const y = p.years[0];
    if (p.charity || p.years.length !== 1 || y.year !== year - 1 || y.donations !== 3 || y.given_pence !== 3700 || y.refunded_pence !== 500 || y.fee_pence !== 105 || y.charity_pence !== 3095) throw new Error(JSON.stringify(p));
    await as("authenticated", admin, "aal2");
    if ((await db.query("select charity_tally($1) t", [year - 1])).rows[0].t.revenue_pence !== 0) throw new Error("donations counted as site income");
  });

  await test("a new charity starts afresh, a returning one keeps its account, and test donations are never reported", async () => {
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    await db.query("insert into charity_years (year, name_en, name_cy, registered_number, agreed_on) values (extract(year from now() at time zone 'Europe/London')::int, 'One', 'Un', '1111111', current_date), (2099, 'One', 'Un', '1111111', current_date)");
    const year = (await db.query("select min(year) y from charity_years")).rows[0].y;
    await db.query("select admin_donation_setup($1)", [year]);
    await db.query("update feature_flags set enabled = true where key = 'donations.open'");
    await asOwner();
    await db.query("update donation_accounts set stripe_account_id = 'acct_test', ready = true where charity_year = $1", [year]);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_donation_setup(2099)");
    if ((await db.query("select 1 from donation_accounts where stripe_account_id = 'acct_test' and ready")).rowCount !== 2) throw new Error("returning charity lost its account");
    await as("service_role");
    const d = (await db.query("select donation_start(1000, null) d")).rows[0].d;
    if (d.livemode !== false) throw new Error("demo site took real money");
    await db.query("select donation_mark_paid($1, 'acct_test', false, 'pi_t', 1000, 35, 0, now())", [d.id]);
    await as("anon");
    let p = (await db.query("select donation_page() p")).rows[0].p;
    if (!p.charity || p.years.length) throw new Error("test donation reported");
    await asOwner();
    await db.query("update launch_state set environment = 'live', stage = 'public_live'");
    if ((await db.query("select donation_page() p")).rows[0].p.charity) throw new Error("test account used on the live site");
    await db.query("update launch_state set environment = 'demo', stage = 'demo'");
    await as("authenticated", admin, "aal2");
    await db.query("update charity_years set registered_number = '2222222' where year = $1", [year]);
    const row = (await db.query("select agreed_on, (select count(*)::int from donation_accounts where charity_year = $1) accounts from charity_years where year = $1", [year])).rows[0];
    if (row.agreed_on || row.accounts) throw new Error("the new charity inherited the last one's agreement or account");
  });

  await test("only administrators see and import prospects; imports keep outreach notes", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const member = await createUser();
    const rows = JSON.stringify([
      { source: "openstreetmap", source_ref: "node/1", name: "Siop Prawf", category: "retail", lat: 53.2557, lon: -4.3105, telephone: "01248 000000" },
      { source: "fsa", source_ref: "999", name: "Tecawê Prawf", category: "takeaways", postcode: "ll77 7aa" },
      { source: "openstreetmap", source_ref: "", name: "No ref" },
      { source: "made-up", source_ref: "x", name: "Bad source" },
    ]);
    await as("authenticated", mod, "aal2");
    await expectError("select admin_import_prospects($1::jsonb)", [rows], /Administrator/);
    await as("authenticated", member);
    if ((await db.query("select 1 from business_prospects")).rowCount) throw new Error("member saw prospects");
    await expectError("insert into business_prospects (name, source, source_ref) values ('X Ltd', 'manual', 'x')", [], /permission denied|row-level security/);
    await as("authenticated", admin, "aal2");
    let r = (await db.query("select admin_import_prospects($1::jsonb) r", [rows])).rows[0].r;
    if (r.added !== 2 || r.skipped !== 2) throw new Error(JSON.stringify(r));
    const shop = (await db.query("select p.id, l.slug, p.postcode from business_prospects p left join locations l on l.id = p.locality_id where source_ref = 'node/1'")).rows[0];
    if (shop.slug !== "llangefni") throw new Error(`nearest locality ${shop.slug}`);
    const fsa = (await db.query("select postcode, source_licence from business_prospects where source = 'fsa'")).rows[0];
    if (fsa.postcode !== "LL77 7AA" || !/Open Government/.test(fsa.source_licence)) throw new Error(JSON.stringify(fsa));
    await db.query("select admin_update_prospect($1, 'contacted', 'Spoke to the owner, call back in spring')", [shop.id]);
    r = (await db.query("select admin_import_prospects($1::jsonb) r", [JSON.stringify([{ source: "openstreetmap", source_ref: "node/1", name: "Siop Prawf Newydd" }])])).rows[0].r;
    if (r.updated !== 1) throw new Error(JSON.stringify(r));
    const after = (await db.query("select name, status, contact_notes, telephone from business_prospects where id = $1", [shop.id])).rows[0];
    if (after.name !== "Siop Prawf Newydd" || after.status !== "contacted" || !after.contact_notes || !after.telephone) throw new Error(JSON.stringify(after));
    await expectError("select admin_update_prospect($1, 'claimed')", [shop.id], /automatically/);
    await asOwner();
    if (!(await db.query("select 1 from audit_logs where action = 'prospects_import'")).rowCount) throw new Error("import not audited");
    if (!(await db.query("select 1 from audit_logs where entity_type = 'business_prospects' and entity_id = $1 and action = 'update'", [shop.id])).rowCount) throw new Error("outreach not audited");
  });

  // Rows as the import-prospects Edge Function sends them.
  const openRows = [
    { source: "openstreetmap", source_ref: "node/1", name: "Siop Prawf", category: "retail", lat: 53.2557, lon: -4.3105, address: "1 High Street, Llangefni", postcode: "LL77 7AA", telephone: "01248 000000", email: "shop@example.test", website: "https://siop.example" },
    { source: "fsa", source_ref: "11", name: "The Siop Prawf Ltd", category: "retail", lat: 53.2558, lon: -4.3106, postcode: "LL77 7AA" },
    { source: "openstreetmap", source_ref: "node/2", name: "Caffi Prawf", category: "cafes-restaurants", lat: 53.2557, lon: -4.3105, website: "http://caffi.example" },
    { source: "openstreetmap", source_ref: "node/3", name: "Karen's Cuts", category: "hair-beauty", lat: 53.2557, lon: -4.3105, hold: "person" },
    { source: "openstreetmap", source_ref: "node/4", name: "Plymwr Ynys", category: "plumbers", lat: 53.2557, lon: -4.3105 },
  ];
  async function importOpenRows(admin, rows = openRows, complete = ["openstreetmap", "fsa"]) {
    await as("authenticated", admin, "aal2");
    const started = (await db.query("select prospects_feed_start() s")).rows[0].s;
    await db.query("select prospects_feed_save($1::jsonb)", [JSON.stringify(rows)]);
    // Everything in a test shares one now(), so the read is made to start before or after it by hand.
    await db.query("select prospects_feed_done($1, $2, null)", [started, complete]);
  }
  const listing = async (ref) => {
    await asOwner();
    return (await db.query(`select p.id, p.listing, p.listing_hold, p.status, p.telephone, p.email, p.organisation_id, o.slug, o.directory_status, o.unclaimed
                              from business_prospects p left join organisations o on o.id = p.organisation_id where p.source_ref = $1`, [ref])).rows[0];
  };
  async function listOne(admin, ref = "node/1") {
    await importOpenRows(admin);
    const { id } = await listing(ref);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_decide_listings($1)", [[id]]);
    return listing(ref);
  }

  await test("the import publishes nothing, and queues each business once with one-person ones held back", async () => {
    const admin = await makeStaff("admin");
    await importOpenRows(admin);
    const got = {};
    for (const ref of ["node/1", "11", "node/2", "node/3", "node/4"]) {
      const l = await listing(ref);
      got[ref] = l.listing_hold ?? l.listing;
    }
    const want = { "node/1": "ready", 11: "duplicate", "node/2": "ready", "node/3": "person", "node/4": "category" };
    for (const [k, v] of Object.entries(want)) if (got[k] !== v) throw new Error(`${k}: ${got[k]}, not ${v}`);
    if ((await db.query("select 1 from organisations where unclaimed")).rowCount) throw new Error("published without approval");
    await as("authenticated", admin, "aal2");
    const view = (await db.query("select admin_listings('ready') l")).rows[0].l;
    if (view.total !== 2 || view.counts.held !== 2 || view.rows[0].name !== "Caffi Prawf" || "telephone" in view.rows[0]) throw new Error(JSON.stringify(view));
    if ((await db.query("select admin_dashboard() d")).rows[0].d.listings_to_check !== 2) throw new Error("not counted on the dashboard");
  });

  await test("only administrators or the schedule's secret can import or decide listings", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    await importOpenRows(admin);
    const { id } = await listing("node/1");
    await as("authenticated", mod, "aal2");
    for (const sql of ["admin_listings()", `admin_decide_listings(array['${id}']::uuid[])`, `admin_list_held('${id}', 'A company')`, `admin_listing_change('${id}', true)`,
      `admin_listing_still_open('${id}')`, `admin_take_down_listing('${id}', 'other')`, `admin_decide_listing_request('${id}', true)`,
      `admin_reconsider_listing('${id}')`, "admin_set_prospect_feed(false)", "prospects_feed_start()", "prospects_feed_save('[]')", "prospects_feed_done(now(), '{}')"]) {
      await expectError(`select ${sql}`, [], /Administrator/);
    }
    await asOwner();
    await db.query("update app.prospect_feed set enabled = true, secret = 'right-secret' where id");
    await as("anon", null);
    await expectError("select prospects_feed_start('wrong')", [], /Administrator/);
    await expectError("select prospects_feed_start(null)", [], /Administrator/);
    await expectError("select admin_import_prospects('[]')", [], /permission denied/);
    await db.query("select prospects_feed_start('right-secret')");
    await db.query("select prospects_feed_save($1::jsonb, 'right-secret')", [JSON.stringify(openRows)]);
    await asOwner();
    await db.query("update app.prospect_feed set enabled = false where id");
    await as("anon", null);
    await expectError("select prospects_feed_start('right-secret')", [], /Administrator/);
    await expectError("select 1 from listing_requests", [], /permission denied/);
  });

  await test("an approved business shows as unclaimed with no phone or email, and can't be reviewed or made a sample page", async () => {
    const admin = await makeStaff("admin");
    const member = await createUser();
    const shop = await listOne(admin);
    if (shop.listing !== "listed" || shop.slug !== "siop-prawf") throw new Error(JSON.stringify(shop));
    await as("anon", null);
    const row = (await db.query("select name, unclaimed, telephone, email, website from organisations where id = $1", [shop.organisation_id])).rows[0];
    if (!row.unclaimed || row.telephone || row.email || row.website !== "https://siop.example") throw new Error(JSON.stringify(row));
    const page = (await db.query("select business_page('siop-prawf') p")).rows[0].p;
    if (page.claimed || page.telephone || page.email || page.serves_whole_island || page.address !== "1 High Street, Llangefni, LL77 7AA" || page.imported_source !== "OpenStreetMap") throw new Error(JSON.stringify(page));
    await as("authenticated", member);
    await expectError("select review_submit('organisation', $1, 5, '{}', 'Good', 'A very good shop indeed')", [shop.organisation_id], /joined yet/);
    await db.query("insert into organisations (name, created_by, unclaimed) values ('Mine', $1, true)", [member]);
    if ((await db.query("select unclaimed from organisations where name = 'Mine'")).rows[0].unclaimed) throw new Error("a member set the mark");
    await expectError("update organisations set unclaimed = true where name = 'Mine'", [], /cannot be changed/);
    await as("authenticated", admin, "aal2");
    await expectError("select admin_create_prospect_page($1)", [shop.id], /already in the directory/);
    await db.query("select admin_update_prospect($1, 'contacted', null)", [shop.id]);
    await db.query("select admin_update_prospect($1, 'new', null)", [shop.id]);
    if ((await listing("node/1")).status !== "new") throw new Error("marked as a sample page");
    // Unclaimed ones aren't counted as businesses that have joined, and use no founding place.
    await asOwner();
    if ((await db.query("select 1 from founding_members where organisation_id = $1", [shop.organisation_id])).rowCount) throw new Error("took a founding place");
  });

  await test("a held business is listed only one at a time and with a reason", async () => {
    const admin = await makeStaff("admin");
    await importOpenRows(admin);
    const { id } = await listing("node/3");
    await as("authenticated", admin, "aal2");
    const r = (await db.query("select admin_decide_listings($1) r", [[id]])).rows[0].r;
    if (r.added !== 0) throw new Error("listed in bulk");
    await expectError("select admin_list_held($1, '')", [id], /reason/i);
    await db.query("select admin_list_held($1, 'A company with staff')", [id]);
    if ((await listing("node/3")).listing !== "listed") throw new Error("not listed");
  });

  await test("the owner can take a listing down without an account, and no import brings it back", async () => {
    const admin = await makeStaff("admin");
    const shop = await listOne(admin);
    await as("anon", null);
    await expectError("select business_listing_request('siop-prawf', 'rude')", [], /reason/);
    const said = (await db.query("select business_listing_request('siop-prawf', 'owner') r")).rows[0].r;
    if (said !== "hidden") throw new Error(said);
    if ((await db.query("select business_page('siop-prawf') p")).rows[0].p) throw new Error("still public");
    await expectError("select business_listing_request('siop-prawf', 'owner')", [], /not found/);
    await as("authenticated", admin, "aal2");
    const req = (await db.query("select admin_listings('listed') l")).rows[0].l.requests;
    if (req.length !== 1 || !req[0].hidden) throw new Error(JSON.stringify(req));
    await db.query("select admin_decide_listing_request($1, true)", [req[0].id]);
    let after = await listing("node/1");
    if (after.listing !== "removed" || after.status !== "not_interested" || after.telephone || after.email || after.organisation_id) throw new Error(JSON.stringify(after));
    if ((await db.query("select 1 from organisations where id = $1", [shop.organisation_id])).rowCount) throw new Error("the entry was kept");
    // Again from the same source, from the other one, and mapped afresh under a new number.
    await importOpenRows(admin, [...openRows, { ...openRows[0], source_ref: "way/9" }]);
    after = await listing("node/1");
    if (after.listing !== "removed" || after.telephone) throw new Error("the import brought it back");
    for (const ref of ["11", "way/9"]) if ((await listing(ref)).listing !== "duplicate") throw new Error(`${ref} was offered again`);
    // A mistake can be undone.
    await as("authenticated", admin, "aal2");
    await db.query("select admin_reconsider_listing($1)", [shop.id]);
    const again = [(await listing("node/1")).listing, (await listing("way/9")).listing].sort().join();
    if (again !== "duplicate,ready") throw new Error(`offered again as ${again}`);
  });

  await test("removal requests: a daily limit, one put back isn't hidden again, and other reasons wait for an administrator", async () => {
    const admin = await makeStaff("admin");
    await listOne(admin);
    const cafe = await listing("node/2");
    await as("authenticated", admin, "aal2");
    await db.query("select admin_decide_listings($1)", [[cafe.id]]);
    const ask = async (slug, reason) => {
      await as("anon", null);
      return (await db.query("select business_listing_request($1, $2) r", [slug, reason])).rows[0].r;
    };
    const waiting = async () => {
      await as("authenticated", admin, "aal2");
      return (await db.query("select admin_listings('listed') l")).rows[0].l.requests;
    };
    if (await ask("siop-prawf", "closed") !== "waiting") throw new Error("a visitor's report hid it");
    if (await ask("siop-prawf", "owner") !== "hidden") throw new Error("the owner's request was lost behind the report");
    let [req] = await waiting();
    await db.query("select admin_decide_listing_request($1, false)", [req.id]);
    if ((await listing("node/1")).directory_status !== "published") throw new Error("not put back");
    if (await ask("siop-prawf", "owner") !== "waiting") throw new Error("hidden again after an administrator put it back");
    await asOwner();
    await db.query("update site_settings set value = '1' where key = 'directory.removals_per_day'");
    if (await ask("caffi-prawf", "owner") !== "waiting") throw new Error("the daily limit didn't hold");
    if ((await waiting()).length !== 2) throw new Error("requests lost");
  });

  await test("claiming an entry clears the mark, and a business that signs up by itself replaces it", async () => {
    const admin = await makeStaff("admin");
    const owner = await createUser();
    const shop = await listOne(admin);
    await as("authenticated", owner);
    const claim = (await db.query("select business_claim($1, 'I own this shop, call the number on our website.') id", [shop.organisation_id])).rows[0].id;
    await as("anon", null);
    if ((await db.query("select business_listing_request('siop-prawf', 'owner') r")).rows[0].r !== "waiting") throw new Error("hidden while somebody is claiming it");
    await as("authenticated", admin, "aal2");
    await expectError("select admin_take_down_listing($1, 'other')", [shop.id], /Decide the claim/);
    await db.query("select admin_decide_claim($1, true, 'Checked by phone')", [claim]);
    const after = await listing("node/1");
    if (after.unclaimed || after.status !== "claimed") throw new Error(JSON.stringify(after));
    await as("authenticated", admin, "aal2");
    await expectError("select admin_take_down_listing($1, 'other')", [shop.id], /runs its page/);
    await as("anon", null);
    await expectError("select business_listing_request('siop-prawf', 'owner')", [], /not found/);

    const cafe = await listing("node/2");
    await as("authenticated", admin, "aal2");
    await db.query("select admin_decide_listings($1)", [[cafe.id]]);
    await as("authenticated", owner);
    const own = (await db.query("insert into organisations (name, created_by, locality_id) select 'CAFFI PRAWF', $1, id from locations where slug = 'llangefni' returning id", [owner])).rows[0].id;
    await asOwner();
    await db.query("update organisations set directory_status = 'published' where id = $1", [own]);
    if ((await listing("node/2")).listing !== "duplicate") throw new Error("listed twice");
    await importOpenRows(admin);
    if ((await listing("node/2")).listing !== "duplicate") throw new Error("offered again beside the business's own page");
  });

  await test("a business that would replace a listing always waits for approval, even with approval off or a trusted member", async () => {
    const admin = await makeStaff("admin");
    const owner = await createUser();
    await listOne(admin);
    await asOwner();
    await db.query(`update site_settings set value = '{"global_approval": false, "module_approval": {"business": false}}' where key = 'moderation.policy'`);
    await db.query("update user_moderation_settings set status = 'trusted' where user_id = $1", [owner]);
    const add = async (name) => {
      await as("authenticated", owner);
      const { id } = (await db.query(`insert into organisations (name, created_by, summary, category_id, locality_id)
        select $1, $2, 'A shop for tests', (select id from categories where slug = 'retail'), id from locations where slug = 'llangefni' returning id`, [name, owner])).rows[0];
      return { id, status: (await db.query("select business_submit($1) s", [id])).rows[0].s };
    };
    const other = await add("Siop Arall");
    if (other.status !== "published") throw new Error(`an ordinary business was ${other.status}`);
    const own = await add("The Siop Prawf Ltd");
    if (own.status !== "pending") throw new Error("took a listing's place without approval");
    if (!(await listing("node/1")).unclaimed) throw new Error("the listing went before approval");
    const item = (await db.query("select id, reasons from moderation_queue where organisation_id = $1", [own.id])).rows[0];
    if (item.reasons.join() !== "replaces_listing") throw new Error(item.reasons.join());
    await as("authenticated", admin, "aal2");
    await db.query("select moderation_decide($1, 'approved', 'Checked by phone')", [item.id]);
    if ((await listing("node/1")).listing !== "duplicate") throw new Error("the listing is still there");
    if ((await db.query("select directory_status s from organisations where id = $1", [own.id])).rows[0].s !== "published") throw new Error("not published");
  });

  await test("new details and closed businesses wait for an administrator", async () => {
    const admin = await makeStaff("admin");
    const shop = await listOne(admin);
    const changed = [{ ...openRows[0], name: "Siop Newydd" }, ...openRows.slice(1)];
    await importOpenRows(admin, changed);
    const view = async (v) => {
      await as("authenticated", admin, "aal2");
      return (await db.query("select admin_listings($1) l", [v])).rows[0].l;
    };
    let l = await view("changed");
    if (l.total !== 1 || l.rows[0].now.name !== "Siop Prawf" || l.rows[0].name !== "Siop Newydd") throw new Error(JSON.stringify(l));
    await db.query("select admin_listing_change($1, false)", [shop.id]);
    if ((await view("changed")).total) throw new Error("asked again about details already refused");
    await importOpenRows(admin, [{ ...changed[0], name: "Siop Newydd Sbon" }]);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_listing_change($1, true)", [shop.id]);
    await asOwner();
    if ((await db.query("select name from organisations where id = $1", [shop.organisation_id])).rows[0].name !== "Siop Newydd Sbon") throw new Error("not updated");
    if ((await view("gone")).total) throw new Error("called closed while still mapped");
    await asOwner();
    await db.query("update business_prospects set imported_at = now() - interval '8 days' where source_ref in ('node/1', '11')");
    l = await view("gone");
    if (l.total !== 1) throw new Error(JSON.stringify(l));
    await db.query("select admin_listing_still_open($1)", [shop.id]);
    if ((await view("gone")).total) throw new Error("asked again");
    // An undecided one that has gone is no longer offered.
    await asOwner();
    await db.query("update business_prospects set imported_at = now() - interval '8 days' where source_ref = 'node/2'");
    await importOpenRows(admin, []);
    if ((await listing("node/2")).listing_hold !== "gone") throw new Error("a closed business was offered");
  });

  await test("a sample page is private, opens only with its link, and is claimed through admin approval", async () => {
    const admin = await makeStaff("admin");
    const owner = await createUser();
    const stranger = await createUser();
    await as("authenticated", admin, "aal2");
    const cat = (await db.query("select id from categories where module = 'businesses' and slug = 'takeaways'")).rows[0].id;
    const loc = (await db.query("select id from locations where slug = 'llangefni'")).rows[0].id;
    const pid = (await db.query("select admin_add_prospect('Bwyd Prawf Take-away', $1, $2, '01248 111111') id", [cat, loc])).rows[0].id;
    const made = (await db.query("select admin_create_prospect_page($1) r", [pid])).rows[0].r;
    if (!/^bwyd-prawf-take-away/.test(made.slug) || made.token.length !== 36) throw new Error(JSON.stringify(made));
    await asOwner();
    const stored = (await db.query("select directory_status, origin, preview_token_hash from organisations where id = $1", [made.organisation_id])).rows[0];
    if (stored.directory_status !== "draft" || stored.origin !== "genuine" || stored.preview_token_hash === made.token) throw new Error(JSON.stringify(stored));
    await as("anon", null);
    if ((await db.query("select 1 from organisations where id = $1", [made.organisation_id])).rowCount) throw new Error("sample page listed publicly");
    if ((await db.query("select business_page($1) p", [made.slug])).rows[0].p) throw new Error("page shown without link");
    if ((await db.query("select business_page($1, $2) p", [made.slug, "0".repeat(36)])).rows[0].p) throw new Error("wrong token accepted");
    const page = (await db.query("select business_page($1, $2) p", [made.slug, made.token])).rows[0].p;
    if (!page.preview || !page.sample || page.category.layout !== "food" || page.claimed) throw new Error(JSON.stringify(page));
    // Renewing the link invalidates the old one and keeps the same page.
    await as("authenticated", admin, "aal2");
    const renewed = (await db.query("select admin_create_prospect_page($1) r", [pid])).rows[0].r;
    if (renewed.organisation_id !== made.organisation_id) throw new Error("renew made a second page");
    await as("authenticated", owner);
    await expectError("select business_claim_preview($1, $2, 'I am the owner of this take-away.')", [made.slug, made.token], /expired/);
    await expectError("select business_claim($1, 'I am the owner of this take-away.')", [made.organisation_id], /not found/);
    const claim = (await db.query("select business_claim_preview($1, $2, 'I am the owner of this take-away.', '01248 111111') id", [renewed.slug, renewed.token])).rows[0].id;
    await as("authenticated", stranger);
    await expectError("select admin_decide_claim($1, true, 'Looks right')", [claim], /Administrator/);
    await asOwner();
    await db.query("update organisations set preview_expires_at = now() - interval '1 minute' where id = $1", [made.organisation_id]);
    await as("anon", null);
    if ((await db.query("select business_page($1, $2) p", [made.slug, renewed.token])).rows[0].p) throw new Error("expired link worked");
    await as("authenticated", admin, "aal2");
    await db.query("select admin_decide_claim($1, true, 'Checked by phone')", [claim]);
    const p = (await db.query("select status from business_prospects where id = $1", [pid])).rows[0];
    if (p.status !== "claimed") throw new Error(p.status);
    await expectError("select admin_remove_prospect_page($1)", [pid], /claimed/);
    await asOwner();
    const org = (await db.query("select preview_token_hash, directory_status from organisations where id = $1", [made.organisation_id])).rows[0];
    if (org.preview_token_hash || org.directory_status !== "draft") throw new Error(JSON.stringify(org));
    await as("authenticated", owner);
    if (!(await db.query("select 1 from organisations where id = $1", [made.organisation_id])).rowCount) throw new Error("new owner can't see their page");
  });

  await test("do-not-contact blocks sample pages, and an unclaimed page can be switched off", async () => {
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    const cat = (await db.query("select id from categories where module = 'businesses' and slug = 'plumbers'")).rows[0].id;
    const a = (await db.query("select admin_add_prospect('Plymwr Prawf', $1, null) id", [cat])).rows[0].id;
    const b = (await db.query("select admin_add_prospect('No Category Ltd', null, null) id")).rows[0].id;
    await expectError("select admin_create_prospect_page($1)", [b], /category/);
    const made = (await db.query("select admin_create_prospect_page($1) r", [a])).rows[0].r;
    await db.query("select admin_remove_prospect_page($1)", [a]);
    if ((await db.query("select 1 from organisations where id = $1", [made.organisation_id])).rowCount) throw new Error("page not removed");
    const s = (await db.query("select status, organisation_id from business_prospects where id = $1", [a])).rows[0];
    if (s.status !== "new" || s.organisation_id) throw new Error(JSON.stringify(s));
    await db.query("select admin_update_prospect($1, 'do_not_contact', 'Asked not to be contacted')", [a]);
    await expectError("select admin_create_prospect_page($1)", [a], /not to be contacted/);
    const layouts = (await db.query("select slug, page_layout from categories where module = 'businesses' and slug in ('takeaways', 'plumbers', 'retail', 'accommodation', 'hair-beauty')")).rows;
    const want = { takeaways: "food", plumbers: "trades", retail: "retail", accommodation: "accommodation", "hair-beauty": "wellbeing" };
    for (const row of layouts) if (want[row.slug] !== row.page_layout) throw new Error(`${row.slug}: ${row.page_layout}`);
    if (layouts.length !== 5) throw new Error("missing categories");
  });

  await test("menu sections and product photos follow the plan's entitlements", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await grantPlan(org, "premium");
    await as("authenticated", owner);
    await db.query("insert into business_services (organisation_id, name, section, price_text) values ($1, 'Fish and chips', 'Mains', '£9.50')", [org]);
    await db.query("insert into business_services (organisation_id, name, image_path) values ($1, 'Handmade mug', $2)", [org, `${org}/mug.jpg`]);
    await expectError("insert into business_services (organisation_id, name, image_path) values ($1, 'Stolen', 'someone-else/x.jpg')", [org], /service_image_in_folder/);
    const basic = await publishedBusiness(owner);
    await grantPlan(basic, "basic");
    await as("authenticated", owner);
    await expectError("insert into business_services (organisation_id, name, section) values ($1, 'Chips', 'Sides')", [basic], /Premium/);
  });

  await test("Island Advertiser pages fit the trade: every list and its details, and only on that plan", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await grantPlan(org, "premium");
    await as("authenticated", owner);
    const add = (cols, values) => db.query(`insert into business_services (organisation_id, name, ${cols}) values ($1, 'An item', ${values}) returning id, list`, [org]);
    const refused = (cols, values) => expectError(`insert into business_services (organisation_id, name, ${cols}) values ($1, 'An item', ${values})`, [org], /Island Advertiser plan/);
    // Premium keeps its one list, which follows the category (plumbers here).
    const plain = (await add("price_text", "'£40'")).rows[0];
    if (plain.list !== "services") throw new Error(plain.list);
    await refused("list", "'products'");
    await refused("features", "array['Hosting']");
    await refused("availability", "'in_stock'");
    await refused("featured", "true");
    await expectError("update business_services set list = 'packages' where id = $1", [plain.id], /Island Advertiser plan/);
    for (const set of ["page_layout = 'retail'", "page_facts = array['free_quotes']", "registrations = 'Gas Safe 000000'"]) {
      await expectError(`update organisations set ${set} where id = $1`, [org], /Island Advertiser plan/);
    }

    await grantPlan(org, "island_advertiser");
    await as("authenticated", owner);
    await add("list, availability, section", "'products', 'in_stock', 'Taps'");
    const pack = (await add("list, features, featured", "'packages', array['Hosting', 'Support'], true")).rows[0];
    await expectError("insert into business_services (organisation_id, name, list) values ($1, 'An item', 'weapons')", [org], /list_check/);
    await expectError("insert into business_services (organisation_id, name, features) values ($1, 'An item', array[''])", [org], /features_check/);
    await expectError("insert into business_services (organisation_id, name, dietary) values ($1, 'An item', array['nut_free'])", [org], /dietary_check/);
    await db.query("update organisations set page_layout = 'packages', page_facts = array['free_quotes', 'landlord_certificates', 'commissions', 'by_appointment', 'posts_orders'], registrations = 'Gas Safe 000000' where id = $1", [org]);
    await expectError("update organisations set page_facts = array['best_on_anglesey'] where id = $1", [org], /page_facts_check/);
    const defaulted = (await add("price_text", "'£1'")).rows[0];
    if (defaulted.list !== "packages") throw new Error(`new items don't follow the page type: ${defaulted.list}`);

    // Another business can't reorder these, and the owner can.
    const order = () => db.query("select id from business_services where organisation_id = $1 order by position, created_at, id", [org]).then((r) => r.rows.map((x) => x.id));
    const ids = (await order()).reverse();
    await as("authenticated", await createUser());
    await db.query("select business_items_order($1, $2)", [org, ids]);
    await as("authenticated", owner);
    if ((await order()).join() === ids.join()) throw new Error("a stranger changed the order");
    await db.query("select business_items_order($1, $2)", [org, ids]);
    if ((await order()).join() !== ids.join()) throw new Error("the order wasn't saved");
    await as("anon");
    await expectError("select business_items_order($1, $2)", [org, ids], /permission denied/);

    const page = async () => (await db.query("select business_page(slug) p from organisations where id = $1", [org])).rows[0].p;
    const full = await page();
    if (!full.tailored || full.category.layout !== "packages" || full.facts.join() !== "free_quotes,landlord_certificates,commissions,by_appointment,posts_orders" || !full.registrations) throw new Error(JSON.stringify(full));

    // Back on Premium: nothing is lost, the extras stop showing, and old details don't block an edit.
    await asOwner();
    await db.query("delete from subscriptions where organisation_id = $1 and plan_code = 'island_advertiser'", [org]);
    await as("anon");
    const less = await page();
    if (less.tailored || less.category.layout !== "trades" || less.facts.length || less.registrations) throw new Error(JSON.stringify(less));
    await as("authenticated", owner);
    await db.query("update business_services set price_text = '£99' where id = $1", [pack.id]);
    await db.query("update business_services set features = '{}', featured = false where id = $1", [pack.id]);
    await db.query("update organisations set page_layout = null, page_facts = '{}', summary = 'Still editable after the change.' where id = $1", [org]);
  });

  await test("package tables: the owner's only, on the plan that has them, hidden but kept when it ends", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await grantPlan(org, "premium");
    await as("authenticated", owner);
    const rows = [{ label: "Price", strong: true, cells: ["£35", "£59"] }, { label: "Virus scan", strong: false, cells: ["", "✓"] }];
    const sql = "insert into business_price_tables (organisation_id, title, columns, rows) values ($1, 'One-off', $2, $3)";
    const good = [org, ["Bronze", "Silver"], JSON.stringify(rows)];
    await expectError(sql, good, /Island Advertiser plan/);
    await grantPlan(org, "island_advertiser");
    await as("authenticated", owner);
    await db.query(sql, good);
    const bad = [
      [["Bronze"], rows], [[], [{ ...rows[0], cells: [] }]], [["Bronze", " "], rows], [["Bronze", "Silver"], []], [["Bronze", "Silver"], {}], [["Bronze", "Silver"], ["x"]],
      [["Bronze", "Silver"], [{ ...rows[0], label: "" }]], [["Bronze", "Silver"], [{ label: "Price", cells: ["1", "2"] }]],
      [["Bronze", "Silver"], [{ ...rows[0], cells: ["£1", 2] }]], [["Bronze", "Silver"], [{ ...rows[0], cells: ["£1", "x".repeat(81)] }]], [["Bronze", "Silver"], [{ ...rows[0], html: "x" }]],
    ];
    for (const [columns, r] of bad) await expectError(sql, [org, columns, JSON.stringify(r)], /price_table_shape/);

    const count = async () => (await db.query("select 1 from business_price_tables where organisation_id = $1", [org])).rowCount;
    await as("authenticated", await createUser());
    await expectError(sql, good, /row-level security/);
    if ((await db.query("update business_price_tables set title = 'Mine' where organisation_id = $1", [org])).rowCount) throw new Error("a stranger changed a table");
    if ((await db.query("delete from business_price_tables where organisation_id = $1", [org])).rowCount) throw new Error("a stranger deleted a table");
    await as("anon");
    if (await count() !== 1) throw new Error("the table isn't public");
    await expectError(sql, good, /permission denied/);

    await as("authenticated", owner);
    for (let n = 1; n < 6; n += 1) await db.query(sql, good);
    await expectError(sql, good, /up to 6 tables/);

    await asOwner();
    await db.query("delete from subscriptions where organisation_id = $1 and plan_code = 'island_advertiser'", [org]);
    await as("anon");
    if (await count() !== 0) throw new Error("tables still public after the plan ended");
    await as("authenticated", owner);
    if (await count() !== 6) throw new Error("the owner lost the tables");
  });

  await test("only as many page items as the plan includes are public", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await grantPlan(org, "island_advertiser");
    await asOwner();
    await db.query("insert into business_services (organisation_id, name, list, position) select $1, 'Item ' || n, 'products', n from generate_series(1, 35) n", [org]);
    const count = async () => (await db.query("select count(*)::int n from business_services where organisation_id = $1", [org])).rows[0].n;
    await as("anon");
    if (await count() !== 35) throw new Error("items missing on Island Advertiser");
    await asOwner();
    await db.query("update subscriptions set plan_code = 'premium' where organisation_id = $1", [org]);
    await as("anon");
    if (await count() !== 30) throw new Error(`${await count()} items public on Premium`);
    await as("authenticated", owner);
    if (await count() !== 35) throw new Error("the owner lost sight of the rest");
  });

  await test("Freebay and For Sale can each be switched off: listings hide, nothing new starts, nothing is lost", async () => {
    const seller = await createUser();
    const buyer = await createUser();
    const late = await createUser();
    const sale = await published(seller, { kind: "for_sale" });
    const free = await published(seller, { kind: "freebay" });
    const waiting = await draft(seller, { kind: "for_sale" });
    await as("authenticated", buyer);
    await asOwner();
    await db.query("update marketplace_listings set expires_at = now() + interval '1 day' where id = $1", [sale]);
    await as("authenticated", buyer);
    const talk = (id) => db.query("select marketplace_contact_seller($1, 'Is this still available please?') c", [id]);
    await talk(sale);
    const flip = (on) => db.query("update feature_flags set enabled = $1 where key = 'module.for_sale'", [on]);
    await as("authenticated", seller);
    if ((await flip(false)).rowCount) throw new Error("a member changed the switch");
    await as("authenticated", await makeStaff("admin"), "aal2");
    if ((await flip(false)).rowCount !== 1) throw new Error("admin couldn't change the switch");

    const sees = async (role, uid) => {
      await as(role, uid);
      return (await db.query("select id from marketplace_listings where id = any($1)", [[sale, free]])).rows.map((r) => r.id).sort().join();
    };
    const both = [sale, free].sort().join();
    if (await sees("anon") !== free) throw new Error("guests see the wrong listings");
    if (await sees("authenticated", late) !== free) throw new Error("members see the wrong listings");
    if (await sees("authenticated", buyer) !== both) throw new Error("a buyer lost the listing they're talking about");
    if (await sees("authenticated", seller) !== both) throw new Error("the seller lost their listing");

    await expectError("select marketplace_submit_listing($1)", [waiting], /For Sale is closed/);
    await expectError("select marketplace_renew_listing($1)", [sale], /For Sale is closed/);
    await expectError(`insert into marketplace_listings (kind, category_id, title, description, condition, price_pence, price_type, locality_id)
      select kind, category_id, 'Another one', description, condition, price_pence, price_type, locality_id from marketplace_listings where id = $1`, [sale], /For Sale is closed/);
    await db.query("update marketplace_listings set price_pence = 900 where id = $1", [sale]);
    await published(seller, { kind: "freebay" });
    await as("authenticated", late);
    await expectError("select marketplace_contact_seller($1, 'Is this still available please?')", [sale], /For Sale is closed/);
    await talk(free);
    await as("authenticated", buyer);
    await db.query("select marketplace_contact_seller($1, 'Shall I come on Friday?')", [sale]);

    await asOwner();
    await flip(true);
    if (await sees("anon") !== both) throw new Error("listings didn't come back");
    await as("authenticated", seller);
    await db.query("select marketplace_submit_listing($1)", [waiting]);
  });

  await test("the front page gets products from shop pages only, taking turns, and only what each page shows", async () => {
    const owner = await createUser();
    const shop = async (plan, category) => {
      const org = await publishedBusiness(owner);
      await grantPlan(org, plan);
      await asOwner();
      await db.query("update organisations set category_id = (select id from categories where module = 'businesses' and slug = $2) where id = $1", [org, category]);
      return org;
    };
    const add = async (org, name, list = "products", extra = {}) => {
      await asOwner();
      await db.query("insert into business_services (organisation_id, name, list, availability, position, created_at) values ($1, $2, $3, $4, $5, now() - make_interval(mins => $6))",
        [org, name, list, extra.stock ?? null, extra.position ?? 0, extra.age ?? 0]);
    };
    const names = async (limit = 20) => (await db.query("select shop_products($1) p", [limit])).rows[0].p.map((x) => x.name).join();
    const big = await shop("island_advertiser", "retail");
    for (const [i, n] of ["Mug", "Bowl", "Plate"].entries()) await add(big, n, "products", { age: i });
    await add(big, "Sold out vase", "products", { stock: "out_of_stock" });
    await add(big, "Gift wrapping", "services");
    const small = await shop("premium", "retail");
    await add(small, "Honey", "products", { age: 60 });
    const plumber = await shop("island_advertiser", "plumbers");
    await add(plumber, "Tap", "products");

    await as("anon");
    if (await names() !== "Mug,Honey,Bowl,Plate") throw new Error(await names());
    if (await names(2) !== "Mug,Honey") throw new Error(await names(2));
    const first = (await db.query("select shop_products(1) p")).rows[0].p[0];
    const slug = (await db.query("select slug from organisations where id = $1", [big])).rows[0].slug;
    if (first.shop.slug !== slug || "organisation_id" in first) throw new Error(JSON.stringify(first));
    // The owner and staff see no more than a guest.
    await as("authenticated", owner);
    if (await names() !== "Mug,Honey,Bowl,Plate") throw new Error("the owner sees something different");

    // A page type the owner chooses counts, with the plan that allows it.
    await db.query("update organisations set page_layout = 'retail' where id = $1", [plumber]);
    if (!(await names()).includes("Tap")) throw new Error("a page set as a shop is missing");
    // The switches don't touch it; an unpublished page, or a plan without products, does.
    await asOwner();
    await db.query("update feature_flags set enabled = false where key in ('module.for_sale', 'module.freebay')");
    await db.query("update organisations set directory_status = 'suspended' where id = $1", [big]);
    await db.query("delete from subscriptions where organisation_id = $1", [small]);
    await as("anon");
    if (await names() !== "Tap") throw new Error(await names());
  });

  await test("a cafe filed under Eat and drink gets a menu, and web designers get packages", async () => {
    await as("anon");
    const rows = (await db.query("select slug, page_layout from categories where (module = 'eat_drink' and slug = 'cafes') or slug in ('web-design', 'it-web')")).rows;
    const got = Object.fromEntries(rows.map((r) => [r.slug, r.page_layout]));
    if (got.cafes !== "food" || got["web-design"] !== "packages" || got["it-web"] !== "services") throw new Error(JSON.stringify(got));
  });

  await test("communities, wards and the ward map come from official data and are public", async () => {
    await as("anon", null);
    const n = (await db.query("select count(*)::int n from communities")).rows[0].n;
    const w = (await db.query("select count(*)::int n, sum(seats)::int s from county_wards")).rows[0];
    if (n !== 40 || w.n !== 14 || w.s !== 35) throw new Error(`${n} communities, ${w.n} wards, ${w.s} seats`);
    const split = (await db.query("select w.slug, cw.part_en from community_wards cw join county_wards w on w.id = cw.ward_id join communities c on c.id = cw.community_id where c.slug = 'holyhead' order by 1")).rows;
    if (split.map((r) => r.slug).join() !== "parc-ar-mynydd,tref-cybi,ynys-gybi" || split.some((r) => !r.part_en)) throw new Error(JSON.stringify(split));
    if ((await db.query("select count(*)::int n from communities c where not exists (select 1 from community_wards cw where cw.community_id = c.id)")).rows[0].n) throw new Error("community without a ward");
    const rhos = (await db.query("select c.slug from locations l join communities c on c.id = l.community_id where l.slug = 'rhosneigr'")).rows[0];
    if (rhos?.slug !== "llanfaelog") throw new Error(`Rhosneigr filed under ${rhos?.slug}`);
    const page = (await db.query("select community_page('holyhead') p")).rows[0].p;
    if (page.community.name_cy !== "Caergybi" || page.wards.length !== 3) throw new Error(JSON.stringify(page.community));
    if ((await db.query("select community_page('nowhere') p")).rows[0].p !== null) throw new Error("unknown slug returned a page");
    await expectError("update communities set name_en = 'Renamed' where slug = 'holyhead'", [], /permission denied/);
  });

  await test("only administrators import services, change councillors or council contacts", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const member = await createUser();
    const gp = JSON.stringify([
      { kind: "gp_surgery", source_ref: "gp/T1", name: "Test Surgery", lat: 53.2272, lon: -4.4937 },
      { kind: "gp_surgery", source_ref: "gp/T2", name: "Old Surgery", lat: 53.25, lon: -4.41 },
      { kind: "pharmacy", source_ref: "x", name: "Wrong kind", lat: 53.2, lon: -4.4 },
      { kind: "gp_surgery", source_ref: "gp/T3", name: "Nowhere" },
    ]);
    for (const [who, aal] of [[mod, "aal2"], [admin, "aal1"], [member, "aal1"]]) {
      await as("authenticated", who, aal);
      await expectError("select admin_import_community_services('datamap_wales', '{gp_surgery}', $1::jsonb)", [gp], /Administrator/);
      await expectError("insert into councillors (ward_id, name) select id, 'Fake Councillor' from county_wards limit 1", [], /row-level security|permission denied/);
    }
    await as("anon", null);
    await expectError("select admin_import_community_services('datamap_wales', '{gp_surgery}', $1::jsonb)", [gp], /permission denied/);
    await as("authenticated", admin, "aal2");
    let r = (await db.query("select admin_import_community_services('datamap_wales', '{gp_surgery}', $1::jsonb) r", [gp])).rows[0].r;
    if (r.added !== 2 || r.skipped !== 2) throw new Error(JSON.stringify(r));
    // A complete import that no longer lists a surgery switches it off instead of deleting it.
    r = (await db.query("select admin_import_community_services('datamap_wales', '{gp_surgery}', $1::jsonb, '{gp/T1}') r",
      [JSON.stringify([{ kind: "gp_surgery", source_ref: "gp/T1", name: "Test Surgery", lat: 53.2272, lon: -4.4937 }])])).rows[0].r;
    if (r.updated !== 1 || r.retired !== 1) throw new Error(JSON.stringify(r));
    await expectError("select admin_import_community_services('made_up', '{gp_surgery}', '[]'::jsonb)", [], /Unknown source/);
    const ward = (await db.query("select id from county_wards where slug = 'crigyll'")).rows[0].id;
    await db.query("insert into councillors (ward_id, name, party, checked_at) values ($1, 'Test Councillor', 'Independent', current_date)", [ward]);
    await db.query("update communities set council_website = 'https://example.org', council_checked_at = current_date where slug = 'llanfaelog'");
    await as("anon", null);
    const page = (await db.query("select community_page('llanfaelog') p")).rows[0].p;
    const gps = page.nearby.filter((x) => x.kind === "gp_surgery").map((x) => x.name);
    if (!gps.includes("Test Surgery") || gps.includes("Old Surgery")) throw new Error(JSON.stringify(gps));
    if (!page.nearby.find((x) => x.name === "Test Surgery").inside) throw new Error("surgery should be inside Llanfaelog");
    if (page.wards[0].councillors[0]?.name !== "Test Councillor" || page.community.council_website !== "https://example.org") throw new Error(JSON.stringify(page.wards));
    await asOwner();
    if (!(await db.query("select 1 from audit_logs where entity_type = 'councillors' and action = 'insert'")).rowCount) throw new Error("councillor change not audited");
    if (!(await db.query("select 1 from audit_logs where action = 'community_services_import'")).rowCount) throw new Error("import not audited");
  });

  await test("local help is public, complete in both languages and changed only by administrators", async () => {
    await as("anon", null);
    const lines = (await db.query("select * from help_lines")).rows;
    if (lines.length < 15) throw new Error(`${lines.length} helplines`);
    const sam = lines.find((l) => l.slug === "samaritans");
    if (sam?.telephone !== "116 123") throw new Error(JSON.stringify(sam));
    for (const l of lines) if (!l.hours_en !== !l.hours_cy || !l.notice_en !== !l.notice_cy || (l.notice_en && !l.notice_until)) throw new Error(`${l.slug} is half translated or has an endless notice`);
    await expectError("update help_lines set telephone = '0900 000000'", [], /permission denied/);
    const page = (await db.query("select community_page('beaumaris') p")).rows[0].p;
    const count = (k) => page.nearby.filter((x) => x.kind === k).length;
    if (count("advice") !== 3 || count("food_bank") !== 2 || count("defibrillator") !== 5) throw new Error(JSON.stringify(page.nearby.map((x) => x.kind)));
    const member = await createUser();
    const mod = await makeStaff("moderator");
    const admin = await makeStaff("admin");
    const insert = "insert into help_lines (slug, topic, name_en, name_cy, about_en, about_cy, telephone, source_url) values ('test-line', 'talk', 'Test', 'Prawf', 'a', 'b', '0100 000', 'https://example.org')";
    for (const [who, aal] of [[member, "aal1"], [mod, "aal2"], [admin, "aal1"]]) {
      await as("authenticated", who, aal);
      await expectError(insert, [], /row-level security/);
      if ((await db.query("update help_lines set telephone = '0900 000000'")).rowCount) throw new Error("a non-administrator changed a helpline");
    }
    await as("authenticated", admin, "aal2");
    await db.query(insert);
    await db.query("update help_lines set active = false where slug = 'test-line'");
    await expectError("insert into help_lines (slug, topic, name_en, name_cy, about_en, about_cy, source_url) values ('no-way', 'talk', 'Test', 'Prawf', 'a', 'b', 'https://example.org')", [], /help_line_reachable/);
    await as("anon", null);
    if ((await db.query("select 1 from help_lines where slug = 'test-line'")).rowCount) throw new Error("hidden helpline is public");
    await asOwner();
    if (!(await db.query("select 1 from audit_logs where entity_type = 'help_lines' and action = 'update'")).rowCount) throw new Error("helpline change not audited");
  });

  await test("every community has sourced history in both languages, changed only by administrators", async () => {
    await as("anon", null);
    const bare = (await db.query(`select c.slug from communities c
      where (select count(*) from history_entries e where e.community_id = c.id) < 3
         or not exists (select 1 from history_links l where l.community_id = c.id)`)).rows;
    if (bare.length) throw new Error(`too little history for ${bare.map((r) => r.slug).join(", ")}`);
    if (!(await db.query("select 1 from history_links where community_id is null")).rowCount) throw new Error("no island-wide links");
    const member = await createUser();
    const mod = await makeStaff("moderator");
    const admin = await makeStaff("admin");
    const entry = `insert into history_entries (community_id, when_en, when_cy, title_en, title_cy, body_en, body_cy, source_name, source_url)
      select id, '1900', '1900', 'Test entry', 'Prawf', 'Test', 'Prawf', 'Test', 'https://example.org' from communities where slug = 'amlwch'`;
    const link = "insert into history_links (name_en, name_cy, about_en, about_cy, url) values ('Test link', 'Prawf', 'a', 'b', 'https://example.org')";
    await as("anon", null);
    for (const sql of [entry, link]) await expectError(sql, [], /permission denied/);
    for (const [who, aal] of [[member, "aal1"], [mod, "aal2"], [admin, "aal1"]]) {
      await as("authenticated", who, aal);
      for (const sql of [entry, link]) await expectError(sql, [], /row-level security/);
      for (const table of ["history_entries", "history_links"]) {
        if ((await db.query(`update ${table} set active = false where active`)).rowCount) throw new Error(`a non-administrator changed ${table}`);
      }
    }
    await as("authenticated", admin, "aal2");
    for (const sql of [entry, link]) await db.query(sql);
    await expectError(link.replace("https://example.org", "javascript:alert(1)"), [], /check constraint/);
    await db.query("update history_entries set active = false where title_en = 'Test entry'");
    await db.query("update history_links set active = false where name_en = 'Test link'");
    await as("anon", null);
    if ((await db.query("select 1 from history_entries where title_en = 'Test entry' union all select 1 from history_links where name_en = 'Test link'")).rowCount) throw new Error("hidden history is public");
    await asOwner();
    for (const table of ["history_entries", "history_links"]) {
      if (!(await db.query("select 1 from audit_logs where entity_type = $1 and action = 'update'", [table])).rowCount) throw new Error(`${table} change not audited`);
    }
  });

  await test("Learn Welsh links are public until their last day and changed only by administrators", async () => {
    await as("anon", null);
    const kinds = (await db.query("select distinct kind from welsh_resources")).rows.map((r) => r.kind).sort().join();
    if (kinds !== "class,family,history,listen,online,tool,video") throw new Error(`missing groups: ${kinds}`);
    const add = (name, until) => `insert into welsh_resources (kind, cost, name_en, name_cy, about_en, about_cy, url, show_until)
      values ('class', 'free', '${name}', 'Prawf', 'Test', 'Prawf', 'https://example.org', ${until})`;
    await expectError(add("Test past", "null"), [], /permission denied/);
    const member = await createUser();
    const mod = await makeStaff("moderator");
    const admin = await makeStaff("admin");
    for (const [who, aal] of [[member, "aal1"], [mod, "aal2"], [admin, "aal1"]]) {
      await as("authenticated", who, aal);
      await expectError(add("Test past", "null"), [], /row-level security/);
      if ((await db.query("update welsh_resources set active = false where active")).rowCount) throw new Error("a non-administrator changed a link");
    }
    await as("authenticated", admin, "aal2");
    await db.query(add("Test past", "current_date - 1"));
    await db.query(add("Test today", "current_date"));
    await db.query(add("Test hidden", "null"));
    await db.query("update welsh_resources set active = false where name_en = 'Test hidden'");
    await expectError(add("Test bad", "null").replace("https://example.org", "javascript:alert(1)"), [], /check constraint/);
    await as("anon", null);
    const seen = (await db.query("select name_en from welsh_resources where name_en like 'Test %'")).rows.map((r) => r.name_en).join();
    if (seen !== "Test today") throw new Error(`public sees: ${seen}`);
    await asOwner();
    if (!(await db.query("select 1 from audit_logs where entity_type = 'welsh_resources' and action = 'update'")).rowCount) throw new Error("link change not audited");
  });

  await test("hidden gems stay private until an administrator approves them, and old prices aren't shown", async () => {
    const list = async () => (await db.query("select explore_spots_list() l")).rows[0].l;
    await as("anon", null);
    const shown = await list();
    if (shown.length < 15 || shown.some((s) => s.kind === "gem")) throw new Error(`unexpected list: ${shown.map((s) => s.slug)}`);
    if ((await db.query("select 1 from explore_spots where status <> 'approved'")).rowCount) throw new Error("a waiting gem is public");
    if (!shown.find((s) => s.slug === "beaumaris-castle").entry.en) throw new Error("a current price is missing");
    await expectError("update explore_spots set status = 'approved'", [], /permission denied/);
    await expectError("select admin_explore_spots()", [], /permission denied/);
    const member = await createUser();
    const mod = await makeStaff("moderator");
    const admin = await makeStaff("admin");
    for (const [who, aal] of [[member, "aal1"], [mod, "aal2"], [admin, "aal1"]]) {
      await as("authenticated", who, aal);
      if ((await db.query("update explore_spots set status = 'approved' where slug = 'penrhos-feilw'")).rowCount) throw new Error("a non-administrator approved a gem");
      await expectError("select admin_explore_spots()", [], /Administrator access/);
    }
    await as("authenticated", admin, "aal2");
    const before = (await db.query("select admin_dashboard() d")).rows[0].d;
    await db.query("update explore_spots set status = 'approved' where slug = 'penrhos-feilw'");
    await db.query("update explore_spots set parking_checked = current_date - 100 where slug = 'benllech'");
    await db.query("update explore_spots set parking_checked = current_date - 200, entry_until = current_date - 1 where slug = 'beaumaris-castle'");
    const after = (await db.query("select admin_dashboard() d")).rows[0].d;
    if (after.gems_waiting !== before.gems_waiting - 1) throw new Error("the count of gems didn't fall");
    const due = (await db.query("select admin_explore_spots() l")).rows[0].l.filter((s) => s.due).map((s) => s.slug);
    if (!due.includes("benllech") || !due.includes("beaumaris-castle") || after.explore_prices_due !== due.length) throw new Error(`due: ${due}`);
    await expectError("update explore_spots set entry_url = null where slug = 'beaumaris-castle'", [], /explore_entry_sourced/);
    await as("anon", null);
    const now = await list();
    if (!now.some((s) => s.slug === "penrhos-feilw")) throw new Error("the approved gem isn't shown");
    const castle = now.find((s) => s.slug === "beaumaris-castle");
    if (castle.entry.en || castle.parking.en || !castle.entry.url) throw new Error("an old price is still shown");
    if (!now.find((s) => s.slug === "benllech").parking.en) throw new Error("a price due for a check was hidden too soon");
    await asOwner();
    if (!(await db.query("select 1 from audit_logs where entity_type = 'explore_spots' and action = 'update'")).rowCount) throw new Error("the approval wasn't audited");
  });

  await test("every village is filed under the community it sits in", async () => {
    const wrong = (await db.query(`select l.slug from locations l left join communities c on c.id = l.community_id
      where l.on_anglesey and l.kind in ('town', 'village')
        and (c.id is null or (l.point is not null and not extensions.st_covers(c.boundary, l.point)))`)).rows;
    if (wrong.length) throw new Error(wrong.map((r) => r.slug).join(", "));
    const bare = (await db.query("select slug from communities c where not exists (select 1 from locations l where l.community_id = c.id)")).rows;
    if (bare.length) throw new Error(`no places in ${bare.map((r) => r.slug).join(", ")}`);
    const names = (await db.query("select community_page('mechell') p")).rows[0].p.places.map((p) => p.name_en);
    if (!names.includes("Llanfechell") || !names.includes("Carreglefn")) throw new Error(names.join(", "));
    const terms = (await db.query("select feeds_place_terms() t")).rows[0].t;
    if (terms.some((t) => ["Star", "Bethel", "Llantrisant"].includes(t.term))) throw new Error("a common name files news");
    if (terms.find((t) => t.term === "Gwalchmai")?.community !== "trewalchmai") throw new Error("Gwalchmai news isn't filed");
    await db.query("set local role anon");
    await expectError("insert into locations (slug, name_en, name_cy, kind) values ('x', 'X', 'X', 'village')", [], /permission denied|row-level security/);
  });

  await test("police teams count only where their area really overlaps the community", async () => {
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    // A square well inside Llangefni, and a thin strip that only grazes it.
    const inside = { type: "Polygon", coordinates: [[[-4.33, 53.25], [-4.29, 53.25], [-4.29, 53.27], [-4.33, 53.27], [-4.33, 53.25]]] };
    const graze = { type: "Polygon", coordinates: [[[-4.45, 53.30], [-4.20, 53.30], [-4.20, 53.3005], [-4.45, 53.3005], [-4.45, 53.30]]] };
    await db.query("select admin_import_community_services('police_uk', '{police_team}', $1::jsonb)", [JSON.stringify([
      { kind: "police_team", source_ref: "north-wales/T1", name: "Inside Team", lat: 53.26, lon: -4.31, area: inside, details: { officers: [] } },
      { kind: "police_team", source_ref: "north-wales/T2", name: "Grazing Team", lat: 53.3, lon: -4.3, area: graze, details: {} },
    ])]);
    await as("anon", null);
    const names = (await db.query("select community_page('llangefni') p")).rows[0].p.police.map((p) => p.name);
    if (!names.includes("Inside Team") || names.includes("Grazing Team")) throw new Error(JSON.stringify(names));
  });

  await test("feed sources, runs and the bots' operations are for administrators or the schedule only", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const member = await createUser();
    await as("anon", null);
    await expectError("select count(*) from feed_sources", [], /permission denied/);
    await expectError("select feeds_due()", [], /Not allowed/);
    await expectError("select feeds_ingest(gen_random_uuid(), '{\"status\":\"ok\"}', 'guess')", [], /Not allowed/);
    await expectError("select * from app.feed_schedule", [], /permission denied/);
    for (const [who, aal] of [[mod, "aal2"], [admin, "aal1"], [member, "aal1"]]) {
      await as("authenticated", who, aal);
      if ((await db.query("select count(*)::int n from feed_sources")).rows[0].n !== 0) throw new Error("non-admin read feed sources");
      await expectError("select feeds_due()", [], /Not allowed/);
      await expectError("select admin_feed_status()", [], /Administrator/);
      await expectError("insert into feed_sources (name, kind, url, content) values ('X', 'rss', 'https://example.org/x', 'news')", [], /row-level security/);
    }
    await as("authenticated", admin, "aal2");
    const due = (await db.query("select feeds_due() d")).rows[0].d;
    if (due.length !== 4) throw new Error(`${due.length} starting feeds due`);
    await expectError("insert into feed_sources (name, kind, url, content) values ('Bad', 'ical', 'https://example.org/n', 'news')", [], /feed_kind_matches_content/);
    await expectError("insert into feed_sources (name, kind, url, content) values ('Bad', 'rss', 'http://example.org/n', 'news')", [], /check/);
    const status = (await db.query("select admin_feed_status() s")).rows[0].s;
    if (status.enabled || status.scheduling_available) throw new Error(JSON.stringify(status));
    await expectError("select admin_set_feed_schedule(true, 'https://x.supabase.co/functions/v1/fetch-feeds')", [], /pg_cron/);
    // With the schedule on, the shared secret lets the Edge Function in without a user.
    await asOwner();
    await db.query("update app.feed_schedule set enabled = true, secret = 's3cret-value'");
    await as("anon", null);
    await expectError("select feeds_due('wrong')", [], /Not allowed/);
    if ((await db.query("select jsonb_array_length(feeds_due('s3cret-value')) n")).rows[0].n !== 4) throw new Error("schedule secret refused");
  });

  await test("feed news publishes with its source, review words hold items, and staff decisions stick", async () => {
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    const src = (await db.query("select id from feed_sources where name like 'North Wales Live%'")).rows[0].id;
    const items = (extra = []) => JSON.stringify({ status: "ok", etag: "W/1", items: [
      { ref: "a1", title: "Holyhead lifeboat crew honoured", summary: "Volunteers recognised.", link: "https://news.example/a1", community: "holyhead" },
      { ref: "a2", title: "Man charged with abuse offences", summary: "Court hearing.", link: "https://news.example/a2" },
      { ref: "a3", title: "x" },
      ...extra,
    ] });
    let r = (await db.query("select feeds_ingest($1, $2) r", [src, items()])).rows[0].r;
    if (r.added !== 2 || r.held !== 1 || r.skipped !== 1) throw new Error(JSON.stringify(r));
    if ((await db.query("select etag from feed_sources where id = $1", [src])).rows[0].etag !== "W/1") throw new Error("etag not kept");
    await as("anon", null);
    let list = (await db.query("select updates_list() l")).rows[0].l;
    if (list.length !== 1 || list[0].source_name !== "North Wales Live – Anglesey" || list[0].community?.slug !== "holyhead" || list[0].body_en) throw new Error(JSON.stringify(list));
    // Running again changes nothing; a reworded headline updates in place.
    await as("authenticated", admin, "aal2");
    r = (await db.query("select feeds_ingest($1, $2) r", [src, items()])).rows[0].r;
    if (r.added !== 0 || r.updated !== 0) throw new Error(JSON.stringify(r));
    // The held item is approved by a moderator through the shared queue.
    const mod = await makeStaff("moderator");
    await as("authenticated", mod, "aal2");
    const q = (await db.query("select id, reasons from moderation_queue where content_kind = 'update' and status = 'pending'")).rows;
    if (q.length !== 1 || q[0].reasons[0] !== "feed:review_term") throw new Error(JSON.stringify(q));
    await db.query("select moderation_decide($1, 'approved')", [q[0].id]);
    // A hidden item stays hidden when the feed repeats it.
    const a1 = (await db.query("select id from community_updates where source_ref = 'a1'")).rows[0].id;
    await expectError("select moderation_hide_update($1, '')", [a1], /reason/i);
    await db.query("select moderation_hide_update($1, 'Duplicate of an official notice')", [a1]);
    await as("authenticated", admin, "aal2");
    await db.query("select feeds_ingest($1, $2)", [src, JSON.stringify({ status: "ok", items: [{ ref: "a1", title: "Holyhead lifeboat crew honoured again" }] })]);
    await as("anon", null);
    list = (await db.query("select updates_list() l")).rows[0].l;
    if (list.length !== 1 || list[0].title_en !== "Man charged with abuse offences") throw new Error(JSON.stringify(list.map((x) => x.title_en)));
    await as("authenticated", admin, "aal2");
    const runs = (await db.query("select trigger, status from feed_runs where source_id = $1", [src])).rows;
    if (runs.length !== 3 || runs[0].trigger !== "admin") throw new Error(JSON.stringify(runs));
  });

  await test("a failing feed records the error and pauses itself after repeated failures", async () => {
    const admin = await makeStaff("admin");
    await asOwner();
    await db.query("update site_settings set value = '3' where key = 'feeds.pause_after_failures'");
    await as("authenticated", admin, "aal2");
    const src = (await db.query("select id from feed_sources where name like 'BBC%'")).rows[0].id;
    for (let i = 0; i < 3; i++) await db.query("select feeds_ingest($1, '{\"status\":\"error\",\"error\":\"feeds.example returned 500\"}')", [src]);
    const s = (await db.query("select active, consecutive_failures, last_error from feed_sources where id = $1", [src])).rows[0];
    if (s.active || s.consecutive_failures !== 3 || !s.last_error.includes("500")) throw new Error(JSON.stringify(s));
    if ((await db.query("select jsonb_array_length(feeds_due()) n")).rows[0].n !== 3) throw new Error("paused feed still due");
  });

  await test("alerts end on their own, and only alert feeds reach the homepage", async () => {
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    const met = (await db.query("select id from feed_sources where name like 'Met Office%'")).rows[0].id;
    await db.query("select feeds_ingest($1, $2)", [met, JSON.stringify({ status: "ok", items: [{ ref: "w1", title: "Yellow warning of wind", summary: "Strong winds", link: "https://www.metoffice.gov.uk/x" }] })]);
    await db.query("insert into community_updates (kind, title_en, status, published_at, ends_at) values ('announcement', 'Old notice', 'published', now() - interval '3 days', now() - interval '1 day')");
    await db.query("insert into community_updates (kind, title_en, status) values ('announcement', 'Draft notice', 'pending_review')");
    await as("anon", null);
    const alerts = (await db.query("select homepage_alerts() a")).rows[0].a;
    if (alerts.length !== 1 || alerts[0].kind !== "alert" || !alerts[0].ends_at) throw new Error(JSON.stringify(alerts));
    const titles = (await db.query("select title_en from community_updates")).rows.map((r) => r.title_en);
    if (titles.includes("Old notice") || titles.includes("Draft notice")) throw new Error(JSON.stringify(titles));
    const member = await createUser();
    await as("authenticated", member);
    await expectError("insert into community_updates (kind, title_en, status) values ('announcement', 'Fake', 'published')", [], /row-level security/);
  });

  await test("members' events wait for a moderator, then show with their repeating dates", async () => {
    const member = await createUser();
    const ev = (o = {}) => JSON.stringify({
      title_en: "Beaumaris farmers market", summary_en: "Local produce", category: "market",
      starts_at: new Date(Date.now() + 2 * 86400000).toISOString(), recurrence: "weekly", community: "beaumaris", is_free: true, ...o,
    });
    await as("anon", null);
    await expectError("select event_save(null, $1)", [ev()], /permission denied/);
    await as("authenticated", member);
    await expectError("insert into events (title_en, starts_at) values ('Direct', now())", [], /permission denied/);
    await expectError("select event_save(null, $1)", [ev({ community: "atlantis" })], /community/);
    await expectError("select event_save(null, $1)", [ev({ starts_at: "2020-01-01T10:00:00Z" })], /future/);
    const saved = (await db.query("select event_save(null, $1) r", [ev()])).rows[0].r;
    if (saved.moderation !== "awaiting_approval") throw new Error(JSON.stringify(saved));
    if ((await db.query("select event_page($1) p", [saved.id])).rows[0].p?.mine !== true) throw new Error("owner cannot see own event");
    await as("anon", null);
    if ((await db.query("select event_page($1) p", [saved.id])).rows[0].p !== null) throw new Error("pending event is public");
    const mod = await makeStaff("moderator");
    await as("authenticated", mod, "aal2");
    const q = (await db.query("select id from moderation_queue where event_id = $1 and status = 'pending'", [saved.id])).rows[0].id;
    await db.query("select moderation_decide($1, 'approved')", [q]);
    await as("anon", null);
    const list = (await db.query("select events_list(now(), now() + interval '30 days', null, 'beaumaris') l")).rows[0].l;
    if (list.length < 4 || list.some((e) => e.id !== saved.id) || list[0].community.slug !== "beaumaris") throw new Error(`${list.length} dates`);
    const gap = (new Date(list[1].occ_start) - new Date(list[0].occ_start)) / 86400000;
    if (Math.round(gap) !== 7) throw new Error(`gap ${gap}`);
    if ((await db.query("select events_list(now(), now() + interval '30 days', 'sport', 'beaumaris') l")).rows[0].l.length !== 0) throw new Error("category filter");
    await expectError("select events_list(now(), now() + interval '400 days')", [], /shorter/);
    const page = (await db.query("select event_page($1) p", [saved.id])).rows[0].p;
    if (page.next.length !== 6 || page.submitted_by !== undefined || page.mine) throw new Error(JSON.stringify(page.next));
    // Editing a published event sends it back to a moderator; featuring is for administrators.
    await as("authenticated", member);
    const again = (await db.query("select event_save($1, $2) r", [saved.id, ev({ title_en: "Beaumaris market" })])).rows[0].r;
    if (again.moderation !== "awaiting_approval") throw new Error(JSON.stringify(again));
    await expectError("select admin_set_event_featured($1, true)", [saved.id], /Administrator/);
    const other = await createUser();
    await as("authenticated", other);
    await expectError("select event_save($1, $2)", [saved.id, ev()], /not found/);
    await expectError("select event_withdraw($1)", [saved.id], /not found/);
  });

  await test("suspended members cannot list events, and removal by staff is recorded", async () => {
    const member = await createUser();
    await asOwner();
    await db.query("update site_settings set value = jsonb_set(value, '{module_approval,event}', 'false') where key = 'moderation.policy'");
    await as("authenticated", member);
    const ev = JSON.stringify({ title_en: "Quiz night", starts_at: new Date(Date.now() + 86400000).toISOString() });
    const r = (await db.query("select event_save(null, $1) r", [ev])).rows[0].r;
    if (r.moderation !== "published") throw new Error(JSON.stringify(r));
    const mod = await makeStaff("moderator");
    await as("authenticated", mod, "aal2");
    await db.query("select moderation_remove_event($1, 'Not a real event')", [r.id]);
    if (!(await db.query("select 1 from moderation_actions where action = 'remove_event' and event_id = $1", [r.id])).rowCount) throw new Error("not recorded");
    await asOwner();
    await db.query("update user_moderation_settings set status = 'suspended', reason = 'test' where user_id = $1", [member]);
    await as("authenticated", member);
    await expectError("select event_save(null, $1)", [ev], /cannot/);
  });

  await test("calendar feeds add events, mark cancellations, and keep repeating rules", async () => {
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    const src = (await db.query("insert into feed_sources (name, kind, url, content, publish_mode, default_category) values ('Test hall', 'ical', 'https://hall.example/cal.ics', 'events', 'auto', 'arts') returning id")).rows[0].id;
    const start = new Date(Date.now() + 3 * 86400000).toISOString();
    const result = (cancelled) => JSON.stringify({ status: "ok", items: [
      { ref: "uid-1", title: "Film night", starts_at: start, recurrence: "monthly_weekday", recurrence_until: "2027-12-31", venue: "Village hall", cancelled },
      { ref: "uid-2", title: "No start" },
    ] });
    let r = (await db.query("select feeds_ingest($1, $2) r", [src, result(false)])).rows[0].r;
    if (r.added !== 1 || r.skipped !== 1) throw new Error(JSON.stringify(r));
    r = (await db.query("select feeds_ingest($1, $2) r", [src, result(true)])).rows[0].r;
    if (r.updated !== 1) throw new Error(JSON.stringify(r));
    await as("anon", null);
    const e = (await db.query("select category, status, recurrence, source_name, origin from events where source_ref = 'uid-1'")).rows[0];
    if (e.category !== "arts" || e.status !== "cancelled" || e.recurrence !== "monthly_weekday" || e.source_name !== "Test hall" || e.origin !== "genuine") throw new Error(JSON.stringify(e));
  });

  await test("Soup & Song is on What's On for everyone, without personal phone numbers", async () => {
    await as("anon", null);
    const list = (await db.query("select events_list('2027-01-08', '2027-01-09', null, 'amlwch') l")).rows[0].l;
    if (list.length !== 1) throw new Error(`listed: ${list.length}`);
    const e = (await db.query("select event_page($1) r", [list[0].id])).rows[0].r;
    if (new Date(e.starts_at).toISOString() !== "2027-01-08T19:00:00.000Z" || e.price_text !== "£15" || e.community?.slug !== "amlwch") throw new Error(JSON.stringify(e));
    if (/07\d{9}/.test(JSON.stringify(e).replace(/\s/g, ""))) throw new Error("phone number");
  });

  await test("The Islander's page stays hidden until it is switched on, and only administrators can fill it in", async () => {
    const admin = await makeStaff("admin");
    const moderator = await makeStaff("moderator");
    const member = await createUser();
    const read = async () => (await db.query("select magazine_page() p")).rows[0].p;
    const addShop = "insert into magazine_stockists (name, place) values ('Siop Prawf', 'Llangefni')";
    await as("anon", null);
    if (await read() !== null) throw new Error("visible while off");
    for (const table of ["magazine", "magazine_editions", "magazine_stockists"]) await expectError(`select 1 from ${table}`, [], /permission denied/);
    for (const [uid, aal] of [[member, "aal1"], [moderator, "aal2"], [admin, "aal1"]]) {
      await as("authenticated", uid, aal);
      await expectError(addShop, [], /row-level security/);
      await expectError("insert into storage.objects (bucket_id, name) values ('magazine-covers', 'x.jpg')", [], /row-level security/);
      if ((await db.query("update magazine set price_pence = 1")).rowCount) throw new Error("changed the price");
      if ((await db.query("select 1 from magazine_editions")).rowCount) throw new Error("read the table");
    }
    await as("authenticated", admin, "aal2");
    await db.query(addShop);
    await expectError("update magazine set instagram_url = 'https://example.test/islander'", [], /check constraint/);
    await expectError("update magazine set email = 'not an address'", [], /check constraint/);
    await db.query("update magazine set email = 'islander@example.test', wording = '{\"en\": {\"buyTitle\": \"Find a copy\"}}'");
    await expectError("update magazine_editions set cover_path = gen_random_uuid() || '/' || gen_random_uuid() || '.jpg' where volume = 1", [], /own_folder/);
    await db.query("update magazine set instagram_url = 'https://www.instagram.com/example', photo_path = 'page/' || gen_random_uuid() || '.jpg'");
    await db.query("update magazine_editions set due_month = '2020-01-01' where volume = 3");
    await db.query("update magazine_editions set status = 'sold_out' where volume = 1");
    await expectError("update magazine_editions set status = 'gone' where volume = 2", [], /check constraint/);
    await db.query("insert into magazine_editions (volume, year, due_month) values (4, 2028, '2099-02-01')");
    await db.query("update feature_flags set enabled = true where key = 'module.islander'");
    await as("anon", null);
    const page = await read();
    if (page.editions.map((e) => `${e.volume} ${e.status}`).join() !== "4 coming,3 coming,2 in_shops,1 sold_out") throw new Error(JSON.stringify(page.editions));
    if (page.editions[0].due_month !== "2099-02-01" || page.editions[1].due_month !== null) throw new Error("a month gone by is shown");
    if (page.price_pence !== 500 || page.stockists[0]?.name !== "Siop Prawf" || !page.photo_path || page.email !== "islander@example.test" || page.wording.en.buyTitle !== "Find a copy") throw new Error(JSON.stringify(page));
  });

  await test("only administrators add event posters, with permission recorded, and visitors never see the note", async () => {
    const admin = await makeStaff("admin");
    const moderator = await makeStaff("moderator");
    const member = await createUser();
    await asOwner();
    const ev = (await db.query("select id from events where title_en like 'Soup & Song%'")).rows[0].id;
    const waiting = (await db.query("select id from events where moderation = 'awaiting_approval' limit 1")).rows[0].id;
    const path = (event) => `${event}/${crypto.randomUUID()}.jpg`;
    const small = (p) => p.replace(".jpg", "-small.jpg");
    const first = path(ev);
    const file = "insert into storage.objects (bucket_id, name) values ('event-posters', $1)";
    const set = "select admin_event_poster_set($1, $2, $3, $4) old";
    await as("anon", null);
    await expectError(set, [ev, first, "Yes by phone", null], /permission denied/);
    await expectError("select * from event_posters", [], /permission denied/);
    await expectError(file, [first], /row-level security/);
    for (const [uid, aal] of [[member, "aal1"], [moderator, "aal2"], [admin, "aal1"]]) {
      await as("authenticated", uid, aal);
      await expectError(set, [ev, first, "Yes by phone", null], /Administrator/);
      await expectError(file, [first], /row-level security/);
      await expectError("insert into event_posters (event_id, storage_path, permission_note) values ($1, $2, 'Yes by phone')", [ev, first], /permission denied/);
    }
    await as("authenticated", admin, "aal2");
    await expectError(set, [ev, first, "  ", null], /Record who gave permission/);
    await expectError(set, [ev, path(waiting), "Yes by phone", null], /own event/);
    await expectError(set, [waiting, path(waiting), "Yes by phone", null], /Only published/);
    await db.query(file, [first]);
    await db.query(file, [small(first)]);
    if ((await db.query(set, [ev, first, "Yes from the test organiser by email", "Test Printers"])).rows[0].old !== null) throw new Error("old path");

    await as("authenticated", member);
    if ((await db.query("select 1 from event_posters")).rowCount) throw new Error("a member can read the permission notes");
    await as("anon", null);
    const [listed] = (await db.query("select events_list('2027-01-08', '2027-01-09', null, 'amlwch') l")).rows[0].l;
    const page = (await db.query("select event_page($1) p", [ev])).rows[0].p;
    for (const e of [listed, page]) {
      if (e.poster?.path !== first || e.poster.credit !== "Test Printers") throw new Error(JSON.stringify(e.poster));
      if (JSON.stringify(e).includes("test organiser")) throw new Error("the permission note is public");
    }

    // A new poster replaces the old one and hands back the old file to remove.
    await as("authenticated", admin, "aal2");
    const second = path(ev);
    if ((await db.query(set, [ev, second, "Yes by phone", ""])).rows[0].old !== first) throw new Error("old file not returned");
    await db.query(file, [second]);
    // Deleting the event keeps the record, so its files can still be found and removed.
    await asOwner();
    await db.query("delete from events where id = $1", [ev]);
    await as("authenticated", admin, "aal2");
    const left = (await db.query("select id, event_id from event_posters where storage_path = $1", [second])).rows[0];
    if (!left || left.event_id !== null) throw new Error("poster record lost with its event");
    await expectError("select admin_event_poster_remove($1)", [left.id], /could not be removed/);
    if ((await db.query("delete from storage.objects where bucket_id = 'event-posters' and name = $1", [second])).rowCount !== 1) throw new Error("file not removed");
    await db.query("select admin_event_poster_remove($1)", [left.id]);
    if ((await db.query("select 1 from event_posters where id = $1", [left.id])).rowCount) throw new Error("poster still there");
  });

  await test("organisers send pictures for their own events, and nothing shows until an administrator approves it", async () => {
    const admin = await makeStaff("admin");
    const moderator = await makeStaff("moderator");
    const [owner, other] = [await createUser(), await createUser()];
    await asOwner();
    await db.query("update feature_flags set enabled = true where key = 'module.events'");
    const ev = (await db.query("insert into events (title_en, starts_at, submitted_by, moderation) values ('Picture night', now() + interval '3 days', $1, 'published') returning id", [owner])).rows[0].id;
    const path = (folder) => `${folder}/${crypto.randomUUID()}.jpg`;
    const put = (bucket, name) => db.query("insert into storage.objects (bucket_id, name) values ($1, $2)", [bucket, name]);
    const gone = async (bucket, name) => (await db.query("delete from storage.objects where bucket_id = $1 and name = $2 returning id", [bucket, name])).rowCount === 1;
    const putSql = "insert into storage.objects (bucket_id, name) values ($1, $2)";
    const submit = "select event_picture_submit($1, $2, $3, $4) old";
    const decide = "select admin_event_picture_decide($1, $2, $3, $4, $5) old";
    const mine = async () => (await db.query("select event_picture_mine($1) m", [ev])).rows[0].m;
    const shown = async () => { await as("anon", null); return (await db.query("select event_page($1) p", [ev])).rows[0].p.poster; };
    const waiting = async () => { await as("authenticated", admin, "aal2"); return (await db.query("select admin_dashboard() d")).rows[0].d.event_pictures_waiting; };
    const before = await waiting();

    const first = path(owner);
    await as("anon", null);
    await expectError(submit, [ev, first, true, null], /permission denied/);
    await expectError(putSql, ["event-pictures", first], /row-level security/);
    await as("authenticated", owner);
    await expectError(putSql, ["event-pictures", path(other)], /row-level security/);
    await expectError(putSql, ["event-posters", path(ev)], /row-level security/);
    await expectError(submit, [ev, first, true, null], /did not upload/);
    await put("event-pictures", first);
    await expectError(submit, [ev, first, false, null], /right to use/);
    await expectError("insert into event_picture_requests (event_id, user_id, storage_path, rights_confirmed_at) values ($1, $2, $3, now())", [ev, owner, first], /permission denied/);
    await db.query(submit, [ev, first, true, "Test Artist"]);
    await expectError(decide, [ev, first, true, path(ev), null], /Administrator/);

    await as("authenticated", other);
    const theirs = path(other);
    await put("event-pictures", theirs);
    await expectError(submit, [ev, theirs, true, null], /not found/);
    await expectError("select event_picture_cancel($1)", [ev], /not found/);
    await expectError("select event_picture_remove($1)", [ev], /not found/);
    if (await mine() !== null || (await db.query("select 1 from event_picture_requests")).rowCount) throw new Error("another member sees the request");
    if ((await db.query("select 1 from storage.objects where name = $1", [first])).rowCount || await gone("event-pictures", first)) throw new Error("another member reaches the waiting file");
    if (await shown() !== null) throw new Error("shown before approval");
    if (await waiting() !== before + 1) throw new Error("not on the dashboard");

    // Turned down with a reason; the organiser sees it and sends another.
    const request = (await db.query("select id from event_picture_requests where event_id = $1", [ev])).rows[0].id;
    await expectError(decide, [request, first, false, null, " "], /Tell the organiser/);
    await as("authenticated", moderator, "aal2");
    await expectError(decide, [request, first, true, path(ev), null], /Administrator/);
    await as("authenticated", admin, "aal2");
    await db.query(decide, [request, first, false, null, "Too blurred to read"]);
    await as("authenticated", owner);
    if ((await mine()).request.note !== "Too blurred to read") throw new Error("reason not shown");
    const second = path(owner);
    await put("event-pictures", second);
    if ((await db.query(submit, [ev, second, true, "Test Artist"])).rows[0].old !== first) throw new Error("old file not returned");
    await gone("event-pictures", first);
    await as("authenticated", admin, "aal2");
    await expectError(decide, [request, first, true, path(ev), null], /has changed/);
    await expectError(decide, [request, second, true, path(other), null], /own event/);
    const live = path(ev);
    await put("event-posters", live);
    await db.query(decide, [request, second, true, live, null]);
    if (!await gone("event-pictures", second)) throw new Error("admin can't clear the waiting file");
    const note = (await db.query("select permission_note n from event_posters where event_id = $1", [ev])).rows[0].n;
    if (!/right to use/.test(note)) throw new Error(note);
    const poster = await shown();
    if (poster?.path !== live || poster.credit !== "Test Artist") throw new Error(JSON.stringify(poster));

    // A change waits while the approved picture stays up.
    await as("authenticated", owner);
    const third = path(owner);
    await put("event-pictures", third);
    await db.query(submit, [ev, third, true, null]);
    if ((await shown())?.path !== live) throw new Error("the approved picture went while a new one waits");
    await as("authenticated", owner);
    await expectError("select event_picture_cancel($1)", [ev], /could not be removed/);
    await gone("event-pictures", third);
    await db.query("select event_picture_cancel($1)", [ev]);
    await expectError("select event_picture_remove($1)", [ev], /could not be removed/);
    if (!await gone("event-posters", live)) throw new Error("organiser can't remove their own picture");
    await db.query("select event_picture_remove($1)", [ev]);
    if (await shown() !== null) throw new Error("still shown");

    await asOwner();
    await db.query("insert into user_moderation_settings (user_id, status, reason) values ($1, 'suspended', 'test') on conflict (user_id) do update set status = 'suspended', reason = 'test'", [owner]);
    await as("authenticated", owner);
    await expectError(putSql, ["event-pictures", path(owner)], /row-level security/);
  });

  await test("events from the first weekly search are public, linked to their organiser and in both languages", async () => {
    const added = (await db.query("select * from events where moderation = 'published' and submitted_by is null and organiser_url is not null")).rows;
    if (added.length !== 31) throw new Error(`added: ${added.length}`);
    const bad = added.filter((e) => !e.title_cy || !e.summary_en || !e.summary_cy || !e.community_id || !e.published_at || /07\d{9}|@/.test(JSON.stringify(e).replace(/\s/g, "")));
    if (bad.length) throw new Error(bad.map((e) => e.title_en).join());
    await as("anon", null);
    const list = (await db.query("select events_list('2027-03-17', '2027-03-18', null, 'llangefni') l")).rows[0].l;
    const e = (await db.query("select event_page($1) r", [list[0]?.id])).rows[0].r;
    if (list.length !== 1 || e.title_en !== "Te Angladd" || new Date(e.starts_at).toISOString() !== "2027-03-17T19:30:00.000Z" || !/Waiting list/.test(e.status_note)) throw new Error(JSON.stringify(e));
    // A long exhibition stays listed until its last day.
    const on = async (from, to) => (await db.query("select events_list($1, $2, 'culture', 'llangefni') l", [from, to])).rows[0].l.some((r) => /National Landscape/.test(r.title_en));
    if (!(await on("2027-02-28", "2027-03-01")) || (await on("2027-03-01", "2027-03-02"))) throw new Error("exhibition dates");
  });

  await test("events from organisers' pages wait for a tick, need permission, and come down when dropped", async () => {
    const admin = await makeStaff("admin");
    await as("anon", null);
    await expectError("select admin_decide_events('{}', '{}')", [], /permission denied/);
    await as("authenticated", await createUser());
    await expectError("select admin_decide_events(array[gen_random_uuid()])", [], /Administrator/);
    await as("authenticated", admin, "aal2");
    // The hand-checked dates are waiting, not public.
    const starters = (await db.query("select id from events where submitted_by is null and source_id is null and moderation = 'awaiting_approval'")).rows.map((r) => r.id);
    if (starters.length !== 9) throw new Error(`starters: ${starters.length}`);
    const ucheldre = (await db.query("select id, active, permission from feed_sources where reader = 'ucheldre'")).rows[0];
    if (ucheldre.active || ucheldre.permission !== "needed") throw new Error(JSON.stringify(ucheldre));
    await expectError("update feed_sources set active = true where id = $1", [ucheldre.id], /feed_needs_permission/);
    await expectError("update feed_sources set active = true, permission = 'granted' where id = $1", [ucheldre.id], /feed_permission_recorded/);
    await db.query("update feed_sources set active = true, permission = 'granted', permission_note = 'Box office, by phone' where id = $1", [ucheldre.id]);

    const day = (n) => new Date(Date.now() + n * 86400000).toISOString();
    const ingest = async (refs, complete = true) => (await db.query("select feeds_ingest($1, $2) r", [ucheldre.id, JSON.stringify({ status: "ok", complete,
      items: refs.map((ref) => ({ ref, title: `Event ${ref}`, starts_at: day(9), category: "music", price: "£5" })) })])).rows[0].r;
    let r = await ingest(["a", "b", "c"]);
    if (r.held !== 3) throw new Error(JSON.stringify(r));
    const ids = Object.fromEntries((await db.query("select source_ref, id from events where source_id = $1", [ucheldre.id])).rows.map((e) => [e.source_ref, e.id]));
    await expectError("select admin_decide_events($1, $1)", [[ids.a]], /both/);
    r = (await db.query("select admin_decide_events($1, $2) r", [[ids.a, ids.b, starters[0]], [ids.c]])).rows[0].r;
    if (r.added !== 3 || r.left_out !== 1) throw new Error(JSON.stringify(r));
    const state = async () => Object.fromEntries((await db.query("select source_ref, moderation from events where source_id = $1", [ucheldre.id])).rows.map((e) => [e.source_ref, e.moderation]));
    if ((await db.query("select category, price_text from events where id = $1", [ids.a])).rows[0].category !== "music") throw new Error("category");

    // Left out stays out; missing once changes nothing; missing for longer takes it down; back again puts it back.
    r = await ingest(["a", "c"]);
    if (r.added || r.gone || (await state()).b !== "published" || (await state()).c !== "rejected") throw new Error(JSON.stringify([r, await state()]));
    await asOwner();
    await db.query("update events set missing_since = now() - interval '2 days' where id = $1", [ids.b]);
    await as("authenticated", admin, "aal2");
    if ((await ingest(["a", "c"], false)).gone !== 0) throw new Error("an incomplete read took an event down");
    if ((await ingest(["a", "c"])).gone !== 1 || (await state()).b !== "removed") throw new Error(JSON.stringify(await state()));
    await ingest(["a", "b", "c"]);
    if ((await state()).b !== "published") throw new Error("not put back");

    // The same event from a second source is listed once.
    const other = (await db.query("insert into feed_sources (name, kind, url, content, publish_mode) values ('Other', 'ical', 'https://other.example/c.ics', 'events', 'auto') returning id")).rows[0].id;
    r = (await db.query("select feeds_ingest($1, $2) r", [other, JSON.stringify({ status: "ok", items: [{ ref: "x", title: "event A", starts_at: day(9) }] })])).rows[0].r;
    if (r.added !== 0 || r.skipped !== 1) throw new Error(JSON.stringify(r));
  });

  await test("places import is admin-only, keeps to the island and merges the same place from two sources", async () => {
    const member = await createUser();
    await as("authenticated", member);
    await expectError("select admin_import_places('fsa', '[]')", [], /Administrator/);
    await as("anon", null);
    await expectError("select admin_import_places('fsa', '[]')", [], /permission denied/);
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    const fsaRows = JSON.stringify([
      { source_ref: "9001", type: "pub", name: "The Test Arms", lat: 53.2565, lon: -4.3105, hygiene_rating: "4", hygiene_rating_date: "2025-01-01", postcode: "LL77 7AA" },
      { source_ref: "9002", type: "cafe", name: "Caernarfon Castle Cafe", lat: 53.1393, lon: -4.2768 },
      { source_ref: "9003", type: "restaurant", name: "X", lat: 53.25, lon: -4.31 },
    ]);
    let r = (await db.query("select admin_import_places('fsa', $1) r", [fsaRows])).rows[0].r;
    if (r.added !== 1 || r.skipped !== 2) throw new Error(JSON.stringify(r));
    const osmRows = JSON.stringify([
      { source_ref: "node/1", type: "pub", name: "Test Arms", lat: 53.2566, lon: -4.3104, opening_hours: "Mo-Su 12:00-23:00", cuisine: ["british"], facilities: { dogs: true } },
    ]);
    r = (await db.query("select admin_import_places('openstreetmap', $1) r", [osmRows])).rows[0].r;
    if (r.merged !== 1 || r.updated !== 1 || r.added !== 0) throw new Error(JSON.stringify(r));
    const p = (await db.query("select name, fsa_ref, osm_ref, hygiene_rating, opening_hours, community_id from places where fsa_ref = '9001'")).rows[0];
    if (p.osm_ref !== "node/1" || p.hygiene_rating !== "4" || p.opening_hours !== "Mo-Su 12:00-23:00" || !p.community_id) throw new Error(JSON.stringify(p));
    if (!(await db.query("select 1 from audit_logs where action = 'places_import' and entity_id = 'fsa'")).rowCount) throw new Error("import not audited");
    await as("anon", null);
    const list = (await db.query("select places_list('eat_drink', null, null, 'test', 'dogs') r")).rows[0].r;
    if (list.total !== 1 || list.rows[0].hygiene_rating !== "4") throw new Error(JSON.stringify(list));
    // The website matches photos to places by these references.
    if (JSON.stringify(list.rows[0].refs) !== '["9001","node/1"]') throw new Error(`refs: ${JSON.stringify(list.rows[0].refs)}`);
  });

  await test("Sport & Leisure is filled by the migration, lists each venue once and is reviewed like an attraction", async () => {
    await as("anon", null);
    const list = async (type, filter = null) => (await db.query("select places_list('sport', $1, null, null, $2, null, 200) r", [type, filter])).rows[0].r;
    const greens = (await list("bowls")).rows.map((r) => r.name);
    for (const name of ["Trearddur Bay Bowling Green", "Rhosneigr Tennis and Bowling Club", "Llangefni Crown Green Bowls Club"]) if (!greens.includes(name)) throw new Error(`${name} missing from ${greens}`);
    const centres = (await list("leisure_centre")).rows;
    const holyhead = centres.filter((r) => /Holyhead|Caergybi/.test(r.name));
    // On both the checked list and OpenStreetMap: one entry, with the details of the first and both references.
    if (holyhead.length !== 1 || holyhead[0].name !== "Holyhead Leisure Centre" || holyhead[0].name_cy !== "Canolfan Hamdden Caergybi" || holyhead[0].refs.length !== 2) throw new Error(JSON.stringify(holyhead));
    if ((await list(null, "swimming_pool")).total !== 3) throw new Error("swimming pools");
    if ((await list(null)).rows.some((r) => !r.community || /RAF|Prince of Wales/.test(r.name))) throw new Error("a venue has no community, or isn't open to the public");
    const page = (await db.query("select place_page($1) r", [holyhead[0].id])).rows[0].r;
    if (!page.sources.includes("mon_connect") || page.telephone !== "01407 764111") throw new Error(JSON.stringify(page));
    await expectError("select app.import_places('mon_connect', '[]')", [], /permission denied/);
    const member = await createUser();
    await as("authenticated", member);
    if ((await db.query("select review_mine('place', $1) r", [holyhead[0].id])).rows[0].r.criteria_set !== "attraction") throw new Error("criteria");
    await db.query("select review_submit('place', $1, 4, '{\"facilities\": 5}', 'Good pool', 'The pool was clean and the staff were helpful.')", [holyhead[0].id]);
    await expectError("select app.import_places('mon_connect', '[]')", [], /permission denied/);
    await expectError("select admin_import_places('mon_connect', '[]')", [], /Administrator/);
    await expectError("update places set listed_ref = 'x' where id = $1", [holyhead[0].id], /permission denied/);
    // An administrator's later import of the same list updates it, and dropping a venue retires it only if no other source has it.
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    const s = (await db.query("select admin_places_summary() r")).rows[0].r;
    if (s.sport < 60 || s.mon_connect !== 27) throw new Error(JSON.stringify(s));
    const r = (await db.query("select admin_import_places('mon_connect', '[]', array['anglesey-riding-centre']) r")).rows[0].r;
    if (r.retired !== 23) throw new Error(JSON.stringify(r));
    if (!(await db.query("select active from places where id = $1", [holyhead[0].id])).rows[0].active) throw new Error("retired despite OpenStreetMap");
  });

  await test("children's places and clubs that take children can be listed on their own", async () => {
    await as("anon", null);
    const list = async (kind, type, filter) => (await db.query("select places_list($1, $2, null, null, $3, null, 200) r", [kind, type, filter])).rows[0].r;
    const playgrounds = await list("visit", "playground", null);
    if (playgrounds.total < 50 || playgrounds.rows.some((r) => !r.community || !r.name_cy)) throw new Error(`${playgrounds.total} playgrounds`);
    const children = await list("visit", null, "children");
    if (children.total !== playgrounds.total + 8) throw new Error(`${children.total} places for children`);
    const cubs = children.rows.filter((r) => /Cubs/.test(r.name));
    if (cubs.length !== 1 || cubs[0].type !== "play_centre" || cubs[0].community?.slug !== "llangefni") throw new Error(JSON.stringify(cubs));
    const clubs = (await list("sport", null, "juniors")).rows.map((r) => r.name);
    for (const name of ["Ynys Môn Gymnastics Club", "Llangefni Juniors Football Club", "Menai Bridge Cricket Club", "Llangefni Rugby Club"]) if (clubs.filter((c) => c === name).length !== 1) throw new Error(`${name} in ${clubs}`);
    if (clubs.includes("Isle of Anglesey Swimming Club") || (await list("sport", "sports_club", null)).total !== 5) throw new Error("clubs");
    await expectError("select places_list('visit', null, null, null, 'anything')", [], /Unknown filter/);
  });

  await test("locked places keep their wording, hygiene still updates, hidden places leave the public list, and closed places retire", async () => {
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    const row = (rating, name) => JSON.stringify([{ source_ref: "9101", type: "restaurant", name, lat: 53.2569, lon: -4.3115, hygiene_rating: rating }]);
    await db.query("select admin_import_places('fsa', $1)", [row("3", "LOCK TEST BISTRO")]);
    const id = (await db.query("select id from places where fsa_ref = '9101'")).rows[0].id;
    await db.query("update places set name = 'Lock Test Bistro', summary_en = 'Fresh local fish.', locked = true where id = $1", [id]);
    await db.query("select admin_import_places('openstreetmap', $1)", [JSON.stringify([{ source_ref: "node/9101", type: "restaurant", name: "Lock Test Bistro & Bar", lat: 53.2569, lon: -4.3115 }])]);
    await db.query("select admin_import_places('fsa', $1)", [row("5", "LOCK TEST BISTRO")]);
    let p = (await db.query("select name, summary_en, hygiene_rating, osm_ref from places where id = $1", [id])).rows[0];
    if (p.name !== "Lock Test Bistro" || p.summary_en !== "Fresh local fish." || p.hygiene_rating !== "5" || p.osm_ref !== "node/9101") throw new Error(JSON.stringify(p));
    await expectError("update places set hidden = true where id = $1", [id], /place_hidden_reason/);
    await db.query("update places set hidden = true, hidden_reason = 'Closed for good' where id = $1", [id]);
    await expectError("update places set point = extensions.st_makepoint(0, 0)::extensions.geography where id = $1", [id], /permission denied/);
    await as("anon", null);
    if ((await db.query("select 1 from places where id = $1", [id])).rowCount) throw new Error("hidden place visible");
    if ((await db.query("select place_page($1) r", [id])).rows[0].r) throw new Error("hidden place page served");
    await as("authenticated", admin, "aal2");
    await db.query("update places set hidden = false, hidden_reason = null where id = $1", [id]);
    // A complete import that no longer lists it drops the FSA reference and rating, keeping OSM.
    const r = (await db.query("select admin_import_places('fsa', '[]', array['9001']) r")).rows[0].r;
    p = (await db.query("select fsa_ref, hygiene_rating, active from places where id = $1", [id])).rows[0];
    if (p.fsa_ref !== null || p.hygiene_rating !== null || !p.active) throw new Error(JSON.stringify({ r, p }));
    await db.query("select admin_import_places('openstreetmap', '[]', array['node/1'])");
    p = (await db.query("select active from places where id = $1", [id])).rows[0];
    if (p.active) throw new Error("place with no sources still active");
    const member = await createUser();
    await as("authenticated", member);
    if ((await db.query("update places set name = 'Mine now' where id = $1", [id]).catch(() => ({ rowCount: 0 }))).rowCount) throw new Error("member edited a place");
  });

  await test("the Local radio link starts off and only an administrator can turn it on", async () => {
    const flip = "update feature_flags set enabled = true where key = 'module.local_radio'";
    await as("anon", null);
    if ((await db.query("select enabled from feature_flags where key = 'module.local_radio'")).rows[0]?.enabled !== false) throw new Error("should start off and be readable");
    await as("authenticated", await createUser());
    if ((await db.query(flip)).rowCount) throw new Error("a member turned it on");
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    if ((await db.query(flip)).rowCount !== 1) throw new Error("admin couldn't turn it on");
  });

  await test("seasonal themes start off, everyone can read them and only an administrator can change them", async () => {
    const turnOn = "update site_themes set yearly = true where id = 'christmas'";
    await as("anon", null);
    const { rows } = await db.query("select yearly, shown_until from site_themes");
    if (!rows.length || rows.some((r) => r.yearly || r.shown_until)) throw new Error("should be readable and start off");
    await expectError(turnOn, [], /permission denied/);
    await expectError("select admin_show_theme('christmas', current_date + 1)", [], /permission denied/);
    await as("authenticated", await createUser());
    if ((await db.query(turnOn)).rowCount) throw new Error("a member turned one on");
    await expectError("select admin_show_theme('christmas', current_date + 1)", [], /Administrator access/);
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal1");
    if ((await db.query(turnOn)).rowCount) throw new Error("turned on without two-factor sign-in");
    await as("authenticated", admin, "aal2");
    if ((await db.query(turnOn)).rowCount !== 1) throw new Error("admin couldn't turn it on");
    await db.query("select admin_show_theme('christmas', current_date + 1)");
    await db.query("select admin_show_theme('summer', current_date + 2)");
    const shown = (await db.query("select id from site_themes where shown_until is not null")).rows.map((r) => r.id);
    if (shown.join() !== "summer") throw new Error(`shown by hand: ${shown}`);
    await expectError("select admin_show_theme('summer', current_date - 2)", [], /today or a later date/);
    await expectError("select admin_show_theme('carnival', current_date + 1)", [], /not found/);
    await expectError("update site_themes set start_day = '02-29' where id = 'spring'", [], /out of range/);
    await expectError("update site_themes set start_day = null where id = 'spring'", [], /both_days/);
    await expectError("update site_themes set yearly = true, start_day = null, end_day = null where id = 'monuts'", [], /yearly_dates/);
    await expectError("update site_themes set only_year = 1999 where id = 'monuts'", [], /only_year/);
    if ((await db.query("update site_themes set yearly = true, only_year = 2027 where id like 'monuts%'")).rowCount !== 2) throw new Error("admin couldn't schedule both Mônuts themes");
    await expectError("update site_themes set link_url = 'javascript:alert(1)' where id = 'monuts'", [], /link_url/);
    if ((await db.query("update site_themes set link_url = 'https://example.org/' where id = 'monuts'")).rowCount !== 1) throw new Error("admin couldn't set the shop's address");
    if ((await db.query("update site_themes set yearly = true where id = 'easter'")).rowCount !== 1) throw new Error("Easter should come back every year");
    await asOwner();
    if (!(await db.query("select 1 from audit_logs where entity_type = 'site_themes' and entity_id = 'summer' and actor_id = $1", [admin])).rowCount) throw new Error("not audited");
  });

  // Community radio helpers.
  const radioFile = (uid) => `${uid}/${crypto.randomUUID()}.mp3`;
  const permission = "I own this recording and the song, and I give permission for it to be played.";
  const radioFlag = async (on) => { await asOwner(); await db.query("update feature_flags set enabled = $1 where key = 'module.radio'", [on]); };
  const sendSql = "select radio_submit('Test tone', 'Test artist', 'Amlwch', null, $1, false, $2, $3, 'Test Person', $4, $5) id";
  const submitTrack = async (uid, prs = "no", ppl = "no") => {
    await as("authenticated", uid);
    return (await db.query(sendSql, [radioFile(uid), prs, ppl, permission, true])).rows[0].id;
  };
  const decideSql = "select admin_radio_decide($1, $2, 'Test reason') s";

  await test("radio: off means nothing can be sent or read, and only an administrator turns it on", async () => {
    const m = await createUser();
    await as("authenticated", m);
    if ((await db.query("update feature_flags set enabled = true where key = 'module.radio'")).rowCount) throw new Error("member turned it on");
    await expectError(sendSql, [radioFile(m), "no", "no", permission, true], /isn't taking music/);
    if ((await db.query("select app.radio_can_upload($1) u", [radioFile(m)])).rows[0].u) throw new Error("upload open while off");
    if ((await db.query("select 1 from radio_station")).rowCount) throw new Error("member read station settings");
    if ((await db.query("update radio_station set prs_licence = 'FAKE' where id = 1")).rowCount) throw new Error("member entered a licence");
    await as("anon", null);
    for (const t of ["radio_station", "radio_tracks"]) await expectError(`select 1 from ${t}`, [], /permission denied/);
    await expectError(sendSql, ["x", "no", "no", permission, true], /permission denied/);
  });

  await test("radio: no track without recorded permission, and only an administrator approves", async () => {
    await radioFlag(true);
    const m = await createUser();
    const other = await createUser();
    const mod = await makeStaff("moderator");
    const admin = await makeStaff("admin");
    await as("authenticated", m);
    await expectError(sendSql, [radioFile(m), "no", "no", permission, false], /agree to every permission/);
    await expectError(sendSql, [radioFile(m), "no", "no", "ok", true], /check constraint/);
    await expectError(sendSql, [radioFile(other), "no", "no", permission, true], /isn't in your folder/);
    const id = await submitTrack(m);
    await expectError("update radio_tracks set status = 'approved'", [], /permission denied/);
    await expectError(decideSql, [id, true], /Administrator access/);
    await as("authenticated", other);
    if ((await db.query("select 1 from radio_tracks")).rowCount) throw new Error("another member can see the submission");
    await expectError("select radio_withdraw($1)", [id], /isn't yours/);
    await as("authenticated", mod, "aal2");
    await expectError(decideSql, [id, true], /Administrator access/);
    await as("authenticated", admin, "aal2");
    await expectError("select admin_radio_on_station($1, true)", [id], /Only approved/);
    await expectError("select admin_radio_decide($1, false, '')", [id], /reason/i);
    await db.query(decideSql, [id, true]);
    await db.query("select admin_radio_on_station($1, true)", [id]);
  });

  await test("radio: withdrawing, or closing the account, ends permission and leaves the track to take off the station", async () => {
    await radioFlag(true);
    const admin = await makeStaff("admin");
    const [a, b] = [await createUser(), await createUser()];
    const ids = [await submitTrack(a), await submitTrack(b)];
    await as("authenticated", admin, "aal2");
    for (const id of ids) {
      await db.query(decideSql, [id, true]);
      await db.query("select admin_radio_on_station($1, true)", [id]);
    }
    await radioFlag(false);
    await as("authenticated", a);
    await db.query("select radio_withdraw($1)", [ids[0]]);
    await asOwner();
    await db.query("delete from auth.users where id = $1", [b]);
    await as("authenticated", admin, "aal2");
    if ((await db.query("select 1 from radio_tracks where status = 'withdrawn' and on_station")).rowCount !== 2) throw new Error("not on the to-do list");
    for (const id of ids) await expectError(decideSql, [id, true], /withdrawn/);
    await db.query("select admin_radio_on_station($1, false)", [ids[0]]);
    await expectError("select admin_radio_on_station($1, true)", [ids[0]], /Only approved/);
  });

  await test("radio: PRS and PPL members' tracks need the station's licence", async () => {
    await radioFlag(true);
    const admin = await makeStaff("admin");
    const m = await createUser();
    for (const [prs, ppl] of [["yes", "no"], ["unsure", "no"], ["no", "yes"], ["no", "unsure"]]) {
      const id = await submitTrack(m, prs, ppl);
      await as("authenticated", admin, "aal2");
      await expectError(decideSql, [id, true], /needs a licence/);
      await db.query(decideSql, [id, false]);
    }
    const id = await submitTrack(m, "yes");
    await as("authenticated", admin, "aal2");
    await db.query("update radio_station set prs_licence = 'TEST-1' where id = 1");
    await db.query(decideSql, [id, true]);
  });

  await test("radio: members have a limit on waiting tracks, and station addresses are checked", async () => {
    await radioFlag(true);
    const m = await createUser();
    for (let i = 0; i < 5; i += 1) await submitTrack(m);
    await expectError(sendSql, [radioFile(m), "no", "no", permission, true], /as many tracks waiting/);
    if ((await db.query("select app.radio_can_upload($1) u", [radioFile(m)])).rows[0].u) throw new Error("upload still open at the limit");
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    for (const bad of ["http://radio.example/public/test", "https://radio.example/", "https://user@radio.example/public/test", "https://radio.example/public/a/b"]) {
      await expectError("update radio_station set station_page = $1 where id = 1", [bad], /check constraint/);
    }
    await expectError("update radio_station set stream_url = 'https://radio.example/live.m3u8' where id = 1", [], /check constraint/);
    if ((await db.query("update radio_station set station_page = 'https://radio.example/public/test' where id = 1")).rowCount !== 1) throw new Error("admin couldn't set the station");
  });

  await test("ferry times are public to read and admin-edited, and hold only the published Irish Ferries timetable", async () => {
    const running = async (day) => (await db.query(
      `select count(*)::int n from ferry_sailings s join transport_operators o on o.id = s.operator_id
       where first_date <= $1 and (last_date is null or last_date >= $1)`, [day])).rows[0].n;
    await as("anon", null);
    for (const [day, n] of [["2026-12-23", 8], ["2026-12-24", 5], ["2026-12-25", 0], ["2026-12-26", 0], ["2026-12-27", 8], ["2027-01-04", 8], ["2027-01-05", 8]]) {
      if ((await running(day)) !== n) throw new Error(`${day}: ${await running(day)} sailings`);
    }
    if ((await db.query("select 1 from ferry_sailings s join transport_operators o on o.id = s.operator_id where o.name = 'Stena Line'")).rowCount) throw new Error("Stena Line times held");
    if ((await db.query("select 1 from transport_operators where mode = 'ferry' and status_url is not null")).rowCount !== 2) throw new Error("live update links missing");
    const add = "insert into ferry_sailings (operator_id, direction, departs, arrives, first_date, last_date) select id, 'from_holyhead', '09:00', $1, '2027-03-01', $2 from transport_operators where name = 'Irish Ferries'";
    await expectError(add, ["12:00", null], /permission denied/);
    await as("authenticated", await createUser());
    await expectError(add, ["12:00", null], /row-level security/);
    if ((await db.query("update ferry_sailings set checked_on = current_date where true")).rowCount) throw new Error("member changed ferry times");
    if ((await db.query("delete from ferry_sailings where true")).rowCount) throw new Error("member deleted ferry times");
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    await db.query(add, ["12:00", null]);
    await expectError(add, ["09:00", null], /check/);
    await expectError(add, ["12:00", "2027-02-01"], /check/);
  });

  await test("webcams and traffic cameras are public links that only administrators can change or hide", async () => {
    await as("anon", null);
    const count = async (c) => (await db.query("select 1 from travel_links where category = $1", [c])).rowCount;
    if ((await count("roads")) !== 3) throw new Error("road links missing");
    if ((await count("traffic_camera")) !== 8 || (await count("webcam")) !== 7) throw new Error("camera links missing");
    await as("authenticated", await createUser());
    await expectError("insert into travel_links (category, title_en, url) values ('webcam', 'Mine', 'https://example.org')", [], /row-level security/);
    if ((await db.query("update travel_links set active = false where category = 'webcam'")).rowCount) throw new Error("member hid a webcam");
    await as("authenticated", await makeStaff("admin"), "aal2");
    await db.query("update travel_links set active = false where category = 'webcam' and title_en = 'Lligwy beach'");
    await as("anon", null);
    if ((await count("webcam")) !== 6) throw new Error("hidden webcam still listed");
  });

  await test("stops import is admin-only and keeps stops near the island; travel links and stations are admin-edited", async () => {
    const member = await createUser();
    await as("authenticated", member);
    await expectError("select admin_import_stops('[]')", [], /Administrator/);
    await expectError("insert into travel_links (category, title_en, url) values ('roads', 'Mine', 'https://example.org')", [], /row-level security/);
    if ((await db.query("update rail_stations set active = false where crs = 'HHD'")).rowCount) throw new Error("member changed a station");
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    const rows = JSON.stringify([
      { atco_code: "541000123", name: "Bulkeley Square", indicator: "opposite", stop_type: "BCT", mode: "bus", lat: 53.2565, lon: -4.3105, bearing: "SE" },
      { atco_code: "9100BANGOR", name: "Bangor (Gwynedd) Rail Station", stop_type: "RLY", mode: "rail", lat: 53.2224, lon: -4.1358 },
      { atco_code: "541000999", name: "Far away", stop_type: "BCT", mode: "bus", lat: 52.4, lon: -4.08 },
      { atco_code: "541000998", name: "Bad mode", stop_type: "BCT", mode: "tram", lat: 53.25, lon: -4.31 },
    ]);
    let r = (await db.query("select admin_import_stops($1) r", [rows])).rows[0].r;
    if (r.added !== 2 || r.skipped !== 2) throw new Error(JSON.stringify(r));
    r = (await db.query("select admin_import_stops($1, array['541000123']) r", [rows])).rows[0].r;
    if (r.updated !== 2 || r.added !== 0 || r.retired !== 1) throw new Error(JSON.stringify(r));
    const s = (await db.query("select community_id, active from transport_stops where atco_code = '541000123'")).rows[0];
    if (!s.community_id || !s.active) throw new Error(JSON.stringify(s));
    await db.query("insert into travel_links (category, title_en, url) values ('parking', 'Car parks', 'https://example.org/parking')");
    await expectError("insert into travel_links (category, title_en, url) values ('parking', 'Bad', 'http://example.org')", [], /check/);
    await db.query("update rail_stations set active = false where crs = 'BOR'");
    await as("anon", null);
    const found = (await db.query("select stops_search('bulkeley') r")).rows[0].r;
    if (found.total !== 1 || found.rows[0].indicator !== "opposite") throw new Error(JSON.stringify(found));
    if ((await db.query("select stops_search('bangor') r")).rows[0].r.total !== 0) throw new Error("retired stop listed");
    const page = (await db.query("select stop_page(id) r from transport_stops where atco_code = '541000123'")).rows[0].r;
    if (!page || page.bearing !== "SE") throw new Error(JSON.stringify(page));
    if ((await db.query("select 1 from rail_stations where crs = 'BOR'")).rowCount) throw new Error("hidden station listed");
    if ((await db.query("select 1 from rail_stations")).rowCount !== 6) throw new Error("stations missing");
    await expectError("select admin_travel_summary()", [], /permission denied/);
  });

  await test("live buses: the public reads the age limits, map settings and operator codes; only admins change them", async () => {
    await as("anon", null);
    const { rows } = await db.query("select key, value from site_settings where key in ('travel.bus_live_seconds', 'travel.bus_max_age_seconds', 'map.tile_url', 'map.attribution') order by key");
    if (rows.length !== 4 || Number(rows[3].value) !== 300) throw new Error(JSON.stringify(rows));
    const op = (await db.query("select name from transport_operators where noc = 'ACYM'")).rows[0];
    if (op?.name !== "Arriva Buses Wales") throw new Error("operator code missing");
    const member = await createUser();
    await as("authenticated", member);
    if ((await db.query("update site_settings set value = '99999' where key = 'travel.bus_max_age_seconds'")).rowCount) throw new Error("member changed the bus age limit");
    if ((await db.query("update transport_operators set noc = 'XXXX' where noc = 'ACYM'").catch(() => ({ rowCount: 0 }))).rowCount) throw new Error("member changed an operator code");
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    await expectError("update transport_operators set noc = 'bad code' where noc = 'ACYM'", [], /check/);
    if ((await db.query("update site_settings set value = '240' where key = 'travel.bus_max_age_seconds'")).rowCount !== 1) throw new Error("admin could not change the limit");
  });

  await test("reviews: verified members only, no self-review, criteria checked, one per target, summaries never zero stars", async () => {
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    await db.query("select admin_import_places('fsa', $1)", [JSON.stringify([{ source_ref: "9301", type: "restaurant", name: "Review Test Bistro", lat: 53.2567, lon: -4.3109 }])]);
    const place = (await db.query("select id from places where fsa_ref = '9301'")).rows[0].id;
    await as("anon", null);
    const empty = (await db.query("select review_summary('place', $1) s", [place])).rows[0].s;
    if (empty.count !== 0 || empty.average !== null) throw new Error(JSON.stringify(empty));
    await expectError("select review_submit('place', $1, 5)", [place], /permission denied/);
    const alice = await createUser({ display_name: "Alice" });
    await asOwner();
    await db.query("update auth.users set email_confirmed_at = null where id = $1", [alice]);
    await as("authenticated", alice);
    await expectError("select review_submit('place', $1, 5)", [place], /confirm your email/);
    await asOwner();
    await db.query("update auth.users set email_confirmed_at = now() where id = $1", [alice]);
    await as("authenticated", alice);
    await expectError("select review_submit('place', $1, 6)", [place], /1 to 5/);
    await expectError("select review_submit('place', $1, 4, '{\"drinks\": 5}')", [place], /Scores must be/);
    await expectError("select review_submit('place', $1, 4, '{}', null, null, current_date + 3)", [place], /not in the future/);
    let r = (await db.query("select review_submit('place', $1, 4, '{\"food\": 5, \"value\": 3}', 'Lovely chowder', 'Friendly staff and a great view of the harbour.') r", [place])).rows[0].r;
    if (r.status !== "published") throw new Error(JSON.stringify(r));
    r = (await db.query("select review_submit('place', $1, 2, '{}', 'Changed my mind', 'Cold food on the second visit.') r", [place])).rows[0].r;
    if ((await db.query("select count(*)::int n from reviews where place_id = $1", [place])).rows[0].n !== 1) throw new Error("second review created");
    const bob = await createUser({ display_name: "Bob" });
    await as("authenticated", bob);
    await db.query("select review_submit('place', $1, 5)", [place]);
    await as("anon", null);
    const sum = (await db.query("select review_summary('place', $1) s", [place])).rows[0].s;
    if (sum.count !== 2 || Number(sum.average) !== 3.5 || sum.distribution["2"] !== 1 || sum.distribution["5"] !== 1) throw new Error(JSON.stringify(sum));
    const list = (await db.query("select reviews_list('place', $1) l", [place])).rows[0].l;
    if (list.length !== 2 || !list.some((x) => x.author === "Alice" && x.title === "Changed my mind")) throw new Error(JSON.stringify(list));
    // A business owner cannot review their own place, and can respond to reviews of it.
    const owner = await createUser();
    await asOwner();
    const org = (await db.query("insert into organisations (name, created_by) values ('Review Test Bistro Ltd', $1) returning id", [owner])).rows[0].id;
    await db.query("insert into organisation_members (organisation_id, user_id, member_role) values ($1, $2, 'owner') on conflict do nothing", [org, owner]);
    await db.query("update places set organisation_id = $1 where id = $2", [org, place]);
    await as("authenticated", owner);
    await expectError("select review_submit('place', $1, 5)", [place], /business you belong to/);
    await expectError("select author_id from reviews where place_id = $1", [place], /permission denied/);
    const rid = (await db.query("select (reviews_list('place', $1) -> 0 ->> 'id')::uuid id", [place])).rows[0].id;
    await db.query("select review_respond($1, 'Sorry to hear that, please come back and ask for Gwen.')", [rid]);
    await as("authenticated", bob);
    await expectError("select review_respond($1, 'I am the owner really')", [rid], /Only the business/);
    await as("anon", null);
    const withResponse = (await db.query("select reviews_list('place', $1) l", [place])).rows[0].l;
    if (!withResponse.some((x) => x.response?.body?.includes("ask for Gwen"))) throw new Error("response missing");
  });

  await test("reviews: limits, flagged words and bursts hold reviews; moderators decide, remove and restore", async () => {
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    await db.query("update site_settings set value = '[\"scam\"]' where key = 'reviews.flag_terms'");
    await db.query("update site_settings set value = '2' where key = 'reviews.daily_limit'");
    const ops = (await db.query("select id from transport_operators order by name limit 3")).rows.map((x) => x.id);
    const carol = await createUser({ display_name: "Carol" });
    await as("authenticated", carol);
    let r = (await db.query("select review_submit('operator', $1, 1, '{\"punctuality\": 1}', 'Total scam', 'Never turned up.') r", [ops[0]])).rows[0].r;
    if (r.status !== "held") throw new Error(JSON.stringify(r));
    await db.query("select review_submit('operator', $1, 4)", [ops[1]]);
    await expectError("select review_submit('operator', $1, 4)", [ops[2]], /today's limit/);
    await as("anon", null);
    if ((await db.query("select review_summary('operator', $1) s", [ops[0]])).rows[0].s.count !== 0) throw new Error("held review counted");
    const mod = await makeStaff("moderator");
    await as("authenticated", mod, "aal2");
    const item = (await db.query("select id, reasons from moderation_queue where review_id = $1 and status = 'pending'", [r.id])).rows[0];
    if (!item || !item.reasons.includes("flagged_words")) throw new Error(JSON.stringify(item));
    await db.query("select moderation_decide($1, 'approved')", [item.id]);
    await as("anon", null);
    if ((await db.query("select review_summary('operator', $1) s", [ops[0]])).rows[0].s.count !== 1) throw new Error("approved review not counted");
    await as("authenticated", mod, "aal2");
    await expectError("select moderation_set_review($1, true, '')", [r.id], /reason/i);
    await db.query("select moderation_set_review($1, true, 'Personal details in the text')", [r.id]);
    await as("authenticated", carol);
    await expectError("select review_submit('operator', $1, 3)", [ops[0]], /removed by a moderator/);
    await as("authenticated", mod, "aal2");
    await db.query("select moderation_set_review($1, false, 'Restored after appeal')", [r.id]);
    if ((await db.query("select count(*)::int n from moderation_actions where review_id = $1", [r.id])).rows[0].n !== 3) throw new Error("actions not recorded");
    // Reports go to staff; authors cannot report their own review.
    const dan = await createUser();
    await as("authenticated", dan);
    await db.query("select review_report($1, 'misleading', 'Not my experience')", [r.id]);
    await as("authenticated", carol);
    await expectError("select review_report($1, 'spam')", [r.id], /not found/);
    // Burst: many reviews of one target in an hour are held.
    await as("authenticated", admin, "aal2");
    await db.query("update site_settings set value = '2' where key = 'reviews.burst_per_hour'");
    await db.query("update site_settings set value = '5' where key = 'reviews.daily_limit'");
    let last;
    for (let i = 0; i < 3; i++) {
      const u = await createUser();
      await as("authenticated", u);
      last = (await db.query("select review_submit('operator', $1, 5) r", [ops[2]])).rows[0].r;
    }
    if (last.status !== "held") throw new Error(JSON.stringify(last));
  });

  await test("member reviews: parties only, hidden until both submit, then published together", async () => {
    const seller = await createUser({ display_name: "Seller" });
    const buyer = await createUser({ display_name: "Buyer" });
    const stranger = await createUser();
    const listing = await published(seller, { kind: "freebay" });
    await as("authenticated", buyer);
    await db.query("select marketplace_contact_seller($1, 'Could I collect it?')", [listing]);
    await as("authenticated", seller);
    const ex = (await db.query("select marketplace_record_exchange($1, $2) e", [listing, buyer])).rows[0].e;
    await expectError("select review_submit('member', $1, 5)", [ex], /confirmed exchange/);
    await as("authenticated", buyer);
    await db.query("select marketplace_respond_exchange($1, true)", [ex]);
    const pending = (await db.query("select reviews_pending_exchanges() p")).rows[0].p;
    if (pending.length !== 1) throw new Error(JSON.stringify(pending));
    await as("authenticated", stranger);
    await expectError("select review_submit('member', $1, 5)", [ex], /took part in/);
    await as("authenticated", seller);
    const first = (await db.query("select review_submit('member', $1, 5, '{\"communication\": 5}', null, 'Collected on time.') r", [ex])).rows[0].r;
    if (first.status !== "awaiting_other") throw new Error(JSON.stringify(first));
    await as("anon", null);
    if ((await db.query("select review_summary('member', $1) s", [buyer])).rows[0].s.count !== 0) throw new Error("visible before both submitted");
    await as("authenticated", buyer);
    await db.query("select review_submit('member', $1, 4, '{\"accuracy\": 4}', null, 'Exactly as described.')", [ex]);
    await as("anon", null);
    const both = [(await db.query("select review_summary('member', $1) s", [buyer])).rows[0].s.count, (await db.query("select review_summary('member', $1) s", [seller])).rows[0].s.count];
    if (both[0] !== 1 || both[1] !== 1) throw new Error(JSON.stringify(both));
    // A window that closes without the other party publishes the lone review.
    await asOwner();
    await db.query("update reviews set status = 'awaiting_other', visible_at = now() - interval '1 minute' where exchange_id = $1 and author_id = $2", [ex, seller]);
    await as("anon", null);
    if ((await db.query("select review_summary('member', $1) s", [buyer])).rows[0].s.count !== 1) throw new Error("window close not honoured");
  });

  await test("demo content fills every section, is labelled and never touches real records", async () => {
    await asOwner();
    await db.query("select app.seed_demo_data()");
    const counts = (await db.query(`select
      (select count(*) from business_prospects where origin = 'demo')::int prospects,
      (select count(*) from community_updates where origin = 'demo')::int updates,
      (select count(*) from events where origin = 'demo')::int events,
      (select count(*) from places where origin = 'demo')::int places,
      (select count(*) from reviews where origin = 'demo')::int reviews`)).rows[0];
    if (!counts.prospects || !counts.updates || !counts.events || !counts.places || !counts.reviews) throw new Error(JSON.stringify(counts));
    const unlabelled = await db.query(`select name from business_prospects where origin = 'demo' and name not like 'Demo:%'
      union all select name from places where origin = 'demo' and name not like 'Demo:%'
      union all select title_en from events where origin = 'demo' and title_en not like 'Demo:%'
      union all select coalesce(title_en, '') from community_updates where origin = 'demo' and title_en not like 'Demo:%'`);
    if (unlabelled.rowCount) throw new Error(JSON.stringify(unlabelled.rows));
    const onReal = await db.query(`select 1 from reviews r left join places p on p.id = r.place_id left join organisations o on o.id = r.organisation_id
      where r.origin = 'demo' and (r.operator_id is not null or coalesce(p.origin, o.origin) <> 'demo')`);
    if (onReal.rowCount) throw new Error("demo review on a real record");
    const unregistered = await db.query(`select 1 from reviews r where origin = 'demo' and not exists
      (select 1 from demo_data_registry d where d.table_name = 'reviews' and d.record_id = r.id::text)`);
    if (unregistered.rowCount) throw new Error("demo review not registered");
    await as("anon");
    if (!(await db.query("select places_list('eat_drink') r")).rows[0].r.total) throw new Error("no demo places listed");
  });

  await test("a member who reviewed a place can still delete their account", async () => {
    await asOwner();
    await db.query("select app.seed_demo_content()");
    const place = (await db.query("select id from places where origin = 'demo' limit 1")).rows[0].id;
    const m = await createUser();
    await asOwner();
    await db.query("insert into reviews (author_id, target, place_id, criteria_set, rating, status, visible_at, origin) values ($1, 'place', $2, 'restaurant', 4, 'published', now(), 'demo')", [m, place]);
    await db.query("delete from auth.users where id = $1", [m]);
  });

  await test("demo businesses and adverts are seeded, labelled and refused by a live database", async () => {
    await asOwner();
    await db.query("select app.seed_demo_data()");
    const biz = await db.query("select name, directory_status from organisations where origin = 'demo'");
    if (biz.rows.some((r) => !r.name.startsWith("Demo:"))) throw new Error(JSON.stringify(biz.rows));
    await as("anon");
    // The homepage space is booked separately from plans.
    await asOwner();
    await db.query("update advertising_campaigns set booked_by_admin = true where placement_code = 'homepage'");
    await as("anon");
    const ads = await db.query("select organisation_name, origin from ads_for_placement('homepage')");
    if (ads.rowCount !== 1 || ads.rows[0].origin !== "demo") throw new Error(JSON.stringify(ads.rows));
    await asOwner();
    const demoCode = await db.query("select origin from promo_codes where code = 'DEMO-REPEAT15'");
    if (demoCode.rows[0]?.origin !== "demo") throw new Error("demo discount code missing");
    await db.query("select app.remove_demo_data()");
    await db.query("delete from organisations where origin = 'demo'");
    await db.query("delete from marketplace_listings");
    await db.query("update launch_state set environment = 'live', stage = 'private_beta'");
    await expectError("insert into organisations (name, origin) values ('Demo: shop', 'demo')", [], /cannot be stored in the live environment/);
  });

  await test("puffin pass: members order and pay, cards are issued, and the check page shows no personal details", async () => {
    const m = await createUser({ display_name: "Pass Member" });
    const other = await createUser();
    await as("anon");
    const cat = (await db.query("select pass_catalogue() c")).rows[0].c;
    if (cat.options.length !== 4 || cat.designs.length !== 6 || cat.ordering !== "closed") throw new Error(JSON.stringify(cat).slice(0, 300));
    if (cat.options.some((o) => o.amount_pence !== null)) throw new Error("prices must start unset");
    await as("authenticated", m);
    await expectError("select pass_create_order('drinks', 'clifftop', 'Ann Jones', '1 High St', null, 'Llangefni', 'LL77 7AA')", [], /not open yet/);
    await openCardOrders();
    await as("anon");
    await expectError("select pass_create_order('drinks', 'clifftop', 'Ann Jones', '1 High St', null, 'Llangefni', 'LL77 7AA')", [], /permission denied/);
    await as("authenticated", m);
    await expectError("select pass_create_order('drinks', 'clifftop', 'Ann Jones', '1 High St', null, 'Llangefni', 'nope')", [], /postcode/);
    await expectError("select pass_create_order('drinks', 'nope', 'Ann Jones', '1 High St', null, 'Llangefni', 'LL77 7AA')", [], /design/);
    const order = (await db.query("select pass_create_order('drinks', 'clifftop', 'Ann Jones', '1 High St', null, 'Llangefni', 'll777aa') id")).rows[0].id;
    const pc = (await db.query("select postcode, status from pass_orders where id = $1", [order])).rows[0];
    if (pc.postcode !== "LL77 7AA" || pc.status !== "awaiting_payment") throw new Error(JSON.stringify(pc));
    await payForCard(order);
    await as("authenticated", m);
    const pass = (await db.query("select card_number, verify_token, categories, valid_until - valid_from days from passes where order_id = $1", [order])).rows[0];
    if (!/^PC \d{4} \d{4}$/.test(pass.card_number) || pass.categories.join() !== "drinks" || pass.days < 364) throw new Error(JSON.stringify(pass));
    await expectError("insert into passes (user_id, order_id, card_number, verify_token, categories, design_code, name_on_card, valid_from, valid_until) values ($1, $2, 'PC 0000 0000', repeat('a', 32), '{drinks}', 'clifftop', 'x', current_date, current_date + 1)", [m, order], /permission denied/);
    await expectError("update pass_orders set status = 'posted' where id = $1", [order], /permission denied/);
    await expectError("select pass_mark_paid($1, 'cs_test', 100)", [order], /permission denied/);
    await as("authenticated", other);
    if ((await db.query("select 1 from pass_orders union all select 1 from passes")).rowCount) throw new Error("another member saw the order");
    await as("anon");
    const v = (await db.query("select pass_verify($1) v", [pass.verify_token])).rows[0].v;
    if (!v.valid || v.name !== "Ann J." || v.card_end !== pass.card_number.slice(-4) || JSON.stringify(v).includes("High St")) throw new Error(JSON.stringify(v));
    if ((await db.query("select pass_verify('0000') v")).rows[0].v.found) throw new Error("unknown token found");
    await as("authenticated", m);
    if ((await db.query("select pass_request_cancel($1) s", [order])).rows[0].s !== "cancel_requested") throw new Error("paid order should need a refund");
    const adminId = await makeStaff("admin");
    await as("authenticated", adminId, "aal2");
    await db.query("select admin_pass_set_status($1, 'refunded', 'Refunded in Stripe')", [order]);
    await as("anon");
    if ((await db.query("select pass_verify($1) v", [pass.verify_token])).rows[0].v.valid) throw new Error("cancelled card still valid");
  });

  await test("puffin pass: no orders without payment on a live site, prices needed, and admin changes are audited", async () => {
    const m = await createUser();
    const adminId = await makeStaff("admin");
    await as("authenticated", adminId, "aal1");
    await expectError("select admin_pass_set_option('drinks', 1500, true, 'Launch price')", [], /Administrator/);
    await as("authenticated", adminId, "aal2");
    await db.query("select admin_pass_set_option('everything', 3000, true, 'Launch price')");
    await expectError("select admin_pass_set_design('clifftop', false, 'x')", [], /reason/);
    await asOwner();
    if (!(await db.query("select 1 from audit_logs where action = 'pass_option' and entity_id = 'everything'")).rowCount) throw new Error("not audited");
    await db.query("update feature_flags set enabled = true where key = 'billing.enabled'");
    await as("authenticated", m);
    await expectError("select pass_create_order('drinks', 'clifftop', 'Ann Jones', '1 High St', null, 'Llangefni', 'LL77 7AA')", [], /no price yet/);
    const order = (await db.query("select pass_create_order('everything', 'cymraeg', 'Ann Jones', '1 High St', null, 'Llangefni', 'LL77 7AA') id")).rows[0].id;
    await asOwner();
    await db.query("select pass_mark_paid($1, 'cs_test_1', 3000)", [order]);
    await db.query("select pass_mark_paid($1, 'cs_test_1', 3000)", [order]);
    const counts = (await db.query("select (select count(*) from passes where order_id = $1)::int passes, (select count(*) from payments where stripe_invoice_id = 'cs_test_1')::int payments, (select amount_pence from pass_orders where id = $1) amount", [order])).rows[0];
    if (counts.passes !== 1 || counts.payments !== 1 || counts.amount !== 3000) throw new Error(JSON.stringify(counts));
    await as("authenticated", m);
    if ((await db.query("select pass_request_cancel($1, 'Changed my mind') s", [order])).rows[0].s !== "cancel_requested") throw new Error("paid order should need a refund");
    await as("authenticated", adminId, "aal2");
    await expectError("select admin_pass_set_status($1, 'posted', 'Posted today')", [order], /not allowed/);
    await db.query("select admin_pass_set_status($1, 'refunded', 'Refunded in Stripe')", [order]);
    const listed = (await db.query("select admin_pass_orders('refunded') r")).rows[0].r;
    if (listed.length !== 1 || listed[0].pass_status !== "cancelled") throw new Error(JSON.stringify(listed));
    await asOwner();
    await db.query("update feature_flags set enabled = false where key = 'billing.enabled'");
    await db.query("delete from pass_orders where true");
    await db.query("update launch_state set environment = 'live', stage = 'private_beta'");
    await as("authenticated", m);
    await expectError("select pass_create_order('everything', 'cymraeg', 'Ann Jones', '1 High St', null, 'Llangefni', 'LL77 7AA')", [], /not open yet/);
  });

  const residentApply = (over = {}) => {
    const a = { name: "Ann Jones", postcode: "LL77 7AA", proof: "letter", plastic: false, noPhone: false, ...over };
    return ["select resident_apply($1, 'clifftop', '1 High St', null, 'Llangefni', $2, $3, $4, $5, true) s", [a.name, a.postcode, a.proof, a.plastic, a.noPhone]];
  };
  async function openResidentCards(adminId, { fee = 0, plasticFee = 0, visitor = true, place = "" } = {}) {
    await as("authenticated", adminId, "aal2");
    await db.query("select admin_set_resident_card(true, $1, $2, $3, true, $4, $4, '{LL77,LL65}', 'Pilot')", [visitor, fee, plasticFee, place]);
  }

  await test("card interest: owners register only while the card section is on, and can withdraw either way; only their team and admins see it", async () => {
    const owner = await createUser();
    const editor = await createUser();
    const stranger = await createUser();
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const org = await createBusiness(owner);
    await asOwner();
    await db.query("insert into organisation_members (organisation_id, user_id, member_role) values ($1, $2, 'editor')", [org, editor]);
    const cardSection = (on) => db.query("update feature_flags set enabled = $1 where key = 'module.puffin_card'", [on]);
    await cardSection(false);
    const register = ["select pass_interest_set($1, true, ' 10% off lunch ')", [org]];
    const seen = async () => (await db.query("select offer_idea from pass_business_interest")).rows;
    const waiting = async () => (await db.query("select admin_dashboard() d")).rows[0].d.card_partners_waiting;
    await as("anon");
    await expectError(...register, /permission denied/);
    for (const u of [stranger, editor]) {
      await as("authenticated", u);
      await expectError(...register, /owner or a manager/);
    }
    await as("authenticated", owner);
    await expectError("insert into pass_business_interest (organisation_id) values ($1)", [org], /permission denied/);
    await expectError(...register, /closed at the moment/);
    // Coming soon still counts as on.
    await asOwner();
    await cardSection(true);
    await db.query("update feature_flags set enabled = true where key = 'module.puffin_coming_soon'");
    await as("authenticated", owner);
    await db.query(...register);
    if ((await seen())[0]?.offer_idea !== "10% off lunch") throw new Error("not registered");
    await as("authenticated", editor);
    if ((await seen()).length !== 1) throw new Error("the team can't see it");
    await as("authenticated", stranger);
    if ((await seen()).length) throw new Error("a stranger saw it");
    await as("authenticated", mod, "aal2");
    await expectError("select admin_pass_interest()", [], /Administrator/);
    if (await waiting() !== null) throw new Error("moderator saw the count");
    await as("authenticated", admin, "aal2");
    const row = (await db.query("select admin_pass_interest() l")).rows[0].l[0];
    if (row.id !== org || !row.email || await waiting() !== 1) throw new Error(JSON.stringify(row));
    await db.query("select admin_pass_interest_contacted($1, true)", [org]);
    if (await waiting() !== 0) throw new Error("still waiting after contact");
    // Closed to new businesses, but those already registered can still edit and withdraw.
    await asOwner();
    await cardSection(false);
    await as("authenticated", owner);
    await db.query("select pass_interest_set($1, true, '')", [org]);
    if ((await seen())[0].offer_idea !== null) throw new Error("idea not cleared");
    await db.query("select pass_interest_set($1, false)", [org]);
    if ((await seen()).length) throw new Error("not withdrawn");
    await expectError(...register, /closed at the moment/);
    // The invitations also have their own switch.
    await asOwner();
    await cardSection(true);
    await db.query("update feature_flags set enabled = false where key = 'pass.business_interest'");
    await as("authenticated", owner);
    await expectError(...register, /closed at the moment/);
  });

  await test("resident card: free after a posted code, no fee or payments needed, and the address is wiped", async () => {
    const adminId = await makeStaff("admin");
    const m = await createUser();
    const other = await createUser();
    await as("anon");
    const cat = (await db.query("select pass_catalogue() c")).rows[0].c;
    if (cat.resident.state !== "closed" || cat.resident.fee_pence !== 0) throw new Error(JSON.stringify(cat.resident));
    await expectError(...residentApply(), /permission denied/);
    await as("authenticated", m);
    await expectError(...residentApply(), /not open/);
    await expectError("select admin_set_resident_card(true, true, 0, 0, true, '', '', '{LL77}', 'Pilot')", [], /Administrator/);
    await openResidentCards(adminId);
    await as("authenticated", m);
    await expectError(...residentApply({ postcode: "LL57 1AA" }), /not available for that postcode/);
    await expectError(...residentApply({ proof: "in_person" }), /how to prove/);
    if ((await db.query(...residentApply())).rows[0].s !== "awaiting_proof") throw new Error("should need proof");
    await expectError(...residentApply(), /already applied/);
    if ((await db.query("select 1 from passes")).rowCount) throw new Error("card issued before proof");
    await expectError("select code_hash from resident_applications", [], /permission denied/);
    await expectError("update resident_applications set status = 'approved'", [], /permission denied/);
    if ((await db.query("select resident_confirm_code('AAAA AAAA') r")).rows[0].r !== "no_code") throw new Error("no letter yet");
    const id = (await db.query("select id from resident_applications")).rows[0].id;
    await expectError("select admin_resident_letters($1)", [[id]], /Administrator/);
    await as("authenticated", other);
    if ((await db.query("select id from resident_applications")).rowCount) throw new Error("another member saw the application");
    await as("authenticated", adminId, "aal2");
    const old = (await db.query("select admin_resident_letters($1) l", [[id]])).rows[0].l[0];
    const letter = (await db.query("select admin_resident_letters($1) l", [[id]])).rows[0].l[0];
    if (!/^[A-Z2-9]{4} [A-Z2-9]{4}$/.test(letter.code) || letter.postcode !== "LL77 7AA") throw new Error(JSON.stringify(letter));
    await as("authenticated", m);
    if ((await db.query("select resident_confirm_code($1) r", [old.code])).rows[0].r !== "wrong") throw new Error("the replaced code still worked");
    if ((await db.query("select resident_confirm_code($1) r", [letter.code.toLowerCase().replace(" ", "-")])).rows[0].r !== "approved") throw new Error("code refused");
    const a = (await db.query("select status, address_line1, town, postcode from resident_applications")).rows[0];
    if (a.status !== "approved" || a.address_line1 || a.town || a.postcode !== "LL77 7AA") throw new Error(JSON.stringify(a));
    const o = (await db.query("select status, amount_pence, plastic, address_line1, postcode from pass_orders")).rows[0];
    if (o.status !== "paid" || o.amount_pence || o.plastic || o.address_line1 || o.postcode) throw new Error(JSON.stringify(o));
    const card = (await db.query("select kind, verify_token, categories from passes")).rows[0];
    if (card.kind !== "resident" || card.categories.length !== 3) throw new Error(JSON.stringify(card));
    await expectError(...residentApply(), /already have a resident card/);
    await as("anon");
    const v = (await db.query("select pass_verify($1) v", [card.verify_token])).rows[0].v;
    if (!v.valid || v.kind !== "resident") throw new Error(JSON.stringify(v));
    // Digital cards never reach the print queue.
    await as("authenticated", adminId, "aal2");
    if ((await db.query("select admin_pass_orders() r")).rows[0].r.length) throw new Error("digital card in the print queue");
    if ((await db.query("select admin_resident_stats() s")).rows[0].s.residents !== 1) throw new Error("stats wrong");
  });

  await test("resident card: codes run out after too many wrong tries or when they expire", async () => {
    const adminId = await makeStaff("admin");
    const m = await createUser();
    await openResidentCards(adminId);
    await as("authenticated", m);
    await db.query(...residentApply());
    const id = (await db.query("select id from resident_applications")).rows[0].id;
    await as("authenticated", adminId, "aal2");
    const code = (await db.query("select admin_resident_letters($1) l", [[id]])).rows[0].l[0].code;
    await as("authenticated", m);
    for (let i = 0; i < 10; i += 1) await db.query("select resident_confirm_code('WRONG')");
    if ((await db.query("select resident_confirm_code($1) r", [code])).rows[0].r !== "too_many") throw new Error("unlimited guesses");
    await asOwner();
    await db.query("update resident_applications set code_attempts = 0, code_expires_at = now() - interval '1 day' where id = $1", [id]);
    await as("authenticated", m);
    if ((await db.query("select resident_confirm_code($1) r", [code])).rows[0].r !== "expired") throw new Error("expired code worked");
    await db.query("select resident_withdraw()");
    if ((await db.query("select 1 from resident_applications where postcode is not null or address_line1 is not null")).rowCount) throw new Error("address kept");
  });

  await test("resident card: an optional fee is asked for after the check, and is fixed when someone applies", async () => {
    const adminId = await makeStaff("admin");
    const m = await createUser();
    const late = await createUser();
    await expectErrorAs(adminId, "select admin_set_resident_card(true, true, 10, 0, true, '', '', '{LL77}', 'Pilot')", /at least 30p/);
    await openResidentCards(adminId, { fee: 200, plasticFee: 300, place: "Town Hall, Tuesdays" });
    await as("anon");
    if ((await db.query("select pass_catalogue() c")).rows[0].c.resident.state !== "payments_off") throw new Error("fee without payments should close applications");
    await openCardOrders();
    await as("authenticated", m);
    await db.query(...residentApply({ proof: "in_person", plastic: true }));
    const id = (await db.query("select id from resident_applications")).rows[0].id;
    await openResidentCards(adminId, { fee: 900, plasticFee: 300, visitor: false });
    await db.query("select admin_resident_decide($1, true, 'Council tax bill seen')", [id]);
    await as("authenticated", m);
    const o = (await db.query("select id, status, amount_pence, address_line1 from pass_orders")).rows[0];
    if (o.status !== "awaiting_payment" || o.amount_pence !== 500 || o.address_line1 !== "1 High St") throw new Error(JSON.stringify(o));
    if ((await db.query("select 1 from passes")).rowCount) throw new Error("card issued before payment");
    await asOwner();
    const ctx = (await db.query("select pass_checkout_context($1, $2) c", [o.id, m])).rows[0].c;
    if (!ctx.billing_enabled || ctx.order.name_en !== "Resident card") throw new Error("resident fee needs the visitor card: " + JSON.stringify(ctx));
    await payForCard(o.id, 500);
    await as("authenticated", m);
    if ((await db.query("select 1 from passes where kind = 'resident'")).rowCount !== 1) throw new Error("no card after paying");
    // The visitor card is off, so it can't be bought, and the resident option can't be bought through it.
    await expectError("select pass_create_order('everything', 'clifftop', 'Ann Jones', '1 High St', null, 'Llangefni', 'LL77 7AA')", [], /not open yet/);
    await openResidentCards(adminId, { fee: 0, plasticFee: 300 });
    await as("authenticated", late);
    await expectError("select pass_create_order('resident', 'clifftop', 'Ann Jones', '1 High St', null, 'Llangefni', 'LL77 7AA')", [], /not available/);
    await db.query(...residentApply({ plastic: true, noPhone: true }));
    if ((await db.query("select amount_pence a from resident_applications")).rows[0].a !== 0) throw new Error("plastic must be free without a smartphone");
  });

  await test("resident card: renewal skips the check and adds a year; a card can be withdrawn; staff can add someone without an account", async () => {
    const adminId = await makeStaff("admin");
    const m = await createUser();
    await openResidentCards(adminId, { place: "Town Hall" });
    await as("authenticated", m);
    await db.query(...residentApply({ proof: "in_person" }));
    const id = (await db.query("select id from resident_applications")).rows[0].id;
    await as("authenticated", adminId, "aal2");
    await db.query("select admin_resident_decide($1, true, 'Bill seen')", [id]);
    await asOwner();
    await db.query("update passes set valid_until = current_date + 10 where user_id = $1", [m]);
    await as("authenticated", m);
    if ((await db.query(...residentApply())).rows[0].s !== "approved") throw new Error("renewal needed proof again");
    const days = (await db.query("select max(valid_until) - current_date d from passes")).rows[0].d;
    if (days < 374) throw new Error(`renewal lost the remaining days: ${days}`);
    const second = (await db.query("select id from resident_applications where id <> $1", [id])).rows[0].id;
    await as("authenticated", adminId, "aal2");
    await db.query("select admin_resident_decide($1, false, 'Moved away')", [second]);
    await as("authenticated", m);
    if ((await db.query("select 1 from passes where status = 'active'")).rowCount) throw new Error("withdrawn card still active");
    if ((await db.query(...residentApply())).rows[0].s !== "awaiting_proof") throw new Error("proof should be needed after a withdrawal");
    await as("authenticated", adminId, "aal2");
    const oid = (await db.query("select admin_resident_add('Mair Hughes', 'cymraeg', '2 High St', null, 'Holyhead', 'LL65 1AA', 'Council tax bill seen') id")).rows[0].id;
    const queue = (await db.query("select admin_pass_orders() r")).rows[0].r;
    if (queue.length !== 1 || queue[0].id !== oid || !queue[0].added_by_admin || !queue[0].card_number) throw new Error(JSON.stringify(queue));
    await db.query("select admin_pass_set_status($1, 'printing', 'Batch one')", [oid]);
    await db.query("update feature_flags set enabled = false where key = 'module.puffin_card'");
    await as("anon");
    if ((await db.query("select pass_catalogue() c")).rows[0].c.resident.state !== "closed") throw new Error("section switch ignored");
    if (!(await db.query("select pass_verify((select $1::text)) v", [queue[0].verify_token])).rows[0].v.valid) throw new Error("issued card stopped working");
  });

  await test("puffin pass: businesses manage their own card offers, shown only when published", async () => {
    const owner = await createUser();
    const outsider = await createUser();
    await asOwner();
    const org = (await db.query("insert into organisations (name, created_by) values ('Pass Café', $1) returning id", [owner])).rows[0].id;
    await db.query("insert into organisation_members values ($1, $2, 'owner') on conflict do nothing", [org, owner]);
    await as("authenticated", outsider);
    await expectError("insert into pass_offers (organisation_id, category_code, title) values ($1, 'drinks', 'Free coffee')", [org], /row-level security/);
    await as("authenticated", owner);
    await db.query("insert into pass_offers (organisation_id, category_code, title) values ($1, 'drinks', 'Free coffee')", [org]);
    await expectError("insert into pass_offers (organisation_id, category_code, title) values ($1, 'nope', 'Free coffee')", [org], /foreign key|not available/);
    await as("anon");
    if ((await db.query("select pass_offers_list() l")).rows[0].l.some((o) => o.business === "Pass Café")) throw new Error("draft business offer shown");
    await asOwner();
    await db.query("update organisations set directory_status = 'published' where id = $1", [org]);
    await as("anon");
    if (!(await db.query("select pass_offers_list() l")).rows[0].l.some((o) => o.business === "Pass Café")) throw new Error("published offer missing");
    await asOwner();
    for (let i = 0; i < 5; i += 1) await db.query("insert into pass_offers (organisation_id, category_code, title) values ($1, 'drinks', $2)", [org, `Offer ${i}`]);
    await expectError("insert into pass_offers (organisation_id, category_code, title) values ($1, 'drinks', 'One too many')", [org], /most card offers/);
    // Partner discount: off until an admin sets a percentage, only for businesses with a live offer, private to the team.
    await as("authenticated", owner);
    if ((await db.query("select pass_partner_discount($1) d", [org])).rows[0].d.eligible) throw new Error("discount on while 0%");
    await asOwner();
    await db.query("update site_settings set value = '20' where key = 'pass.partner_discount_percent'");
    await as("authenticated", owner);
    const d = (await db.query("select pass_partner_discount($1) d", [org])).rows[0].d;
    if (!d.eligible || d.percent !== 20 || d.months !== 12) throw new Error(JSON.stringify(d));
    await as("authenticated", outsider);
    if ((await db.query("select pass_partner_discount($1) d", [org])).rows[0].d !== null) throw new Error("outsider saw the discount");
    await as("authenticated", owner);
    await db.query("update pass_offers set active = false where organisation_id = $1", [org]);
    if ((await db.query("select pass_partner_discount($1) d", [org])).rows[0].d.eligible) throw new Error("paused offers still earn the discount");
  });

  await test("puffin pass demo: sample card and offers are labelled and registered", async () => {
    await asOwner();
    await db.query("select app.seed_demo_data()");
    const r = (await db.query(`select (select count(*) from passes where origin = 'demo')::int passes,
      (select count(*) from pass_offers where origin = 'demo' and title like 'Demo:%')::int offers,
      (select count(*) from pass_offers where origin = 'demo')::int all_offers,
      (select count(*) from pass_orders o where origin = 'demo' and not exists (select 1 from demo_data_registry d where d.table_name = 'pass_orders' and d.record_id = o.id::text))::int unregistered`)).rows[0];
    if (r.passes !== 1 || r.offers < 3 || r.offers !== r.all_offers || r.unregistered) throw new Error(JSON.stringify(r));
    if ((await db.query("select count(*)::int n from pass_visits where origin = 'demo'")).rows[0].n !== 4) throw new Error("demo visits missing");
  });

  await test("puffin pass scanner: a business link shows its own offer, records visits once a day, and stays private", async () => {
    const owner = await createUser();
    const editor = await createUser();
    const member = await createUser();
    await asOwner();
    const org = (await db.query("insert into organisations (name, created_by, directory_status) values ('Scan Café', $1, 'published') returning id", [owner])).rows[0].id;
    await db.query("insert into organisation_members values ($1, $2, 'owner'), ($1, $3, 'editor') on conflict do nothing", [org, owner, editor]);
    const drinks = (await db.query("insert into pass_offers (organisation_id, category_code, title) values ($1, 'drinks', 'Free coffee') returning id", [org])).rows[0].id;
    const food = (await db.query("insert into pass_offers (organisation_id, category_code, title) values ($1, 'shopping_dining', '10% off food') returning id", [org])).rows[0].id;
    await as("authenticated", editor);
    await expectError("select business_pass_scanner($1)", [org], /owner or a manager/);
    await as("authenticated", owner);
    const scanner = (await db.query("select business_pass_scanner($1) s", [org])).rows[0].s;
    if ((await db.query("select business_pass_scanner($1) s", [org])).rows[0].s !== scanner) throw new Error("link should stay the same");
    await as("authenticated", member);
    await openCardOrders();
    await as("authenticated", member);
    const order = (await db.query("select pass_create_order('drinks', 'clifftop', 'Ann Jones', '1 High St', null, 'Llangefni', 'LL77 7AA') id")).rows[0].id;
    await payForCard(order);
    const card = (await db.query("select verify_token from passes where order_id = $1", [order])).rows[0].verify_token;
    await as("anon");
    if ((await db.query("select pass_scan('0', $1) r", [card])).rows[0].r.scanner) throw new Error("bad link accepted");
    const scan = (await db.query("select pass_scan($1, $2) r", [scanner, card])).rows[0].r;
    if (!scan.valid || scan.business !== "Scan Café" || scan.name !== "Ann J." || scan.offers.length !== 2 || !scan.offers[0].covered || scan.offers[1].covered) throw new Error(JSON.stringify(scan));
    await expectError("select pass_record_visit($1, $2, $3)", [scanner, card, food], /does not cover/);
    const rec = (await db.query("select pass_record_visit($1, $2, $3) r", [scanner, card, drinks])).rows[0].r;
    if (rec.this_month !== 1) throw new Error(JSON.stringify(rec));
    await expectError("select pass_record_visit($1, $2, $3)", [scanner, card, drinks], /already been used here today/);
    if (!(await db.query("select pass_scan($1, $2) r", [scanner, card])).rows[0].r.limit_reached) throw new Error("limit not shown");
    await expectError("select * from pass_visits", [], /permission denied/);
    await expectError("select * from pass_scanners", [], /permission denied/);
    await as("authenticated", member);
    if ((await db.query("select 1 from pass_visits")).rowCount) throw new Error("member saw business visits");
    await as("authenticated", editor);
    const stats = (await db.query("select business_pass_stats($1) s", [org])).rows[0].s;
    if (stats.this_month !== 1 || stats.by_offer[0].title !== "Free coffee") throw new Error(JSON.stringify(stats));
    await as("authenticated", owner);
    await db.query("select business_pass_scanner($1, true)", [org]);
    await as("anon");
    if ((await db.query("select pass_scan($1, $2) r", [scanner, card])).rows[0].r.scanner) throw new Error("old link still works after reset");
  });
  await test("team messages: members see only their own, staff reply anonymously, and replies notify the member", async () => {
    const member = await createUser();
    const other = await createUser();
    const staff = await createUser();
    await asOwner();
    await db.query("insert into user_roles (user_id, role) values ($1, 'moderator') on conflict do nothing", [staff]);
    await as("anon");
    await expectError("select support_start('Hello there', 'Hi')", [], /permission denied/);
    await as("authenticated", member);
    await expectError("select support_start('Hi', 'Too short a subject')", [], /subject of 3 to 120/);
    const tid = (await db.query("select support_start('Question about my listing', 'Can you help?') id")).rows[0].id;
    await expectError("insert into support_messages (thread_id, from_staff, body) values ($1, true, 'fake staff reply')", [tid], /permission denied/);
    await expectError("update support_threads set status = 'closed' where id = $1", [tid], /permission denied/);
    await as("authenticated", other);
    if ((await db.query("select 1 from support_threads")).rowCount) throw new Error("another member saw the conversation");
    await expectError("select support_reply($1, 'butting in')", [tid], /not found/);
    await as("authenticated", staff);
    await expectError("select admin_support_threads()", [], /two-factor/);
    await as("authenticated", staff, "aal2");
    const list = (await db.query("select admin_support_threads('open') l")).rows[0].l;
    const row = list.find((r) => r.id === tid);
    if (!row || !row.unread) throw new Error(JSON.stringify(list));
    if ((await db.query("select (my_unread_messages() ->> 'staff')::int n")).rows[0].n < 1) throw new Error("staff badge missing");
    await db.query("select support_reply($1, 'Yes, of course.')", [tid]);
    await db.query("select admin_support_set_status($1, 'closed')", [tid]);
    const thread = (await db.query("select admin_support_thread($1) t", [tid])).rows[0].t;
    if (thread.messages.length !== 2 || !thread.messages[1].sender_name) throw new Error("staff should see who replied");
    await as("authenticated", member);
    if ((await db.query("select (my_unread_messages() ->> 'team')::int n")).rows[0].n !== 1) throw new Error("member badge missing");
    if (!(await db.query("select 1 from notifications where kind = 'support_reply'")).rowCount) throw new Error("no notification");
    await expectError("select sender_id from support_messages", [], /permission denied/);
    const msgs = (await db.query("select from_staff, body from support_messages order by created_at")).rows;
    if (msgs.length !== 2 || !msgs[1].from_staff) throw new Error(JSON.stringify(msgs));
    await db.query("select support_mark_read($1)", [tid]);
    if ((await db.query("select (my_unread_messages() ->> 'team')::int n")).rows[0].n !== 0) throw new Error("still unread");
    await db.query("select support_reply($1, 'Thanks!')", [tid]);
    if ((await db.query("select status from support_threads where id = $1", [tid])).rows[0].status !== "open") throw new Error("member reply should reopen");
    await expectError("select admin_support_start($1, 'Hello', 'Hi')", [other], /two-factor/);
    await as("authenticated", staff, "aal2");
    const started = (await db.query("select admin_support_start($1, 'About your listing', 'Please add a photo.') id", [other])).rows[0].id;
    await as("authenticated", other);
    if ((await db.query("select id from support_threads")).rows[0]?.id !== started) throw new Error("member can't see a staff-started conversation");
    await asOwner();
    if (!(await db.query("select 1 from audit_logs where entity_type = 'support_threads' and action = 'support_closed'")).rowCount) throw new Error("close not audited");
  });

  await test("team messages demo: fictional conversations are labelled and registered", async () => {
    await asOwner();
    await db.query("select app.seed_demo_data()");
    const r = (await db.query(`select (select count(*) from support_threads where origin = 'demo' and subject like 'Demo:%')::int threads,
      (select count(*) from support_messages m where origin = 'demo' and not exists (select 1 from demo_data_registry d
         where d.table_name = 'support_messages' and d.record_id = m.id::text))::int unregistered`)).rows[0];
    if (r.threads !== 2 || r.unregistered) throw new Error(JSON.stringify(r));
  });

  // ---------------------------------------------------------------------------
  // Tiers, prices and the founding business offer
  // ---------------------------------------------------------------------------
  await test("tiers and prices: starting prices, and only administrators change them, with a reason", async () => {
    const admin = await makeStaff("admin");
    await as("anon");
    const { rows } = await db.query("select plan_code || ':' || billing_interval k, amount_pence p from plan_prices");
    const got = Object.fromEntries(rows.map((r) => [r.k, r.p]));
    const want = { "enhanced:month": 600, "enhanced:year": 6000, "premium:month": 1200, "premium:year": 12000, "island_advertiser:month": 2500, "island_advertiser:year": 25000 };
    for (const [k, v] of Object.entries(want)) if (got[k] !== v) throw new Error(`${k}: ${got[k]}`);
    const spaces = Object.fromEntries((await db.query("select code, monthly_pence p from placements")).rows.map((r) => [r.code, r.p]));
    if (spaces.header !== 4000 || spaces.homepage !== 4000 || spaces.category !== 3000 || spaces.sidebar !== 2000) throw new Error(JSON.stringify(spaces));
    await as("authenticated", await createUser());
    await expectError("select admin_set_plan_price('premium', 'month', 100, 'cheaper')", [], /Administrator access/);
    await as("authenticated", admin, "aal2");
    await expectError("select admin_set_plan_price('premium', 'month', 1500, '')", [], /reason is required/);
    await expectError("select admin_set_plan_price('basic', 'month', 500, 'charge for basic')", [], /paid plan/);
    await db.query("select admin_set_plan_price('premium', 'month', 1500, 'New season price')");
    await db.query("select admin_set_placement_price('sidebar', null, 'Not selling this one')");
    await asOwner();
    if ((await db.query("select amount_pence p from plan_prices where plan_code = 'premium' and billing_interval = 'month'")).rows[0].p !== 1500) throw new Error("price not changed");
    if ((await db.query("select 1 from audit_logs where action in ('plan_price_changed', 'placement_price_changed')")).rowCount !== 2) throw new Error("not audited");
  });

  await test("Enhanced shows 3 gallery photos, and a downgrade hides the extra ones without deleting them", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await as("authenticated", owner);
    const add = (n) => db.query("insert into business_images (organisation_id, storage_path, position) values ($1, $2, $3)", [org, `${org}/p${n}.jpg`, n]);
    await expectError("insert into business_images (organisation_id, storage_path) values ($1, $2)", [org, `${org}/a.jpg`], /Enhanced plan/);
    await grantPlan(org, "premium");
    await as("authenticated", owner);
    for (let i = 0; i < 5; i++) await add(i);
    const shown = async () => {
      await as("anon");
      return (await db.query("select storage_path from business_images where organisation_id = $1", [org])).rowCount;
    };
    if (await shown() !== 5) throw new Error("Premium should show all 5");
    await asOwner();
    await db.query("update subscriptions set plan_code = 'enhanced' where organisation_id = $1", [org]);
    if (await shown() !== 3) throw new Error("Enhanced should show 3");
    await as("authenticated", owner);
    if ((await db.query("select 1 from business_images where organisation_id = $1", [org])).rowCount !== 5) throw new Error("photos lost");
    await expectError("insert into business_images (organisation_id, storage_path) values ($1, $2)", [org, `${org}/b.jpg`], /limit/);
  });

  await test("Island Advertiser includes one banner at a time in the standard spaces; other spaces are booked separately", async () => {
    const owner = await createUser();
    const admin = await makeStaff("admin");
    const org = await publishedBusiness(owner);
    await grantPlan(org, "island_advertiser");
    const first = await campaign(owner, org, "sidebar");
    const second = await campaign(owner, org, "in_content");
    const home = await campaign(owner, org, "homepage", 30, [728, 90]);
    await as("authenticated", owner);
    await db.query("select campaign_submit($1)", [first]);
    await expectError("select campaign_submit($1)", [second], /1 banner advert at a time/);
    await expectError("select campaign_submit($1)", [home], /booked separately/);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_campaign_action($1, 'book', 'Paid by invoice')", [home]);
    await as("authenticated", owner);
    await db.query("select campaign_submit($1)", [home]);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_campaign_action($1, 'approve')", [home]);
    await as("anon");
    if ((await db.query("select 1 from ads_for_placement('homepage')")).rowCount !== 1) throw new Error("booked homepage advert not served");
  });

  // An advert made at sign-up: no dates, any standard space, one image for each size.
  async function autoAdvert(owner, org, space = null) {
    await as("authenticated", owner);
    const c = (await db.query("insert into advertising_campaigns (organisation_id, name, placement_code, automatic, any_space, starts_at, ends_at, ready_at, waiting_since) values ($1, 'Fresh bread daily', $2, true, $3, now(), now() + interval '9 years', now(), now()) returning id, ready_at, waiting_since, ends_at < now() + interval '1 year 1 day' ok",
      [org, space ?? "sidebar", !space])).rows[0];
    if (c.ready_at || c.waiting_since || !c.ok) throw new Error(`members set the running order: ${JSON.stringify(c)}`);
    for (const [w, h] of space ? [[300, 250]] : [[300, 250], [728, 90], [320, 50]]) {
      await db.query("insert into advertisements (campaign_id, image_path, width, height, alt_text, destination_url) values ($1, $2, $3, $4, 'Fresh bread daily', 'https://example.com/')", [c.id, `${org}/${w}.png`, w, h]);
    }
    await db.query("select campaign_submit($1)", [c.id]);
    return c.id;
  }
  const advert = async (c) => {
    await asOwner();
    return (await db.query("select *, app.campaign_serving(a) serving from advertising_campaigns a where id = $1", [c])).rows[0];
  };
  const advertMail = async (uid) => {
    await asOwner();
    return (await db.query("select subject from support_threads where member_id = $1 order by created_at, id", [uid])).rows.map((r) => r.subject);
  };

  await test("an advert chosen at sign-up runs itself: one approval, then it starts, stops and returns with the plan", async () => {
    const owner = await createUser();
    const admin = await makeStaff("admin");
    const org = await createBusiness(owner);
    const c = await autoAdvert(owner, org);
    let a = await advert(c);
    if (a.status !== "draft" || !a.ready_at) throw new Error("should wait for the plan without bothering a reviewer");
    await grantPlan(org, "island_advertiser");
    if ((await advert(c)).status !== "draft") throw new Error("sent before the business was submitted");
    await asOwner();
    await db.query("update organisations set directory_status = 'pending' where id = $1", [org]);
    if ((await advert(c)).status !== "pending_review") throw new Error("not sent for review");

    await as("authenticated", owner);
    await expectError("select admin_campaign_action($1, 'approve')", [c], /Administrator access/);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_campaign_action($1, 'approve')", [c]);
    a = await advert(c);
    if (a.serving || !a.waiting_since) throw new Error("ran before the business was published");
    await db.query("update organisations set directory_status = 'published' where id = $1", [org]);
    a = await advert(c);
    if (!a.serving) throw new Error("didn't start by itself");
    const mail = await advertMail(owner);
    if (!mail.includes("Your advert is waiting for a space") || !mail.includes("Your advert is approved")) throw new Error(JSON.stringify(mail));
    await as("anon");
    const shown = await db.query("select width, height from ads_for_placement($1, null, null, 4)", [a.placement_code]);
    const space = (await db.query("select * from placements where code = $1", [a.placement_code])).rows[0];
    if (!shown.rowCount || space.premium || shown.rows.some((r) => r.width !== space.width && r.width !== space.mobile_width)) throw new Error("wrong image for the space");

    // The plan ends: it stops at once. The plan comes back: so does the advert, with no second check.
    await asOwner();
    await db.query("update subscriptions set status = 'cancelled' where organisation_id = $1", [org]);
    a = await advert(c);
    if (a.serving || !a.waiting_since || a.status !== "approved") throw new Error("kept its place without a plan");
    await grantPlan(org, "island_advertiser");
    if (!(await advert(c)).serving) throw new Error("didn't return with the plan");

    // It never needs renewing.
    await db.query("update advertising_campaigns set ends_at = now() + interval '1 day' where id = $1", [c]);
    await db.query("select app.run_campaigns()");
    if ((await db.query("select ends_at > now() + interval '300 days' ok from advertising_campaigns where id = $1", [c])).rows[0].ok !== true) throw new Error("ran out");
  });

  await test("adverts that can go anywhere spread out, and full spaces are filled in order of approval", async () => {
    const admin = await makeStaff("admin");
    await asOwner();
    await db.query("update placements set max_active = 0 where code not in ('sidebar', 'footer')");
    await db.query("update placements set max_active = 1 where code in ('sidebar', 'footer')");
    const made = [];
    for (let i = 0; i < 4; i += 1) {
      const owner = await createUser();
      const org = await publishedBusiness(owner);
      await grantPlan(org, "island_advertiser");
      const c = await autoAdvert(owner, org);
      await as("authenticated", admin, "aal2");
      await db.query("select admin_campaign_action($1, 'approve')", [c]);
      await asOwner();
      await db.query("update advertising_campaigns set waiting_since = waiting_since + make_interval(secs => $2) where id = $1", [c, i]);
      made.push({ c, owner });
    }
    const state = [];
    for (const m of made) state.push(await advert(m.c));
    if (new Set(state.slice(0, 2).map((s) => s.placement_code)).size !== 2 || !state[0].serving || !state[1].serving) throw new Error("didn't spread out");
    if (state[2].serving || state[3].serving) throw new Error("overbooked");
    await as("anon");
    const spaces = (await db.query("select * from ad_spaces()")).rows;
    if (spaces.find((s) => s.code === "footer").free !== 0) throw new Error("full space shown as free");
    await as("authenticated", made[1].owner);
    await expectError("select campaign_withdraw($1)", [made[0].c], /not found/);
    await db.query("select campaign_withdraw($1)", [made[1].c]);
    if ((await advert(made[1].c)).status !== "draft") throw new Error("not taken down");
    if (!(await advert(made[2].c)).serving || (await advert(made[3].c)).serving) throw new Error("wrong advert took the free place");
    // More room lets the rest in straight away.
    await db.query("update placements set max_active = 2 where code = 'footer'");
    if (!(await advert(made[3].c)).serving) throw new Error("extra room not used");
  });

  await test("adverts between dates finish by themselves, and automatic ones can't use separately booked spaces", async () => {
    const owner = await createUser();
    const admin = await makeStaff("admin");
    const org = await publishedBusiness(owner);
    await grantPlan(org, "island_advertiser");
    const c = await campaign(owner, org);
    await db.query("select campaign_submit($1)", [c]);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_campaign_action($1, 'approve')", [c]);
    await asOwner();
    await db.query("update advertising_campaigns set ends_at = now() - interval '1 minute' where id = $1", [c]);
    await db.query("select app.run_campaigns()");
    if ((await advert(c)).status !== "ended" || !(await advertMail(owner)).includes("Your advert has finished")) throw new Error("didn't finish");
    await as("authenticated", owner);
    await expectError("select app.run_campaigns()", [], /permission denied/);
    const next = await autoAdvert(owner, org, "in_content");
    await expectError("update advertising_campaigns set any_space = true where id = $1", [next], /draft or rejected/);
    await as("authenticated", admin, "aal2");
    await expectError("select admin_campaign_action($1, 'book', 'Paid by invoice')", [next], /start and end dates/);
    await db.query("select admin_campaign_action($1, 'reject', 'The picture is too dark')", [next]);
    if (!(await advertMail(owner)).includes("Your advert needs a change")) throw new Error("business not told");
    await as("authenticated", owner);
    if ((await db.query("delete from advertising_campaigns where id = $1", [next])).rowCount !== 1) throw new Error("rejected advert can't be cleared");
    let refused = null;
    await db.query("savepoint h");
    try { await autoAdvert(owner, org, "category"); } catch (err) { refused = err.message; await db.query("rollback to savepoint h"); }
    if (!/booked separately/.test(refused ?? "")) throw new Error(`premium space: ${refused}`);
  });

  // Free months only run once the site has launched. Call it first, so the test's records aren't demo ones.
  const launch = async () => {
    await asOwner();
    await db.query("update launch_state set environment = 'live', stage = 'public_live'");
  };
  const takePlace = (org) => db.query("select founding_join($1) until", [org]);
  const offerNow = async () => (await db.query("select founding_offer() o")).rows[0].o;
  const planNow = async (org) => (await db.query("select app.org_has($1, 'offers') h", [org])).rows[0].h;

  await test("founding offer: a business takes a real place once, gets the plan for six months, then Basic", async () => {
    await launch();
    const owner = await createUser();
    const stranger = await createUser();
    const org = await publishedBusiness(owner);
    const draft = await createBusiness(owner);
    await as("anon");
    let o = await offerNow();
    if (!o.open || o.places !== 50 || o.taken !== 0 || o.left !== 50 || o.months !== 6 || o.plan !== "island_advertiser") throw new Error(JSON.stringify(o));
    await expectError("select founding_join($1)", [org], /permission denied/);
    await as("authenticated", stranger);
    await expectError("select founding_join($1)", [org], /owner or a manager/);
    await as("authenticated", owner);
    await expectError("select founding_join($1)", [draft], /Submit your business/);
    await expectError("insert into founding_members (organisation_id, plan_code, months) values ($1, 'premium', 24)", [org], /permission denied/);
    await expectError("update organisations set founding_business = true where id = $1", [org], /cannot be changed/);
    const until = (await takePlace(org)).rows[0].until;
    await expectError("select founding_join($1)", [org], /already has a founding place/);
    await asOwner();
    if (!(await db.query("select abs(extract(epoch from $1::timestamptz - (now() + interval '6 months'))) < 1 ok", [until])).rows[0].ok) throw new Error(`ends ${until}`);
    if (!(await planNow(org))) throw new Error("Premium not given");
    if (!(await db.query("select app.org_has($1, 'banner_placements') h", [org]).then((r) => r.rows[0].h))) throw new Error("the banner should be included");
    await as("anon");
    o = await offerNow();
    if (o.taken !== 1 || o.left !== 49) throw new Error(JSON.stringify(o));
    if (!(await db.query("select founding_business f from organisations where id = $1", [org])).rows[0].f) throw new Error("no badge");
    if ((await db.query("select has_table_privilege('anon', 'founding_members', 'select') p")).rows[0].p) throw new Error("the list of founders is public");
    await asOwner();
    await db.query("update subscriptions set current_period_end = now() - interval '1 minute' where organisation_id = $1", [org]);
    if (await planNow(org)) throw new Error("Premium didn't end");
    await db.query("select app.run_plan_endings()");
    const s = (await db.query("select status from subscriptions where organisation_id = $1", [org])).rows[0].status;
    if (s !== "cancelled") throw new Error(`still ${s}`);
    if ((await db.query("select directory_status d from organisations where id = $1", [org])).rows[0].d !== "published") throw new Error("Basic listing lost");
    if ((await offerNow()).taken !== 1) throw new Error("an ended place must stay counted");
  });

  await test("founding offer: free months start when a waiting business is published", async () => {
    await launch();
    const owner = await createUser();
    const org = await createBusiness(owner);
    await as("authenticated", owner);
    await db.query("select business_submit($1)", [org]);
    await takePlace(org);
    await asOwner();
    await db.query("update subscriptions set current_period_end = current_period_end - interval '20 days' where organisation_id = $1", [org]);
    await db.query("update organisations set directory_status = 'published' where id = $1", [org]);
    const full = async () => (await db.query("select current_period_end = now() + interval '6 months' ok from subscriptions where organisation_id = $1", [org])).rows[0].ok;
    if (!(await full())) throw new Error("waiting time was counted");
    await db.query("update subscriptions set current_period_end = now() + interval '1 month' where organisation_id = $1", [org]);
    await db.query("update organisations set directory_status = 'suspended' where id = $1", [org]);
    await db.query("update organisations set directory_status = 'published' where id = $1", [org]);
    if (await full()) throw new Error("republishing restarted the free months");
  });

  await test("founding offer: closes when full or switched off, and administrators change or remove places", async () => {
    await launch();
    const admin = await makeStaff("admin");
    const owners = [await createUser(), await createUser()];
    const orgs = [await publishedBusiness(owners[0]), await publishedBusiness(owners[1])];
    await as("authenticated", owners[0]);
    await expectError("select admin_set_founding_offer(true, 500, 24, 'premium', '{30}', 'mine')", [], /Administrator access/);
    await expectError("select admin_founding_members()", [], /Administrator access/);
    await as("authenticated", admin, "aal2");
    await expectError("select admin_set_founding_offer(true, 50, 6, 'basic', '{30}', 'oops')", [], /paid plan/);
    await db.query("select admin_set_founding_offer(true, 1, 3, 'enhanced', '{14}', 'Smaller offer')");
    await as("authenticated", owners[0]);
    await takePlace(orgs[0]);
    await as("authenticated", owners[1]);
    await expectError("select founding_join($1)", [orgs[1]], /have been taken/);
    if ((await offerNow()).open) throw new Error("full offer still open");
    await as("authenticated", admin, "aal2");
    const list = (await db.query("select admin_founding_members() l")).rows[0].l;
    if (list.length !== 1 || list[0].plan !== "enhanced" || !list[0].free_now || !list[0].email) throw new Error(JSON.stringify(list));
    await db.query("select admin_founding_remove($1, 'Not a real business')", [orgs[0]]);
    await asOwner();
    if ((await db.query("select app.org_has($1, 'logo') h", [orgs[0]])).rows[0].h) throw new Error("plan kept after removal");
    await as("authenticated", owners[1]);
    await takePlace(orgs[1]);
    await as("authenticated", admin, "aal2");
    await db.query("select admin_set_founding_offer(false, 50, 6, 'premium', '{30,7}', 'Closing for now')");
    await as("authenticated", owners[0]);
    await expectError("select founding_join($1)", [orgs[0]], /not open/);
  });

  await test("free plans: owners are reminded once at each point, in their language, then told when it ends", async () => {
    await launch();
    const owner = await createUser({ display_name: "Owner", locale: "cy" });
    const org = await publishedBusiness(owner);
    await as("authenticated", owner);
    await takePlace(org);
    const run = async () => (await db.query("select app.run_plan_endings() r")).rows[0].r;
    const mail = async () => (await db.query("select m.body from support_messages m join support_threads t on t.id = m.thread_id where t.member_id = $1 order by m.created_at", [owner])).rows.map((r) => r.body);
    const endsIn = (d) => db.query("update subscriptions set current_period_end = now() + make_interval(days => $2) where organisation_id = $1", [org, d]);
    await asOwner();
    if ((await run()).reminded !== 0) throw new Error("reminded too early");
    await endsIn(29);
    if ((await run()).reminded !== 1 || (await run()).reminded !== 0) throw new Error("30-day reminder should go once");
    await endsIn(6);
    if ((await run()).reminded !== 1 || (await run()).reminded !== 0) throw new Error("7-day reminder should go once");
    let m = await mail();
    if (m.length !== 2 || !m[0].includes("Hysbysebwr yr Ynys") || !m[0].includes("ddim ar werth eto")) throw new Error(JSON.stringify(m));
    await as("authenticated", owner);
    if ((await db.query("select (my_unread_messages() ->> 'team')::int n")).rows[0].n !== 2) throw new Error("no header badge");
    await expectError("select app.run_plan_endings()", [], /permission denied/);
    await asOwner();
    await endsIn(-1);
    if ((await run()).ended !== 1 || (await run()).ended !== 0) throw new Error("ending should be told once");
    if ((await mail()).length !== 3) throw new Error("no message at the end");
    // A business that has chosen a plan isn't chased, and one missed run sends one reminder, not two.
    const other = await publishedBusiness(owner);
    await grantPlan(other, "premium", "2099-01-01");
    await db.query("update subscriptions set current_period_end = now() + interval '3 days' where organisation_id = $1", [other]);
    if ((await run()).reminded !== 1 || (await mail()).length !== 4) throw new Error("late run should send one reminder");
    await db.query("update subscriptions set reminders_sent = '{}' where organisation_id = $1", [other]);
    await db.query("insert into subscriptions (organisation_id, plan_code, status, source, stripe_subscription_id) values ($1, 'premium', 'trialing', 'stripe', 'sub_f')", [other]);
    if ((await run()).reminded !== 0 || (await mail()).length !== 4) throw new Error("paying business was chased");
  });

  await test("a founding business gets a banner that runs by itself, with room for all fifty", async () => {
    const owner = await createUser();
    const admin = await makeStaff("admin");
    const org = await publishedBusiness(owner);
    const c = await autoAdvert(owner, org);
    await takePlace(org);
    if ((await advert(c)).status !== "pending_review") throw new Error("taking a place didn't send the advert for checking");
    await as("authenticated", admin, "aal2");
    await db.query("select admin_campaign_action($1, 'approve')", [c]);
    if (!(await advert(c)).serving) throw new Error("founder's advert not running");
    const room = (await db.query("select sum(max_active)::int n from placements where active and not premium")).rows[0].n;
    if (room < 50) throw new Error(`room for ${room}`);
    // In a busy space every pick still includes a size for phones.
    const fill = await campaign(owner, org, "footer", 30, [728, 90]);
    await asOwner();
    await db.query("insert into advertisements (campaign_id, image_path, width, height, alt_text, destination_url) values ($1, $2, 320, 50, 'Our winter offer', 'https://example.com/offer')", [fill, `${org}/m.png`]);
    await db.query("update advertising_campaigns set booked_by_admin = true, status = 'approved' where id = $1", [fill]);
    for (let i = 0; i < 8; i += 1) {
      const { rows: [n] } = await db.query("insert into advertising_campaigns (organisation_id, name, placement_code, starts_at, ends_at, status, booked_by_admin) select organisation_id, name, placement_code, starts_at, ends_at, status, true from advertising_campaigns where id = $1 returning id", [fill]);
      await db.query("insert into advertisements (campaign_id, image_path, width, height, alt_text, destination_url) select $1, image_path, width, height, alt_text, destination_url from advertisements where campaign_id = $2", [n.id, fill]);
    }
    for (let i = 0; i < 40; i += 1) {
      const { rows } = await db.query("select width from ads_for_placement('footer', null, null, 4)");
      if (!rows.some((r) => r.width === 320) || !rows.some((r) => r.width === 728)) throw new Error("a size was missing");
    }
  });

  await test("choosing a plan early keeps the free months, but not for a bigger plan", async () => {
    await launch();
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await asOwner();
    await db.query("update site_settings set value = '\"premium\"' where key = 'founding.plan'");
    await as("authenticated", owner);
    await takePlace(org);
    await expectError("select billing_free_until($1, 'premium')", [org], /permission denied/);
    await as("service_role");
    const free = async (plan) => (await db.query("select billing_free_until($1, $2) f", [org, plan])).rows[0].f;
    if (!(await free("premium")) || !(await free("enhanced"))) throw new Error("free time lost");
    if (await free("island_advertiser")) throw new Error("free time given for a bigger plan");
  });

  // Joining by invitation, and free months that wait for launch day
  const inviteStage = async () => {
    const adminId = await makeStaff("admin");
    await as("authenticated", adminId, "aal2");
    await db.query("select admin_open_by_invitation('invitation', 'Businesses first')");
    return adminId;
  };
  const invite = async (adminId, label = "Harbour Café") => {
    await as("authenticated", adminId, "aal2");
    return (await db.query("select admin_create_invitation($1) i", [label])).rows[0].i.token;
  };
  const teamMail = async (uid) => {
    await asOwner();
    return (await db.query("select t.subject, m.body from support_messages m join support_threads t on t.id = m.thread_id where t.member_id = $1 order by m.created_at", [uid])).rows;
  };

  await test("invitations: only an administrator opens the stage and makes or cancels links", async () => {
    const member = await createUser();
    await as("authenticated", member);
    await expectError("select admin_open_by_invitation('invitation', 'Mine')", [], /Administrator access/);
    await expectError("select admin_create_invitation('My shop')", [], /Administrator access/);
    await expectError("select admin_revoke_invitation(gen_random_uuid())", [], /Administrator access/);
    await as("anon");
    await expectError("select admin_create_invitation('My shop')", [], /permission denied/);
    const adminId = await makeStaff("admin");
    await as("authenticated", adminId);
    await expectError("select admin_create_invitation('My shop')", [], /two-factor/);
    await as("authenticated", adminId, "aal2");
    await expectError("select admin_open_by_invitation('yes', 'Businesses first')", [], /Type invitation/);
    await expectError("select admin_open_by_invitation('invitation', '')", [], /reason is required/);
    await db.query("select admin_open_by_invitation('invitation', 'Businesses first')");
    const st = (await db.query("select environment || '/' || stage s from launch_state")).rows[0].s;
    if (st !== "live/private_beta") throw new Error(st);
    await expectError("select admin_open_by_invitation('invitation', 'Again')", [], /already left demo/);
    await invite(adminId);
    await as("authenticated", member);
    if ((await db.query("select count(*)::int n from beta_invitations")).rows[0].n !== 0) throw new Error("a member can see the invitations");
  });

  await test("invitations: the database refuses a new account without a working link, and each link works once", async () => {
    const adminId = await inviteStage();
    await asOwner();
    const join = "insert into auth.users (email, raw_user_meta_data) values ($1, $2)";
    await expectError(join, ["a@example.test", {}], /by invitation/);
    await expectError(join, ["a@example.test", { invite: "made-up" }], /by invitation/);
    const token = await invite(adminId);
    await as("anon");
    const check = async (x) => (await db.query("select invitation_check($1) c", [x])).rows[0].c;
    const c = await check(token);
    if (!c.ok || c.label !== "Harbour Café") throw new Error(JSON.stringify(c));
    if ((await check("made-up")).ok || (await check(null)).ok) throw new Error("accepted a made-up link");
    const uid = await createUser({ display_name: "Siân", invite: token });
    const kept = (await db.query("select raw_user_meta_data ? 'invite' k from auth.users where id = $1", [uid])).rows[0].k;
    if (kept) throw new Error("the link was kept on the account");
    if ((await check(token)).ok) throw new Error("a used link still works");
    await expectError(join, ["b@example.test", { invite: token }], /by invitation/);
    const cancelled = await invite(adminId, "Old Mill");
    const id = (await db.query("select id from beta_invitations where label = 'Old Mill'")).rows[0].id;
    await db.query("select admin_revoke_invitation($1)", [id]);
    await expectError("select admin_revoke_invitation($1)", [id], /already been used or cancelled/);
    const late = await invite(adminId, "Late Shop");
    await asOwner();
    await db.query("update beta_invitations set expires_at = now() - interval '1 minute' where label = 'Late Shop'");
    for (const x of [cancelled, late]) await expectError(join, ["c@example.test", { invite: x }], /by invitation/);
    await db.query("update launch_state set stage = 'public_live'");
    await createUser(); // open to everyone after launch
  });

  await test("founding months wait for launch day, then start in full by themselves, once", async () => {
    const adminId = await inviteStage();
    const owner = await createUser({ display_name: "Owner", invite: await invite(adminId) });
    const welsh = await createUser({ display_name: "Perchennog", locale: "cy", invite: await invite(adminId) });
    const live = await publishedBusiness(owner);
    const waiting = await createBusiness(welsh);
    await as("authenticated", welsh);
    await db.query("select business_submit($1)", [waiting]);
    if ((await takePlace(waiting)).rows[0].until !== null) throw new Error("the clock started before launch");
    await as("authenticated", owner);
    if ((await takePlace(live)).rows[0].until !== null) throw new Error("the clock started before launch");
    if ((await offerNow()).launched) throw new Error("the page would say the site has launched");
    if (!(await planNow(live))) throw new Error("the plan should work before launch");
    let mail = await teamMail(owner);
    if (mail.length !== 1 || !/6 free months don't start until the day/.test(mail[0].body)) throw new Error(JSON.stringify(mail));
    mail = await teamMail(welsh);
    if (mail.length !== 1 || !/ddim yn dechrau tan y diwrnod/.test(mail[0].body)) throw new Error(JSON.stringify(mail));
    // Nothing runs out or is chased while waiting, and approval doesn't start the clock.
    const run = (await db.query("select app.run_plan_endings() r")).rows[0].r;
    if (run.reminded || run.ended) throw new Error(JSON.stringify(run));
    const third = await createBusiness(owner);
    await as("authenticated", owner);
    await db.query("select business_submit($1)", [third]);
    await takePlace(third);
    await asOwner();
    await db.query("update organisations set directory_status = 'published' where id = $1", [third]);
    const row = async (org) => (await db.query(
      `select f.started_at is not null started, s.current_period_end = now() + interval '6 months' full_time, s.current_period_end ends
         from founding_members f join subscriptions s on s.id = f.subscription_id where f.organisation_id = $1`, [org])).rows[0];
    if ((await row(third)).started) throw new Error("approval started the clock before launch");
    await db.query("update feature_flags set enabled = true where key = 'billing.enabled'");
    const canPay = async () => (await db.query("select billing_checkout_context($1, $2) c", [live, owner])).rows[0].c.billing_enabled;
    if (await canPay()) throw new Error("a waiting business could be charged");
    await as("authenticated", adminId, "aal2");
    const listed = (await db.query("select admin_founding_members() l")).rows[0].l;
    if (listed.length !== 3 || listed.some((x) => !x.free_now || x.started || x.ends_at)) throw new Error(JSON.stringify(listed));

    await db.query("select admin_set_launch_stage('soft_launch', 'soft_launch', 'Quiet opening')");
    await asOwner();
    if ((await row(live)).started) throw new Error("a soft launch started the clock");
    await as("authenticated", adminId, "aal2");
    await db.query("select admin_set_launch_stage('public_live', 'public_live', 'Launch day')");
    await asOwner();
    for (const org of [live, third]) {
      const r = await row(org);
      if (!r.started || !r.full_time) throw new Error(JSON.stringify(r));
    }
    if (!(await canPay()) || !(await offerNow()).launched) throw new Error("still treated as waiting after launch");
    mail = await teamMail(owner);
    if (mail.filter((m) => m.subject === "Hello Anglesey has launched" && /is free for .* until \d+ /.test(m.body)).length !== 2) throw new Error(JSON.stringify(mail));
    // Still waiting for approval: its months start in full when it is approved.
    if ((await row(waiting)).started) throw new Error("an unapproved business was started");
    if ((await teamMail(welsh)).length !== 1) throw new Error("an unapproved business was told its months had started");
    await db.query("update subscriptions set current_period_end = now() + interval '1 month' where organisation_id = any ($1)", [[waiting, live]]);
    await db.query("update organisations set directory_status = 'published' where id = $1", [waiting]);
    if (!(await row(waiting)).full_time) throw new Error("time waiting for approval was counted");
    // Going back and launching again doesn't give the months twice.
    await db.query("update launch_state set stage = 'private_beta'");
    await db.query("update launch_state set stage = 'public_live'");
    if ((await row(live)).full_time || (await teamMail(owner)).length !== mail.length) throw new Error("relaunching restarted the clock");
  });

  // "Book a table" links
  const bookingPlace = async (over = {}) => {
    await asOwner();
    const { rows } = await db.query(
      `insert into places (kind, type, name, postcode, point, website, fsa_ref)
       values ('eat_drink', 'restaurant', 'Harbour Lantern', 'LL59 5AB', extensions.st_setsrid(extensions.st_makepoint(-4.17, 53.22), 4326)::extensions.geography, $1, $2) returning id`,
      ["website" in over ? over.website : "https://lantern.example.com/", `test-${Math.random()}`]);
    return rows[0].id;
  };
  const shownLink = async (id) => {
    await as("anon", null);
    return (await db.query("select bookable_places() ->> $1 as u", [id])).rows[0].u;
  };
  const bookingResult = (result, more = {}) => JSON.stringify({ website: "https://lantern.example.com/", result, candidates: [], ...more });

  await test("booking links: only administrators and the scheduled check can read or change them", async () => {
    const id = await bookingPlace();
    const member = await createUser();
    await as("anon", null);
    await expectError("select * from place_bookings", [], /permission denied/);
    await expectError("select bookings_due()", [], /Not allowed/);
    await expectError("select booking_save($1, $2, 'guess')", [id, bookingResult("none")], /Not allowed/);
    await expectError("select admin_set_booking($1, 'never')", [id], /permission denied/);
    await as("authenticated", member);
    if ((await db.query("select 1 from place_bookings")).rowCount) throw new Error("member can read booking checks");
    for (const sql of ["select admin_set_booking($1, 'never')", "select booking_save($1, '{}')"]) await expectError(sql, [id], /Administrator|Not allowed/);
    await expectError("select admin_bookings_status()", [], /Administrator/);
    await expectError("select admin_bookings_list()", [], /Administrator/);
    await expectError("select admin_set_booking_schedule(true, 'https://x.example/functions/v1/check-bookings')", [], /Administrator/);
    await expectError("insert into place_bookings (place_id) values ($1)", [id], /permission denied/);
    // An administrator without two-factor sign-in is refused too.
    await as("authenticated", await makeStaff("admin"), "aal1");
    await expectError("select admin_set_booking($1, 'never')", [id], /Administrator|two-factor/);
  });

  await test("booking links: shown when confirmed, dropped after repeated misses or a changed site", async () => {
    const id = await bookingPlace();
    await db.query("update app.booking_schedule set enabled = true, secret = 's3cret' where id");
    const save = async (result, more) => {
      await as("anon", null);
      return (await db.query("select booking_save($1, $2, 's3cret') s", [id, bookingResult(result, more)])).rows[0].s;
    };
    await as("anon", null);
    const due = (await db.query("select bookings_due('s3cret') d")).rows[0].d;
    if (!due.some((d) => d.id === id && d.postcode === "LL59 5AB")) throw new Error("not due");
    await save("unsure", { candidates: ["https://book.example.com/x"] });
    if (await shownLink(id)) throw new Error("unconfirmed link shown");
    await expectError("select booking_save($1, $2, 's3cret')", [id, bookingResult("found", { url: "javascript:alert(1)" })], /https/);
    await save("found", { url: "https://book.example.com/x", matched: "postcode" });
    if ((await shownLink(id)) !== "https://book.example.com/x") throw new Error("confirmed link not shown");
    await save("unreachable");
    if (!(await shownLink(id))) throw new Error("dropped after one miss");
    await save("unreachable");
    if (await shownLink(id)) throw new Error("still shown after two misses");
    await save("found", { url: "https://book.example.com/x", matched: "postcode" });
    await save("changed");
    if (await shownLink(id)) throw new Error("shown after the site changed");
    await save("found", { url: "https://book.example.com/x", matched: "postcode" });
    await asOwner();
    await db.query("update feature_flags set enabled = false where key = 'eat_drink.book_a_table'");
    if (await shownLink(id)) throw new Error("shown with the switch off");
    await asOwner();
    await db.query("update feature_flags set enabled = true where key = 'eat_drink.book_a_table'");
    await db.query("update places set hidden = true, hidden_reason = 'Closed down' where id = $1", [id]);
    if (await shownLink(id)) throw new Error("shown for a hidden place");
  });

  await test("booking links: the menu counts exactly the links listed as needing attention", async () => {
    const id = await bookingPlace();
    const admin = await makeStaff("admin");
    const run = async (sql, params) => { await as("authenticated", admin, "aal2"); return db.query(sql, params); };
    const counted = async () => (await run("select admin_dashboard() d")).rows[0].d.booking_links_waiting;
    const listed = async () => (await run("select admin_bookings_list('review', null, 300) l")).rows[0].l;
    const before = await counted();
    await run("select booking_save($1, $2)", [id, bookingResult("unsure", { candidates: ["https://book.example.com/x"] })]);
    if ((await counted()) !== before + 1 || !(await listed()).some((r) => r.id === id)) throw new Error("not counted and listed");
    await asOwner();
    await db.query("update places set hidden = true, hidden_reason = 'Closed down' where id = $1", [id]);
    if ((await counted()) !== before || (await listed()).some((r) => r.id === id)) throw new Error("a hidden place still waits");
    await asOwner();
    await db.query("update places set hidden = false, hidden_reason = null where id = $1", [id]);
    await run("select admin_set_booking($1, 'never')", [id]);
    if ((await counted()) !== before || (await listed()).length !== before) throw new Error("still waiting after a decision");
  });

  await test("booking links: an administrator's choice survives later checks", async () => {
    const id = await bookingPlace();
    const admin = await makeStaff("admin");
    const run = async (sql, params) => { await as("authenticated", admin, "aal2"); return db.query(sql, params); };
    const site = "https://lantern.example.com/";
    await as("authenticated", admin, "aal2");
    await expectError("select admin_set_booking($1, 'link', $2, 'http://plain.example.com')", [id, site], /https/);
    await run("select admin_set_booking($1, 'link', $2, 'https://mine.example.com/book')", [id, site]);
    await run("select booking_save($1, $2)", [id, bookingResult("found", { url: "https://other.example.com/" })]);
    await run("select booking_save($1, $2)", [id, bookingResult("none")]);
    await run("select booking_save($1, $2)", [id, bookingResult("none")]);
    if ((await shownLink(id)) !== "https://mine.example.com/book") throw new Error("manual link overwritten");
    await run("select admin_set_booking($1, 'never', $2)", [id, site]);
    await run("select booking_save($1, $2)", [id, bookingResult("found", { url: "https://other.example.com/" })]);
    if (await shownLink(id)) throw new Error("shown although set to never");
    await run("select admin_set_booking($1, 'auto', $2)", [id, site]);
    const stale = (await run("select booking_save($1, $2) s", [id, JSON.stringify({ website: "https://old.example.com/", result: "found", url: "https://old.example.com/b" })])).rows[0].s;
    if (stale !== "stale") throw new Error("result for an old website accepted");
    await run("select booking_save($1, $2)", [id, bookingResult("found", { url: "https://other.example.com/" })]);
    if (!(await shownLink(id))) throw new Error("automatic checks didn't resume");
    if ((await run("select admin_bookings_list('shown', 'lantern') l")).rows[0].l.length !== 1) throw new Error("list");
    if ((await run("select admin_bookings_status() s")).rows[0].s.shown !== 1) throw new Error("status");
    await asOwner();
    if ((await db.query("select 1 from audit_logs where action = 'set_booking_link'")).rowCount !== 3) throw new Error("audit");
  });

  // ---------------------------------------------------------------------------
  // The moderation bot
  // ---------------------------------------------------------------------------
  async function scan(text, kind = "listing") {
    await asOwner();
    const { rows } = await db.query("select category, action from app.bot_scan($1, $2)", [text, kind]);
    return rows.length ? `${rows[0].action}:${rows[0].category}` : "ok";
  }
  async function expectScans(cases, kind) {
    const wrong = [];
    for (const [text, want] of cases) {
      const got = await scan(text, kind);
      if (got !== want) wrong.push(`"${text}": ${got}, expected ${want}`);
    }
    if (wrong.length) throw new Error(wrong.join("; "));
  }
  async function botListing(uid, description, opts = {}) {
    const id = await draft(uid, { ...opts, description });
    await as("authenticated", uid);
    const s = (await db.query("select marketplace_submit_listing($1) s", [id])).rows[0].s;
    await asOwner();
    // Later posts in one test share a transaction, and so a clock: put this one's strike in the past.
    await db.query("update moderation_strikes set created_at = created_at - interval '1 minute' where user_id = $1", [uid]);
    return { id, s };
  }
  async function memberState(uid) {
    await asOwner();
    return (await db.query("select app.member_status($1) status, app.active_strikes($1) strikes", [uid])).rows[0];
  }
  async function expectState(uid, status, strikes) {
    const m = await memberState(uid);
    if (m.status !== status || m.strikes !== strikes) throw new Error(`${m.status}/${m.strikes}, expected ${status}/${strikes}`);
  }
  async function addPhoto(uid, listing) {
    await as("authenticated", uid);
    await db.query("insert into listing_images (listing_id, storage_path, position) values ($1, $2, (select count(*) from listing_images where listing_id = $1))",
      [listing, `${uid}/${crypto.randomUUID()}.jpg`]);
  }
  async function aiOn() {
    await asOwner();
    await db.query("update site_settings set value = 'true' where key = 'moderation.ai.enabled'");
  }
  async function claim() {
    await as("service_role");
    return (await db.query("select moderation_ai_claim(10) c")).rows[0].c.listings;
  }
  async function verdict(job, decision, category = "none") {
    await as("service_role");
    return (await db.query("select moderation_ai_save($1, $2, $3, 1000, 50) r",
      [job.id, job.hash, { decision, category, reason_en: "Because", reason_cy: "Oherwydd" }])).rows[0].r;
  }

  await test("moderation rules: clear breaches are blocked", async () => {
    await expectScans([
      ["This is a fucking good sofa", "block:swearing"], ["f*ck off", "block:swearing"], ["F U C K this", "block:swearing"],
      ["What a load of sh1t", "block:swearing"], ["You C*NT", "block:swearing"], ["ffwcin da", "block:swearing"],
      ["Porn DVDs, box of 20", "block:sexual"], ["Large dildo, boxed", "block:sexual"], ["sexual services offered", "block:sexual"], ["used knickers, worn once", "block:sexual"],
      ["Air rifle .22 with scope", "block:weapons"], ["Shotgun cartridges, box of 25", "block:weapons"], ["Flick knife", "block:weapons"],
      ["Crossbow with six bolts", "block:weapons"], ["Zombie knives x2", "block:weapons"], ["Gwn aer ar werth", "block:weapons"],
      ["Bag of cocaine", "block:drugs"], ["2 grams of weed", "block:drugs"], ["Selling weed and cannabis, collect tonight", "block:drugs"], ["Tramadol 50mg tablets", "block:drugs"], ["Mounjaro pen, unopened", "block:drugs"],
      ["Puppies for sale", "block:animals"], ["Two cats looking for a new home", "block:animals"], ["KC registered labradors", "block:animals"],
      ["Rehoming my rabbit", "block:animals"], ["Cŵn bach ar werth", "block:animals"], ["Litter of 6 puppies", "block:animals"],
      ["Pay by Amazon gift cards only", "block:scams"], ["Western Union accepted", "block:scams"], ["Double your money with bitcoin", "block:scams"], ["Fake passport", "block:scams"],
    ]);
  });

  await test("moderation rules: innocent listings, Welsh words and place names pass", async () => {
    await expectScans([
      ["Kitchen knives and block", "ok"], ["Set of steak knives, Stanley knife and bread knife", "ok"], ["Glue gun with sticks", "ok"], ["Water pistol and nerf guns", "ok"],
      ["Gunmetal grey wheels, gun dog trainer book", "ok"], ["Toy sword and shield", "ok"], ["B22 bayonet bulb", "ok"], ["Bullet journal", "ok"], ["Shotgun cabinet", "ok"],
      ["Weed killer and weed membrane", "ok"], ["Selling weed killer, and a bag of weed and feed", "ok"], ["Seaweed print", "ok"], ["Garden weeds puller", "ok"], ["Party poppers", "ok"], ["Prescription glasses frames", "ok"],
      ["Dog crate free to good home", "ok"], ["Rabbit hutch for sale", "ok"], ["Hamster cage", "ok"], ["Puppy pads and puppy training book", "ok"], ["Kitten heels size 5", "ok"],
      ["Rocking horse for sale", "ok"], ["Cat bed to good home", "ok"], ["Chicken coop, cow print rug", "ok"], ["Schleich horses for sale", "ok"], ["Sofa free to good home", "ok"],
      ["Paint stripper and wallpaper stripper", "ok"], ["Stopcock and ballcock", "ok"], ["Ford Escort Mk2 brochure", "ok"], ["Bastard file set", "ok"], ["Bell tent, bell end tent", "ok"],
      ["Shih tzu print, shit zu mug", "ok"], ["Shiitake growing kit", "ok"], ["Scunthorpe United shirt", "ok"], ["Collect from Penistone or Cockermouth", "ok"],
      ["Blue tits calendar", "ok"], ["Shag pile rug", "ok"], ["Sofa-cum-bed", "ok"], ["Moby Dick, hardback", "ok"], ["Pussy willow stems", "ok"], ["Cont. overleaf", "ok"], ["Fcuk", "block:swearing"],
      ["Dwi'n gwn dim am rhyw fath o hen crud", "ok"], ["Mi fues i yn y bum mlynedd diwethaf", "ok"], ["Llun moch bach, llyfr am gŵn", "ok"], ["Bwrdd derw o Lanfairpwllgwyngyll", "ok"],
      ["Casglu o Rhosneigr, Penysarn, Llanfaethlu neu Fali", "ok"], ["Cyllell fara a bwrdd torri", "ok"], ["Arth tegan, dol a phram", "ok"], ["Assorted glass, class sets", "ok"],
      ["Essex dressing table", "ok"], ["Sussex trug", "ok"], ["Drug-free, smoke-free home", "ok"], ["Gift cards, a pack of 10 birthday cards", "ok"], ["Horse rug, 6ft 3", "ok"],
    ]);
  });

  await test("moderation rules: anything uncertain goes to a person", async () => {
    await expectScans([
      ["Samurai sword for wall", "hold:weapons"], ["Air gun", "hold:weapons"], ["Old pistol, brass", "hold:weapons"], ["Machete for the garden", "hold:weapons"],
      ["Bong, glass", "hold:drugs"], ["CBD oil", "hold:drugs"], ["Puppies", "hold:animals"], ["Point of lay hens", "hold:animals"], ["Rabbit 8 weeks old", "hold:animals"],
      ["Message me on WhatsApp", "hold:scams"], ["Replica handbag", "hold:scams"], ["Pay in advance please", "hold:scams"], ["Concrete vibrator", "ok"], ["Vibrator", "hold:sexual"],
      ["You bastard", "hold:swearing"], ["child porn", "hold:child_safety"],
    ]);
    await expectScans([["Clay pigeon shooting with shotguns", "ok"], ["Puppy training class and dog show", "ok"], ["Faggots and peas supper", "ok"], ["The shit band", "block:swearing"]], "event");
    await expectScans([["Dick Jones", "ok"], ["Fanny Price", "ok"], ["Gwen Cocks", "ok"], ["FuckFace", "block:swearing"]], "name");
  });

  await test("three strikes: a warning, then approval, then a ban, each told to the member", async () => {
    const uid = await createUser();
    const one = await botListing(uid, "This is a fucking good sofa, honestly.");
    if (one.s !== "draft") throw new Error(`swearing: ${one.s}`);
    await expectState(uid, "active", 1);
    // Sending the same listing again is refused, but isn't another strike.
    await as("authenticated", uid);
    if ((await db.query("select marketplace_submit_listing($1) s", [one.id])).rows[0].s !== "draft") throw new Error("published on the second try");
    await expectState(uid, "active", 1);
    await as("authenticated", uid);
    await db.query("update marketplace_listings set description = 'This is a very good sofa, honestly.' where id = $1", [one.id]);
    if ((await db.query("select marketplace_submit_listing($1) s", [one.id])).rows[0].s !== "published") throw new Error("put right but not published");

    const two = await botListing(uid, "Air rifle in good working order.");
    if (two.s !== "rejected") throw new Error(`weapon: ${two.s}`);
    await expectState(uid, "approval_required", 2);
    if ((await botListing(uid, "A perfectly ordinary table.")).s !== "awaiting_approval") throw new Error("approval not applied");
    await as("anon");
    if (!(await db.query("select 1 from marketplace_listings where id = $1", [one.id])).rowCount) throw new Error("live listing hidden early");

    await botListing(uid, "Bag of cocaine, cheap.");
    await expectState(uid, "banned", 3);
    await as("anon");
    if ((await db.query("select 1 from marketplace_listings where id = $1", [one.id])).rowCount) throw new Error("banned member's listing still shown");
    await as("authenticated", uid);
    await expectError("select marketplace_submit_listing($1)", [one.id], /cannot do this/);
    const threads = await db.query("select t.subject, m.body from support_threads t join support_messages m on m.thread_id = t.id where t.member_id = $1", [uid]);
    if (threads.rowCount !== 3 || !threads.rows.some((r) => /now banned/.test(r.body)) || !threads.rows.every((r) => /Ask for a review/.test(r.body))) throw new Error(JSON.stringify(threads.rows));
    const mine = (await db.query("select my_moderation($1) m", [two.id])).rows[0].m;
    if (mine.strikes.length !== 3 || mine.listing.reasons[0] !== "bot:weapons" || mine.listing.matched[0] !== "air rifle") throw new Error(JSON.stringify(mine));
  });

  await test("strikes: unsure posts, staff and trial mode give none, and old strikes run out", async () => {
    const uid = await createUser();
    const held = await botListing(uid, "Samurai sword to hang on a wall.");
    if (held.s !== "awaiting_approval") throw new Error(held.s);
    await asOwner();
    const q = (await db.query("select reasons, bot_note from moderation_queue where listing_id = $1", [held.id])).rows[0];
    if (q.reasons.join() !== "bot:weapons" || !/samurai/.test(q.bot_note)) throw new Error(JSON.stringify(q));
    await expectState(uid, "active", 0);
    const mod = await makeStaff("moderator");
    if ((await botListing(mod, "Air rifle for sale here.")).s !== "rejected") throw new Error("staff post not blocked");
    await expectState(mod, "active", 0);
    await asOwner();
    await db.query("update site_settings set value = '\"suggest\"' where key = 'moderation.bot.mode'");
    const suggested = await botListing(uid, "Air rifle for sale here.");
    await asOwner();
    const s = (await db.query("select reasons from moderation_queue where listing_id = $1", [suggested.id])).rows[0];
    if (suggested.s !== "awaiting_approval" || s.reasons.join() !== "bot_suggests:weapons") throw new Error(JSON.stringify(s));
    await expectState(uid, "active", 0);
    await db.query("update site_settings set value = '\"on\"' where key = 'moderation.bot.mode'");
    await botListing(uid, "Flick knife one, brand new.");
    await botListing(uid, "Flick knife two, brand new.");
    await expectState(uid, "approval_required", 2);
    const ends = (await db.query("select expires_at > now() + interval '360 days' ok from user_moderation_settings where user_id = $1", [uid])).rows[0].ok;
    if (!ends) throw new Error("approval has no end");
    await db.query("update moderation_strikes set expires_at = now() - interval '1 day' where user_id = $1", [uid]);
    await db.query("update user_moderation_settings set expires_at = now() - interval '1 day' where user_id = $1", [uid]);
    await botListing(uid, "Flick knife three, brand new.");
    if ((await memberState(uid)).strikes !== 1) throw new Error("expired strikes still count");
  });

  await test("an administrator's decision on a review lifts the ban and publishes the listing", async () => {
    const uid = await createUser();
    const ids = [];
    for (const n of ["one", "two", "three"]) ids.push((await botListing(uid, `Crossbow number ${n}, in a box.`)).id);
    await expectState(uid, "banned", 3);
    await as("authenticated", uid);
    const strike = (await db.query("select my_moderation() m")).rows[0].m.strikes[0].id;
    await db.query("select appeal_strike($1, 'It is a board game')", [strike]);
    await expectError("select appeal_strike($1, 'Again')", [strike], /already been reviewed/);
    await expectError("select admin_decide_appeal($1, false, 'Fair enough')", [strike], /Administrator access/);
    const other = await createUser();
    await as("authenticated", other);
    await expectError("select appeal_strike($1, 'Not mine')", [strike], /already been reviewed/);
    if ((await db.query("select 1 from moderation_strikes")).rowCount) throw new Error("strikes readable by another member");
    const mod = await makeStaff("moderator");
    await as("authenticated", mod, "aal2");
    await expectError("select admin_decide_appeal($1, false, 'Fair enough')", [strike], /Administrator access/);
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    if ((await db.query("select admin_dashboard() d")).rows[0].d.appeals_waiting !== 1) throw new Error("not on the dashboard");
    if ((await db.query("select admin_moderation_bot() b")).rows[0].b.appeals.length !== 1) throw new Error("not listed");
    await db.query("select admin_decide_appeal($1, false, 'Fair enough, it is a game')", [strike]);
    await expectState(uid, "approval_required", 2);
    const live = await db.query("select count(*)::int n from marketplace_listings where seller_id = $1 and status = 'published'", [uid]);
    if (live.rows[0].n !== 1) throw new Error("listing not published");
    for (const { id } of (await db.query("select id from moderation_strikes where user_id = $1 and removed_at is null", [uid])).rows) {
      await as("authenticated", admin, "aal2");
      await db.query("select admin_remove_strike($1, 'Clean slate')", [id]);
    }
    await expectState(uid, "active", 0);
    // The exact wording a person allowed is not blocked again.
    const ok = (await db.query("select id, description from marketplace_listings where seller_id = $1 and status = 'published'", [uid])).rows[0];
    await db.query("update marketplace_listings set status = 'expired' where id = $1", [ok.id]);
    await as("authenticated", uid);
    if ((await db.query("select marketplace_renew_listing($1) s", [ok.id])).rows[0].s !== "published") throw new Error("renewal blocked after being allowed");
  });

  await test("removing a strike never undoes a person's own decision, and people beat the bot", async () => {
    const uid = await createUser();
    const admin = await makeStaff("admin");
    await botListing(uid, "Flick knife one, brand new.");
    await as("authenticated", admin, "aal2");
    await db.query("select moderation_set_member_status($1, 'suspended', 'Abusive messages')", [uid]);
    const strike = (await db.query("select id from moderation_strikes where user_id = $1", [uid])).rows[0].id;
    await db.query("select admin_remove_strike($1, 'Bot was wrong')", [strike]);
    await expectState(uid, "suspended", 0);
  });

  await test("an administrator can reject from the queue with a strike; moderators can't", async () => {
    const uid = await createUser();
    const { id } = await botListing(uid, "Old pistol, found in a loft.");
    const mod = await makeStaff("moderator");
    const admin = await makeStaff("admin");
    await as("authenticated", mod, "aal2");
    const item = (await db.query("select id from moderation_queue where listing_id = $1", [id])).rows[0].id;
    await expectError("select admin_reject_with_strike($1, 'weapons', 'A real pistol')", [item], /Administrator access/);
    await as("authenticated", admin, "aal2");
    if (!(await db.query("select admin_reject_with_strike($1, 'weapons', 'A real pistol') r", [item])).rows[0].r) throw new Error("no strike");
    await expectState(uid, "active", 1);
  });

  await test("live listings are checked again when reworded, captioned or given photos", async () => {
    const uid = await createUser();
    const id = await published(uid);
    await as("authenticated", uid);
    await db.query("update marketplace_listings set price_pence = null, condition = 'fair' where id = $1", [id]);
    await db.query("update marketplace_listings set description = 'Actually this is a flick knife.' where id = $1", [id]);
    const row = (await db.query("select status, moderation_reasons from marketplace_listings where id = $1", [id])).rows[0];
    if (row.status !== "rejected" || row.moderation_reasons[0] !== "bot:weapons") throw new Error(JSON.stringify(row));
    await expectState(uid, "active", 1);
    const second = await published(uid);
    await addPhoto(uid, second);
    const photo = (await db.query("select status, moderation_reasons from marketplace_listings where id = $1", [second])).rows[0];
    if (photo.status !== "awaiting_approval" || photo.moderation_reasons[0] !== "bot:photos") throw new Error(JSON.stringify(photo));
    await expectError("update listing_images set alt_text = 'fucking lovely' where listing_id = $1", [second], /wording we don't allow/);
    await asOwner();
    if ((await db.query("select 1 from moderation_queue where listing_id = $1 and status = 'pending'", [second])).rowCount !== 1) throw new Error("not queued once");
    // Editing what is already waiting is checked too.
    await as("authenticated", uid);
    await db.query("update marketplace_listings set description = 'Samurai sword, really.' where id = $1", [second]);
    await asOwner();
    const q = await db.query("select reasons from moderation_queue where listing_id = $1 and status = 'pending'", [second]);
    if (q.rowCount !== 1 || !q.rows[0].reasons.includes("bot:weapons")) throw new Error(JSON.stringify(q.rows));
  });

  await test("a new account with a banned member's name is held, not punished", async () => {
    const bad = await createUser({ display_name: "Rhodri Blaidd" });
    await db.query("update user_moderation_settings set status = 'banned', reason = 'scams' where user_id = $1", [bad]);
    const uid = await createUser({ display_name: "rhodri  blaidd" });
    const first = await botListing(uid, "A perfectly ordinary table.");
    await asOwner();
    const q = (await db.query("select id, reasons from moderation_queue where listing_id = $1", [first.id])).rows[0];
    if (first.s !== "awaiting_approval" || q.reasons.join() !== "flag:banned_name") throw new Error(JSON.stringify(q));
    const admin = await makeStaff("admin");
    await as("authenticated", admin, "aal2");
    await db.query("select moderation_decide($1, 'approved')", [q.id]);
    if ((await botListing(uid, "Another ordinary table.")).s !== "published") throw new Error("still held after approval");
    const rude = await createUser({ display_name: "Fuck Face" });
    if ((await db.query("select display_name from profiles where id = $1", [rude])).rows[0].display_name !== "Member") throw new Error("rude name kept");
  });

  await test("events and reviews: swearing is refused with a strike, and doubtful wording is held", async () => {
    const uid = await createUser();
    await asOwner();
    await setPolicy({});
    const event = (description, title) => ({ title_en: title, description, starts_at: new Date(Date.now() + 864e5).toISOString() });
    await as("authenticated", uid);
    const bad = (await db.query("select event_save(null, $1) r", [event("Come to our shit party", "Party")])).rows[0].r;
    if (bad.moderation !== "blocked" || bad.category !== "swearing") throw new Error(JSON.stringify(bad));
    if ((await db.query("select 1 from events where submitted_by = $1", [uid])).rowCount) throw new Error("blocked event saved");
    await expectState(uid, "active", 1);
    await as("authenticated", uid);
    const held = (await db.query("select event_save(null, $1) r", [event("Burlesque and topless dancing", "Night out")])).rows[0].r;
    if (held.moderation !== "awaiting_approval") throw new Error(JSON.stringify(held));
    const good = (await db.query("select event_save(null, $1) r", [event("Cakes and tea", "Coffee morning")])).rows[0].r;
    if (good.moderation !== "published") throw new Error(JSON.stringify(good));
    await asOwner();
    const place = (await db.query("insert into places (kind, type, name, fsa_ref, point) values ('eat_drink', 'cafe', 'Caffi Ffug', 'test-bot', extensions.st_setsrid(extensions.st_makepoint(-4.3, 53.25), 4326)::extensions.geography) returning id")).rows[0].id;
    await as("authenticated", uid);
    const review = async (body) => (await db.query("select review_submit('place', $1, 2, '{}', 'Lunch', $2) r", [place, body])).rows[0].r;
    if ((await review("Tasted of shit")).status !== "blocked") throw new Error("review not blocked");
    const r = await review("The owner is a bastard");
    if (r.status !== "held") throw new Error(JSON.stringify(r));
    // Two strikes by now, so even clean wording waits for a person.
    if ((await review("Lovely soup and friendly people")).status !== "held") throw new Error("review published on two strikes");
    await as("authenticated", await createUser());
    if ((await review("Lovely soup and friendly people")).status !== "published") throw new Error("clean review not published");
    await expectError("select app.review_submit('place', $1, 2)", [place], /permission denied/);
  });

  await test("AI check: a listing waits unseen, then is published, held or blocked", async () => {
    const uid = await createUser();
    await aiOn();
    const send = async () => (await botListing(uid, `An ordinary item, number ${Math.random()}.`));
    const a = await send();
    if (a.s !== "awaiting_approval") throw new Error(a.s);
    await asOwner();
    if ((await db.query("select 1 from moderation_queue where listing_id = $1", [a.id])).rowCount) throw new Error("queued for a person while checking");
    let [job] = await claim();
    if ((await claim()).length) throw new Error("claimed twice");
    if (await verdict(job, "allow") !== "passed") throw new Error("not passed");
    const b = await send();
    await addPhoto(uid, b.id);
    [job] = await claim();
    if (job.photos.length !== 1) throw new Error("photo not sent");
    await as("authenticated", uid);
    await db.query("update marketplace_listings set description = 'Changed while being checked.' where id = $1", [b.id]);
    if (await verdict(job, "allow") !== "stale") throw new Error("verdict on old wording accepted");
    [job] = await claim();
    if (await verdict(job, "unsure", "weapons") !== "held") throw new Error("not held");
    await asOwner();
    const q = (await db.query("select reasons, bot_note from moderation_queue where listing_id = $1", [b.id])).rows[0];
    if (q.reasons.join() !== "bot:weapons" || q.bot_note !== "Because") throw new Error(JSON.stringify(q));
    const c = await send();
    [job] = await claim();
    if (await verdict(job, "block", "sexual") !== "blocked") throw new Error("not blocked");
    await expectState(uid, "active", 1);
    const d = await send();
    [job] = await claim();
    if (await verdict(job, "block", "child_safety") !== "held") throw new Error("child safety must go to a person");
    await expectState(uid, "active", 1);
    const states = await db.query("select id, status from marketplace_listings where id = any ($1)", [[a.id, b.id, c.id, d.id]]);
    const of = (id) => states.rows.find((r) => r.id === id).status;
    if ([of(a.id), of(b.id), of(c.id), of(d.id)].join() !== "published,awaiting_approval,rejected,awaiting_approval") throw new Error(JSON.stringify(states.rows));
    for (const role of ["anon", "authenticated"]) {
      await as(role, role === "anon" ? null : uid);
      await expectError("select moderation_ai_claim(1)", [], /permission denied/);
    }
  });

  await test("AI check: several breaches sent before the first answer count as one strike", async () => {
    const uid = await createUser();
    await aiOn();
    for (let i = 0; i < 3; i++) await botListing(uid, `Item number ${i}, see the photo.`);
    await asOwner();
    await db.query("update moderation_ai_jobs set submitted_at = now() - interval '2 minutes' where true");
    for (const job of await claim()) await verdict(job, "block", "weapons");
    await expectState(uid, "active", 1);
  });

  await test("AI check: the monthly limit and failures hand over to a person, never to nobody", async () => {
    const uid = await createUser();
    await aiOn();
    await db.query("update site_settings set value = '0' where key = 'moderation.ai.monthly_checks'");
    const plain = await botListing(uid, "Just words, no photos at all.");
    const photo = await draft(uid);
    await addPhoto(uid, photo);
    await as("authenticated", uid);
    await db.query("select marketplace_submit_listing($1)", [photo]);
    if ((await claim()).length) throw new Error("went over the limit");
    await asOwner();
    const s = async (id) => (await db.query("select status, moderation_reasons r from marketplace_listings where id = $1", [id])).rows[0];
    if ((await s(plain.id)).status !== "published") throw new Error("wording-only listing not published");
    if ((await s(photo)).r.join() !== "bot:photos") throw new Error(JSON.stringify(await s(photo)));
    await db.query("update site_settings set value = '10' where key = 'moderation.ai.monthly_checks'");
    const stuck = await botListing(uid, "This one never gets an answer.");
    await asOwner();
    await db.query("update moderation_ai_jobs set submitted_at = now() - interval '31 minutes' where true");
    if ((await claim()).length) throw new Error("claimed a job that timed out");
    await asOwner();
    if ((await s(stuck.id)).r.join() !== "bot:unchecked") throw new Error("stuck listing not handed over");
  });

  await test("moderation bot settings: administrators only, sensible numbers, and their own words", async () => {
    const admin = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const set = "select admin_set_moderation_bot('on', $1, $2, 365, 'hold', 'claude-haiku-5-5', 200)";
    await as("authenticated", mod, "aal2");
    await expectError(set, [2, 3], /Administrator access/);
    await expectError("update moderation_rules set active = false", [], /permission denied/);
    await as("authenticated", admin, "aal2");
    await expectError(set, [3, 3], /more strikes/);
    await db.query(set, [3, 5]);
    await db.query("select admin_save_moderation_word('Tail Docker (pro)', 'animals', 'block', null)");
    await db.query("select admin_save_moderation_word('snare', 'animals', 'block', 'snare drum, snare stand')");
    const tried = async (text) => (await db.query("select admin_try_moderation($1) r", [text])).rows[0].r.map((x) => x.category).join();
    if (await tried("tail docker (pro) new") !== "animals" || await tried("Two snares") !== "animals" || await tried("Snare drum") !== "" || await tried("ensnared") !== "") throw new Error("own words");
    await expectError("select admin_set_moderation_ai(true, 'https://x.supabase.co/functions/v1/moderate-content')", [], /pg_cron/);
    await expectError("select admin_delete_moderation_rule((select id from moderation_rules where built_in limit 1))", [], /Built-in/);
  });

  // ---------------------------------------------------------------------------
  // Access rules review: what someone calling the database directly can and can't do
  // ---------------------------------------------------------------------------
  async function putFile(bucket, name) {
    await db.query("insert into storage.objects (bucket_id, name) values ($1, $2)", [bucket, name]);
  }
  // The way Supabase Storage removes a file: it must be both visible to the member and theirs to delete.
  async function removeFile(bucket, name) {
    return (await db.query("delete from storage.objects where bucket_id = $1 and name = $2 returning id", [bucket, name])).rowCount === 1;
  }

  await test("an advert can't be changed, added to, removed or given a new picture once it's sent for approval", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    const admin = await makeStaff("admin");
    const c = await campaign(owner, org);
    await grantPlan(org, "island_advertiser");
    await as("authenticated", owner);
    await putFile("ad-creatives", `${org}/ad.png`);
    await db.query("update advertisements set destination_url = 'https://example.com/before' where campaign_id = $1", [c]);
    const other = await campaign(owner, org);
    await db.query("select campaign_submit($1)", [c]);
    for (const approved of [false, true]) {
      if (approved) {
        await as("authenticated", admin, "aal2");
        await db.query("select admin_campaign_action($1, 'approve')", [c]);
        await as("authenticated", owner);
      }
      await expectError("update advertisements set destination_url = 'https://example.org/swapped' where campaign_id = $1", [c], /draft or rejected/);
      await expectError("delete from advertisements where campaign_id = $1", [c], /draft or rejected/);
      await expectError("update advertisements set campaign_id = $1 where campaign_id = $2", [c, other], /draft or rejected/);
      await expectError("insert into advertisements (campaign_id, image_path, width, height, alt_text, destination_url) values ($1, $2, 300, 250, 'Another', 'https://example.org')", [c, `${org}/x.png`], /draft or rejected/);
      if (await removeFile("ad-creatives", `${org}/ad.png`)) throw new Error("the picture of a checked advert was removed");
      await expectError("insert into storage.objects (bucket_id, name) values ('ad-creatives', $1)", [`${org}/ad.png`], /row-level security/);
    }
    await putFile("ad-creatives", `${org}/new.png`);
    // Taking it down makes it theirs to change again.
    await db.query("select campaign_withdraw($1)", [c]);
    await db.query("update advertisements set destination_url = 'https://example.com/after' where campaign_id = $1", [c]);
    await db.query("delete from advertising_campaigns where id = $1", [other]);
  });

  await test("a photo can't be moved to another listing or swapped for another file", async () => {
    const uid = await createUser();
    const live = await published(uid);
    const hidden = await draft(uid);
    await addPhoto(uid, hidden);
    await expectError("update listing_images set listing_id = $1 where listing_id = $2", [live, hidden], /permission denied/);
    await expectError("update listing_images set storage_path = $1 where listing_id = $2", [`${uid}/other.jpg`, hidden], /permission denied/);
    if ((await db.query("update listing_images set alt_text = 'Side view', position = 1 where listing_id = $1", [hidden])).rowCount !== 1) throw new Error("caption not saved");
  });

  await test("suspended and banned members can't change a business, its adverts or its files", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await grantPlan(org, "island_advertiser");
    const c = await campaign(owner, org);
    for (const status of ["suspended", "banned"]) {
      await asOwner();
      await db.query("update user_moderation_settings set status = $1, reason = 'test' where user_id = $2", [status, owner]);
      await as("authenticated", owner);
      await expectError("update organisations set website = 'https://example.org' where id = $1", [org], /cannot do this/);
      await expectError("insert into business_offers (organisation_id, title) values ($1, 'Half price')", [org], /cannot do this/);
      await expectError("update advertisements set alt_text = 'Changed' where campaign_id = $1", [c], /cannot do this/);
      await expectError("insert into organisation_members (organisation_id, user_id) values ($1, $2)", [org, await (async () => {
        const id = await createUser();
        await as("authenticated", owner);
        return id;
      })()], /cannot do this/);
      await expectError("insert into storage.objects (bucket_id, name) values ('business-images', $1)", [`${org}/a.png`], /row-level security/);
      await expectError("insert into storage.objects (bucket_id, name) values ('listing-images', $1)", [`${owner}/a.png`], /row-level security/);
    }
    await asOwner();
    await db.query("update user_moderation_settings set status = 'active', reason = null where user_id = $1", [owner]);
    await as("authenticated", owner);
    await db.query("update organisations set website = 'https://example.org' where id = $1", [org]);
    await putFile("business-images", `${org}/a.png`);
    if (!await removeFile("business-images", `${org}/a.png`)) throw new Error("own file not removed");
  });

  await test("files go only in the owner's folder", async () => {
    const [uid, other] = [await createUser(), await createUser()];
    const org = await createBusiness(other);
    await as("authenticated", uid);
    await putFile("listing-images", `${uid}/a.jpg`);
    await expectError("insert into storage.objects (bucket_id, name) values ('listing-images', $1)", [`${other}/a.jpg`], /row-level security/);
    await expectError("insert into storage.objects (bucket_id, name) values ('business-images', $1)", [`${org}/a.jpg`], /row-level security/);
    await expectError("insert into storage.objects (bucket_id, name) values ('radio', $1)", [`${uid}/a.mp3`], /row-level security/);
    await as("authenticated", other);
    if (await removeFile("listing-images", `${uid}/a.jpg`)) throw new Error("removed someone else's file");
    await as("authenticated", uid);
    if (!await removeFile("listing-images", `${uid}/a.jpg`)) throw new Error("own photo not removed");
    await as("anon");
    await expectError("insert into storage.objects (bucket_id, name) values ('listing-images', $1)", [`${uid}/b.jpg`], /row-level security/);
  });

  await test("only administrators ban, trust or lift either, however it's done", async () => {
    const mod = await makeStaff("moderator");
    const admin = await makeStaff("admin");
    const [member, banned] = [await createUser(), await createUser()];
    await asOwner();
    await db.query("update user_moderation_settings set status = 'banned', reason = 'scams' where user_id = $1", [banned]);
    await as("authenticated", mod, "aal2");
    for (const status of ["banned", "trusted"]) {
      await expectError("update user_moderation_settings set status = $1, reason = 'x' where user_id = $2", [status, member], /row-level security/);
    }
    if ((await db.query("update user_moderation_settings set status = 'active' where user_id = $1", [banned])).rowCount) throw new Error("moderator lifted a ban");
    await expectError("select moderation_set_member_status($1, 'active', 'Second chance')", [banned], /Only administrators/);
    await db.query("select moderation_set_member_status($1, 'suspended', 'Abusive messages')", [member]);
    await as("authenticated", admin, "aal2");
    await db.query("select moderation_set_member_status($1, 'active', 'Ban was a mistake')", [banned]);
  });

  await test("members' profiles can't be listed; people who have dealt with each other still see names", async () => {
    const [seller, buyer, stranger] = [await createUser({ display_name: "Seller" }), await createUser({ display_name: "Buyer" }), await createUser()];
    const listing = await published(seller);
    const seen = async (role, uid) => {
      await as(role, uid);
      return (await db.query("select id from profiles")).rows.map((r) => r.id).sort().join();
    };
    if (await seen("anon") !== "" || await seen("authenticated", stranger) !== stranger) throw new Error("profiles listed");
    await as("authenticated", buyer);
    await db.query("select marketplace_contact_seller($1, 'Is this still available?')", [listing]);
    if (await seen("authenticated", buyer) !== [seller, buyer].sort().join()) throw new Error("buyer can't see the seller's name");
    if (await seen("authenticated", seller) !== [seller, buyer].sort().join()) throw new Error("seller can't see the buyer's name");
    if (await seen("authenticated", stranger) !== stranger) throw new Error("stranger sees names");
    await expectError("update profiles set created_at = '2020-01-01' where id = $1", [stranger], /permission denied/);
    await expectError("update profiles set deleted_at = now() where id = $1", [stranger], /permission denied/);
    if ((await db.query("update profiles set display_name = 'New name' where id = $1", [stranger])).rowCount !== 1) throw new Error("name not saved");
  });

  await test("a business's public record leaves out who runs it, and its owner can't touch team-only fields", async () => {
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    for (const [role, uid] of [["anon", null], ["authenticated", await createUser()]]) {
      await as(role, uid);
      if ((await db.query("select name, email from organisations where id = $1", [org])).rowCount !== 1) throw new Error("public business not readable");
      for (const column of ["contact_name", "created_by", "preview_token_hash"]) {
        await expectError(`select ${column} from organisations where id = $1`, [org], /permission denied/);
      }
    }
    await as("authenticated", owner);
    await expectError("update organisations set deleted_at = now() where id = $1", [org], /cannot be changed/);
    await expectError("update organisations set preview_expires_at = now() where id = $1", [org], /cannot be changed/);
  });

  await test("members can't settle their own report or backdate a consent", async () => {
    const [uid, target] = [await createUser(), await createUser()];
    await as("authenticated", uid);
    await expectError("insert into reports (target_profile_id, reason, status) values ($1, 'spam', 'dismissed')", [target], /permission denied/);
    await expectError("insert into consents (user_id, consent_type, document_version, granted, recorded_at) values ($1, 'terms', 'x', true, '2020-01-01')", [uid], /permission denied/);
    await db.query("insert into consents (user_id, consent_type, document_version, granted) values ($1, 'marketing', 'x', true)", [uid]);
  });

  // Jobs board
  const soon = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  const job = (o = {}) => JSON.stringify({
    title: "Kitchen assistant", employer: "Caffi Enghraifft", description: "Help in a busy kitchen, three days a week.", category: "hospitality",
    hours: "part_time", contract: "permanent", pay_min: "13", pay_max: "", pay_period: "hour", welsh: "desirable", community: "beaumaris",
    apply_email: "jobs@example.test", closes_on: soon(20), ...o,
  });
  const rpc = async (sql, params = []) => Object.values((await db.query(`select ${sql}`, params)).rows[0])[0];
  const approveJob = async (id) => {
    const mod = await makeStaff("moderator");
    await as("authenticated", mod, "aal2");
    const { rows } = await db.query("select id from moderation_queue where job_id = $1 and status = 'pending'", [id]);
    await db.query("select moderation_decide($1, 'approved')", [rows[0].id]);
  };

  await test("a member's job waits for a person, shows once approved, and comes down after its closing date", async () => {
    const member = await createUser();
    await as("anon", null);
    await expectError("select job_save(null, $1)", [job()], /permission denied/);
    await expectError("select * from jobs", [], /permission denied/);
    await as("authenticated", member);
    await expectError("insert into jobs (title) values ('Direct')", [], /permission denied/);
    await expectError("select job_save(null, $1)", [job({ closes_on: soon(-2) })], /closing date/);
    await expectError("select job_save(null, $1)", [job({ closes_on: soon(90) })], /60 days/);
    await expectError("select job_save(null, $1)", [job({ apply_email: "" })], /way to apply/);
    await expectError("select job_save(null, $1)", [job({ apply_email: "", apply_url: "http://example.test" })], /violates/);
    await expectError("select job_save(null, $1)", [job({ community: "atlantis" })], /community/);
    await expectError("select job_save(null, $1)", [job({ description: "A shit job for somebody who can cook" })], /wording/);
    const saved = await rpc("job_save(null, $1)", [job()]);
    if (saved.moderation !== "awaiting_approval") throw new Error(JSON.stringify(saved));
    if ((await rpc("job_page($1)", [saved.id]))?.mine !== true) throw new Error("own job hidden");
    for (const [role, uid] of [["anon", null], ["authenticated", await createUser()]]) {
      await as(role, uid);
      if ((await rpc("job_page($1)", [saved.id])) !== null || (await rpc("jobs_list()")).jobs.length) throw new Error("waiting job is public");
    }
    if ((await db.query("select 1 from jobs")).rowCount) throw new Error("table shows other people's jobs");
    await approveJob(saved.id);
    await as("anon", null);
    const list = await rpc("jobs_list()");
    if (list.jobs.length !== 1 || list.more || list.jobs[0].community.slug !== "beaumaris" || list.jobs[0].apply_email !== undefined) throw new Error(JSON.stringify(list));
    const page = await rpc("job_page($1)", [saved.id]);
    if (page.apply_email !== "jobs@example.test" || page.submitted_by !== undefined || page.mine) throw new Error(JSON.stringify(page));
    for (const [sql, n] of [["'kitchen'", 1], ["'plumber'", 0], ["null, 'retail'", 0], ["null, null, 'part_time'", 1], ["null, null, null, 'amlwch'", 0]]) {
      if ((await rpc(`jobs_list(${sql})`)).jobs.length !== n) throw new Error(`filter ${sql}`);
    }
    await asOwner();
    await db.query("update jobs set closes_on = app.uk_today() where id = $1", [saved.id]);
    if ((await rpc("jobs_list()")).jobs.length !== 1) throw new Error("gone on its closing date");
    await db.query("update jobs set closes_on = app.uk_today() - 1 where id = $1", [saved.id]);
    await as("anon", null);
    if ((await rpc("jobs_list()")).jobs.length || (await rpc("job_page($1)", [saved.id])) !== null) throw new Error("closed job still shows");
    await asOwner();
    await db.query("update jobs set closes_on = app.uk_today() - 91 where id = $1", [saved.id]);
    await db.query("select app.run_jobs()");
    if ((await db.query("select 1 from jobs")).rowCount) throw new Error("closed job never cleared out");
  });

  await test("changing a job sends it back for approval, and only its poster can change or delete it", async () => {
    const [member, other] = [await createUser(), await createUser()];
    await as("authenticated", member);
    const { id } = await rpc("job_save(null, $1)", [job()]);
    await approveJob(id);
    await as("authenticated", other);
    await expectError("select job_save($1, $2)", [id, job()], /not found/);
    await expectError("select job_delete($1)", [id], /not found/);
    await as("authenticated", member);
    if ((await rpc("job_save($1, $2)", [id, job({ title: "Head chef" })])).moderation !== "awaiting_approval") throw new Error("change went live unseen");
    await as("anon", null);
    if ((await rpc("jobs_list()")).jobs.length) throw new Error("unapproved change is public");
    // Deleting must work after decisions have been made, and must leave the record of them.
    await as("authenticated", member);
    await db.query("select job_delete($1)", [id]);
    await asOwner();
    if (!(await db.query("select 1 from moderation_actions where detail ->> 'job_id' = $1", [id])).rowCount) throw new Error("decision lost");
  });

  await test("job wording is pointed out to whoever approves it, never punished, and limits and switches hold", async () => {
    const member = await createUser();
    await as("authenticated", member);
    const { id } = await rpc("job_save(null, $1)", [job({ title: "Carer, adult services", description: "You will pay a registration fee and message us on WhatsApp." })]);
    await asOwner();
    const q = (await db.query("select reasons, bot_note from moderation_queue where job_id = $1", [id])).rows[0];
    if (!["bot:sexual", "flag:job_scam", "module_approval:job"].every((r) => q.reasons.includes(r)) || !/whatsapp/.test(q.bot_note)) throw new Error(JSON.stringify(q));
    if ((await db.query("select 1 from moderation_strikes")).rowCount) throw new Error("a job advert earned a strike");
    await db.query("update site_settings set value = 'false' where key = 'jobs.approve_all'");
    await db.query("update site_settings set value = '2' where key = 'jobs.max_open_per_member'");
    await as("authenticated", member);
    if ((await rpc("job_save(null, $1)", [job()])).moderation !== "published") throw new Error("approval setting ignored");
    await expectError("select job_save(null, $1)", [job()], /limit/);
    await asOwner();
    await db.query("update feature_flags set enabled = false where key = 'module.jobs_posting'");
    await as("authenticated", await createUser());
    await expectError("select job_save(null, $1)", [job()], /isn't open/);
    await asOwner();
    await db.query("update feature_flags set enabled = false where key = 'module.jobs'");
    await as("anon", null);
    const list = await rpc("jobs_list()");
    if (list.open || list.jobs.length) throw new Error("switched off but still listed");
    await asOwner();
    await db.query("update feature_flags set enabled = true where key like 'module.jobs%'");
    await db.query("update user_moderation_settings set status = 'banned', reason = 'test' where user_id = $1", [member]);
    await as("authenticated", member);
    await expectError("select job_save(null, $1)", [job()], /cannot/);
    await as("anon", null);
    if ((await rpc("jobs_list()")).jobs.length) throw new Error("banned member's job still shows");
  });

  await test("jobs can be reported once, and staff remove and restore them with a reason", async () => {
    const [member, reporter] = [await createUser(), await createUser()];
    await as("authenticated", member);
    const { id } = await rpc("job_save(null, $1)", [job()]);
    await approveJob(id);
    await as("authenticated", member);
    await expectError("select job_report($1, 'scam')", [id], /not found/);
    await expectError("select moderation_set_job($1, true, 'because')", [id], /Staff/);
    await as("authenticated", reporter);
    await db.query("select job_report($1, 'scam', 'Asked me for money')", [id]);
    await db.query("select job_report($1, 'scam')", [id]);
    const mod = await makeStaff("moderator");
    await as("authenticated", mod, "aal2");
    if ((await db.query("select 1 from reports where target_job_id = $1", [id])).rowCount !== 1) throw new Error("report count");
    await expectError("select moderation_set_job($1, true, '')", [id], /reason/);
    await expectError("select admin_jobs()", [], /Administrator/);
    await db.query("select moderation_set_job($1, true, 'Asks for money')", [id]);
    await as("anon", null);
    if ((await rpc("jobs_list()")).jobs.length) throw new Error("removed job still shows");
    await as("authenticated", member);
    if ((await rpc("job_page($1)", [id])).moderation_note !== "Asks for money") throw new Error("poster isn't told why");
    await expectError("select job_save($1, $2)", [id, job()], /no longer/);
    await expectError("select job_delete($1)", [id], /not found/);
    await as("authenticated", mod, "aal2");
    await db.query("select moderation_set_job($1, false, 'Checked with them')", [id]);
    await as("anon", null);
    if ((await rpc("jobs_list()")).jobs.length !== 1) throw new Error("not restored");
  });

  await test("Adzuna jobs: only the feed can add them, only Anglesey ones stay, and closed ones go", async () => {
    const admin = await makeStaff("admin");
    const one = (ref, o = {}) => ({ ref, title: `Job ${ref}`, employer: "Example Ltd", summary: "Short extract", category: "retail", hours: "full_time", contract: null,
      pay_min: 25000, pay_max: 28000, location: "Holyhead, Isle Of Anglesey", on_island: true, has_town: true, lat: 53.309, lon: -4.633,
      url: `https://www.adzuna.co.uk/jobs/land/ad/${ref}?se=x`, posted_at: new Date().toISOString(), ...o });
    const read = async (jobs, status = "ok") => {
      const plan = await rpc("jobs_feed_plan()");
      return rpc("jobs_feed_save($1)", [JSON.stringify({ status, jobs, started_at: plan.started_at })]);
    };
    for (const [role, uid] of [["anon", null], ["authenticated", await createUser()]]) {
      await as(role, uid);
      await expectError("select jobs_feed_plan('guess')", [], /Not allowed/);
      await expectError("select jobs_feed_save('{\"status\":\"ok\"}', null)", [], /Not allowed/);
    }
    await expectError("select admin_set_job_feed(false)", [], /Administrator/);
    await as("authenticated", admin, "aal2");
    const first = await read([
      one("1"), one("2", { location: "Isle Of Anglesey, Wales", has_town: false, lat: 53.28, lon: -4.35 }),
      one("3", { location: "Bangor, Gwynedd", on_island: false, lat: 53.227, lon: -4.129 }),
      one("4", { url: "https://evil.example/adzuna.co.uk/" }), one("5", { url: "javascript:alert(1)" }),
    ]);
    if (first.added !== 2 || first.elsewhere !== 1) throw new Error(JSON.stringify(first));
    await as("anon", null);
    let jobs = (await rpc("jobs_list()")).jobs;
    const town = jobs.find((j) => j.title === "Job 1");
    if (jobs.length !== 2 || town.community?.slug !== "holyhead" || jobs.find((j) => j.title === "Job 2").community || !town.url) throw new Error(JSON.stringify(jobs));
    if ((await rpc("job_page($1)", [town.id])) !== null) throw new Error("Adzuna job has a page of its own");
    // A removed one stays removed; a part-read closes nothing; a full read does.
    await as("authenticated", admin, "aal2");
    await db.query("select moderation_set_job($1, true, 'Not a real job')", [town.id]);
    await read([one("1")], "partial");
    await as("anon", null);
    if ((await rpc("jobs_list()")).jobs.map((j) => j.title).join() !== "Job 2") throw new Error("part-read");
    await as("authenticated", admin, "aal2");
    const next = await read([one("6")]);
    if (next.closed !== 2 || next.added !== 1) throw new Error(JSON.stringify(next));
    await rpc("jobs_feed_save($1)", [JSON.stringify({ status: "error", error: "Adzuna returned 500" })]);
    const status = await rpc("admin_jobs_status()");
    if (status.last_status !== "error" || status.live_adzuna !== 1 || status.last_result.added !== 1) throw new Error(JSON.stringify(status));
    await asOwner();
    await db.query("update site_settings set value = '5' where key = 'jobs.adzuna_mainland_km'");
    await as("authenticated", admin, "aal2");
    if ((await read([one("3", { location: "Bangor, Gwynedd", on_island: false, lat: 53.227, lon: -4.129 })])).added !== 1) throw new Error("mainland setting ignored");
    // Too old to trust: hidden, then cleared out.
    await asOwner();
    await db.query("update jobs set last_seen_at = now() - interval '3 days'");
    await as("anon", null);
    if ((await rpc("jobs_list()")).jobs.length) throw new Error("stale job shows");
    await as("authenticated", admin, "aal2");
    await read([one("7")]);
    await db.query("select admin_set_job_feed(false)");
    await asOwner();
    if ((await db.query("select 1 from jobs")).rowCount) throw new Error("jobs kept after switching off");
  });

  const visit = (n, { page = "home", language = "en", view = true, isNew = true, source = "direct", device = "phone" } = {}) =>
    db.query("select record_visit($1, $2, $3, $4, $5, $6, $7) ok", [`visit-number-000${n}`, page, language, view, isNew, source, device]).then((r) => r.rows[0].ok);
  const statistics = async (days = 1) => (await db.query("select admin_visitor_statistics($1) s", [days])).rows[0].s;

  await test("visits are counted as totals, and only the main administrator can see them", async () => {
    const main = await makeStaff("admin");
    const other = await makeStaff("admin");
    const mod = await makeStaff("moderator");
    const country = (code) => db.query("select set_config('request.headers', $1, true)", [code === null ? "" : JSON.stringify({ "cf-ipcountry": code })]);
    await as("anon");
    await country("GB");
    await visit(1, { source: "facebook" });
    await country("IE");
    await visit(1, { page: "travel" });
    await visit(1, { page: "travel", view: false });
    await country("XX");
    await visit(2, { language: "cy", device: "nonsense", source: "https://example.test/private" });
    await visit(3, { isNew: false });
    await expectError("select * from app.visits_now", [], /permission denied/);
    await expectError("select admin_visitor_statistics(1)", [], /permission denied/);
    const member = await createUser();
    await as("authenticated", member);
    await country(null);
    if (!(await visit(4))) throw new Error("member not counted");
    for (const staff of [main, other, mod]) {
      await as("authenticated", staff);
      if (await visit(5)) throw new Error("staff counted");
    }
    await as("authenticated", main);
    await expectError("select admin_visitor_statistics(1)", [], /main administrator/);
    for (const [uid, allowed] of [[main, true], [other, false], [mod, false], [member, false]]) {
      await as("authenticated", uid, "aal2");
      if ((await db.query("select is_main_admin() ok")).rows[0].ok !== allowed) throw new Error("wrong main administrator");
      if (!allowed) await expectError("select admin_visitor_statistics(1)", [], /main administrator/);
    }
    await as("authenticated", main, "aal2");
    const s = await statistics();
    if (s.now !== 4 || s.periods.today.visits !== 3 || s.periods.today.views !== 5 || s.periods.yesterday.visits !== 0) throw new Error(JSON.stringify(s));
    if (s.chart.length !== 24 || s.chart.reduce((n, h) => n + h.visits, 0) !== 3) throw new Error(JSON.stringify(s.chart));
    const same = (kind, expected) => {
      const got = Object.fromEntries(s.breakdown[kind].map((r) => [r.value, r.total]));
      if (JSON.stringify(got) !== JSON.stringify(expected)) throw new Error(`${kind}: ${JSON.stringify(got)}`);
    };
    same("page", { home: 4, travel: 1 });
    same("source", { direct: 2, facebook: 1 });
    same("device", { phone: 2, computer: 1 });
    same("language", { en: 2, cy: 1 });
    same("country", { unknown: 2, GB: 1 });
    await as("anon");
    await db.query("select leave_visit('visit-number-0002')");
    if (!(await visit(2, { view: false, isNew: false }))) throw new Error("couldn't come back");
    await db.query("select leave_visit('visit-number-0001')");
    await as("authenticated", main, "aal2");
    const after = await statistics();
    if (after.now !== 3 || after.periods.today.visits !== 3) throw new Error(JSON.stringify(after));
    if ((await statistics(30)).chart.length !== 30) throw new Error("wrong number of days");
  });

  await test("finished visits leave only totals, and made-up ones are limited", async () => {
    const main = await makeStaff("admin");
    await as("anon");
    for (const page of ["Home", "../x", "a".repeat(41), ""]) if (await visit(1, { page })) throw new Error(`took ${page}`);
    if (await visit(1, { language: "fr" })) throw new Error("took a language the site doesn't have");
    await visit(1);
    await asOwner();
    await db.query("update app.visits_now set seen_at = now() - interval '3 minutes'");
    await as("authenticated", main, "aal2");
    if ((await statistics()).now !== 0) throw new Error("someone who left is still here");
    await asOwner();
    await db.query("update app.visits_now set seen_at = now() - interval '31 minutes'");
    await db.query("select app.clear_visits()");
    if ((await db.query("select 1 from app.visits_now")).rowCount) throw new Error("finished visit kept");
    await db.query("insert into app.visits_now (visit_hash, page) select 'x' || n, 'home' from generate_series(1, 300) n");
    await as("anon");
    if (await visit(2)) throw new Error("no limit on new visits");
    await as("authenticated", main, "aal2");
    if ((await statistics()).periods.today.visits !== 1) throw new Error("totals changed");
  });

  const click = (kind, item, id, n = 1) =>
    db.query("select record_link_click($1, $2, $3, $4) ok", [kind, item, id, `link-visitor-000${n}`]).then((r) => r.rows[0].ok);
  const linkClicks = async (days = 30) => (await db.query("select admin_link_clicks($1) c", [days])).rows[0].c;
  const clickPlace = async (org = null) => (await db.query(`insert into places (kind, type, name, point, osm_ref, website, organisation_id)
    values ('eat_drink', 'cafe', 'Caffi Prawf', 'point(-4.3 53.25)', $1, 'https://caffi.example.test', $2) returning id`, [`node/${crypto.randomInt(1e9)}`, org])).rows[0].id;

  await test("clicks to a business's website are totals by type, once an hour each, for the main administrator only", async () => {
    const main = await makeStaff("admin");
    const other = await makeStaff("admin");
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await asOwner();
    await db.query("update organisations set website = 'https://siop.example.test', category_id = (select id from categories where slug = 'retail' and module = 'businesses') where id = $1", [org]);
    const cafe = await clickPlace();
    const claimed = await clickPlace(org);
    const bare = (await db.query("insert into organisations (name, directory_status) values ('Dim Gwefan', 'published') returning id")).rows[0].id;
    const draft = (await db.query("insert into organisations (name, website) values ('Drafft', 'https://drafft.example.test') returning id")).rows[0].id;
    await as("anon");
    if (!(await click("website", "business", org)) || !(await click("website", "business", org, 2))) throw new Error("not counted");
    if (await click("website", "business", org)) throw new Error("counted twice in an hour");
    if (!(await click("website", "place", claimed, 3)) || !(await click("booking", "place", cafe))) throw new Error("place not counted");
    for (const [kind, item, id] of [["website", "business", bare], ["website", "business", draft], ["booking", "business", org], ["advert", "business", org],
      ["website", "place", org], ["website", "nonsense", org], ["website", "business", null]]) {
      if (await click(kind, item, id, 4)) throw new Error(`took ${kind} ${item} ${id}`);
    }
    await expectError("select * from app.link_clicks", [], /permission denied/);
    await expectError("select app.count_link_click('website', $1, null)", [org], /permission denied/);
    await expectError("select admin_link_clicks(30)", [], /permission denied/);
    await as("authenticated", main);
    if (await click("website", "business", org, 5)) throw new Error("staff counted");
    await expectErrorAs(other, "select admin_link_clicks(30)", /main administrator/);
    await as("authenticated", main, "aal2");
    const s = await linkClicks();
    if (s.total !== 4 || s.kinds.website !== 3 || s.kinds.booking !== 1) throw new Error(JSON.stringify(s));
    if (JSON.stringify(s.types.map((x) => [x.name_en, x.place_type, x.total, x.listed])) !== JSON.stringify([["Retail", null, 3, 1], [null, "cafe", 1, 1]])) throw new Error(JSON.stringify(s.types));
    if (s.businesses.map((x) => x.total).join() !== "3,1" || s.businesses[1].place_id !== cafe) throw new Error(JSON.stringify(s.businesses));
    // Older clicks drop out of a shorter range, and a type keeps its total when the business goes.
    await asOwner();
    await db.query("update app.link_clicks set day = day - 10 where place_id = $1", [cafe]);
    await db.query("delete from organisations where id = $1", [org]);
    await as("authenticated", main, "aal2");
    const week = await linkClicks(7);
    if (week.total !== 3 || week.types[0].name_en !== "Retail" || week.businesses.length || (await linkClicks()).total !== 4) throw new Error(JSON.stringify(week));
    await asOwner();
    await db.query("update app.link_clicks_recent set clicked_at = now() - interval '61 minutes'");
    await db.query("select app.clear_visits()");
    if ((await db.query("select 1 from app.link_clicks_recent")).rowCount) throw new Error("click kept");
  });

  await test("an advert click counts for its business unless it opens the business's page here", async () => {
    const main = await makeStaff("admin");
    const owner = await createUser();
    const org = await publishedBusiness(owner);
    await grantPlan(org, "island_advertiser");
    const c = await campaign(owner, org, "in_content");
    await as("authenticated", owner);
    await db.query("select campaign_submit($1)", [c]);
    await as("authenticated", main, "aal2");
    await db.query("select admin_campaign_action($1, 'approve')", [c]);
    await as("anon");
    const ad = (await db.query("select advertisement_id from ads_for_placement('in_content')")).rows[0].advertisement_id;
    const adClick = (n, bot = false) => db.query("select record_ad_event($1, 'click', $2, $3)", [ad, `advert-visitor-000${n}`, bot]);
    await asOwner();
    await db.query("update advertisements set destination_url = 'https://siop.example.test/' where id = $1", [ad]);
    await as("anon");
    await adClick(1);
    await adClick(1);
    await adClick(2, true);
    await asOwner();
    await db.query("update advertisements set destination_url = 'https://hello.example.test/cy/business/?slug=siop' where id = $1", [ad]);
    await as("anon");
    await adClick(3);
    await as("authenticated", main, "aal2");
    const s = await linkClicks();
    if (s.total !== 1 || s.kinds.advert !== 1) throw new Error(JSON.stringify(s));
  });

  await test("another administrator can't become the main one", async () => {
    const main = await makeStaff("admin");
    const other = await makeStaff("admin");
    await as("authenticated", other, "aal2");
    await db.query("select admin_set_role($1, 'admin', false, 'Taking over')", [main]);
    await db.query("select admin_set_role($1, 'moderator', true, 'Testing')", [other]);
    if ((await db.query("select is_main_admin() ok")).rows[0].ok) throw new Error("took over");
  });

  const claimAlerts = async () => {
    await as("service_role");
    return (await db.query("select moderation_alerts_claim() c")).rows[0].c;
  };
  const alertsSent = (batch, error = null) => db.query("select moderation_alerts_result($1, $2)", [batch.alerts.map((a) => a.id), error]);
  const alertsOn = async () => {
    const main = await makeStaff("admin");
    await db.query("update app.main_admin set user_id = $1 where id", [main]);
    await db.query("update app.alert_state set enabled = true where id");
    return main;
  };
  const makeReport = async (reason) => {
    const reporter = await createUser();
    const target = await createUser();
    await as("authenticated", reporter);
    await db.query("insert into reports (reporter_id, target_profile_id, reason, details) values ($1, $2, $3, 'private words')", [reporter, target, reason]);
    await asOwner();
    return (await db.query("select id from reports where reporter_id = $1", [reporter])).rows[0].id;
  };

  await test("a report alerts the main administrator once, urgent first, without who reported it", async () => {
    const main = await alertsOn();
    await makeReport("spam");
    await makeReport("safety");
    const batch = await claimAlerts();
    await asOwner();
    const { rows } = await db.query("select email from auth.users where id = $1", [main]);
    if (batch.to !== rows[0].email) throw new Error("wrong address");
    if (batch.alerts.map((a) => [a.about, a.reasons[0], a.urgent].join()).join("|") !== "member,safety,true|member,spam,false") throw new Error(JSON.stringify(batch.alerts));
    if (JSON.stringify(batch).includes("private words")) throw new Error("report details sent");
    if (await claimAlerts()) throw new Error("claimed twice");
    await alertsSent(batch);
    await asOwner();
    await db.query("update moderation_alerts set claimed_at = now() - interval '1 day' where true");
    if (await claimAlerts()) throw new Error("sent twice");
  });

  await test("alerts wait until switched on, skip what is dealt with, and try again after a failure", async () => {
    await alertsOn();
    await db.query("update app.alert_state set enabled = false where id");
    const done = await makeReport("spam");
    await makeReport("offensive");
    if (await claimAlerts()) throw new Error("sent while off");
    await asOwner();
    await db.query("update reports set status = 'dismissed' where id = $1", [done]);
    await db.query("update app.alert_state set enabled = true where id");
    const batch = await claimAlerts();
    if (batch.alerts.length !== 1 || batch.alerts[0].reasons[0] !== "offensive") throw new Error(JSON.stringify(batch.alerts));
    await alertsSent(batch, "Resend 500");
    await asOwner();
    if ((await db.query("select last_error e from app.alert_state")).rows[0].e !== "Resend 500") throw new Error("failure not kept");
    await db.query("update moderation_alerts set claimed_at = now() - interval '6 minutes' where true");
    const again = await claimAlerts();
    if (again?.alerts.length !== 1) throw new Error("not tried again");
    await alertsSent(again);
    await asOwner();
    if ((await db.query("select last_error e from app.alert_state")).rows[0].e !== null) throw new Error("failure not cleared");
  });

  await test("alert emails are limited each hour, with more room for urgent ones", async () => {
    await alertsOn();
    await db.query("insert into moderation_alerts (kind, target_key, sent_at) select 'test', 'old' || n, now() - n * interval '1 minute' from generate_series(1, 10) n");
    await makeReport("spam");
    if (await claimAlerts()) throw new Error("no limit");
    await makeReport("safety");
    if ((await claimAlerts())?.alerts.length !== 2) throw new Error("urgent held back");
  });

  await test("a post the bot holds alerts once; feed items and routine approvals don't", async () => {
    await alertsOn();
    const uid = await createUser();
    const hold = async (reasons, submittedBy = uid, org = null) => {
      await asOwner();
      const id = org ?? (await db.query("insert into organisations (name) values ('Prawf') returning id")).rows[0].id;
      await db.query("delete from moderation_queue where organisation_id = $1", [id]);
      await db.query("insert into moderation_queue (content_kind, organisation_id, submitted_by, reasons) values ('business', $1, $2, $3)", [id, submittedBy, reasons]);
      return id;
    };
    await hold(["module_approval:business"]);
    await hold(["bot:drugs"], null);
    if (await claimAlerts()) throw new Error("routine approval alerted");
    const org = await hold(["bot:swearing"]);
    await hold(["bot:swearing"], uid, org);
    const first = await claimAlerts();
    if (first.alerts.length !== 1 || first.alerts[0].urgent || first.alerts[0].title !== "Prawf") throw new Error(JSON.stringify(first));
    await alertsSent(first);
    await hold(["bot:swearing"], uid, org);
    if (await claimAlerts()) throw new Error("alerted again for the same post");
    await hold(["bot:child_safety"], uid, org);
    const second = await claimAlerts();
    if (!second?.alerts[0].urgent || second.alerts[0].title !== null) throw new Error(JSON.stringify(second));
  });

  await test("a problem with alerts never stops a report", async () => {
    await alertsOn();
    await db.query("alter table moderation_alerts add constraint broken check (kind = 'none') not valid");
    if (!(await makeReport("safety"))) throw new Error("report lost");
  });

  await test("only administrators can see or change where alerts go", async () => {
    const admin = await alertsOn();
    const moderator = await makeStaff("moderator");
    for (const sql of ["select admin_alerts()", "select admin_set_alerts(false, 'a@example.test', null)", "select admin_test_alert()"]) {
      await as("authenticated", moderator, "aal2");
      await expectError(sql, [], /Administrator access/);
    }
    if ((await db.query("select 1 from moderation_alerts")).rowCount) throw new Error("moderator read alerts");
    await as("authenticated", admin, "aal2");
    await expectError("select admin_set_alerts(false, 'not an address', null)", [], /full email address/);
    await db.query("select admin_test_alert()");
    const batch = await claimAlerts();
    if (batch?.alerts[0].kind !== "test") throw new Error("no test");
    await as("authenticated", admin, "aal2");
    const { rows } = await db.query("select admin_set_alerts(false, ' New@Example.test ', null) s");
    if (rows[0].s.enabled || rows[0].s.email !== "new@example.test") throw new Error(JSON.stringify(rows[0].s));
  });

  await test("feedback is stored only through the server, read only by administrators, and limited", async () => {
    const send = async (n, ip = "hash-a") => {
      await as("service_role");
      return (await db.query("select feedback_submit_internal('idea', $1, 'Siân', ' Sian@Example.test ', 'cy', $2) r", [`Message ${n}`, ip])).rows[0].r;
    };
    for (let n = 1; n <= 5; n++) if ((await send(n)) !== "ok") throw new Error(`message ${n} refused`);
    if ((await send(6)) !== "rate_limited" || (await send(6, "hash-b")) !== "ok") throw new Error("wrong hourly limit");

    const member = await createUser();
    const moderator = await makeStaff("moderator");
    const adminId = await makeStaff("admin");
    for (const [role, id, aal] of [["authenticated", member, "aal1"], ["authenticated", moderator, "aal2"], ["authenticated", adminId, "aal1"]]) {
      await as(role, id, aal);
      if ((await db.query("select id from feedback")).rowCount) throw new Error("feedback visible");
      if ((await db.query("update feedback set status = 'done'")).rowCount || (await db.query("delete from feedback")).rowCount) throw new Error("feedback changed");
      await expectError("insert into feedback (kind, message) values ('idea', 'Straight in')", [], /permission denied/);
      await expectError("select feedback_submit_internal('idea', 'Straight in', null, null, 'en', null)", [], /permission denied/);
    }
    await as("anon");
    await expectError("select id from feedback", [], /permission denied/);

    await as("authenticated", moderator, "aal2");
    if ((await db.query("select admin_dashboard() d")).rows[0].d.feedback_new !== null) throw new Error("moderator sees the count");
    await as("authenticated", adminId, "aal2");
    if ((await db.query("select admin_dashboard() d")).rows[0].d.feedback_new !== 6) throw new Error("wrong count");
    const { rows } = await db.query("select id, email from feedback");
    if (rows.length !== 6 || rows[0].email !== "sian@example.test") throw new Error(JSON.stringify(rows));
    await expectError("select ip_hash from feedback", [], /permission denied/);
    await expectError("update feedback set message = 'Changed'", [], /permission denied/);
    await db.query("update feedback set status = 'done' where id = $1", [rows[0].id]);
    await db.query("delete from feedback where id = $1", [rows[1].id]);

    await asOwner();
    await db.query("update feedback set created_at = now() - interval '3 days' where id = $1", [rows[2].id]);
    await db.query("update feedback set created_at = now() - interval '13 months' where id = $1", [rows[3].id]);
    await db.query("update site_settings set value = '4' where key = 'feedback.max_per_day'");
    if ((await send(7, null)) !== "ok" || (await send(8, null)) !== "rate_limited") throw new Error("wrong daily limit");
    await asOwner();
    const left = (await db.query("select id, ip_hash from feedback")).rows;
    if (left.some((r) => r.id === rows[3].id) || left.find((r) => r.id === rows[2].id).ip_hash !== null) throw new Error("old details kept");
  });

  await test("only published \"You said, we did\" entries are public, and only administrators write them", async () => {
    const adminId = await makeStaff("admin");
    const moderator = await makeStaff("moderator");
    const add = "insert into feedback_outcomes (said_en, did_en, published) values ('Add more buses', 'We added them', $1)";
    await as("authenticated", moderator, "aal2");
    await expectError(add, [true], /row-level security/);
    await as("authenticated", adminId, "aal2");
    await db.query(add, [true]);
    await db.query(add, [false]);
    await expectError("update feedback_outcomes set said_cy = 'Mwy o fysiau' where true", [], /check constraint/);
    await as("anon");
    if ((await db.query("select published from feedback_outcomes")).rowCount !== 1) throw new Error("wrong entries public");
    await expectError(add, [true], /permission denied/);
  });

  await test("new feedback is emailed at most once an hour, after reports, without its words", async () => {
    await alertsOn();
    const send = async (n) => {
      await as("service_role");
      await db.query("select feedback_submit_internal('problem', $1, null, null, 'en', null)", [`private words ${n}`]);
      await asOwner();
    };
    await send(1);
    await makeReport("spam");
    const first = await claimAlerts();
    if (first.alerts.map((a) => `${a.kind}:${a.about}`).join() !== "report:member,feedback:problem") throw new Error(JSON.stringify(first.alerts));
    if (JSON.stringify(first).includes("private words")) throw new Error("feedback text sent");
    await alertsSent(first);
    await send(2);
    await send(3);
    if (await claimAlerts()) throw new Error("second email within the hour");
    await makeReport("spam");
    const report = await claimAlerts();
    if (report?.alerts.length !== 1 || report.alerts[0].kind !== "report") throw new Error("a report must not wait for feedback");
    await asOwner();
    await db.query("update feedback set status = 'done' where message = 'private words 2'");
    await db.query("update moderation_alerts set sent_at = now() - interval '61 minutes' where sent_at is not null");
    const later = await claimAlerts();
    if (later?.alerts.length !== 1 || later.alerts[0].kind !== "feedback") throw new Error(JSON.stringify(later));
  });

  await test("a problem with alerts never loses feedback", async () => {
    await db.query("alter table moderation_alerts add constraint broken check (kind = 'none') not valid");
    await as("service_role");
    if ((await db.query("select feedback_submit_internal('idea', 'Still kept', null, null, 'en', null) r")).rows[0].r !== "ok") throw new Error("feedback lost");
  });

  // Deleting a member from Admin → Members
  const deletion = async (uid) => (await db.query("select admin_member_deletion($1) d", [uid])).rows[0].d;
  const deleteSql = "select admin_delete_member($1, 'Test account')";
  const count = async (sql, params) => Number((await db.query(`select count(*) n from ${sql}`, params)).rows[0].n);

  await test("only an administrator with two-factor sign-in can delete a member, and never themselves, staff or the main administrator", async () => {
    const main = await makeStaff("admin");
    const other = await makeStaff("admin");
    const moderator = await makeStaff("moderator");
    const m = await createUser();
    await asOwner();
    await db.query("update app.main_admin set user_id = $1 where id", [main]);
    for (const [uid, aal] of [[m, "aal2"], [moderator, "aal2"], [other, "aal1"]]) {
      await as("authenticated", uid, aal);
      await expectError(deleteSql, [m], /Administrator access/);
      await expectError("select admin_member_deletion($1)", [m], /Administrator access/);
    }
    await as("anon", null);
    await expectError(deleteSql, [m], /permission denied/);
    await as("authenticated", other, "aal2");
    await expectError("select admin_delete_member($1, '')", [m], /reason/i);
    for (const [uid, why] of [[main, "main_admin"], [other, "self"], [moderator, "staff"]]) {
      if ((await deletion(uid)).blocks.join() !== why) throw new Error(JSON.stringify(await deletion(uid)));
      await expectError(deleteSql, [uid], /can't be deleted/);
    }
    // Still refused if they ever lose the role.
    await asOwner();
    await db.query("delete from user_roles where user_id = $1", [main]);
    await as("authenticated", other, "aal2");
    await expectError(deleteSql, [main], /can't be deleted/);
    await db.query(deleteSql, [m]);
    await expectError(deleteSql, [m], /not found/);
    await asOwner();
    if (await count("auth.users where id = any($1)", [[main, other, moderator]]) !== 3) throw new Error("a staff account went");
  });

  await test("deleting a member removes their account, posts and messages, and nobody else's", async () => {
    const adminId = await makeStaff("admin");
    const [m, other] = [await createUser({ display_name: "Leaving Person" }), await createUser()];
    const [mine, theirs, silent] = [await published(m), await published(other), await published(other)];
    const contact = async (from, listing, text) => { await as("authenticated", from); return (await db.query("select marketplace_contact_seller($1, $2) c", [listing, text])).rows[0].c; };
    const kept = await contact(m, theirs, "Is this still here?");
    const unanswered = await contact(m, silent, "Hello?");
    const about = await contact(other, mine, "Can I have it?");
    await as("authenticated", other);
    await db.query("select marketplace_send_message($1, 'Yes it is.')", [kept]);
    const org = await createBusiness(m);
    await as("authenticated", m);
    await db.query("select job_save(null, $1)", [job()]);
    await setPolicy({ global_approval: true });
    const waiting = await draft(m);
    await as("authenticated", m);
    await db.query("select marketplace_submit_listing($1)", [waiting]);
    await asOwner();
    await db.query("insert into events (title_en, starts_at, submitted_by) values ('Their event', now(), $1), ('Another event', now(), $2)", [m, other]);
    await db.query("insert into reviews (author_id, target, organisation_id, criteria_set, rating, status) values ($1, 'organisation', $2, 'business', 4, 'published')", [m, await publishedBusiness(other)]);
    await db.query("insert into welcome_messages (user_id, outcome) values ($1, 'skipped')", [m]);
    await db.query("select app.team_message($1, 'Hello', 'From the team', app.default_origin())", [m]);
    const event = (await db.query("select id from events where title_en = 'Their event'")).rows[0].id;
    const poster = `${event}/${crypto.randomUUID()}.jpg`;
    await db.query("insert into event_posters (event_id, storage_path, permission_note) values ($1, $2, 'Sent by them')", [event, poster]);
    const files = [["listing-images", `${m}/a.jpg`], ["radio", `${m}/b.mp3`], ["business-images", `${org}/c.jpg`], ["event-pictures", `${m}/d.jpg`], ["event-posters", poster]];
    for (const [bucket, name] of [...files, ["listing-images", `${other}/a.jpg`]]) await putFile(bucket, name);

    await as("authenticated", adminId, "aal2");
    const shown = await deletion(m);
    if (shown.blocks.length || shown.businesses.length !== 1 || shown.posts !== 4 || shown.reviews !== 1 || shown.messages !== 2
      || shown.files.map((f) => f.name).sort().join() !== files.map((f) => f[1]).sort().join()) throw new Error(JSON.stringify(shown));
    await expectError(deleteSql, [m], /files are still here/);
    for (const f of shown.files) if (!await removeFile(f.bucket, f.name)) throw new Error(`admin couldn't remove ${f.name}`);
    await db.query(deleteSql, [m]);

    await asOwner();
    for (const [what, sql, params] of [
      ["account", "auth.users where id = $1", [m]], ["profile", "profiles where id = $1", [m]], ["listings", "marketplace_listings where id = any($1)", [[mine, waiting]]],
      ["event", "events where title_en = 'Their event'"], ["event picture", "event_posters where storage_path = $1", [poster]], ["job", "jobs"], ["review", "reviews where author_id is null"], ["business", "organisations where id = $1", [org]],
      ["welcome record", "welcome_messages where user_id = $1", [m]], ["approval record", "signup_approvals where user_id = $1", [m]],
      ["team conversation", "support_threads where member_id = $1", [m]], ["their messages", "messages where body in ('Is this still here?', 'Hello?')"],
      ["conversations", "conversations where id = any($1)", [[unanswered, about]]], ["name in the log", "audit_logs where action = 'member_deleted' and before_data::text like '%Leaving%'"],
    ]) if (await count(sql, params)) throw new Error(`${what} left behind`);
    for (const [what, sql, params] of [
      ["other member", "profiles where id = $1", [other]], ["other listings", "marketplace_listings where seller_id = $1 having count(*) = 2", [other]],
      ["other event", "events where title_en = 'Another event'"], ["other member's reply", "messages where conversation_id = $1 and body = 'Yes it is.'", [kept]],
      ["other member's photo", "storage.objects where name = $1", [`${other}/a.jpg`]], ["log entry", "audit_logs where action = 'member_deleted' and entity_id = $1 and actor_id = $2 and reason = 'Test account'", [m, adminId]],
    ]) if (!await count(sql, params)) throw new Error(`${what} missing`);
    await as("authenticated", other);
    if (await count("conversations where id = $1 and buyer_id is null", [kept]) !== 1) throw new Error("no placeholder");
  });

  await test("a member can't be deleted while money, a shared business or an open report depends on them", async () => {
    const adminId = await makeStaff("admin");
    const blocks = async (uid) => { await as("authenticated", adminId, "aal2"); const b = (await deletion(uid)).blocks.join(); if (b) await expectError(deleteSql, [uid], /can't be deleted/); return b; };
    const expectBlocks = async (uid, want) => { const got = await blocks(uid); if (got !== want) throw new Error(`expected "${want}", got "${got}"`); await asOwner(); };
    const [owner, helper] = [await createUser(), await createUser()];
    const org = await createBusiness(owner);
    await asOwner();
    await db.query("insert into organisation_members (organisation_id, user_id, member_role) values ($1, $2, 'editor')", [org, helper]);
    await expectBlocks(owner, "only_owner");
    await expectBlocks(helper, "");
    await db.query("update organisation_members set member_role = 'owner' where user_id = $1", [helper]);
    await expectBlocks(owner, "");
    await as("authenticated", adminId, "aal2");
    await db.query(deleteSql, [owner]);
    await asOwner();
    if (!await count("organisations where id = $1", [org])) throw new Error("a shared business went");

    await db.query("insert into subscriptions (organisation_id, plan_code, status, source, stripe_subscription_id) values ($1, 'premium', 'active', 'stripe', 'sub_leaving')", [org]);
    await expectBlocks(helper, "subscription");
    await db.query("update subscriptions set status = 'cancelled' where organisation_id = $1", [org]);
    await db.query("insert into payments (stripe_invoice_id, organisation_id, amount_pence, status) values ('in_leaving', $1, 500, 'paid')", [org]);
    await expectBlocks(helper, "");

    const [seller, reporter] = [await createUser(), await createUser()];
    const listing = await published(seller);
    await as("authenticated", reporter);
    await db.query("insert into reports (target_listing_id, reason) values ($1, 'scam')", [listing]);
    await expectBlocks(seller, "open_reports");
    await expectBlocks(reporter, "open_reports");
    await db.query("update reports set status = 'dismissed' where target_listing_id = $1", [listing]);
    await expectBlocks(seller, "");

    await as("authenticated", adminId, "aal2");
    await db.query(deleteSql, [helper]);
    await asOwner();
    if (!await count("payments where stripe_invoice_id = 'in_leaving' and organisation_id is null")) throw new Error("payment record lost");

    const buyer = await createUser();
    await asOwner();
    await db.query(`insert into pass_orders (user_id, option_code, categories, design_code, name_on_card, address_line1, town, postcode, amount_pence, status, paid_at)
      select $1, (select code from pass_options limit 1), '{}', (select code from pass_designs limit 1), 'Test Person', '1 High Street', 'Llangefni', 'LL77 7AA', 1200, 'posted', now()`, [buyer]);
    await expectBlocks(buyer, "paid_card");
  });

  // Removing a business, from its owner's account or Admin → Businesses and adverts
  const removal = async (org) => (await db.query("select business_removal($1) r", [org])).rows[0].r;
  const removeSql = "select business_remove($1, $2)";

  await test("only its owner or an administrator can remove a business, and an administrator says why", async () => {
    const [owner, manager, stranger] = [await createUser(), await createUser(), await createUser()];
    const [adminId, moderator] = [await makeStaff("admin"), await makeStaff("moderator")];
    const [org, second] = [await createBusiness(owner, { name: "Added By Mistake" }), await createBusiness(owner)];
    await asOwner();
    await db.query("insert into organisation_members (organisation_id, user_id, member_role) values ($1, $2, 'manager')", [org, manager]);
    for (const [uid, aal] of [[manager, "aal1"], [stranger, "aal1"], [moderator, "aal2"], [adminId, "aal1"]]) {
      await as("authenticated", uid, aal);
      await expectError(removeSql, [org, "Not mine"], /Only the owner/);
      await expectError("select business_removal($1)", [org], /Only the owner/);
    }
    await as("anon", null);
    await expectError(removeSql, [org, null], /permission denied/);
    await asOwner();
    for (const name of [`${org}/logo.png`, `${second}/logo.png`]) await putFile("business-images", name);
    await as("authenticated", owner);
    const shown = await removal(org);
    if (shown.blocks.length || shown.files.length !== 1) throw new Error(JSON.stringify(shown));
    await expectError(removeSql, [org, null], /pictures are still here/);
    if (!await removeFile("business-images", `${org}/logo.png`)) throw new Error("the owner couldn't remove the picture");
    await db.query(removeSql, [org, null]);
    await asOwner();
    if (await count("organisations where id = $1", [org]) || await count("organisation_members where organisation_id = $1", [org])) throw new Error("left behind");
    if (!await count("organisations where id = $1", [second]) || !await count("storage.objects where name = $1", [`${second}/logo.png`])) throw new Error("another business went");
    if (await count("audit_logs where action = 'business_removed' and entity_id = $1 and actor_id = $2", [org, owner]) !== 1) throw new Error("not logged");
    if (await count("audit_logs where action = 'business_removed' and before_data::text like '%Mistake%'")) throw new Error("name in the log");
    await as("authenticated", adminId, "aal2");
    await expectError(removeSql, [second, null], /reason/i);
    if (!await removeFile("business-images", `${second}/logo.png`)) throw new Error("an administrator couldn't remove the picture");
    await db.query(removeSql, [second, "Test business"]);
    await expectError(removeSql, [second, "Test business"], /not found/);
  });

  await test("a business can't be removed while a payment or report depends on it, or by an owner while it is suspended", async () => {
    const [owner, member, adminId] = [await createUser(), await createUser(), await makeStaff("admin")];
    const org = await publishedBusiness(owner);
    const expectBlocks = async (forOwner, forAdmin) => {
      for (const [uid, aal, want] of [[owner, "aal1", forOwner], [adminId, "aal2", forAdmin]]) {
        await as("authenticated", uid, aal);
        const got = (await removal(org)).blocks.join();
        if (got !== want) throw new Error(`expected "${want}", got "${got}"`);
        if (want) await expectError(removeSql, [org, "Test business"], /can't be removed/);
      }
      await asOwner();
    };
    await expectBlocks("", "");
    await db.query("insert into subscriptions (organisation_id, plan_code, status, source, stripe_subscription_id) values ($1, 'premium', 'active', 'stripe', 'sub_removing')", [org]);
    await expectBlocks("subscription", "subscription");
    await db.query("update subscriptions set status = 'cancelled' where organisation_id = $1", [org]);
    await db.query("insert into payments (stripe_invoice_id, organisation_id, amount_pence, status) values ('in_removing', $1, 500, 'paid')", [org]);
    await as("authenticated", member);
    await db.query("insert into reports (target_organisation_id, reason) values ($1, 'scam')", [org]);
    await expectBlocks("open_reports", "open_reports");
    await db.query("update reports set status = 'dismissed' where target_organisation_id = $1", [org]);
    await db.query("update organisations set directory_status = 'suspended' where id = $1", [org]);
    await expectBlocks("suspended", "");
    await db.query("update organisations set directory_status = 'published' where id = $1", [org]);
    await db.query("insert into reviews (author_id, target, organisation_id, criteria_set, rating, status) values ($1, 'organisation', $2, 'business', 1, 'published')", [member, org]);
    await expectBlocks("", "");
    // Duplicates merged into it, even through another one, go with it.
    const [dupe, older] = [await createBusiness(owner), await createBusiness(owner)];
    await asOwner();
    await db.query("update organisations set deleted_at = now(), merged_into = $1 where id = $2", [org, dupe]);
    await db.query("update organisations set deleted_at = now(), merged_into = $1 where id = $2", [dupe, older]);
    // The owner can take it all away: reviews, a running advert with its locked picture, and the duplicates' pictures.
    await grantPlan(org, "island_advertiser");
    const c = await campaign(owner, org);
    await asOwner();
    await db.query("update advertising_campaigns set status = 'approved' where id = $1", [c]);
    await db.query("delete from organisation_members where organisation_id = $1", [older]);
    const files = [["ad-creatives", `${org}/ad.png`], ["business-images", `${older}/logo.png`]];
    for (const f of files) await putFile(...f);
    await as("authenticated", owner);
    for (const f of files) if (await removeFile(...f)) throw new Error("a locked picture went before removal was confirmed");
    await as("authenticated", member);
    await expectError("select business_removal_start($1)", [org], /Only the owner/);
    await as("authenticated", owner);
    if ((await db.query("select business_removal_start($1) r", [org])).rows[0].r.files.length !== 2) throw new Error("files not listed");
    await as("authenticated", member);
    for (const f of files) if (await removeFile(...f)) throw new Error("someone else removed a picture");
    await as("authenticated", owner);
    for (const f of files) if (!await removeFile(...f)) throw new Error(`the owner couldn't remove ${f[1]}`);
    await asOwner();
    await db.query("insert into notifications (user_id, kind, payload) values ($1, 'business_decision', $2), ($1, 'campaign_decision', $3), ($1, 'message', '{}')",
      [owner, { organisation_id: org }, { campaign_id: c }]);
    await as("authenticated", owner);
    await db.query(removeSql, [org, null]);
    if (await count("organisation_members where user_id = $1", [owner])) throw new Error("still under their account");
    await asOwner();
    if (await count("notifications where user_id = $1", [owner]) !== 1) throw new Error("notifications about it left, or others gone");
    if (await count("organisations where id = any($1)", [[org, dupe, older]])) throw new Error("left behind");
    if (!await count("payments where stripe_invoice_id = 'in_removing' and organisation_id is null")) throw new Error("payment record lost");
  });

  await test("removing a business that replaced an open data entry offers the entry again, and a draft leaves it alone", async () => {
    const [adminId, owner] = [await makeStaff("admin"), await createUser()];
    const shop = await listOne(adminId);
    await as("authenticated", adminId, "aal2");
    if ((await removal(shop.organisation_id)).blocks.join() !== "unclaimed") throw new Error("an entry we made could be removed here");
    await asOwner();
    const { name, locality_id } = (await db.query("select name, locality_id from organisations where id = $1", [shop.organisation_id])).rows[0];
    const org = await createBusiness(owner, { name });
    await asOwner();
    await db.query("update organisations set locality_id = $1 where id = $2", [locality_id, org]);
    await as("authenticated", owner);
    await db.query("savepoint draft");
    await db.query(removeSql, [org, null]);
    if ((await listing("node/1")).organisation_id !== shop.organisation_id) throw new Error("a draft took the entry with it");
    await db.query("rollback to savepoint draft");
    await asOwner();
    await db.query("update organisations set directory_status = 'published' where id = $1", [org]);
    if ((await listing("node/1")).listing !== "duplicate") throw new Error("not replaced");
    await as("authenticated", owner);
    await db.query(removeSql, [org, null]);
    if ((await listing("node/1")).listing !== "ready") throw new Error(JSON.stringify(await listing("node/1")));
  });

  await test("visitors can't write to any table, and every table has row-level security", async () => {
    await asOwner();
    const { rows } = await db.query(`select c.relname, c.relrowsecurity rls,
        has_table_privilege('anon', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE') or has_any_column_privilege('anon', c.oid, 'INSERT, UPDATE') writable
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')`);
    const wrong = rows.filter((r) => !r.rls || r.writable).map((r) => r.relname);
    if (!rows.length || wrong.length) throw new Error(wrong.join());
  });

  await test("functions kept for the server can't be called through the public API", async () => {
    await asOwner();
    const { rows } = await db.query(`select p.proname from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname ~ '^(billing_|donation_(start|mark|record|set|paid|refund|webhook)|moderation_ai_|moderation_alerts_|pass_mark_paid|pass_set_|pass_wallet_|pass_checkout_|feedback_submit_|register_interest_internal)'
        and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))`);
    if (rows.length) throw new Error(rows.map((r) => r.proname).join());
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
