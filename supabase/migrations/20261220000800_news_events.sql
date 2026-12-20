-- Môn Connect – Community updates, What's On, and the feed bots that keep them current.
--
--   * community_updates: staff announcements, plus news and official alerts brought in from
--     feeds. Feed items keep a headline, a short excerpt and a link back to the publisher;
--     article text is never stored (spec §4: "avoid automatically republishing entire
--     third-party news articles"). Every item names its source.
--   * events: What's On. Members submit events through the publication policy; feeds add
--     events from public calendars (iCalendar). Repeating events expand into dates on read.
--   * feed_sources and feed_runs: the feeds administrators choose, how often they are read,
--     whether new items publish straight away or wait for a moderator, and a log of every run.
--   * Scheduling: pg_cron calls the fetch-feeds Edge Function through pg_net. An
--     administrator switches it on or off; the shared secret is generated at that moment and
--     kept in a private table, so nothing secret is in the repository.
--
-- Items held for review go to the existing moderation queue, alongside listings and businesses.

-- Scheduling extensions. Present on Supabase; a local test database may not have them, in
-- which case automatic updates report themselves as unavailable.
do $$ begin
  create extension if not exists pg_cron with schema pg_catalog;
exception when others then raise notice 'pg_cron not available: %', sqlerrm;
end $$;
do $$ begin
  create extension if not exists pg_net with schema extensions;
exception when others then raise notice 'pg_net not available: %', sqlerrm;
end $$;

create type public.feed_kind as enum ('rss', 'ical');
create type public.feed_content as enum ('news', 'alerts', 'events');
create type public.feed_publish_mode as enum ('auto', 'review');
create type public.update_kind as enum ('announcement', 'news', 'alert');
create type public.update_status as enum ('pending_review', 'published', 'rejected', 'hidden');
create type public.event_category as enum (
  'music', 'festival', 'market', 'sport', 'charity', 'community', 'school', 'culture', 'family', 'outdoors', 'arts', 'food', 'other'
);
create type public.event_status as enum ('scheduled', 'cancelled', 'postponed');
create type public.event_moderation as enum ('draft', 'awaiting_approval', 'published', 'rejected', 'removed');
create type public.event_recurrence as enum ('none', 'weekly', 'fortnightly', 'monthly_date', 'monthly_weekday');

-- ---------------------------------------------------------------------------
-- Feed sources and runs (administrators only)
-- ---------------------------------------------------------------------------
create table public.feed_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  kind public.feed_kind not null,
  url text not null unique check (url ~* '^https://[^\s]+$' and char_length(url) <= 1000),
  content public.feed_content not null,
  publish_mode public.feed_publish_mode not null default 'review',
  -- Characters of the publisher's own summary to keep; 0 keeps the headline and link only.
  excerpt_chars smallint not null default 200 check (excerpt_chars between 0 and 400),
  -- Keep only items that mention a place on Anglesey (for regional feeds).
  require_local_match boolean not null default false,
  locale text not null default 'en' check (locale in ('en', 'cy')),
  default_category public.event_category not null default 'community',
  -- Alerts from this source may appear in the homepage alerts panel.
  homepage_alerts boolean not null default false,
  licence text check (licence is null or char_length(licence) <= 300),
  notes text check (notes is null or char_length(notes) <= 1000),
  active boolean not null default true,
  fetch_every_minutes integer not null default 60 check (fetch_every_minutes between 15 and 1440),
  etag text,
  last_modified text,
  last_fetched_at timestamptz,
  last_status text check (last_status in ('ok', 'not_modified', 'error')),
  last_error text,
  last_item_count integer,
  consecutive_failures integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint feed_kind_matches_content check ((kind = 'ical') = (content = 'events'))
);
create trigger feed_sources_touch before update on public.feed_sources for each row execute function app.touch_updated_at();
create trigger feed_sources_audit after insert or delete or update of name, url, content, publish_mode, excerpt_chars,
  require_local_match, active, fetch_every_minutes, homepage_alerts on public.feed_sources
  for each row execute function app.write_audit();

create table public.feed_runs (
  id bigint generated always as identity primary key,
  source_id uuid not null references public.feed_sources (id) on delete cascade,
  trigger text not null check (trigger in ('schedule', 'admin')),
  status text not null check (status in ('ok', 'not_modified', 'error')),
  fetched integer not null default 0,
  added integer not null default 0,
  updated integer not null default 0,
  held integer not null default 0,
  skipped integer not null default 0,
  error text,
  created_at timestamptz not null default now()
);
create index feed_runs_source_idx on public.feed_runs (source_id, created_at desc);
create index feed_runs_created_idx on public.feed_runs (created_at);

-- ---------------------------------------------------------------------------
-- Community updates
-- ---------------------------------------------------------------------------
create table public.community_updates (
  id uuid primary key default gen_random_uuid(),
  kind public.update_kind not null,
  title_en text check (title_en is null or char_length(trim(title_en)) between 3 and 200),
  title_cy text check (title_cy is null or char_length(trim(title_cy)) between 3 and 200),
  summary_en text check (summary_en is null or char_length(summary_en) <= 600),
  summary_cy text check (summary_cy is null or char_length(summary_cy) <= 600),
  -- Staff announcements only. Feed items never carry article text.
  body_en text check (body_en is null or char_length(body_en) <= 5000),
  body_cy text check (body_cy is null or char_length(body_cy) <= 5000),
  link_url text check (link_url is null or (link_url ~* '^https?://[^\s<>"]+$' and char_length(link_url) <= 1000)),
  source_name text check (source_name is null or char_length(source_name) <= 120),
  source_id uuid references public.feed_sources (id) on delete set null,
  source_ref text check (source_ref is null or char_length(source_ref) <= 300),
  community_id uuid references public.communities (id) on delete set null,
  -- 0 normal, 1 important, 2 urgent.
  priority smallint not null default 0 check (priority between 0 and 2),
  homepage_alert boolean not null default false,
  published_at timestamptz not null default now(),
  ends_at timestamptz,
  status public.update_status not null default 'pending_review',
  review_note text check (review_note is null or char_length(review_note) <= 500),
  -- Once staff edit a feed item, later fetches leave it alone.
  edited_by_staff boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint update_has_title check (num_nonnulls(title_en, title_cy) > 0),
  constraint update_feed_items_have_no_body check (source_ref is null or (body_en is null and body_cy is null)),
  constraint update_ends_after_start check (ends_at is null or ends_at > published_at),
  constraint update_feed_ref unique (source_id, source_ref)
);
create index community_updates_public_idx on public.community_updates (status, kind, published_at desc);
create index community_updates_community_idx on public.community_updates (community_id, published_at desc);
create trigger community_updates_touch before update on public.community_updates for each row execute function app.touch_updated_at();
create trigger community_updates_origin_guard before insert or update of origin on public.community_updates
  for each row execute function app.guard_record_origin();
