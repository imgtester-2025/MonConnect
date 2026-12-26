-- The jobs board: jobs people post here, and jobs brought in from Adzuna.
--
--   * jobs holds both. A member's job is approved by a person before it shows and comes down by
--     itself on its closing date. An Adzuna job is a title, a short extract and a link; Adzuna's
--     terms want closed jobs taken down, so each complete read removes whatever it no longer
--     lists, and nothing shows once it is older than jobs.adzuna_stale_hours.
--   * Everyone reads through jobs_list and job_page. The table itself is open only to the member
--     who posted a job and to staff.
--   * Scheduling works like the news bots: pg_cron calls the fetch-jobs Edge Function through
--     pg_net with a secret made in the database. The Adzuna key stays in the function's secrets.

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'member' check (source in ('member', 'adzuna')),
  source_ref text check (char_length(source_ref) between 1 and 200),
  title text not null check (char_length(trim(title)) between 3 and 160),
  employer text check (char_length(trim(employer)) between 2 and 160),
  description text check (char_length(description) <= 5000),
  category text not null default 'other' check (category in (
    'care', 'hospitality', 'retail', 'education', 'trades', 'driving', 'office', 'engineering', 'cleaning', 'land_sea', 'creative', 'other')),
  hours text check (hours in ('full_time', 'part_time', 'flexible')),
  contract text check (contract in ('permanent', 'temporary', 'seasonal', 'apprenticeship')),
  pay_min numeric(10, 2) check (pay_min > 0),
  pay_max numeric(10, 2) check (pay_max > 0),
  pay_period text check (pay_period in ('hour', 'day', 'week', 'month', 'year')),
  pay_note text check (char_length(pay_note) <= 120),
  -- How much Welsh the job needs. Null when the advert doesn't say.
  welsh text check (welsh in ('essential', 'desirable', 'not_needed')),
  location_text text check (char_length(location_text) <= 160),
  community_id uuid references public.communities (id) on delete set null,
  apply_url text check (apply_url ~* '^https://[^\s<>"]+$' and char_length(apply_url) <= 1000),
  apply_email text check (apply_email ~* '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$' and char_length(apply_email) <= 200),
  apply_phone text check (apply_phone ~ '^[0-9+() ]{6,25}$'),
  closes_on date,
  moderation public.event_moderation not null default 'awaiting_approval',
  moderation_note text check (char_length(moderation_note) <= 500),
  submitted_by uuid references public.profiles (id) on delete cascade,
  posted_at timestamptz not null default now(),
  -- When the feed last listed it.
  last_seen_at timestamptz,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint job_pay_order check (pay_max is null or (pay_min is not null and pay_max >= pay_min)),
  constraint job_pay_period check ((pay_min is null) = (pay_period is null)),
  constraint job_member_complete check (source <> 'member' or (
    employer is not null and description is not null and closes_on is not null and source_ref is null and last_seen_at is null
    and num_nonnulls(apply_url, apply_email, apply_phone) > 0)),
  constraint job_feed_complete check (source = 'member' or (
    source_ref is not null and apply_url is not null and last_seen_at is not null and submitted_by is null
    and num_nonnulls(apply_email, apply_phone) = 0)),
  constraint job_source_ref unique (source, source_ref)
);
create index jobs_public_idx on public.jobs (moderation, posted_at desc);
create index jobs_member_idx on public.jobs (submitted_by, created_at desc) where submitted_by is not null;
create index jobs_community_idx on public.jobs (community_id);
create trigger jobs_touch before update on public.jobs for each row execute function app.touch_updated_at();
create trigger jobs_origin_guard before insert or update of origin on public.jobs
  for each row execute function app.guard_record_origin();
create trigger jobs_audit after update of moderation on public.jobs
  for each row when (old.moderation is distinct from new.moderation) execute function app.write_audit();

alter table public.jobs enable row level security;
create policy jobs_read on public.jobs for select to authenticated using (submitted_by = auth.uid() or app.is_staff());
revoke all on public.jobs from anon, authenticated;
grant select on public.jobs to authenticated;

insert into public.feature_flags (key, enabled, description) values
  ('module.jobs', true, 'Jobs board'),
  ('module.jobs_posting', true, 'Members can post jobs on the jobs board')
