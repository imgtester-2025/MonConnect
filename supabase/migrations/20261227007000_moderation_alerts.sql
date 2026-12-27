-- Emails the administrator as soon as a post is reported or the automatic checks hold one.
--
-- * Saving a report or holding a post adds a row to moderation_alerts, and the database asks the
--   moderation-alerts Edge Function to send it straight away. pg_cron tries again every five
--   minutes for anything missed. A problem here never stops a report from being saved.
-- * Until email is set up, alerts wait. The first email then covers whatever is still open.
-- * The most serious ones are marked urgent. Emails an hour are limited, so that a flood of reports
--   can't use up the email allowance; what is over the limit is gathered into the next email.
-- * An email says what kind of post it is, why, and its title. Who reported it, what they wrote and
--   reported messages stay in Admin.

insert into public.site_settings (key, value, is_public, description) values
  ('alerts.urgent_report_reasons', '["safety", "scam", "prohibited_item"]', false, 'Report reasons that make an email alert urgent'),
  ('alerts.urgent_hold_categories', '["child_safety", "weapons", "drugs"]', false, 'Moderation bot rules that make an email alert urgent when a post is held'),
  ('alerts.max_emails_per_hour', '10', false, 'Most alert emails an hour; the rest are gathered into the next one'),
  ('alerts.max_urgent_emails_per_hour', '30', false, 'Most alert emails an hour while something urgent is waiting')
on conflict (key) do nothing;

create table public.moderation_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('report', 'held', 'test')),
  report_id uuid references public.reports (id) on delete cascade,
  queue_id uuid references public.moderation_queue (id) on delete set null,
  -- What it is about, so one post doesn't send an email each time it is reworded.
  target_key text not null,
  urgent boolean not null default false,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  attempts integer not null default 0,
  sent_at timestamptz,
  check ((kind = 'report') = (report_id is not null)),
  check (kind = 'held' or queue_id is null)
);
create unique index moderation_alerts_one_waiting on public.moderation_alerts (target_key) where sent_at is null;
create index moderation_alerts_sent_idx on public.moderation_alerts (sent_at);
create index moderation_alerts_report_idx on public.moderation_alerts (report_id);
create index moderation_alerts_queue_idx on public.moderation_alerts (queue_id);
alter table public.moderation_alerts enable row level security;
create policy moderation_alerts_read on public.moderation_alerts for select using (app.is_admin());
revoke all on public.moderation_alerts from anon, authenticated;
grant select on public.moderation_alerts to authenticated;

-- Private: where alerts go and how the last one went.
create table app.alert_state (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  -- Null: the main administrator's account email.
  email text check (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  function_url text,
  last_error text,
  last_error_at timestamptz
);
alter table app.alert_state enable row level security;
revoke all on app.alert_state from public;
insert into app.alert_state (id) values (true);

create or replace function app.alert_email() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select email from app.alert_state),
                  (select u.email::text from app.main_admin m join auth.users u on u.id = m.user_id))
$$;

create or replace function app.setting_has(p_key text, p_value text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app.setting(p_key) ? p_value, false)
$$;

-- ---------------------------------------------------------------------------
-- What sets one off
-- ---------------------------------------------------------------------------
create or replace function app.alert_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into moderation_alerts (kind, report_id, target_key, urgent)
  values ('report', new.id, 'report:' || new.id,
    -- The site doesn't ask why a private message is reported, so any of them could be serious.
    new.target_message_id is not null
    -- For a review, 'scam' means a paid review and 'prohibited_item' means not allowed here.
    or (app.setting_has('alerts.urgent_report_reasons', new.reason::text)
        and (new.target_review_id is null or new.reason = 'safety')));
  return null;
exception when others then
  raise warning 'Report alert not saved: %', sqlerrm;
  return null;
end $$;
create trigger reports_alert after insert on public.reports
  for each row execute function app.alert_report();

-- Only members' posts that the automatic checks held: not events found by the feeds, and not posts
-- that wait simply because their kind needs approval. A review's reasons arrive in a second step.
create or replace function app.alert_held() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  key text := new.content_kind || ':' || coalesce(new.listing_id, new.event_id, new.review_id, new.job_id, new.update_id, new.organisation_id);
  serious boolean;
