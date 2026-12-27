-- What's On from organisers' own web pages, part 2 of 2.
--   * feed_sources.reader says how a 'page' feed is read. permission records whether the
--     organiser allows it: a source that still needs a yes cannot be switched on.
--   * feeds_ingest also keeps a price and an event type, skips an event another source
--     already lists, and takes down events the organiser has dropped.
--   * admin_decide_events approves or turns down several waiting events at once.

alter table public.feed_sources drop constraint feed_kind_matches_content;
alter table public.feed_sources
  add constraint feed_kind_matches_content check ((kind in ('ical', 'page')) = (content = 'events')),
  add column reader text check (reader in ('schema', 'cadw', 'ucheldre')),
  add column permission text not null default 'open' check (permission in ('open', 'needed', 'granted')),
  add column permission_note text check (permission_note is null or char_length(permission_note) <= 500),
  add constraint feed_page_has_reader check ((kind = 'page') = (reader is not null)),
  add constraint feed_needs_permission check (permission <> 'needed' or not active),
  add constraint feed_permission_recorded check (permission <> 'granted' or char_length(trim(coalesce(permission_note, ''))) >= 5);

-- When a feed stopped listing the event; empty while it is still listed.
alter table public.events add column missing_since timestamptz;

create or replace function public.feeds_due(p_secret text default null, p_source uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin() or app.feed_secret_ok(p_secret), 'Not allowed');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'url', url, 'content', content, 'reader', reader, 'excerpt_chars', excerpt_chars,
                                        'require_local_match', require_local_match, 'etag', etag, 'last_modified', last_modified))
      from feed_sources
     where case when p_source is not null then id = p_source and app.is_admin()
                else active and (last_fetched_at is null or last_fetched_at + make_interval(mins => fetch_every_minutes) <= now() + interval '1 minute')
           end), '[]');