create trigger community_updates_audit after update of status, homepage_alert, priority or delete on public.community_updates
  for each row execute function app.write_audit();

-- ---------------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------------
create table public.events (
  id uuid primary key default gen_random_uuid(),
  title_en text check (title_en is null or char_length(trim(title_en)) between 3 and 160),
  title_cy text check (title_cy is null or char_length(trim(title_cy)) between 3 and 160),
  summary_en text check (summary_en is null or char_length(summary_en) <= 300),
  summary_cy text check (summary_cy is null or char_length(summary_cy) <= 300),
  description text check (description is null or char_length(description) <= 4000),
  category public.event_category not null default 'community',
  starts_at timestamptz not null,
  ends_at timestamptz,
  all_day boolean not null default false,
  recurrence public.event_recurrence not null default 'none',
  recurrence_until date,
  venue_name text check (venue_name is null or char_length(venue_name) <= 160),
  address text check (address is null or char_length(address) <= 300),
  community_id uuid references public.communities (id) on delete set null,
  organiser_name text check (organiser_name is null or char_length(organiser_name) <= 160),
  organiser_url text check (organiser_url is null or (organiser_url ~* '^https://[^\s<>"]+$' and char_length(organiser_url) <= 500)),
  ticket_url text check (ticket_url is null or (ticket_url ~* '^https://[^\s<>"]+$' and char_length(ticket_url) <= 500)),
  price_text text check (price_text is null or char_length(price_text) <= 80),
  is_free boolean not null default false,
  accessibility_notes text check (accessibility_notes is null or char_length(accessibility_notes) <= 500),
  status public.event_status not null default 'scheduled',
  status_note text check (status_note is null or char_length(status_note) <= 300),
  moderation public.event_moderation not null default 'draft',
  moderation_reasons text[] not null default '{}',
  moderation_note text,
  featured boolean not null default false,
  submitted_by uuid default auth.uid() references public.profiles (id) on delete set null,
  source_id uuid references public.feed_sources (id) on delete set null,
  source_ref text check (source_ref is null or char_length(source_ref) <= 300),
  source_url text check (source_url is null or (source_url ~* '^https?://[^\s<>"]+$' and char_length(source_url) <= 1000)),
  source_name text check (source_name is null or char_length(source_name) <= 120),
  edited_by_staff boolean not null default false,
  published_at timestamptz,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint event_has_title check (num_nonnulls(title_en, title_cy) > 0),
  constraint event_ends_after_start check (ends_at is null or ends_at >= starts_at),
  constraint event_until_after_start check (recurrence_until is null or recurrence_until >= starts_at::date),
  constraint event_one_off_has_no_until check (recurrence <> 'none' or recurrence_until is null),
  constraint event_feed_ref unique (source_id, source_ref)
);
create index events_public_idx on public.events (moderation, starts_at);
create index events_submitter_idx on public.events (submitted_by, created_at desc);
create index events_community_idx on public.events (community_id);
create trigger events_touch before update on public.events for each row execute function app.touch_updated_at();
create trigger events_origin_guard before insert or update of origin on public.events
  for each row execute function app.guard_record_origin();
create trigger events_audit after update of moderation, featured or delete on public.events
  for each row execute function app.write_audit();

-- ---------------------------------------------------------------------------
-- Moderation queue: events and feed updates join listings and businesses.
-- ---------------------------------------------------------------------------
alter table public.moderation_queue drop constraint moderation_queue_content_kind_check;
alter table public.moderation_queue add constraint moderation_queue_content_kind_check
  check (content_kind in ('listing', 'event', 'business', 'advertisement', 'review', 'update'));
alter table public.moderation_queue
  add column event_id uuid references public.events (id) on delete cascade,
  add column update_id uuid references public.community_updates (id) on delete cascade;
alter table public.moderation_queue drop constraint queue_has_one_target;
alter table public.moderation_queue add constraint queue_has_one_target
  check (num_nonnulls(organisation_id, listing_id, event_id, update_id) = 1);
create unique index moderation_queue_one_pending_event on public.moderation_queue (event_id)
  where status = 'pending' and event_id is not null;
create unique index moderation_queue_one_pending_update on public.moderation_queue (update_id)
  where status = 'pending' and update_id is not null;