begin
  if new.status <> 'pending' or new.submitted_by is null
     or not exists (select 1 from unnest(new.reasons) r where r ~ '^(bot|bot_suggests|flag):' or r in ('flagged_words', 'burst', 'duplicate_text')) then
    return null;
  end if;
  serious := exists (select 1 from unnest(new.reasons) r
                      where r ~ '^(bot|bot_suggests):' and app.setting_has('alerts.urgent_hold_categories', split_part(r, ':', 2)));
  if exists (select 1 from moderation_alerts where target_key = key and sent_at > now() - interval '1 hour' and urgent >= serious) then
    return null;
  end if;
  insert into moderation_alerts (kind, queue_id, target_key, urgent) values ('held', new.id, key, serious)
  on conflict (target_key) where sent_at is null
    do update set queue_id = excluded.queue_id, urgent = moderation_alerts.urgent or excluded.urgent;
  return null;
exception when others then
  raise warning 'Held post alert not saved: %', sqlerrm;
  return null;
end $$;
create trigger moderation_queue_alert after insert or update of reasons on public.moderation_queue
  for each row execute function app.alert_held();

-- ---------------------------------------------------------------------------
-- Sending
-- ---------------------------------------------------------------------------
create or replace function app.call_alerts() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  s app.alert_state;
begin
  select * into s from app.alert_state;
  if not s.enabled or s.function_url is null or not app.scheduling_available() then return; end if;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := ''{"Content-Type": "application/json"}''::jsonb, timeout_milliseconds := 30000)'
    using s.function_url;
exception when others then
  raise warning 'Alerts not started: %', sqlerrm;
end $$;

create or replace function app.alert_added() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform app.call_alerts();
  return null;
end $$;
create trigger moderation_alerts_start after insert on public.moderation_alerts
  for each row execute function app.alert_added();

-- pg_cron, every five minutes: anything missed, and clearing out old ones.
create or replace function app.run_alerts() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from moderation_alerts where sent_at < now() - interval '90 days';
  if exists (select 1 from moderation_alerts where sent_at is null) then perform app.call_alerts(); end if;
end $$;

-- What the Edge Function should send now, or null for nothing. Anyone may call that function, so
-- everything that matters is decided here.
create or replace function public.moderation_alerts_claim() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s app.alert_state;
  sent_lately integer;
  any_urgent boolean;
  ids uuid[];
  recipient text;
begin
  -- One at a time, so that two calls can't send the same alert.
  select * into s from app.alert_state for update;
  recipient := app.alert_email();
  if not s.enabled or recipient is null then return null; end if;

  -- Dealt with before an email went.
  delete from moderation_alerts a
   where a.sent_at is null and a.kind <> 'test'
     and not exists (select 1 from reports r where r.id = a.report_id and r.status in ('open', 'in_review'))
     and not exists (select 1 from moderation_queue q where q.id = a.queue_id and q.status = 'pending');

  -- After a failure the wait grows from five minutes to an hour.
  select array_agg(id order by urgent desc, created_at), bool_or(urgent) into ids, any_urgent
    from moderation_alerts
   where sent_at is null and (claimed_at is null or claimed_at < now() - least(attempts, 12) * interval '5 minutes');
  if ids is null then return null; end if;
  select count(distinct sent_at) into sent_lately from moderation_alerts where sent_at > now() - interval '1 hour';
  if sent_lately >= (case when any_urgent then app.setting_int('alerts.max_urgent_emails_per_hour', 30)
                         else app.setting_int('alerts.max_emails_per_hour', 10) end) then
    return null;
  end if;
  ids := ids[1:25];
  update moderation_alerts set claimed_at = now(), attempts = attempts + 1 where id = any (ids);

  return jsonb_build_object(
    'to', recipient,
    'locale', coalesce((select p.preferred_locale::text from auth.users u join profiles p on p.id = u.id where lower(u.email::text) = lower(recipient)), 'en'),
    'alerts', (
      select jsonb_agg(jsonb_build_object(
          'id', a.id, 'kind', a.kind, 'urgent', a.urgent, 'at', coalesce(r.created_at, q.created_at, a.created_at),
          'about', case when r.id is null then q.content_kind
                        when r.target_listing_id is not null then 'listing' when r.target_message_id is not null then 'message'
                        when r.target_review_id is not null then 'review' when r.target_job_id is not null then 'job'
                        when r.target_organisation_id is not null then 'business' else 'member' end,
          'reasons', case when r.id is null then to_jsonb(q.reasons) else jsonb_build_array(r.reason) end,
          -- Left out where the words themselves may be harmful or private.
          'title', case when 'bot:child_safety' = any (q.reasons) then null else left(coalesce(l.title, j.title, e.title_en, e.title_cy, o.name), 120) end
        ) order by a.urgent desc, a.created_at)
        from moderation_alerts a
        left join reports r on r.id = a.report_id
        left join moderation_queue q on q.id = a.queue_id
        left join marketplace_listings l on l.id = coalesce(r.target_listing_id, q.listing_id)
        left join jobs j on j.id = coalesce(r.target_job_id, q.job_id)
        left join events e on e.id = q.event_id
        left join organisations o on o.id = coalesce(r.target_organisation_id, q.organisation_id)
       where a.id = any (ids)));
