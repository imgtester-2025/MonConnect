-- Môn Connect — Phase 3: genuine interest registry and demonstration data
-- Interest sign-ups are genuine records in every environment and are the only data
-- ever migrated from demo to live. Demonstration data is fictional, registered in
-- demo_data_registry, and can only be seeded or reset in a demo database.

create or replace function app.sha256_hex(value text) returns text
language sql immutable strict as $$
  select encode(extensions.digest(value, 'sha256'), 'hex')
$$;

alter table public.interest_registrations
  add column verification_expires_at timestamptz,
  add column verification_sent_count integer not null default 0,
  add column last_verification_sent_at timestamptz,
  add column unsubscribe_token_hash text unique,
  add column ip_hash text;
create index interest_registrations_ip_idx on public.interest_registrations (ip_hash, created_at);
create unique index interest_registrations_verification_idx on public.interest_registrations (verification_token_hash)
  where verification_token_hash is not null;

-- ---------------------------------------------------------------------------
-- Registration (called only by the "interest" Edge Function with the service role,
-- which generates the tokens and sends the email). Responses never reveal whether
-- an address was already registered.
-- ---------------------------------------------------------------------------
create or replace function public.register_interest_internal(
  p_email text,
  p_locality_slug text,
  p_topics text[],
  p_interest_type text,
  p_locale public.locale_code,
  p_wants_early_access boolean,
  p_marketing_consent boolean,
  p_consent_version text,
  p_ip_hash text,
  p_verification_token_hash text,
  p_unsubscribe_token_hash text,
  p_max_per_ip_per_hour integer default 5,
  p_max_sends_per_day integer default 3
) returns text
language plpgsql security definer set search_path = public as $$
declare
  existing public.interest_registrations;
  loc uuid;
  clean_topics text[];
begin
  if p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(p_email) > 254 then
    raise exception 'Invalid email address' using errcode = 'check_violation';
  end if;
  if p_ip_hash is not null and (
    select count(*) from public.interest_registrations
     where ip_hash = p_ip_hash and created_at > now() - interval '1 hour'
  ) >= p_max_per_ip_per_hour then
    return 'rate_limited';
  end if;

  select id into loc from public.locations where slug = p_locality_slug and active;
  clean_topics := array(
    select distinct t from unnest(coalesce(p_topics, '{}')) t
     where t in ('travel', 'eat_drink', 'places', 'events', 'freebay', 'for_sale', 'businesses', 'updates')
  );

  select * into existing from public.interest_registrations where email = lower(trim(p_email)) for update;

  if not found then
    insert into public.interest_registrations (
      email, locality_id, topics, interest_type, preferred_locale, wants_early_access, marketing_consent,
      consent_text_version, ip_hash, verification_token_hash, verification_expires_at,
      verification_sent_count, last_verification_sent_at, unsubscribe_token_hash
    ) values (
      lower(trim(p_email)), loc, clean_topics, p_interest_type, p_locale, p_wants_early_access, p_marketing_consent,
      p_consent_version, p_ip_hash, p_verification_token_hash, now() + interval '48 hours',
      1, now(), p_unsubscribe_token_hash
    );
    return 'send_verification';
  end if;

  if existing.verified_at is not null and existing.unsubscribed_at is null then
    -- Already confirmed: update preferences only; no email needed.
    update public.interest_registrations
       set locality_id = coalesce(loc, locality_id), topics = clean_topics, interest_type = p_interest_type,
           preferred_locale = p_locale, wants_early_access = p_wants_early_access,
           marketing_consent = p_marketing_consent, consent_text_version = p_consent_version
     where id = existing.id;
    return 'already_verified';
  end if;

  if existing.last_verification_sent_at > now() - interval '1 day'
     and existing.verification_sent_count >= p_max_sends_per_day then
    return 'rate_limited';
  end if;

  update public.interest_registrations
     set locality_id = coalesce(loc, locality_id), topics = clean_topics, interest_type = p_interest_type,
         preferred_locale = p_locale, wants_early_access = p_wants_early_access,
         marketing_consent = p_marketing_consent, consent_text_version = p_consent_version,
         unsubscribed_at = null, verified_at = null,
         verification_token_hash = p_verification_token_hash, verification_expires_at = now() + interval '48 hours',
         verification_sent_count = case when existing.last_verification_sent_at > now() - interval '1 day'
                                        then existing.verification_sent_count + 1 else 1 end,
         last_verification_sent_at = now(),
         unsubscribe_token_hash = p_unsubscribe_token_hash
   where id = existing.id;
  return 'send_verification';
end $$;