alter table public.moderation_actions drop constraint moderation_actions_action_check;
alter table public.moderation_actions add constraint moderation_actions_action_check check (action in (
  'set_member_status', 'resolve_report', 'claim_report', 'decide_queue_item', 'grant_role', 'revoke_role',
  'remove_listing', 'remove_event', 'hide_update'
));
alter table public.moderation_actions
  add column event_id uuid references public.events (id) on delete set null,
  add column update_id uuid references public.community_updates (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.feed_sources enable row level security;
alter table public.feed_runs enable row level security;
alter table public.community_updates enable row level security;
alter table public.events enable row level security;

create policy feed_sources_admin on public.feed_sources for all to authenticated
  using (app.is_admin()) with check (app.is_admin());
create policy feed_runs_admin_read on public.feed_runs for select to authenticated using (app.is_admin());

create policy community_updates_read on public.community_updates for select
  using ((status = 'published' and published_at <= now() and (ends_at is null or ends_at > now())) or app.is_staff());
-- Announcements are written by administrators; feed items arrive through feeds_ingest.
create policy community_updates_admin on public.community_updates for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy events_read on public.events for select
  using (moderation = 'published' or (submitted_by = auth.uid() and moderation <> 'removed') or app.is_staff());

revoke all on public.feed_sources, public.feed_runs, public.community_updates, public.events from anon, authenticated;
grant select, insert, update, delete on public.feed_sources to authenticated;
grant select on public.feed_runs to authenticated;
grant select on public.community_updates, public.events to anon, authenticated;
grant insert, update, delete on public.community_updates to authenticated;
-- Events change only through event_save, event_withdraw and the staff operations below.

-- ---------------------------------------------------------------------------
-- Repeating events: dates within a range, in local (Europe/London) time.
-- ---------------------------------------------------------------------------
create or replace function app.event_occurrences(
  p_start timestamptz, p_end timestamptz, p_recurrence public.event_recurrence, p_until date,
  p_from timestamptz, p_to timestamptz
) returns table (occ_start timestamptz, occ_end timestamptz)
language plpgsql stable set search_path = public as $$
declare
  dur interval := coalesce(p_end - p_start, interval '0');
  local_start timestamp := p_start at time zone 'Europe/London';
  last_day timestamp := least(coalesce(p_until::timestamp + interval '1 day', local_start + interval '1 year'),
                              local_start + interval '2 years');
  nth integer := ((extract(day from local_start)::integer - 1) / 7) + 1;
  dow integer := extract(dow from local_start)::integer;
  i integer;
  s timestamp;
  month_start timestamp;
begin
  if p_recurrence = 'none' then
    if p_start + dur >= p_from and p_start < p_to then
      occ_start := p_start; occ_end := p_end; return next;
    end if;
    return;
  end if;
  for i in 0..400 loop
    if p_recurrence = 'weekly' then
      s := local_start + make_interval(weeks => i);
    elsif p_recurrence = 'fortnightly' then
      s := local_start + make_interval(weeks => 2 * i);
    elsif p_recurrence = 'monthly_date' then
      s := local_start + make_interval(months => i);
    else
      month_start := date_trunc('month', local_start) + make_interval(months => i);
      s := month_start + make_interval(days => ((dow - extract(dow from month_start)::integer + 7) % 7) + 7 * (nth - 1))
           + (local_start - date_trunc('day', local_start));
      continue when date_trunc('month', s) <> month_start;
    end if;
    exit when s >= last_day or (s at time zone 'Europe/London') >= p_to;
    if (s at time zone 'Europe/London') + dur >= p_from then
      occ_start := s at time zone 'Europe/London';
      occ_end := case when p_end is null then null else occ_start + dur end;
      return next;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Public reads
-- ---------------------------------------------------------------------------
create or replace function app.community_brief(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('slug', slug, 'name_en', name_en, 'name_cy', name_cy) from communities where id = p_id
$$;

create or replace function public.events_list(
  p_from timestamptz default now(), p_to timestamptz default now() + interval '31 days',
  p_category public.event_category default null, p_community text default null,
  p_free boolean default null, p_limit integer default 200
) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  span_days integer := app.setting_int('events.max_range_days', 92);
  result jsonb;
begin
  perform app.require(p_to > p_from, 'The end of the range must be after the start');
  perform app.require(p_to - p_from <= make_interval(days => span_days), 'Choose a shorter date range');
  select coalesce(jsonb_agg(row order by row ->> 'occ_start', row ->> 'id'), '[]') into result
  from (
    select jsonb_build_object(
             'id', e.id, 'title_en', e.title_en, 'title_cy', e.title_cy, 'summary_en', e.summary_en, 'summary_cy', e.summary_cy,
             'category', e.category, 'occ_start', o.occ_start, 'occ_end', o.occ_end, 'all_day', e.all_day,
             'recurrence', e.recurrence, 'venue_name', e.venue_name, 'community', app.community_brief(e.community_id),
             'status', e.status, 'is_free', e.is_free, 'price_text', e.price_text, 'featured', e.featured,
             'source_name', e.source_name, 'origin', e.origin) as row
      from events e
      cross join lateral app.event_occurrences(e.starts_at, e.ends_at, e.recurrence, e.recurrence_until, p_from, p_to) o
     where e.moderation = 'published'
       and (p_category is null or e.category = p_category)
       and (p_free is null or e.is_free = p_free)
       and (p_community is null or e.community_id = (select id from communities where slug = p_community))
     order by o.occ_start
     limit least(greatest(p_limit, 1), 500)
  ) x;
  return result;
end $$;
grant execute on function public.events_list(timestamptz, timestamptz, public.event_category, text, boolean, integer) to anon, authenticated;

create or replace function public.event_page(p_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  e events;
begin
  select * into e from events where id = p_id;
  if not found then return null; end if;
  return to_jsonb(e) - 'moderation_reasons' - 'submitted_by' - 'source_id' - 'source_ref'
    || jsonb_build_object(
         'community', app.community_brief(e.community_id),
         'mine', e.submitted_by is not distinct from auth.uid() and auth.uid() is not null,
         'next', coalesce((select jsonb_agg(jsonb_build_object('start', o.occ_start, 'end', o.occ_end) order by o.occ_start)
                             from (select * from app.event_occurrences(e.starts_at, e.ends_at, e.recurrence, e.recurrence_until,
                                                                       now(), now() + interval '1 year') limit 6) o), '[]'));
end $$;
grant execute on function public.event_page(uuid) to anon, authenticated;

create or replace function public.updates_list(
  p_kind public.update_kind default null, p_community text default null,
  p_before timestamptz default null, p_limit integer default 30
) returns jsonb
language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(row order by (row ->> 'published_at') desc), '[]')
  from (
    select jsonb_build_object(
             'id', u.id, 'kind', u.kind, 'title_en', u.title_en, 'title_cy', u.title_cy,
             'summary_en', u.summary_en, 'summary_cy', u.summary_cy, 'body_en', u.body_en, 'body_cy', u.body_cy,
             'link_url', u.link_url, 'source_name', u.source_name, 'priority', u.priority, 'published_at', u.published_at,
             'ends_at', u.ends_at, 'community', app.community_brief(u.community_id), 'origin', u.origin) as row
      from community_updates u
     where u.status = 'published' and u.published_at <= now() and (u.ends_at is null or u.ends_at > now())
       and (p_kind is null or u.kind = p_kind)
       and (p_before is null or u.published_at < p_before)
       and (p_community is null or u.community_id = (select id from communities where slug = p_community))
       -- News drops off the list after a while; announcements and alerts run until they end.
       and (u.kind <> 'news' or u.published_at > now() - make_interval(days => app.setting_int('updates.news_days', 30)))
     order by u.published_at desc
     limit least(greatest(p_limit, 1), 100)
  ) x
$$;
grant execute on function public.updates_list(public.update_kind, text, timestamptz, integer) to anon, authenticated;

create or replace function public.homepage_alerts() returns jsonb
language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(row order by (row ->> 'priority') desc, (row ->> 'published_at') desc), '[]')
  from (
    select jsonb_build_object('id', id, 'kind', kind, 'title_en', title_en, 'title_cy', title_cy,
                              'summary_en', summary_en, 'summary_cy', summary_cy, 'link_url', link_url,
                              'source_name', source_name, 'priority', priority, 'published_at', published_at,
                              'ends_at', ends_at, 'origin', origin) as row
      from community_updates
     where status = 'published' and homepage_alert and published_at <= now() and (ends_at is null or ends_at > now())
     order by priority desc, published_at desc
     limit app.setting_int('updates.homepage_alerts_max', 3)
  ) x
$$;
grant execute on function public.homepage_alerts() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Member event submissions, through the publication policy
-- ---------------------------------------------------------------------------
create or replace function app.event_review_reasons(e public.events) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare
  st public.member_status := app.member_status(e.submitted_by);
  policy jsonb := coalesce(app.setting('moderation.policy'), '{}'::jsonb);
  reasons text[] := '{}';
  term text;
  haystack text := lower(coalesce(e.title_en, '') || ' ' || coalesce(e.title_cy, '') || ' ' || coalesce(e.summary_en, '') || ' '
                         || coalesce(e.summary_cy, '') || ' ' || coalesce(e.description, ''));
begin
  if st in ('suspended', 'banned') then
    raise exception 'Your account cannot publish events at the moment' using errcode = 'insufficient_privilege';
  end if;
  if (select count(*) from events where submitted_by = e.submitted_by and id <> e.id
        and moderation in ('awaiting_approval', 'published')
        and coalesce(ends_at, starts_at) >= now() - interval '1 day')
     >= app.setting_int('events.max_active_per_member', 15) then
    raise exception 'You have reached the limit of upcoming events' using errcode = 'check_violation';
  end if;
  if st = 'approval_required' then reasons := array_append(reasons, 'member_approval_required'); end if;
  if coalesce((policy ->> 'global_approval')::boolean, false) then reasons := array_append(reasons, 'global_approval'); end if;
  if coalesce((policy -> 'module_approval' ->> 'event')::boolean, false) then
    reasons := array_append(reasons, 'module_approval:event');
  end if;
  if haystack ~ '(https?://|www\.)' then reasons := array_append(reasons, 'flag:link'); end if;
  for term in select jsonb_array_elements_text(coalesce(app.setting('events.flagged_terms'), '[]'::jsonb)) loop
    if char_length(term) > 0 and position(lower(term) in haystack) > 0 then
      reasons := array_append(reasons, 'flag:keyword');
      exit;
    end if;
  end loop;
  if st = 'trusted' then
    reasons := array(select r from unnest(reasons) r where r not in ('global_approval', 'module_approval:event'));
  end if;
  return reasons;
end $$;

-- Creates or edits the member's own event and submits it. Every edit goes back through the
-- policy, so a published event that changes may return to a moderator.
create or replace function public.event_save(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e events;
  reasons text[];
  is_new boolean := p_id is null;
  comm uuid;
  free boolean := coalesce((p ->> 'is_free')::boolean, false);
begin
  perform app.require_member();
  perform app.require((select enabled from feature_flags where key = 'module.events'), 'What''s On is not open yet');
  if not is_new then
    select * into e from events where id = p_id for update;
    perform app.require(found and e.submitted_by = auth.uid() and e.source_id is null, 'Event not found');
    perform app.require(e.moderation in ('draft', 'awaiting_approval', 'published', 'rejected'), 'This event can no longer be changed');
  end if;
  if nullif(p ->> 'community', '') is not null then
    select id into comm from communities where slug = p ->> 'community' and active;
    perform app.require(comm is not null, 'Choose a community from the list');
  end if;
  perform app.require((p ->> 'starts_at')::timestamptz > now() - interval '1 day', 'The event must be in the future');
  perform app.require((p ->> 'starts_at')::timestamptz < now() + make_interval(days => app.setting_int('events.max_days_ahead', 400)),
                      'That date is too far ahead');

  if is_new then
    insert into events (submitted_by, title_en, title_cy, starts_at, origin)
    values (auth.uid(), nullif(trim(p ->> 'title_en'), ''), nullif(trim(p ->> 'title_cy'), ''),
            (p ->> 'starts_at')::timestamptz, app.default_origin())
    returning * into e;
  end if;
  update events set
    title_en = nullif(trim(p ->> 'title_en'), ''), title_cy = nullif(trim(p ->> 'title_cy'), ''),
    summary_en = nullif(trim(p ->> 'summary_en'), ''), summary_cy = nullif(trim(p ->> 'summary_cy'), ''),
    description = nullif(trim(p ->> 'description'), ''),
    category = coalesce(nullif(p ->> 'category', '')::event_category, 'community'),
    starts_at = (p ->> 'starts_at')::timestamptz, ends_at = nullif(p ->> 'ends_at', '')::timestamptz,
    all_day = coalesce((p ->> 'all_day')::boolean, false),
    recurrence = coalesce(nullif(p ->> 'recurrence', '')::event_recurrence, 'none'),
    recurrence_until = case when coalesce(nullif(p ->> 'recurrence', ''), 'none') = 'none' then null
                            else nullif(p ->> 'recurrence_until', '')::date end,
    venue_name = nullif(trim(p ->> 'venue_name'), ''), address = nullif(trim(p ->> 'address'), ''),
    community_id = comm,
    organiser_name = nullif(trim(p ->> 'organiser_name'), ''), organiser_url = nullif(trim(p ->> 'organiser_url'), ''),
    ticket_url = nullif(trim(p ->> 'ticket_url'), ''),
    is_free = free, price_text = case when free then null else nullif(trim(p ->> 'price_text'), '') end,
    accessibility_notes = nullif(trim(p ->> 'accessibility_notes'), ''),
    status = coalesce(nullif(p ->> 'status', '')::event_status, 'scheduled'),
    status_note = nullif(trim(p ->> 'status_note'), '')
  where id = e.id
  returning * into e;

  reasons := app.event_review_reasons(e);
  delete from moderation_queue where event_id = e.id and status = 'pending';
  if cardinality(reasons) = 0 then
    update events set moderation = 'published', moderation_reasons = '{}', moderation_note = null,
                      published_at = coalesce(published_at, now())
     where id = e.id;
    return jsonb_build_object('id', e.id, 'moderation', 'published');
  end if;
  update events set moderation = 'awaiting_approval', moderation_reasons = reasons where id = e.id;
  insert into moderation_queue (content_kind, event_id, submitted_by, reasons, origin)
  values ('event', e.id, auth.uid(), reasons, e.origin);
  return jsonb_build_object('id', e.id, 'moderation', 'awaiting_approval');
end $$;
revoke execute on function public.event_save(uuid, jsonb) from public, anon;
grant execute on function public.event_save(uuid, jsonb) to authenticated;

create or replace function public.event_withdraw(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(auth.uid() is not null, 'Sign in to continue');
  delete from moderation_queue where event_id = p_id and status = 'pending'
     and exists (select 1 from events where id = p_id and submitted_by = auth.uid());
  delete from events where id = p_id and submitted_by = auth.uid() and source_id is null;
  perform app.require(found, 'Event not found');
end $$;
revoke execute on function public.event_withdraw(uuid) from public, anon;
grant execute on function public.event_withdraw(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Staff operations
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_event_featured(p_id uuid, p_featured boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  update events set featured = p_featured where id = p_id and moderation = 'published';
  perform app.require(found, 'Only published events can be featured');
end $$;
revoke execute on function public.admin_set_event_featured(uuid, boolean) from public, anon;
grant execute on function public.admin_set_event_featured(uuid, boolean) to authenticated;

create or replace function public.moderation_remove_event(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  e events;
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  select * into e from events where id = p_id for update;
  perform app.require(found and e.moderation <> 'removed', 'Event not found');
  update events set moderation = 'removed', featured = false, moderation_note = p_reason, edited_by_staff = true where id = p_id;
  update moderation_queue set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = p_reason
   where event_id = p_id and status = 'pending';
  insert into moderation_actions (actor_id, action, target_user_id, event_id, detail, reason)
  values (auth.uid(), 'remove_event', e.submitted_by, p_id, jsonb_build_object('from', e.moderation), p_reason);
  perform app.notify(e.submitted_by, 'event_removed', jsonb_build_object('event_id', p_id, 'note', p_reason), 'event_decision:' || p_id);
end $$;
revoke execute on function public.moderation_remove_event(uuid, text) from public, anon;
grant execute on function public.moderation_remove_event(uuid, text) to authenticated;

create or replace function public.moderation_hide_update(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  update community_updates set status = 'hidden', review_note = p_reason, edited_by_staff = true, homepage_alert = false
   where id = p_id and status <> 'hidden';
  perform app.require(found, 'Update not found');
  update moderation_queue set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = p_reason
   where update_id = p_id and status = 'pending';
  insert into moderation_actions (actor_id, action, update_id, detail, reason)
  values (auth.uid(), 'hide_update', p_id, '{}', p_reason);
end $$;
revoke execute on function public.moderation_hide_update(uuid, text) from public, anon;
grant execute on function public.moderation_hide_update(uuid, text) to authenticated;

-- Queue decisions now cover events and feed updates.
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
  end if;

  insert into moderation_actions (actor_id, action, queue_item_id, listing_id, event_id, update_id, detail, reason)
  values (auth.uid(), 'decide_queue_item', p_item, item.listing_id, item.event_id, item.update_id,
          jsonb_build_object('decision', p_decision), coalesce(nullif(trim(p_note), ''), 'Approved'));
end $$;

-- ---------------------------------------------------------------------------
-- The feed bots
-- ---------------------------------------------------------------------------
-- Private: the schedule and its shared secret. No grants and no policies, so only
-- security-definer functions below can read it.
create table app.feed_schedule (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  function_url text,
  secret text,
  changed_by uuid,
  changed_at timestamptz
);
alter table app.feed_schedule enable row level security;
revoke all on app.feed_schedule from public;
insert into app.feed_schedule (id) values (true);

create or replace function app.feed_secret_ok(p_secret text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled and secret is not null and p_secret is not null and secret = p_secret
                     from app.feed_schedule), false)
$$;

create or replace function app.scheduling_available() returns boolean
language sql stable as $$
  select exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_net')
$$;

-- Called by pg_cron. Asks the Edge Function to read whichever feeds are due.
create or replace function app.run_feed_schedule() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  s app.feed_schedule;
begin
  select * into s from app.feed_schedule;
  if not s.enabled or s.function_url is null or not coalesce((select enabled from feature_flags where key = 'module.feeds'), false) then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 120000)'
    using s.function_url, jsonb_build_object('Content-Type', 'application/json', 'x-feed-secret', s.secret);
end $$;
revoke execute on function app.run_feed_schedule() from public;

create or replace function public.admin_set_feed_schedule(p_enabled boolean, p_function_url text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  if p_enabled then
    perform app.require(app.scheduling_available(), 'Automatic updates need the pg_cron and pg_net extensions on this database');
    perform app.require(p_function_url ~ '^https://[a-z0-9.-]+/functions/v1/fetch-feeds$', 'That is not the fetch-feeds function address');
    update app.feed_schedule set enabled = true, function_url = p_function_url,
           secret = encode(extensions.gen_random_bytes(32), 'hex'), changed_by = auth.uid(), changed_at = now();
    execute $cron$select cron.schedule('mon-connect-feeds', '*/15 * * * *', 'select app.run_feed_schedule()')$cron$;
  else
    update app.feed_schedule set enabled = false, secret = null, changed_by = auth.uid(), changed_at = now();
    if app.scheduling_available() then
      execute $cron$select cron.unschedule(jobid) from cron.job where jobname = 'mon-connect-feeds'$cron$;
    end if;
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'feed_schedule', 'feed_schedule', 'feeds', jsonb_build_object('enabled', p_enabled), 'Automatic feed updates');
  return public.admin_feed_status();
end $$;
revoke execute on function public.admin_set_feed_schedule(boolean, text) from public, anon;
grant execute on function public.admin_set_feed_schedule(boolean, text) to authenticated;

create or replace function public.admin_feed_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s app.feed_schedule;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select * into s from app.feed_schedule;
  return jsonb_build_object(
    'scheduling_available', app.scheduling_available(),
    'enabled', s.enabled, 'changed_at', s.changed_at,
    'module_on', coalesce((select enabled from feature_flags where key = 'module.feeds'), false),
    'pending_review', (select count(*) from moderation_queue where status = 'pending' and content_kind in ('event', 'update')),
    'last_run', (select max(created_at) from feed_runs));
end $$;
revoke execute on function public.admin_feed_status() from public, anon;
grant execute on function public.admin_feed_status() to authenticated;

-- Sources the Edge Function should read now: the due ones on a schedule, or one an
-- administrator asked for ("Fetch now", which ignores the interval).
create or replace function public.feeds_due(p_secret text default null, p_source uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin() or app.feed_secret_ok(p_secret), 'Not allowed');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'url', url, 'content', content, 'excerpt_chars', excerpt_chars,
                                        'require_local_match', require_local_match, 'etag', etag, 'last_modified', last_modified))
      from feed_sources
     where case when p_source is not null then id = p_source and app.is_admin()
                else active and (last_fetched_at is null or last_fetched_at + make_interval(mins => fetch_every_minutes) <= now() + interval '1 minute')
           end), '[]');
end $$;
revoke execute on function public.feeds_due(text, uuid) from public;
grant execute on function public.feeds_due(text, uuid) to anon, authenticated;

-- Place names used to keep regional news to Anglesey and to tag items with a community.
create or replace function public.feeds_place_terms() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(distinct jsonb_build_object('term', term, 'community', community)), '[]')
  from (
    select c.name_en as term, c.slug as community from communities c where c.active
    union select c.name_cy, c.slug from communities c where c.active
    union select l.name_en, (select c.slug from communities c where c.active and l.point is not null
                               and extensions.st_covers(c.boundary, l.point) limit 1)
      from locations l where l.on_anglesey and l.active and l.kind <> 'island'
    union select l.name_cy, (select c.slug from communities c where c.active and l.point is not null
                               and extensions.st_covers(c.boundary, l.point) limit 1)
      from locations l where l.on_anglesey and l.active and l.kind <> 'island'
    union select t, null from jsonb_array_elements_text(coalesce(app.setting('feeds.island_terms'), '[]'::jsonb)) t
  ) x
  where char_length(term) >= 3