end $$;

create or replace function public.moderation_alerts_result(p_ids uuid[], p_error text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_error is null then
    update moderation_alerts set sent_at = now() where id = any (p_ids) and sent_at is null;
    update app.alert_state set last_error = null, last_error_at = null where id;
  else
    update app.alert_state set last_error = left(p_error, 300), last_error_at = now() where id;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Admin → Settings → Email alerts
-- ---------------------------------------------------------------------------
create or replace function public.admin_alerts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return (select jsonb_build_object(
    'enabled', s.enabled, 'email', app.alert_email(), 'scheduling_available', app.scheduling_available(),
    'waiting', (select count(*) from moderation_alerts where sent_at is null),
    'last_sent_at', (select max(sent_at) from moderation_alerts),
    'last_error', s.last_error, 'last_error_at', s.last_error_at) from app.alert_state s);
end $$;

create or replace function public.admin_set_alerts(p_enabled boolean, p_email text, p_function_url text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  address text := lower(trim(p_email));
  before app.alert_state;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  if coalesce(address, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(address) > 254 then
    raise exception 'Enter a full email address' using errcode = 'check_violation';
  end if;
  perform app.require(not p_enabled or app.scheduling_available(), 'Email alerts need the pg_cron and pg_net extensions on this database');
  perform app.require(not p_enabled or coalesce(p_function_url, '') ~ '^https://[a-z0-9.-]+/functions/v1/moderation-alerts$', 'That is not the moderation-alerts function address');
  select * into before from app.alert_state for update;
  update app.alert_state set enabled = p_enabled, email = address, function_url = case when p_enabled then p_function_url else function_url end where id;
  if app.scheduling_available() then
    if p_enabled then
      execute $cron$select cron.schedule('hello-anglesey-alerts', '*/5 * * * *', 'select app.run_alerts()')$cron$;
    else
      execute $cron$select cron.unschedule(jobid) from cron.job where jobname = 'hello-anglesey-alerts'$cron$;
    end if;
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'moderation_alerts', 'moderation_alerts', 'email',
          jsonb_build_object('enabled', p_enabled, 'address_changed', before.email is distinct from address), 'Email alerts for reports and held posts');
  return public.admin_alerts();
end $$;

-- A test goes the same way as a real alert, so one that arrives proves the whole path.
create or replace function public.admin_test_alert() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require((select enabled from app.alert_state), 'Turn on email alerts first');
  delete from moderation_alerts where kind = 'test' and sent_at is null;
  insert into moderation_alerts (kind, target_key) values ('test', 'test');
end $$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'app.alert_email()', 'app.setting_has(text, text)', 'app.alert_report()', 'app.alert_held()', 'app.call_alerts()', 'app.alert_added()', 'app.run_alerts()',
    'public.moderation_alerts_claim()', 'public.moderation_alerts_result(uuid[], text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
  end loop;
  foreach fn in array array['public.admin_alerts()', 'public.admin_set_alerts(boolean, text, text)', 'public.admin_test_alert()'] loop
    execute format('revoke execute on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;
grant execute on function public.moderation_alerts_claim(), public.moderation_alerts_result(uuid[], text) to service_role;

-- Where the news bots already run on a schedule, this starts by itself. Alerts wait until the email
-- secrets are added.
do $$
declare
  feed app.feed_schedule;
begin
  if not app.scheduling_available() then return; end if;
  select * into feed from app.feed_schedule;
  if feed.enabled and feed.function_url like '%/fetch-feeds' then
    update app.alert_state set enabled = true, function_url = replace(feed.function_url, '/fetch-feeds', '/moderation-alerts') where id;
    perform cron.schedule('hello-anglesey-alerts', '*/5 * * * *', 'select app.run_alerts()');
  end if;
end $$;