end $$;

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
  seen text[] := '{}';
  gone integer := 0;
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
        -- The same event from another feed or a member: keep the first one.
        if not exists (select 1 from events mine where mine.source_id = src.id and mine.source_ref = left(r ->> 'ref', 300))
           and exists (select 1 from events o
                    where o.source_id is distinct from src.id and o.moderation in ('published', 'awaiting_approval')
                      and lower(ttl) in (lower(o.title_en), lower(o.title_cy))
                      and (o.starts_at at time zone 'Europe/London')::date = ((r ->> 'starts_at')::timestamptz at time zone 'Europe/London')::date) then
          skipped := skipped + 1; continue;
        end if;
        insert into events as e (title_en, title_cy, summary_en, summary_cy, category, starts_at, ends_at, all_day, recurrence,
                                 recurrence_until, venue_name, community_id, ticket_url, price_text, is_free, status, moderation, submitted_by,
                                 source_id, source_ref, source_url, source_name, published_at, origin)
        values (case when src.locale = 'en' then left(ttl, 160) end, case when src.locale = 'cy' then left(ttl, 160) end,
                case when src.locale = 'en' then left(r ->> 'summary', 300) end, case when src.locale = 'cy' then left(r ->> 'summary', 300) end,
                coalesce((select c from unnest(enum_range(null::event_category)) c where c::text = r ->> 'category'), src.default_category), (r ->> 'starts_at')::timestamptz,
                case when (r ->> 'ends_at')::timestamptz >= (r ->> 'starts_at')::timestamptz then (r ->> 'ends_at')::timestamptz end,
                coalesce((r ->> 'all_day')::boolean, false),
                coalesce(nullif(r ->> 'recurrence', '')::event_recurrence, 'none'),
                case when coalesce(nullif(r ->> 'recurrence', ''), 'none') <> 'none'
                      and (r ->> 'recurrence_until')::date >= (r ->> 'starts_at')::timestamptz::date
                     then (r ->> 'recurrence_until')::date end,
                left(r ->> 'venue', 160), comm,
                case when r ->> 'link' ~* '^https://[^\s<>"]+$' and char_length(r ->> 'link') <= 500 then r ->> 'link' end,
                nullif(left(trim(r ->> 'price'), 80), ''), coalesce((r ->> 'free')::boolean, false),
                case when coalesce((r ->> 'cancelled')::boolean, false) then 'cancelled'::event_status else 'scheduled'::event_status end,
                case when hold then 'awaiting_approval'::event_moderation else 'published'::event_moderation end, null,
                src.id, left(r ->> 'ref', 300), case when r ->> 'link' ~* '^https?://[^\s<>"]+$' then left(r ->> 'link', 1000) end,
                src.name, case when hold then null else now() end, 'genuine')
        on conflict (source_id, source_ref) do update set
          title_en = excluded.title_en, title_cy = excluded.title_cy, summary_en = excluded.summary_en, summary_cy = excluded.summary_cy,
          starts_at = excluded.starts_at, ends_at = excluded.ends_at, all_day = excluded.all_day,
          recurrence = excluded.recurrence, recurrence_until = excluded.recurrence_until,
          venue_name = excluded.venue_name, community_id = coalesce(e.community_id, excluded.community_id),
          ticket_url = excluded.ticket_url, price_text = excluded.price_text, is_free = excluded.is_free, source_url = excluded.source_url, status = excluded.status
          where not e.edited_by_staff and e.moderation in ('published', 'awaiting_approval')
            and (e.title_en, e.title_cy, e.summary_en, e.starts_at, e.ends_at, e.recurrence, e.recurrence_until, e.venue_name, e.price_text, e.is_free, e.status)
                is distinct from (excluded.title_en, excluded.title_cy, excluded.summary_en, excluded.starts_at, excluded.ends_at,
                                  excluded.recurrence, excluded.recurrence_until, excluded.venue_name, excluded.price_text, excluded.is_free, excluded.status)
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

    if src.content = 'events' then
      seen := array(select left(value ->> 'ref', 300) from jsonb_array_elements(coalesce(p_result -> 'items', '[]')) where value ->> 'ref' is not null);
      -- Nobody needs to approve an event that is already over.
      delete from events where source_id = src.id and moderation = 'awaiting_approval' and recurrence = 'none'
         and coalesce(ends_at, starts_at) < now() - interval '1 day';
      update events set missing_since = null,
             moderation = case when moderation = 'removed' then 'published'::event_moderation else moderation end,
             moderation_note = case when moderation = 'removed' then null else moderation_note end
       where source_id = src.id and source_ref = any (seen) and missing_since is not null and not edited_by_staff;
      -- An organiser who drops an event takes it off their page. Only a complete read
      -- counts, and the event has to stay missing, so one bad read hides nothing.
      if coalesce((p_result ->> 'complete')::boolean, false) then
        delete from events where source_id = src.id and source_ref <> all (seen) and moderation = 'awaiting_approval'
           and not edited_by_staff and missing_since < now() - make_interval(hours => app.setting_int('feeds.event_missing_hours', 36));
        update events set moderation = 'removed', featured = false, moderation_note = 'No longer listed by the organiser'
         where source_id = src.id and source_ref <> all (seen) and moderation = 'published' and starts_at > now()
           and not edited_by_staff and missing_since < now() - make_interval(hours => app.setting_int('feeds.event_missing_hours', 36));
        get diagnostics gone = row_count;
        update events set missing_since = now()
         where source_id = src.id and source_ref <> all (seen) and moderation in ('published', 'awaiting_approval')
           and starts_at > now() and missing_since is null and not edited_by_staff;
      end if;
    end if;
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
  return jsonb_build_object('status', st, 'fetched', fetched, 'added', added, 'updated', updated, 'held', held, 'skipped', skipped, 'gone', gone);
end $$;