$$;
grant execute on function public.feeds_place_terms() to anon, authenticated;

-- Stores the result of reading one feed. Items that match a review term, or come from a
-- source set to "review", wait in the moderation queue; staff edits and decisions stick.
create or replace function public.feeds_ingest(p_source uuid, p_result jsonb, p_secret text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  src feed_sources;
  st text := coalesce(p_result ->> 'status', 'error');
  trig text := case when app.is_admin() then 'admin' else 'schedule' end;
  max_items integer := app.setting_int('feeds.max_items_per_run', 100);
  alert_hours integer := app.setting_int('feeds.alert_hours', 48);
  r jsonb;
  added integer := 0;
  updated integer := 0;
  held integer := 0;
  skipped integer := coalesce((p_result ->> 'skipped')::integer, 0);
  fetched integer := 0;
  hold boolean;
  term text;
  comm uuid;
  ttl text;
  pub timestamptz;
  new_id uuid;
  was_insert boolean;
  cur_status text;
begin
  perform app.require(app.is_admin() or app.feed_secret_ok(p_secret), 'Not allowed');
  select * into src from feed_sources where id = p_source for update;
  perform app.require(found, 'Feed not found');
  perform app.require(st in ('ok', 'not_modified', 'error'), 'Unknown result');

  if st = 'ok' then
    for r in select value from jsonb_array_elements(coalesce(p_result -> 'items', '[]')) with ordinality as x(value, n) where n <= max_items loop
      fetched := fetched + 1;
      ttl := nullif(trim(left(r ->> 'title', 200)), '');
      if ttl is null or char_length(ttl) < 3 or nullif(r ->> 'ref', '') is null then
        skipped := skipped + 1; continue;
      end if;
      comm := (select id from communities where slug = r ->> 'community' and active);
      hold := src.publish_mode = 'review';
      for term in select jsonb_array_elements_text(coalesce(app.setting('feeds.review_terms'), '[]'::jsonb)) loop
        if char_length(term) > 0 and position(lower(term) in lower(ttl || ' ' || coalesce(r ->> 'summary', ''))) > 0 then
          hold := true; exit;
        end if;
      end loop;

      if src.content in ('news', 'alerts') then
        pub := least(coalesce((r ->> 'published_at')::timestamptz, now()), now());
        insert into community_updates as u (kind, title_en, title_cy, summary_en, summary_cy, link_url, source_name, source_id,
                                            source_ref, community_id, homepage_alert, published_at, ends_at, status, created_by, origin)
        values (case when src.content = 'alerts' then 'alert'::update_kind else 'news'::update_kind end,
                case when src.locale = 'en' then ttl end, case when src.locale = 'cy' then ttl end,
                case when src.locale = 'en' then left(r ->> 'summary', 600) end, case when src.locale = 'cy' then left(r ->> 'summary', 600) end,
                case when r ->> 'link' ~* '^https?://[^\s<>"]+$' then left(r ->> 'link', 1000) end,
                src.name, src.id, left(r ->> 'ref', 300), comm,
                src.content = 'alerts' and src.homepage_alerts, pub,
                case when src.content = 'alerts' then greatest(pub, now()) + make_interval(hours => alert_hours) end,
                case when hold then 'pending_review'::update_status else 'published'::update_status end, null, 'genuine')
        on conflict (source_id, source_ref) do update set
          title_en = excluded.title_en, title_cy = excluded.title_cy, summary_en = excluded.summary_en,
          summary_cy = excluded.summary_cy, link_url = coalesce(excluded.link_url, u.link_url),
          community_id = coalesce(u.community_id, excluded.community_id)
          where not u.edited_by_staff and u.status in ('published', 'pending_review')
            and (u.title_en, u.title_cy, u.summary_en, u.summary_cy, u.link_url)
                is distinct from (excluded.title_en, excluded.title_cy, excluded.summary_en, excluded.summary_cy, coalesce(excluded.link_url, u.link_url))
        returning u.id, (xmax = 0), u.status::text into new_id, was_insert, cur_status;
        if new_id is null then continue; end if;
        if was_insert then
          added := added + 1;
          if cur_status = 'pending_review' then
            held := held + 1;
            insert into moderation_queue (content_kind, update_id, reasons, origin)
            values ('update', new_id, array[case when src.publish_mode = 'review' then 'feed:review' else 'feed:review_term' end], 'genuine');
          end if;
        else
          updated := updated + 1;
        end if;
      else
        if (r ->> 'starts_at') is null then skipped := skipped + 1; continue; end if;
        insert into events as e (title_en, title_cy, summary_en, summary_cy, category, starts_at, ends_at, all_day, recurrence,
                                 recurrence_until, venue_name, community_id, ticket_url, status, moderation, submitted_by,
                                 source_id, source_ref, source_url, source_name, published_at, origin)
        values (case when src.locale = 'en' then left(ttl, 160) end, case when src.locale = 'cy' then left(ttl, 160) end,
                case when src.locale = 'en' then left(r ->> 'summary', 300) end, case when src.locale = 'cy' then left(r ->> 'summary', 300) end,
                src.default_category, (r ->> 'starts_at')::timestamptz,
                case when (r ->> 'ends_at')::timestamptz >= (r ->> 'starts_at')::timestamptz then (r ->> 'ends_at')::timestamptz end,
                coalesce((r ->> 'all_day')::boolean, false),
                coalesce(nullif(r ->> 'recurrence', '')::event_recurrence, 'none'),
                case when coalesce(nullif(r ->> 'recurrence', ''), 'none') <> 'none'
                      and (r ->> 'recurrence_until')::date >= (r ->> 'starts_at')::timestamptz::date
                     then (r ->> 'recurrence_until')::date end,
                left(r ->> 'venue', 160), comm,
                case when r ->> 'link' ~* '^https://[^\s<>"]+$' and char_length(r ->> 'link') <= 500 then r ->> 'link' end,
                case when coalesce((r ->> 'cancelled')::boolean, false) then 'cancelled'::event_status else 'scheduled'::event_status end,
                case when hold then 'awaiting_approval'::event_moderation else 'published'::event_moderation end, null,
                src.id, left(r ->> 'ref', 300), case when r ->> 'link' ~* '^https?://[^\s<>"]+$' then left(r ->> 'link', 1000) end,
                src.name, case when hold then null else now() end, 'genuine')
        on conflict (source_id, source_ref) do update set
          title_en = excluded.title_en, title_cy = excluded.title_cy, summary_en = excluded.summary_en, summary_cy = excluded.summary_cy,
          starts_at = excluded.starts_at, ends_at = excluded.ends_at, all_day = excluded.all_day,
          recurrence = excluded.recurrence, recurrence_until = excluded.recurrence_until,
          venue_name = excluded.venue_name, community_id = coalesce(e.community_id, excluded.community_id),
          ticket_url = excluded.ticket_url, source_url = excluded.source_url, status = excluded.status
          where not e.edited_by_staff and e.moderation in ('published', 'awaiting_approval')
            and (e.title_en, e.title_cy, e.summary_en, e.starts_at, e.ends_at, e.recurrence, e.recurrence_until, e.venue_name, e.status)
                is distinct from (excluded.title_en, excluded.title_cy, excluded.summary_en, excluded.starts_at, excluded.ends_at,
                                  excluded.recurrence, excluded.recurrence_until, excluded.venue_name, excluded.status)
        returning e.id, (xmax = 0), e.moderation::text into new_id, was_insert, cur_status;
        if new_id is null then continue; end if;
        if was_insert then
          added := added + 1;
          if cur_status = 'awaiting_approval' then
            held := held + 1;
            insert into moderation_queue (content_kind, event_id, reasons, origin)
            values ('event', new_id, array[case when src.publish_mode = 'review' then 'feed:review' else 'feed:review_term' end], 'genuine');
          end if;
        else
          updated := updated + 1;
        end if;
      end if;
      new_id := null;
    end loop;
  end if;

  update feed_sources set
    last_fetched_at = now(), last_status = st,
    last_error = case when st = 'error' then left(coalesce(p_result ->> 'error', 'Unknown error'), 500) end,
    last_item_count = case when st = 'ok' then fetched else last_item_count end,
    etag = case when st = 'ok' then left(p_result ->> 'etag', 300) else etag end,
    last_modified = case when st = 'ok' then left(p_result ->> 'last_modified', 100) else last_modified end,
    consecutive_failures = case when st = 'error' then consecutive_failures + 1 else 0 end,
    -- Circuit breaker: a feed that keeps failing is paused until an administrator looks at it.
    active = case when st = 'error' and consecutive_failures + 1 >= app.setting_int('feeds.pause_after_failures', 10) then false else active end
  where id = src.id;

  insert into feed_runs (source_id, trigger, status, fetched, added, updated, held, skipped, error)
  values (src.id, trig, st, fetched, added, updated, held, skipped,
          case when st = 'error' then left(coalesce(p_result ->> 'error', 'Unknown error'), 500) end);
  delete from feed_runs where created_at < now() - make_interval(days => app.setting_int('feeds.run_log_days', 30));
  return jsonb_build_object('status', st, 'fetched', fetched, 'added', added, 'updated', updated, 'held', held, 'skipped', skipped);
end $$;
revoke execute on function public.feeds_ingest(uuid, jsonb, text) from public;
grant execute on function public.feeds_ingest(uuid, jsonb, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Configuration and starting sources
-- ---------------------------------------------------------------------------
insert into public.site_settings (key, value, is_public, description) values
  ('updates.news_days', '30', true, 'Days a news item stays on the Community updates list'),
  ('updates.homepage_alerts_max', '3', true, 'Most alerts shown on the homepage at once'),
  ('events.max_range_days', '92', true, 'Longest date range the What''s On calendar loads at once'),
  ('events.max_days_ahead', '400', true, 'How far ahead members can list an event'),
  ('events.max_active_per_member', '15', false, 'Upcoming events one member can have listed'),
  ('events.flagged_terms', '[]', false, 'Words that send a submitted event to a moderator'),
  ('feeds.max_items_per_run', '100', false, 'Most items stored from one feed in one run'),
  ('feeds.alert_hours', '48', false, 'Hours an alert from a feed stays up'),
  ('feeds.pause_after_failures', '10', false, 'Failed runs in a row before a feed is paused'),
  ('feeds.run_log_days', '30', false, 'Days the feed run log is kept'),
  ('feeds.island_terms', '["Anglesey", "Ynys Môn", "Sir Fôn", "Isle of Anglesey"]', false,
   'Words that mark an item as about the island when a feed only keeps local items'),
  ('feeds.review_terms', '["sexual", "rape", "murder", "suicide", "indecent", "abuse"]', false,
   'Words that hold a feed item for a moderator even when its feed publishes automatically')
on conflict (key) do nothing;

-- Members' events need a moderator until the owner changes this.
update public.site_settings
   set value = jsonb_set(value, '{module_approval,event}', 'true')
 where key = 'moderation.policy' and not (value -> 'module_approval' ? 'event');

insert into public.feature_flags (key, enabled, description) values
  ('module.events', true, 'What''s On: event listings and member submissions'),
  ('module.updates', true, 'Community updates: announcements, news and alerts'),
  ('module.feeds', true, 'Feed bots may run (automatic runs also need switching on in Admin → News and events)')
on conflict (key) do nothing;

insert into public.feed_sources (name, kind, url, content, publish_mode, excerpt_chars, require_local_match, homepage_alerts,
                                 fetch_every_minutes, licence, notes) values
  ('Met Office – Wales warnings', 'rss', 'https://www.metoffice.gov.uk/public/data/PWSCache/WarningsRSS/Region/wl',
   'alerts', 'auto', 300, false, true, 30, 'Met Office RSS, headline and summary with a link back',
   'Weather warnings for Wales. Covers the whole region, so check the link for the areas affected.'),
  ('BBC News – North West Wales', 'rss', 'https://feeds.bbci.co.uk/news/wales/north_west_wales/rss.xml',
   'news', 'auto', 200, true, false, 60, 'BBC RSS terms: headline, summary and link only',
   'Regional feed; only stories that mention a place on Anglesey are kept.'),
  ('North Wales Live – Anglesey', 'rss', 'https://www.dailypost.co.uk/all-about/anglesey?service=rss',
   'news', 'auto', 200, false, false, 60, 'Publisher RSS: headline, summary and link only',
   'Anglesey stories from North Wales Live (Daily Post).')
on conflict (url) do nothing;