revoke execute on function public.register_interest_internal(text, text, text[], text, public.locale_code, boolean, boolean, text, text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.register_interest_internal(text, text, text[], text, public.locale_code, boolean, boolean, text, text, text, text, integer, integer) to service_role;

-- Public token actions (the token in the email is the proof; only its hash is stored).
create or replace function public.verify_interest(p_token text) returns text
language plpgsql security definer set search_path = public as $$
declare
  rec public.interest_registrations;
begin
  if p_token is null or char_length(p_token) < 32 then return 'invalid'; end if;
  select * into rec from public.interest_registrations where verification_token_hash = app.sha256_hex(p_token) for update;
  if not found then return 'invalid'; end if;
  if rec.verification_expires_at < now() then return 'expired'; end if;
  update public.interest_registrations
     set verified_at = now(), verification_token_hash = null, verification_expires_at = null
   where id = rec.id;
  return 'verified';
end $$;

create or replace function public.unsubscribe_interest(p_token text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_token is null or char_length(p_token) < 32 then return false; end if;
  update public.interest_registrations
     set unsubscribed_at = now(), marketing_consent = false, wants_early_access = false
   where unsubscribe_token_hash = app.sha256_hex(p_token);
  return found;
end $$;

create or replace function public.delete_interest(p_token text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_token is null or char_length(p_token) < 32 then return false; end if;
  delete from public.interest_registrations where unsubscribe_token_hash = app.sha256_hex(p_token);
  return found;
end $$;

grant execute on function public.verify_interest(text), public.unsubscribe_interest(text), public.delete_interest(text) to anon, authenticated;

-- Aggregate view of sign-ups for administrators (counts only).
create or replace function public.admin_interest_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select jsonb_build_object(
    'total', count(*) filter (where unsubscribed_at is null),
    'verified', count(*) filter (where verified_at is not null and unsubscribed_at is null),
    'early_access', count(*) filter (where verified_at is not null and wants_early_access and unsubscribed_at is null),
    'businesses', count(*) filter (where verified_at is not null and interest_type in ('business', 'both') and unsubscribed_at is null),
    'unsubscribed', count(*) filter (where unsubscribed_at is not null),
    'by_locality', coalesce((
      select jsonb_object_agg(coalesce(l.name_en, 'Not given'), c) from (
        select r.locality_id, count(*) c from interest_registrations r
         where r.verified_at is not null and r.unsubscribed_at is null group by r.locality_id
      ) x left join locations l on l.id = x.locality_id), '{}'::jsonb),
    'by_topic', coalesce((
      select jsonb_object_agg(topic, c) from (
        select unnest(topics) topic, count(*) c from interest_registrations
         where verified_at is not null and unsubscribed_at is null group by 1
      ) y), '{}'::jsonb)
  ) into result from interest_registrations;
  return result;
end $$;
revoke execute on function public.admin_interest_summary() from public, anon;
grant execute on function public.admin_interest_summary() to authenticated;

-- ---------------------------------------------------------------------------
-- Demonstration data
-- ---------------------------------------------------------------------------
create or replace function app.register_demo(p_table text, p_id text) returns void
language sql as $$
  insert into public.demo_data_registry (table_name, record_id) values (p_table, p_id) on conflict do nothing
$$;

-- Fictional sample records for the public demonstration. Every name is invented and
-- marked Demo; none refers to a real person or business.
create or replace function app.seed_demo_data() returns integer
language plpgsql security definer set search_path = public as $$
declare
  members constant text[][] := array[
    ['Demo – Gwen', 'llangefni'], ['Demo – Huw', 'holyhead'], ['Demo – Ffion', 'beaumaris'],
    ['Demo – Rhys', 'amlwch'], ['Demo – Sioned', 'menai-bridge'], ['Demo – Dafydd', 'rhosneigr']
  ];
  orgs constant text[] := array[
    'Demo: Siop Enghraifft (fictional shop)', 'Demo: Caffi Ffug (fictional café)', 'Demo: Example Plumbing Co (fictional)'
  ];
  ids uuid[] := '{}';
  uid uuid;
  org_ids uuid[] := '{}';
  oid uuid;
  rid uuid;
  qid uuid;
  i integer;
  n integer := 0;
begin
  if app.current_environment() <> 'demo' then
    raise exception 'Demonstration data can only be seeded in the demo environment' using errcode = 'insufficient_privilege';
  end if;

  for i in 1 .. array_length(members, 1) loop
    uid := gen_random_uuid();
    insert into auth.users (id, email, raw_user_meta_data)
    values (uid, format('demo-member-%s@example.invalid', i),
            jsonb_build_object('display_name', members[i][1], 'locality', members[i][2]));
    perform app.register_demo('auth.users', uid::text);
    ids := ids || uid;
    n := n + 1;
  end loop;

  for i in 1 .. array_length(orgs, 1) loop
    insert into organisations (name, created_by, origin) values (orgs[i], ids[i], 'demo') returning id into oid;
    insert into organisation_members (organisation_id, user_id, member_role) values (oid, ids[i], 'owner');
    perform app.register_demo('organisations', oid::text);
    org_ids := org_ids || oid;
    n := n + 1;
  end loop;

  update user_moderation_settings set status = 'approval_required', reason = 'Demo: example restriction', expires_at = now() + interval '7 days'
   where user_id = ids[6];

  insert into reports (reporter_id, target_profile_id, reason, details, origin)
  values (ids[1], ids[6], 'spam', 'Demo report: the same item posted many times (fictional example).', 'demo')
  returning id into rid;
  perform app.register_demo('reports', rid::text);
  insert into reports (reporter_id, target_organisation_id, reason, details, origin)
  values (ids[2], org_ids[3], 'misleading', 'Demo report: listed opening hours look wrong (fictional example).', 'demo')
  returning id into rid;
  perform app.register_demo('reports', rid::text);

  insert into moderation_queue (content_kind, organisation_id, submitted_by, reasons, origin)
  values ('business', org_ids[2], ids[2], '{global_approval}', 'demo') returning id into qid;
  perform app.register_demo('moderation_queue', qid::text);

  return n + 3;
end $$;

-- Removes every demonstration record and re-seeds. Genuine interest registrations are untouched.
create or replace function app.reset_demo_data(p_actor uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  run_id uuid;
  removed integer;
  seeded integer;
begin
  if app.current_environment() <> 'demo' then
    raise exception 'Demonstration data can only be reset in the demo environment' using errcode = 'insufficient_privilege';
  end if;
  insert into migration_runs (kind, started_by) values ('demo_reset', p_actor) returning id into run_id;

  delete from reports where origin = 'demo';
  delete from moderation_queue where origin = 'demo';
  delete from organisations where origin = 'demo';
  -- Only seeded sample accounts are removed; staff accounts on the demo site are kept.
  delete from auth.users u
   where u.id::text in (select record_id from demo_data_registry where table_name = 'auth.users');
  get diagnostics removed = row_count;
  delete from demo_data_registry;

  seeded := app.seed_demo_data();
  update migration_runs set finished_at = now(), status = 'succeeded',
         summary = jsonb_build_object('accounts_removed', removed, 'records_seeded', seeded)
   where id = run_id;
  return run_id;
end $$;
revoke execute on function app.seed_demo_data(), app.reset_demo_data(uuid) from public, anon, authenticated;

create or replace function public.admin_reset_demo_data(p_confirm text, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  run_id uuid;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(p_confirm = 'reset demo', 'Type "reset demo" to confirm');
  perform app.require_reason(p_reason);
  run_id := app.reset_demo_data(auth.uid());
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'demo_reset', 'migration_runs', run_id::text, null, p_reason);
  return run_id;
end $$;
revoke execute on function public.admin_reset_demo_data(text, text) from public, anon;
grant execute on function public.admin_reset_demo_data(text, text) to authenticated;

-- Member search now says which accounts are demonstration accounts.
drop function public.admin_search_members(text, integer, integer);
create function public.admin_search_members(p_query text default '', p_limit integer default 25, p_offset integer default 0)
returns table (
  id uuid, display_name text, email text, locality text, roles text[], status public.member_status,
  status_reason text, status_expires_at timestamptz, created_at timestamptz, origin public.data_origin, total_count bigint
)
language plpgsql stable security definer set search_path = public as $$
declare
  admin boolean := app.is_admin();
  q text := lower(trim(coalesce(p_query, '')));
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  return query
  select p.id, p.display_name,
         case when admin then u.email::text end,
         l.name_en,
         array(select r.role::text from user_roles r where r.user_id = p.id order by r.role),
         app.member_status(p.id), s.reason, s.expires_at, p.created_at, p.origin,
         count(*) over ()
    from profiles p
    join auth.users u on u.id = p.id
    left join locations l on l.id = p.locality_id
    left join user_moderation_settings s on s.user_id = p.id
   where q = ''
      or lower(p.display_name) like '%' || q || '%'
      or (admin and lower(u.email::text) like '%' || q || '%')
   order by p.created_at desc
   limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
end $$;
revoke execute on function public.admin_search_members(text, integer, integer) from public, anon;
grant execute on function public.admin_search_members(text, integer, integer) to authenticated;

-- Nightly demo reset where pg_cron is available (Supabase: enable it under Database > Extensions).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('demo-nightly-reset', '0 3 * * *',
      $cron$ select app.reset_demo_data() where app.current_environment() = 'demo' $cron$);
  end if;
end $$;