on conflict (key) do nothing;
insert into public.site_settings (key, value, is_public, description) values
  ('jobs.approve_all', 'true', false, 'Every job a member posts or changes waits for a person to approve it'),
  ('jobs.max_open_per_member', '10', false, 'Jobs one member can have open or waiting at once'),
  ('jobs.max_days', '60', true, 'Furthest ahead a job''s closing date can be, in days'),
  ('jobs.keep_closed_days', '90', false, 'Days a closed job is kept, for the member who posted it, before it is deleted'),
  ('jobs.flagged_terms', '["registration fee", "admin fee", "joining fee", "starter pack", "pay for your training", "upfront", "up front", "crypto", "bitcoin", "whatsapp", "telegram", "no experience necessary earn", "bank details", "passport number", "ffi gofrestru"]', false,
   'Wording often seen in job scams, pointed out to whoever approves the job'),
  ('jobs.adzuna_where', '"Anglesey"', false, 'Place name sent to Adzuna'),
  ('jobs.adzuna_distance_km', '30', false, 'How far around that place Adzuna looks, in kilometres. Jobs off the island are then left out'),
  ('jobs.adzuna_mainland_km', '0', false, 'Also keep Adzuna jobs up to this many kilometres off the island (0 keeps to Anglesey; about 5 takes in Bangor)'),
  ('jobs.adzuna_max_days', '45', false, 'Oldest Adzuna advert to show, in days'),
  ('jobs.adzuna_max_pages', '5', false, 'Most pages of 50 adverts read from Adzuna each time'),
  ('jobs.adzuna_every_hours', '6', false, 'Hours between automatic reads of Adzuna'),
  ('jobs.adzuna_stale_hours', '48', false, 'Hours after which Adzuna jobs are hidden if they can''t be checked again')
on conflict (key) do nothing;

update public.site_settings set value = '"2026-12-26"' where key = 'legal.terms_version';

-- ---------------------------------------------------------------------------
-- Moderation: jobs join the approval queue and can be reported
-- ---------------------------------------------------------------------------
alter table public.moderation_queue drop constraint moderation_queue_content_kind_check;
alter table public.moderation_queue add constraint moderation_queue_content_kind_check
  check (content_kind in ('listing', 'event', 'business', 'advertisement', 'review', 'update', 'job'));
alter table public.moderation_queue add column job_id uuid references public.jobs (id) on delete cascade;
alter table public.moderation_queue drop constraint queue_has_one_target;
alter table public.moderation_queue add constraint queue_has_one_target
  check (num_nonnulls(organisation_id, listing_id, event_id, update_id, review_id, job_id) = 1);
create unique index moderation_queue_one_pending_job on public.moderation_queue (job_id)
  where status = 'pending' and job_id is not null;

alter table public.reports add column target_job_id uuid references public.jobs (id) on delete cascade;
alter table public.reports drop constraint report_has_one_target;
alter table public.reports add constraint report_has_one_target
  check (num_nonnulls(target_profile_id, target_organisation_id, target_listing_id, target_message_id, target_review_id, target_job_id) = 1);
create unique index reports_one_open_per_job on public.reports (reporter_id, target_job_id)
  where status in ('open', 'in_review') and target_job_id is not null;

alter table public.moderation_actions drop constraint moderation_actions_action_check;
alter table public.moderation_actions add constraint moderation_actions_action_check check (action in (
  'set_member_status', 'resolve_report', 'claim_report', 'decide_queue_item', 'grant_role', 'revoke_role',
  'remove_listing', 'remove_event', 'hide_update', 'remove_review', 'restore_review', 'hide_review_response', 'remove_job', 'restore_job'
));
-- No link to the job: the record outlives it.

-- ---------------------------------------------------------------------------
-- What the public sees
-- ---------------------------------------------------------------------------
create or replace function app.jobs_open() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from feature_flags where key = 'module.jobs'), false)
$$;
create or replace function app.uk_today() returns date
language sql stable as $$ select (now() at time zone 'Europe/London')::date $$;

create or replace function app.job_public(j public.jobs) returns boolean
language sql stable security definer set search_path = public as $$
  select app.jobs_open() and j.moderation = 'published' and (j.closes_on is null or j.closes_on >= app.uk_today())
     and case when j.source = 'member' then app.member_status(j.submitted_by) <> 'banned'
              else j.last_seen_at > now() - make_interval(hours => app.setting_int('jobs.adzuna_stale_hours', 48)) end
$$;

create or replace function app.job_card(j public.jobs) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', j.id, 'source', j.source, 'title', j.title, 'employer', j.employer, 'category', j.category, 'hours', j.hours, 'contract', j.contract,
    'pay_min', j.pay_min, 'pay_max', j.pay_max, 'pay_period', j.pay_period, 'pay_note', j.pay_note, 'welsh', j.welsh,
    'location_text', j.location_text, 'community', app.community_brief(j.community_id), 'posted_at', j.posted_at, 'closes_on', j.closes_on,
    'summary', left(j.description, 300), 'url', case when j.source <> 'member' then j.apply_url end, 'origin', j.origin)
$$;