-- Up to 100 waiting feed events at once. Each goes through moderation_decide, so it is
-- recorded in the same way as a decision made one at a time.
create or replace function public.admin_decide_events(p_add uuid[], p_leave uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  q record;
  added integer := 0;
  left_out integer := 0;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(cardinality(p_add) + cardinality(p_leave) between 1 and 100, 'Choose between 1 and 100 events');
  perform app.require(not p_add && p_leave, 'An event can''t be both added and left out');
  for q in select m.id, m.event_id from moderation_queue m join events e on e.id = m.event_id
            where m.status = 'pending' and e.submitted_by is null and m.event_id = any (p_add || p_leave)
  loop
    if q.event_id = any (p_add) then
      perform moderation_decide(q.id, 'approved', null);
      added := added + 1;
    else
      perform moderation_decide(q.id, 'rejected', 'Left out of What''s On');
      left_out := left_out + 1;
    end if;
  end loop;
  return jsonb_build_object('added', added, 'left_out', left_out);
end $$;
revoke execute on function public.admin_decide_events(uuid[], uuid[]) from public, anon;
grant execute on function public.admin_decide_events(uuid[], uuid[]) to authenticated;

insert into public.site_settings (key, value, is_public, description) values
  ('feeds.event_missing_hours', '36', false, 'Hours an event must be missing from its organiser''s page before it is taken down')
on conflict (key) do nothing;

-- Cadw's website text is under the Open Government Licence. The Ucheldre Centre has not
-- been asked yet, so its programme stays off until an administrator records a yes.
insert into public.feed_sources (name, kind, reader, url, content, publish_mode, excerpt_chars, default_category, fetch_every_minutes,
                                 active, permission, licence, notes) values
  ('Cadw', 'page', 'cadw', 'https://cadw.gov.wales/visit/whats-on/find-a-cadw-event', 'events', 'review', 0, 'culture', 1440,
   true, 'open', 'Open Government Licence. Crown copyright, Cadw',
   'Covers all of Wales; only events at Cadw''s sites on Anglesey are kept.'),
  ('Canolfan Ucheldre Centre', 'page', 'ucheldre', 'https://ucheldre.org/all-events/', 'events', 'review', 0, 'arts', 1440,
   false, 'needed', null, 'Films, broadcasts, concerts, theatre, workshops and exhibitions in Holyhead. Title, date and link only.')
on conflict (url) do nothing;

-- Dates checked by hand on each organiser's own website on 27 December 2026. They wait for
-- an administrator like any other event found for the site.
with found (title_en, title_cy, category, starts_at, ends_at, all_day, venue, community, organiser, url) as (values
  ('North Wales Football: History and Visual Identity (talk by Beth Jones)', 'Pêl-droed Gogledd Cymru: Hanes a Hunaniaeth Gweledol (sgwrs gan Beth Jones)', 'culture',
   '2027-01-15 19:00', null, false, 'Oriel Môn', 'llangefni', 'Anglesey Antiquarian Society', 'https://www.hanesmon.org.uk/aaswp/meetings-2026-2027/'),
  (null, 'R.S., Celf Gymreig, a’r ‘Meistr Olaf’ (sgwrs gan yr Athro Jason Walford Davies)', 'culture',
   '2027-02-19 19:00', null, false, 'Oriel Môn', 'llangefni', 'Anglesey Antiquarian Society', 'https://www.hanesmon.org.uk/aaswp/meetings-2026-2027/'),
  ('Fishistory: herrings and Anglesey (talk by Dr Alec Moore)', null, 'culture',
   '2027-03-19 19:00', null, false, 'Oriel Môn', 'llangefni', 'Anglesey Antiquarian Society', 'https://www.hanesmon.org.uk/aaswp/meetings-2026-2027/'),
  ('Tre’r Ddol: The story of a house and a family (talk)', null, 'culture',
   '2027-04-16 19:00', null, false, 'Oriel Môn', 'llangefni', 'Anglesey Antiquarian Society', 'https://www.hanesmon.org.uk/aaswp/meetings-2026-2027/'),
  ('Dirwest: The Temperance Movement on Anglesey (talk by Dr Sylvia Pinches)', null, 'culture',
   '2027-05-21 19:00', null, false, 'Oriel Môn', 'llangefni', 'Anglesey Antiquarian Society', 'https://www.hanesmon.org.uk/aaswp/meetings-2026-2027/'),
  ('Anglesey Half Marathon and 10k', null, 'sport',
   '2027-05-23 00:00', null, true, 'Mona', null, 'Always Aim High Events', 'https://alwaysaimhighevents.com/events/anglesey-half-marathon-and-10k'),
  ('Gottwood Festival', null, 'festival',
   '2027-06-10 00:00', '2027-06-13 23:59', true, null, null, 'Gottwood', 'https://www.gottwood.co.uk/'),
  ('Anglesey Show', 'Sioe Môn', 'festival',
   '2027-08-10 00:00', '2027-08-11 23:59', true, 'Anglesey Showground, Gwalchmai', 'trewalchmai', 'Anglesey Agricultural Society', 'https://www.angleseyshow.org.uk/anglesey-show'),
  ('Tour de Môn', 'Tour de Môn', 'sport',
   '2027-08-22 00:00', null, true, null, 'holyhead', 'Always Aim High Events', 'https://alwaysaimhighevents.com/events/tour-de-mon')
), added as (
  insert into public.events (title_en, title_cy, category, starts_at, ends_at, all_day, venue_name, community_id, organiser_name, organiser_url,
                             source_name, source_url, moderation, submitted_by, origin)
  select title_en, title_cy, category::public.event_category, starts_at::timestamp at time zone 'Europe/London', ends_at::timestamp at time zone 'Europe/London',
         all_day, venue, (select id from public.communities c where c.slug = community), organiser, url, organiser, url, 'awaiting_approval', null, 'genuine'
    from found
  returning id
)
insert into public.moderation_queue (content_kind, event_id, reasons, origin)
select 'event', id, array['feed:review'], 'genuine' from added;