-- Jobs posted here come first, then the newest. "more" says whether there is another page: Adzuna's
-- terms don't allow vacancy counts made from its adverts, so no total is given.
create or replace function public.jobs_list(
  p_q text default null, p_category text default null, p_hours text default null, p_community text default null,
  p_limit integer default 30, p_offset integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  n integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  term text := nullif(lower(trim(left(coalesce(p_q, ''), 100))), '');
  rows jsonb;
begin
  select coalesce(jsonb_agg(x.card order by x.rn), '[]') into rows
    from (select app.job_card(j) as card, row_number() over (order by (j.source = 'member') desc, j.posted_at desc, j.id) as rn
            from jobs j
           where app.job_public(j)
             and (p_category is null or j.category = p_category)
             and (p_hours is null or j.hours = p_hours)
             and (p_community is null or j.community_id = (select id from communities where slug = p_community))
             and (term is null or position(term in lower(concat_ws(' ', j.title, j.employer, j.location_text, j.description))) > 0)
           order by rn limit n + 1 offset greatest(coalesce(p_offset, 0), 0)) x;
  return jsonb_build_object(
    'open', app.jobs_open(), 'more', jsonb_array_length(rows) > n,
    'posting', coalesce((select enabled from feature_flags where key = 'module.jobs_posting'), false),
    'jobs', case when jsonb_array_length(rows) > n then rows - n else rows end);
end $$;

-- A job posted here, in full. Members see their own whatever its state, and staff see all.
create or replace function public.job_page(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  j jobs;
  mine boolean;
begin
  select * into j from jobs where id = p_id and source = 'member';
  if not found then return null; end if;
  mine := auth.uid() is not null and j.submitted_by = auth.uid();
  if not (app.job_public(j) or mine or app.is_staff()) then return null; end if;
  return app.job_card(j) - 'summary' - 'url' || jsonb_build_object(
    'description', j.description, 'apply_url', j.apply_url, 'apply_email', j.apply_email, 'apply_phone', j.apply_phone,
    'moderation', j.moderation, 'live', app.job_public(j), 'mine', mine,
    'moderation_note', case when mine or app.is_staff() then j.moderation_note end);
end $$;

-- ---------------------------------------------------------------------------
-- Posting a job
-- ---------------------------------------------------------------------------
-- Why a job should wait for a person. The bot's word rules only point things out here: job adverts
-- innocently mention adult services, medication, firearms and livestock, so nothing earns a strike.
create or replace function app.job_review_reasons(j public.jobs, out reasons text[], out note text)
language plpgsql stable security definer set search_path = public as $$
declare
  body text := concat_ws(E'\n', j.title, j.employer, j.description, j.pay_note, j.location_text);
  scan record;
  term text;
begin
  reasons := '{}';
  if coalesce((app.setting('jobs.approve_all'))::text, 'true') = 'true' then reasons := array_append(reasons, 'module_approval:job'); end if;
  if app.member_status(j.submitted_by) = 'approval_required' then reasons := array_append(reasons, 'member_approval_required'); end if;
  if coalesce((app.setting('moderation.policy') ->> 'global_approval')::boolean, false) then reasons := array_append(reasons, 'global_approval'); end if;
  if app.bot_mode() <> 'off' then
    for scan in select distinct s.category, s.matched from app.bot_scan(body, 'job') s where s.category <> 'swearing' or s.action = 'hold' loop
      reasons := array_append(reasons, 'bot:' || scan.category);
      note := concat_ws(', ', note, scan.matched);
    end loop;
  end if;
  for term in select jsonb_array_elements_text(coalesce(app.setting('jobs.flagged_terms'), '[]')) loop
    if char_length(term) > 0 and position(lower(term) in lower(body)) > 0 then
      reasons := array_append(reasons, 'flag:job_scam');
      note := concat_ws(', ', note, term);
    end if;
  end loop;
  reasons := array(select distinct r from unnest(reasons) r order by r);
end $$;

create or replace function public.job_save(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  j jobs;
  comm uuid;
  bad text;
  why record;
  closes date := nullif(p ->> 'closes_on', '')::date;
begin
  perform app.require_member();
  perform app.require(app.jobs_open() and coalesce((select enabled from feature_flags where key = 'module.jobs_posting'), false),
                      'Posting jobs isn''t open at the moment');
  if p_id is not null then
    select * into j from jobs where id = p_id for update;
    perform app.require(found and j.submitted_by = auth.uid(), 'Job not found');
    perform app.require(j.moderation <> 'removed', 'This job can no longer be changed');
  end if;
  perform app.require(closes is not null and closes >= app.uk_today(), 'The closing date must be today or later');
  perform app.require(closes <= app.uk_today() + app.setting_int('jobs.max_days', 60),
                      format('The closing date can be up to %s days ahead', app.setting_int('jobs.max_days', 60)));
  if nullif(p ->> 'community', '') is not null then
    select id into comm from communities where slug = p ->> 'community' and active;
    perform app.require(comm is not null, 'Choose a community from the list');
  end if;
  -- One at a time for each member, so the limit can't be passed by sending several at once.
  perform pg_advisory_xact_lock(hashtext('job_save:' || auth.uid()));
  perform app.require((select count(*) from jobs where submitted_by = auth.uid() and id is distinct from p_id
                          and moderation in ('awaiting_approval', 'published') and closes_on >= app.uk_today())
                      < app.setting_int('jobs.max_open_per_member', 10), 'You have reached the limit of open jobs');
  if app.bot_mode() = 'on' then
    select matched into bad from app.bot_scan(concat_ws(E'\n', p ->> 'title', p ->> 'employer', p ->> 'description', p ->> 'pay_note', p ->> 'location_text'), 'job')
     where category = 'swearing' and action = 'block' limit 1;
    if bad is not null then
      raise exception 'Please take out the wording we don''t allow: %', bad using errcode = 'check_violation';
    end if;
  end if;

  j.id := coalesce(p_id, gen_random_uuid());
  j.title := trim(p ->> 'title');
  j.employer := trim(p ->> 'employer');
  j.description := trim(p ->> 'description');
  perform app.require(char_length(coalesce(j.title, '')) >= 3 and char_length(coalesce(j.employer, '')) >= 2
                      and char_length(coalesce(j.description, '')) >= 20, 'Add a job title, the employer and a description');
  j.apply_url := nullif(trim(p ->> 'apply_url'), '');
  j.apply_email := nullif(trim(p ->> 'apply_email'), '');
  j.apply_phone := nullif(trim(p ->> 'apply_phone'), '');
  perform app.require(num_nonnulls(j.apply_url, j.apply_email, j.apply_phone) > 0, 'Add at least one way to apply');
  j.pay_min := nullif(p ->> 'pay_min', '')::numeric;
  j.pay_max := nullif(p ->> 'pay_max', '')::numeric;

  insert into jobs as t (id, source, title, employer, description, category, hours, contract, pay_min, pay_max, pay_period, pay_note, welsh,
                         location_text, community_id, apply_url, apply_email, apply_phone, closes_on, moderation, submitted_by)
  values (j.id, 'member', j.title, j.employer, j.description, coalesce(nullif(p ->> 'category', ''), 'other'), nullif(p ->> 'hours', ''),
          nullif(p ->> 'contract', ''), j.pay_min, j.pay_max, case when j.pay_min is not null then nullif(p ->> 'pay_period', '') end,
          nullif(trim(p ->> 'pay_note'), ''), nullif(p ->> 'welsh', ''), nullif(trim(p ->> 'location_text'), ''), comm,
          j.apply_url, j.apply_email, j.apply_phone, closes, 'awaiting_approval', auth.uid())
  on conflict (id) do update set
    title = excluded.title, employer = excluded.employer, description = excluded.description, category = excluded.category, hours = excluded.hours,
    contract = excluded.contract, pay_min = excluded.pay_min, pay_max = excluded.pay_max, pay_period = excluded.pay_period, pay_note = excluded.pay_note,
    welsh = excluded.welsh, location_text = excluded.location_text, community_id = excluded.community_id, apply_url = excluded.apply_url,
    apply_email = excluded.apply_email, apply_phone = excluded.apply_phone, closes_on = excluded.closes_on, moderation = 'awaiting_approval'
  returning * into j;

  delete from moderation_queue where job_id = j.id and status = 'pending';
  select * into why from app.job_review_reasons(j);
  if cardinality(why.reasons) = 0 then
    update jobs set moderation = 'published', moderation_note = null, posted_at = case when p_id is null then now() else posted_at end where id = j.id;
    return jsonb_build_object('id', j.id, 'moderation', 'published');
  end if;
  insert into moderation_queue (content_kind, job_id, submitted_by, reasons, bot_note, origin)
  values ('job', j.id, auth.uid(), why.reasons, why.note, j.origin);
  return jsonb_build_object('id', j.id, 'moderation', 'awaiting_approval');
end $$;

-- Filled, or posted by mistake: the member takes it down for good.
create or replace function public.job_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(auth.uid() is not null, 'Sign in to continue');
  -- One that staff removed is kept, with its history, until it is cleared out.
  delete from jobs where id = p_id and submitted_by = auth.uid() and moderation <> 'removed';
  perform app.require(found, 'Job not found');
end $$;

create or replace function public.job_report(p_job uuid, p_reason public.report_reason, p_details text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  j jobs;
begin
  perform app.require(auth.uid() is not null and app.member_status(auth.uid()) <> 'banned', 'Please sign in to report a job');
  select * into j from jobs where id = p_job and source = 'member';
  perform app.require(found and app.job_public(j) and j.submitted_by <> auth.uid(), 'Job not found');
  insert into reports (reporter_id, target_job_id, reason, details) values (auth.uid(), p_job, p_reason, left(p_details, 2000))
  on conflict do nothing;
end $$;

-- ---------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------
create or replace function public.moderation_set_job(p_id uuid, p_remove boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  j jobs;
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  select * into j from jobs where id = p_id for update;
  perform app.require(found and (j.moderation = 'removed') <> p_remove, 'Job not found');
  update jobs set moderation = case when p_remove then 'removed'::event_moderation else 'published'::event_moderation end,
                  moderation_note = case when p_remove then left(p_reason, 500) end where id = p_id;
  if p_remove then
    update moderation_queue set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = p_reason
     where job_id = p_id and status = 'pending';
    perform app.notify(j.submitted_by, 'job_removed', jsonb_build_object('job_id', p_id, 'note', p_reason), 'job_decision:' || p_id);
  end if;
  insert into moderation_actions (actor_id, action, target_user_id, detail, reason)
  values (auth.uid(), case when p_remove then 'remove_job' else 'restore_job' end, j.submitted_by,
          jsonb_build_object('job_id', p_id, 'title', j.title, 'source', j.source), p_reason);
end $$;

create or replace function public.admin_jobs(p_source text default null, p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return coalesce((select jsonb_agg(row) from (
    select jsonb_build_object('id', j.id, 'source', j.source, 'title', j.title, 'employer', j.employer, 'location_text', j.location_text,
             'closes_on', j.closes_on, 'posted_at', j.posted_at, 'moderation', j.moderation, 'live', app.job_public(j),
             'url', case when j.source <> 'member' then j.apply_url end) as row
      from jobs j where p_source is null or j.source = p_source
     order by j.posted_at desc limit least(greatest(p_limit, 1), 300)) x), '[]');
end $$;

-- Queue decisions now cover jobs.
create or replace function public.moderation_decide(
  p_item uuid, p_decision public.queue_status, p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  item moderation_queue;
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require(p_decision <> 'pending', 'Choose approve, reject or request changes');
  if p_decision in ('rejected', 'changes_requested') then
    perform app.require_reason(p_note);
  end if;
  update moderation_queue
     set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = p_note
   where id = p_item and status = 'pending'
  returning * into item;
  if not found then
    raise exception 'Item has already been decided' using errcode = 'check_violation';
  end if;

  if item.listing_id is not null then
    if p_decision = 'approved' then
      update marketplace_listings
         set status = 'published', published_at = coalesce(published_at, now()), moderation_note = null,
             moderation_reasons = '{}',
             expires_at = now() + make_interval(days => app.setting_int('marketplace.default_expiry_days', 30))
       where id = item.listing_id and status = 'awaiting_approval';
    else
      update marketplace_listings
         set status = case when p_decision = 'rejected' then 'rejected'::listing_status else 'draft'::listing_status end,
             moderation_note = p_note
       where id = item.listing_id and status = 'awaiting_approval';
    end if;
    perform app.notify(item.submitted_by, 'listing_decision',
                       jsonb_build_object('listing_id', item.listing_id, 'decision', p_decision, 'note', p_note),
                       'listing_decision:' || item.listing_id);
  elsif item.organisation_id is not null and item.content_kind = 'business' then
    update organisations
       set directory_status = case when p_decision = 'approved' then 'published'::directory_status else 'draft'::directory_status end,
           published_at = case when p_decision = 'approved' then coalesce(published_at, now()) else published_at end,
           moderation_note = p_note
     where id = item.organisation_id and directory_status = 'pending';
    perform app.notify(item.submitted_by, 'business_decision',
                       jsonb_build_object('organisation_id', item.organisation_id, 'decision', p_decision, 'note', p_note),
                       'business_decision:' || item.organisation_id);
  elsif item.event_id is not null then
    update events
       set moderation = case p_decision when 'approved' then 'published'::event_moderation
                                        when 'rejected' then 'rejected'::event_moderation
                                        else 'draft'::event_moderation end,
           published_at = case when p_decision = 'approved' then coalesce(published_at, now()) else published_at end,
           moderation_reasons = case when p_decision = 'approved' then '{}' else moderation_reasons end,
           moderation_note = p_note
     where id = item.event_id and moderation = 'awaiting_approval';
    perform app.notify(item.submitted_by, 'event_decision',
                       jsonb_build_object('event_id', item.event_id, 'decision', p_decision, 'note', p_note),
                       'event_decision:' || item.event_id);
  elsif item.update_id is not null then
    update community_updates
       set status = case when p_decision = 'approved' then 'published'::update_status else 'rejected'::update_status end,
           published_at = case when p_decision = 'approved' then greatest(published_at, now() - interval '30 days') else published_at end,
           review_note = p_note
     where id = item.update_id and status = 'pending_review';
  elsif item.review_id is not null then
    update reviews r
       set status = case when p_decision <> 'approved' then 'removed'::review_status
                         when r.exchange_id is not null and r.visible_at > now()
                              and not exists (select 1 from reviews o where o.exchange_id = r.exchange_id and o.id <> r.id
                                              and o.status in ('awaiting_other', 'published')) then 'awaiting_other'::review_status
                         else 'published'::review_status end,
           moderation_note = p_note
     where r.id = item.review_id and r.status = 'held';
    perform app.review_release(item.review_id);
    perform app.notify(item.submitted_by, 'review_decision',
                       jsonb_build_object('review_id', item.review_id, 'decision', p_decision, 'note', p_note),
                       'review_decision:' || item.review_id);
  elsif item.job_id is not null then
    update jobs
       set moderation = case p_decision when 'approved' then 'published'::event_moderation
                                        when 'rejected' then 'rejected'::event_moderation
                                        else 'draft'::event_moderation end,
           moderation_note = left(p_note, 500),
           -- A later change doesn't move it back to the top of the list.
           posted_at = case when p_decision = 'approved' and not exists (
                              select 1 from moderation_queue q where q.job_id = item.job_id and q.status = 'approved' and q.id <> item.id)
                            then now() else posted_at end
     where id = item.job_id and moderation = 'awaiting_approval';
    perform app.notify(item.submitted_by, 'job_decision',
                       jsonb_build_object('job_id', item.job_id, 'decision', p_decision, 'note', p_note),
                       'job_decision:' || item.job_id);
  end if;

  insert into moderation_actions (actor_id, action, queue_item_id, listing_id, event_id, update_id, review_id, detail, reason)
  values (auth.uid(), 'decide_queue_item', p_item, item.listing_id, item.event_id, item.update_id, item.review_id,
          jsonb_strip_nulls(jsonb_build_object('decision', p_decision, 'job_id', item.job_id)), coalesce(nullif(trim(p_note), ''), 'Approved'));
end $$;

-- ---------------------------------------------------------------------------
-- Adzuna
-- ---------------------------------------------------------------------------
-- Private: the schedule, its secret and how the last read went.
create table app.job_feed (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  function_url text,
  secret text,
  changed_by uuid,
  changed_at timestamptz,
  asked_at timestamptz,
  tried_at timestamptz,
  read_at timestamptz,
  last_status text check (last_status in ('ok', 'partial', 'no_key', 'error')),
  last_error text,
  last_result jsonb
);
alter table app.job_feed enable row level security;
revoke all on app.job_feed from public;
insert into app.job_feed (id) values (true);

create or replace function app.job_feed_allowed(p_secret text) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_admin() or coalesce((select enabled and secret is not null and secret = p_secret from app.job_feed), false)
$$;

-- pg_cron, hourly: clears out what is finished with, and asks for a read when one is due.
create or replace function app.run_jobs() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  s app.job_feed;
begin
  delete from jobs where source = 'member' and closes_on < app.uk_today() - app.setting_int('jobs.keep_closed_days', 90);
  delete from jobs where source <> 'member' and last_seen_at < now() - make_interval(hours => app.setting_int('jobs.adzuna_stale_hours', 48));
  select * into s from app.job_feed;
  if not s.enabled or s.function_url is null or not app.jobs_open()
     or s.asked_at > now() - make_interval(hours => app.setting_int('jobs.adzuna_every_hours', 6)) + interval '10 minutes' then
    return;
  end if;
  update app.job_feed set asked_at = now() where id;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 120000)'
    using s.function_url, jsonb_build_object('Content-Type', 'application/json', 'x-jobs-secret', s.secret);
end $$;

create or replace function public.admin_jobs_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return (select jsonb_build_object(
    'scheduling_available', app.scheduling_available(), 'enabled', s.enabled, 'open', app.jobs_open(),
    'every_hours', app.setting_int('jobs.adzuna_every_hours', 6),
    'tried_at', s.tried_at, 'read_at', s.read_at, 'last_status', s.last_status, 'last_error', s.last_error, 'last_result', s.last_result,
    'live_member', (select count(*) from jobs j where j.source = 'member' and app.job_public(j)),
    'live_adzuna', (select count(*) from jobs j where j.source = 'adzuna' and app.job_public(j)),
    'waiting', (select count(*) from moderation_queue where status = 'pending' and job_id is not null)) from app.job_feed s);
end $$;

-- Switching off also removes Adzuna's jobs: its terms ask for that once a site stops using it.
create or replace function public.admin_set_job_feed(p_enabled boolean, p_function_url text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  if p_enabled then
    perform app.require(app.scheduling_available(), 'Automatic updates need the pg_cron and pg_net extensions on this database');
    perform app.require(p_function_url ~ '^https://[a-z0-9.-]+/functions/v1/fetch-jobs$', 'That is not the fetch-jobs function address');
    update app.job_feed set enabled = true, function_url = p_function_url, secret = encode(extensions.gen_random_bytes(32), 'hex'),
           asked_at = null, changed_by = auth.uid(), changed_at = now() where id;
  else
    update app.job_feed set enabled = false, secret = null, changed_by = auth.uid(), changed_at = now() where id;
    delete from jobs where source = 'adzuna';
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'job_feed', 'job_feed', 'jobs', jsonb_build_object('enabled', p_enabled), 'Automatic jobs from Adzuna');
  return public.admin_jobs_status();
end $$;

-- What the Edge Function should ask Adzuna for.
create or replace function public.jobs_feed_plan(p_secret text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.job_feed_allowed(p_secret), 'Not allowed');
  return jsonb_build_object(
    'started_at', clock_timestamp(),
    'where', coalesce(app.setting('jobs.adzuna_where') #>> '{}', 'Anglesey'),
    'distance_km', app.setting_int('jobs.adzuna_distance_km', 30),
    'max_days', app.setting_int('jobs.adzuna_max_days', 45),
    'max_pages', app.setting_int('jobs.adzuna_max_pages', 5));
end $$;

-- Stores one read. 'ok' means every page was read, so anything not listed has closed and goes.
create or replace function public.jobs_feed_save(p_result jsonb, p_secret text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  st text := p_result ->> 'status';
  started timestamptz := least(coalesce((p_result ->> 'started_at')::timestamptz, now()), clock_timestamp());
  reach integer := app.setting_int('jobs.adzuna_mainland_km', 0) * 1000;
  r jsonb;
  spot geography;
  on_island boolean;
  comm uuid;
  is_new boolean;
  added integer := 0;
  kept integer := 0;
  elsewhere integer := 0;
  closed integer := 0;
  result jsonb;
begin
  perform app.require(app.job_feed_allowed(p_secret), 'Not allowed');
  perform app.require(coalesce(st in ('ok', 'partial', 'no_key', 'error'), false), 'Unknown result');
  -- Two reads at once would each take the other's jobs for closed ones.
  perform 1 from app.job_feed for update;
  if st in ('ok', 'partial') then
    for r in select value from jsonb_array_elements(coalesce(p_result -> 'jobs', '[]')) limit 1000 loop
      if coalesce(char_length(trim(r ->> 'title')), 0) < 3 or coalesce(r ->> 'ref', '') = ''
         or coalesce(r ->> 'url', '') !~ '^https://([a-z0-9-]+\.)?adzuna\.co\.uk/[^\s<>"]+$' or char_length(r ->> 'url') > 1000 then
        continue;
      end if;
      spot := null; comm := null;
      if (r ->> 'lat') is not null and (r ->> 'lon') is not null then
        spot := st_setsrid(st_makepoint((r ->> 'lon')::float8, (r ->> 'lat')::float8), 4326)::geography;
        select id into comm from communities where st_covers(boundary, spot) limit 1;
      end if;
      on_island := comm is not null or coalesce((r ->> 'on_island')::boolean, false);
      if not on_island and not (reach > 0 and spot is not null and exists (select 1 from communities where st_dwithin(boundary, spot, reach))) then
        elsewhere := elsewhere + 1;
        continue;
      end if;
      -- "Anglesey" on its own is pinned to the middle of the island, which says nothing about where the job is.
      if not coalesce((r ->> 'has_town')::boolean, false) then comm := null; end if;
      insert into jobs as j (source, source_ref, title, employer, description, category, hours, contract, pay_min, pay_max, pay_period, location_text,
                             community_id, apply_url, posted_at, last_seen_at, moderation, origin)
      values ('adzuna', left(r ->> 'ref', 200), left(trim(r ->> 'title'), 160),
              case when char_length(trim(coalesce(r ->> 'employer', ''))) >= 2 then left(trim(r ->> 'employer'), 160) end,
              left(r ->> 'summary', 500), r ->> 'category', r ->> 'hours', r ->> 'contract', (r ->> 'pay_min')::numeric, (r ->> 'pay_max')::numeric,
              case when (r ->> 'pay_min') is not null then 'year' end, left(r ->> 'location', 160), comm, r ->> 'url',
              least(coalesce((r ->> 'posted_at')::timestamptz, now()), now()), clock_timestamp(), 'published', 'genuine')
      on conflict (source, source_ref) do update set
        title = excluded.title, employer = excluded.employer, description = excluded.description, category = excluded.category, hours = excluded.hours,
        contract = excluded.contract, pay_min = excluded.pay_min, pay_max = excluded.pay_max, pay_period = excluded.pay_period,
        location_text = excluded.location_text, community_id = excluded.community_id, apply_url = excluded.apply_url,
        posted_at = excluded.posted_at, last_seen_at = excluded.last_seen_at
      returning xmax = 0 into is_new;
      kept := kept + 1;
      if is_new then added := added + 1; end if;
    end loop;
    if st = 'ok' then
      delete from jobs where source = 'adzuna' and last_seen_at < started;
      get diagnostics closed = row_count;
    end if;
  end if;
  result := jsonb_build_object('status', st, 'kept', kept, 'added', added, 'closed', closed, 'elsewhere', elsewhere);
  update app.job_feed set tried_at = now(), read_at = case when st in ('ok', 'partial') then now() else read_at end, last_status = st,
         last_error = case when st = 'error' then left(coalesce(p_result ->> 'error', 'Unknown error'), 300) end,
         last_result = case when st in ('ok', 'partial') then result else last_result end where id;
  return result;
end $$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.job_save(uuid, jsonb)', 'public.job_delete(uuid)', 'public.job_report(uuid, public.report_reason, text)',
    'public.moderation_set_job(uuid, boolean, text)', 'public.admin_jobs(text, integer)', 'public.admin_jobs_status()',
    'public.admin_set_job_feed(boolean, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
  -- Open to everyone. The two feed functions check the secret, or for an administrator, themselves.
  foreach fn in array array[
    'public.jobs_list(text, text, text, text, integer, integer)', 'public.job_page(uuid)', 'public.jobs_feed_plan(text)', 'public.jobs_feed_save(jsonb, text)'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    execute format('grant execute on function %s to anon, authenticated', fn);
  end loop;
  foreach fn in array array[
    'app.job_card(public.jobs)', 'app.job_public(public.jobs)', 'app.job_review_reasons(public.jobs)', 'app.job_feed_allowed(text)', 'app.run_jobs()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
  end loop;
end $$;

-- Where the news bots already run on a schedule, this starts by itself. Until the Adzuna key is added, each
-- run only notes that it is missing.
do $$
declare
  feed app.feed_schedule;
begin
  if not app.scheduling_available() then return; end if;
  perform cron.schedule('mon-connect-jobs', '50 * * * *', 'select app.run_jobs()');
  select * into feed from app.feed_schedule;
  if feed.enabled and feed.function_url like '%/fetch-feeds' then
    update app.job_feed set enabled = true, function_url = replace(feed.function_url, '/fetch-feeds', '/fetch-jobs'),
           secret = encode(extensions.gen_random_bytes(32), 'hex'), changed_at = now() where id;
  end if;
end $$;

-- The dashboard also says when Adzuna can't be read.
create or replace function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
  admin boolean := app.is_admin();
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  select jsonb_build_object(
    'generated_at', now(),
    'environment', ls.environment,
    'stage', ls.stage,
    'maintenance_mode', ls.maintenance_mode,
    'members_total', (select count(*) from profiles where deleted_at is null),
    'members_new_7d', (select count(*) from profiles where deleted_at is null and created_at > now() - interval '7 days'),
    'members_restricted', (select count(*) from user_moderation_settings
                            where app.member_status(user_id) in ('approval_required', 'suspended', 'banned')),
    'organisations_total', (select count(*) from organisations where deleted_at is null),
    'businesses_published', (select count(*) from organisations where deleted_at is null and directory_status = 'published'),
    'listings_live', (select count(*) from marketplace_listings
                       where status in ('published', 'reserved') and expires_at > now()),
    'listings_awaiting', (select count(*) from marketplace_listings where status = 'awaiting_approval'),
    'exchanges_confirmed', (select count(*) from marketplace_exchanges where status = 'confirmed'),
    'reports_open', (select count(*) from reports where status in ('open', 'in_review')),
    'queue_pending', (select count(*) from moderation_queue where status = 'pending'),
    'appeals_waiting', case when admin then (select count(*) from moderation_strikes
                                              where appealed_at is not null and appeal_decision is null and removed_at is null) end,
    'claims_pending', case when admin then (select count(*) from business_claims where status = 'pending') end,
    'campaigns_pending', case when admin then (select count(*) from advertising_campaigns where status = 'pending_review') end,
    'campaigns_live', case when admin then (select count(*) from advertising_campaigns c where app.campaign_serving(c)) end,
    'subscriptions_paid', case when admin then (select count(*) from subscriptions where source = 'stripe'
                                                 and status in ('active', 'trialing', 'past_due')) end,
    'subscriptions_complimentary', case when admin then (select count(*) from subscriptions where status = 'complimentary'
                                                          and (current_period_end is null or current_period_end > now())) end,
    'interest_total', case when admin then (select count(*) from interest_registrations where unsubscribed_at is null) end,
    'interest_verified', case when admin then (select count(*) from interest_registrations where verified_at is not null and unsubscribed_at is null) end,
    'radio_waiting', case when admin then (select count(*) from radio_tracks where status = 'waiting') end,
    -- Residents whose address letter hasn't gone out, or who are proving their address in person.
    'residents_waiting', case when admin then (select count(*) from resident_applications
                                                where status = 'awaiting_proof' and (proof = 'in_person' or letter_sent_at is null)) end,
    'card_orders_waiting', case when admin then (select count(*) from pass_orders where status in ('paid', 'printing', 'cancel_requested')) end,
    'card_partners_waiting', case when admin then (select count(*) from pass_business_interest i join organisations o on o.id = i.organisation_id
                                                    where i.contacted_at is null and o.deleted_at is null) end,
    'feeds_failing', case when admin then (select count(*) from feed_sources where active and last_status = 'error') end,
    'booking_links_waiting', case when admin then (select count(*) from place_bookings where status = 'review') end,
    'jobs_failing', case when admin then (select count(*) from app.job_feed where enabled and last_status = 'error') end
  ) into result
  from launch_state ls where ls.id = 1;
  return result;
end $$;
