-- Môn Connect – "Book a table" links for Eat & Drink.
--
--   * place_bookings: one row per place whose own website we know. It holds the website, the
--     booking page and what the last check found. The public sees a link only through
--     bookable_places(), and only when it is confirmed or an administrator set it.
--   * The check-bookings Edge Function reads each business's own website (never the booking
--     services' sites) and reports back through booking_save. A link must belong to that exact
--     place: its postcode has to be on the site, or an administrator or our own research has
--     matched the two. Anything less waits for an administrator.
--   * Anything an administrator sets by hand (a link, or "never show one") is kept: later
--     checks record what they find but don't change it.
--   * Scheduling follows the news bots: pg_cron asks the function to check whichever places are
--     due. The shared secret is generated here or when an administrator switches it on.

create table public.place_bookings (
  place_id uuid primary key references public.places (id) on delete cascade,
  website text check (website is null or (website ~* '^https?://[^\s<>"]+$' and char_length(website) <= 300)),
  booking_url text check (booking_url is null or (booking_url ~* '^https://[^\s<>"]+$' and char_length(booking_url) <= 600)),
  -- auto: checks decide. manual: an administrator decided; booking_url null means "never show one".
  mode text not null default 'auto' check (mode in ('auto', 'manual')),
  status text not null default 'unchecked'
    check (status in ('unchecked', 'live', 'none', 'review', 'unreachable', 'blocked')),
  -- The website has been matched to this place: by its postcode, or by hand.
  matched text check (matched is null or matched in ('postcode', 'hand')),
  candidates jsonb not null default '[]' check (jsonb_typeof(candidates) = 'array'),
  last_result text check (last_result is null or char_length(last_result) <= 40),
  misses integer not null default 0,
  checked_at timestamptz,
  next_check_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint place_bookings_live_has_url check (status <> 'live' or booking_url is not null)
);
create index place_bookings_due_idx on public.place_bookings (next_check_at);
create trigger place_bookings_touch before update on public.place_bookings
  for each row execute function app.touch_updated_at();

alter table public.place_bookings enable row level security;
create policy place_bookings_admin_read on public.place_bookings for select to authenticated using (app.is_admin());
revoke all on public.place_bookings from anon, authenticated;
grant select on public.place_bookings to authenticated;

insert into public.site_settings (key, value, is_public, description) values
  ('bookings.check_days', '7', false, 'How many days between checks of each Eat & Drink website for a booking page'),
  ('bookings.batch', '10', false, 'How many Eat & Drink websites one booking check reads'),
  ('bookings.max_misses', '2', false, 'How many checks in a row can fail to find a booking link before it stops being shown')
on conflict (key) do nothing;
insert into public.feature_flags (key, enabled, description) values
  ('eat_drink.book_a_table', true, 'Show "Book a table" links on Eat & Drink listings')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Public read
-- ---------------------------------------------------------------------------
create or replace function public.bookable_places() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(b.place_id, b.booking_url), '{}')
    from place_bookings b join places p on p.id = b.place_id
   where p.active and not p.hidden and p.kind = 'eat_drink'
     and b.booking_url is not null and (b.mode = 'manual' or b.status = 'live')
     and coalesce((select enabled from feature_flags where key = 'eat_drink.book_a_table'), false)
$$;
grant execute on function public.bookable_places() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The schedule (private, like the news bots' schedule)
-- ---------------------------------------------------------------------------
create table app.booking_schedule (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  function_url text,
  secret text,
  changed_by uuid,
  changed_at timestamptz
);
alter table app.booking_schedule enable row level security;
revoke all on app.booking_schedule from public;
insert into app.booking_schedule (id) values (true);

create or replace function app.booking_secret_ok(p_secret text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled and secret is not null and p_secret is not null and secret = p_secret
                     from app.booking_schedule), false)
$$;

-- The website to read: the one kept here, else the place's own, else its business page's.
create or replace function app.booking_website(p public.places, b public.place_bookings) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(b.website, p.website,
                  (select o.website from organisations o where o.id = p.organisation_id and o.directory_status = 'published'))
$$;

create or replace function app.bookings_due_ids(p_limit integer) returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from places p left join place_bookings b on b.place_id = p.id
   where p.kind = 'eat_drink' and p.active and not p.hidden
     and app.booking_website(p, b) is not null
     and (b.place_id is null or b.next_check_at <= now())
   order by b.next_check_at nulls first limit p_limit
$$;

create or replace function app.run_booking_checks() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  s app.booking_schedule;
begin
  select * into s from app.booking_schedule;
  if not s.enabled or s.function_url is null
     or not coalesce((select enabled from feature_flags where key = 'eat_drink.book_a_table'), false)
     or not exists (select 1 from app.bookings_due_ids(1)) then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 140000)'
    using s.function_url, jsonb_build_object('Content-Type', 'application/json', 'x-booking-secret', s.secret);
end $$;
revoke execute on function app.run_booking_checks() from public;

create or replace function public.admin_set_booking_schedule(p_enabled boolean, p_function_url text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  if p_enabled then
    perform app.require(app.scheduling_available(), 'Automatic checks need the pg_cron and pg_net extensions on this database');
    perform app.require(coalesce(p_function_url, '') ~ '^https://[a-z0-9.-]+/functions/v1/check-bookings$', 'That is not the check-bookings function address');
    update app.booking_schedule set enabled = true, function_url = p_function_url,
           secret = encode(extensions.gen_random_bytes(32), 'hex'), changed_by = auth.uid(), changed_at = now() where id;
    execute $cron$select cron.schedule('mon-connect-bookings', '25 * * * *', 'select app.run_booking_checks()')$cron$;
  else
    update app.booking_schedule set enabled = false, secret = null, changed_by = auth.uid(), changed_at = now() where id;
    if app.scheduling_available() then
      execute $cron$select cron.unschedule(jobid) from cron.job where jobname = 'mon-connect-bookings'$cron$;
    end if;
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'booking_schedule', 'booking_schedule', 'bookings', jsonb_build_object('enabled', p_enabled), 'Automatic booking link checks');
  return public.admin_bookings_status();
end $$;

create or replace function public.admin_bookings_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s app.booking_schedule;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select * into s from app.booking_schedule;
  return (
    select jsonb_build_object(
      'scheduling_available', app.scheduling_available(), 'enabled', s.enabled,
      'shown', count(*) filter (where b.booking_url is not null and (b.mode = 'manual' or b.status = 'live')),
      'review', count(*) filter (where b.mode = 'auto' and b.status = 'review'),
      'none', count(*) filter (where b.mode = 'auto' and b.status = 'none'),
      'unread', count(*) filter (where b.mode = 'auto' and b.status in ('unreachable', 'blocked')),
      'no_website', count(*) filter (where app.booking_website(p, b) is null and coalesce(b.mode, 'auto') = 'auto'),
      'total', count(*),
      'due', (select count(*) from app.bookings_due_ids(1000)),
      'last_check', max(b.checked_at))
      from places p left join place_bookings b on b.place_id = p.id
     where p.kind = 'eat_drink' and p.active and not p.hidden);
end $$;

-- ---------------------------------------------------------------------------
-- What the Edge Function reads and writes
-- ---------------------------------------------------------------------------
create or replace function public.bookings_due(p_secret text default null, p_place uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin() or app.booking_secret_ok(p_secret), 'Not allowed');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'postcode', p.postcode, 'website', app.booking_website(p, b),
                                        'booking_url', b.booking_url, 'matched', b.matched))
      from places p left join place_bookings b on b.place_id = p.id
     where p.kind = 'eat_drink' and app.booking_website(p, b) is not null
       and case when p_place is not null then p.id = p_place
                else p.id in (select app.bookings_due_ids(least(app.setting_int('bookings.batch', 10), 25))) end), '[]');
end $$;

-- p_result: {website, result, url, matched, candidates}. result is one of
--   found        a booking link that belongs to this place
--   none         the site was read and takes no online table bookings
--   unsure       a possible link, but not certain it is this place, or more than one
--   changed      the site used to show this place's postcode and no longer does: hide at once
--   unreachable  the site didn't answer;  blocked  it asks automated readers to stay out
create or replace function public.booking_save(p_place uuid, p_result jsonb, p_secret text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  b place_bookings;
  p places;
  res text := p_result ->> 'result';
  url text := nullif(p_result ->> 'url', '');
  was_live boolean;
  max_misses integer := greatest(app.setting_int('bookings.max_misses', 2), 1);
  days integer := greatest(app.setting_int('bookings.check_days', 7), 1);
  new_status text;
begin
  perform app.require(app.is_admin() or app.booking_secret_ok(p_secret), 'Not allowed');
  perform app.require(coalesce(res in ('found', 'none', 'unsure', 'changed', 'unreachable', 'blocked'), false), 'Unknown result');
  perform app.require(res <> 'found' or coalesce(url ~* '^https://[^\s<>"]+$', false), 'A found link needs an https address');
  select * into p from places where id = p_place and kind = 'eat_drink';
  perform app.require(found, 'Place not found');
  insert into place_bookings (place_id) values (p_place) on conflict (place_id) do nothing;
  select * into b from place_bookings where place_id = p_place for update;
  -- The website changed while the check was running: throw the result away and check again.
  if app.booking_website(p, b) is distinct from p_result ->> 'website' then
    return 'stale';
  end if;

  if b.mode = 'manual' then
    update place_bookings set last_result = res, checked_at = now(), next_check_at = now() + make_interval(days => days) where place_id = p_place;
    return 'manual';
  end if;

  was_live := b.status = 'live';
  new_status := case res
    when 'found' then 'live'
    when 'changed' then 'review'
    else case when was_live and b.misses + 1 < max_misses then 'live'
              else case res when 'unsure' then 'review' else res end end end;
  update place_bookings set
    status = new_status,
    booking_url = case when res = 'found' then url when res = 'none' and new_status <> 'live' then null else b.booking_url end,
    matched = case when res = 'changed' then null when p_result ->> 'matched' = 'postcode' then 'postcode' else b.matched end,
    candidates = case when jsonb_typeof(p_result -> 'candidates') = 'array' and jsonb_array_length(p_result -> 'candidates') <= 10
                      then p_result -> 'candidates' else '[]' end,
    last_result = res,
    misses = case when res = 'found' then 0 else b.misses + 1 end,
    checked_at = now(),
    -- A link that has just gone missing is looked at again the next day.
    next_check_at = now() + case when was_live and res <> 'found' and new_status = 'live' then interval '1 day' else make_interval(days => days) end
  where place_id = p_place;
  return new_status;
end $$;

-- An administrator's choice: 'link' (show this address), 'never', or 'auto' (let the checks
-- decide, optionally with the website to read).
create or replace function public.admin_set_booking(p_place uuid, p_choice text, p_website text default null, p_url text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  site text := nullif(trim(coalesce(p_website, '')), '');
  link text := nullif(trim(coalesce(p_url, '')), '');
  old place_bookings;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(coalesce(p_choice in ('link', 'never', 'auto'), false), 'Unknown choice');
  perform app.require(exists (select 1 from places where id = p_place and kind = 'eat_drink'), 'Place not found');
  perform app.require(site is null or site ~* '^https?://[^\s<>"]+$', 'The website must start with https:// or http://');
  perform app.require(p_choice <> 'link' or coalesce(link ~* '^https://[^\s<>"]+$', false), 'The booking link must start with https://');
  select * into old from place_bookings where place_id = p_place;
  insert into place_bookings as b (place_id, website, booking_url, mode, matched)
  values (p_place, site, case when p_choice = 'link' then link end, case when p_choice = 'auto' then 'auto' else 'manual' end,
          case when site is not null then 'hand' end)
  on conflict (place_id) do update set
    website = excluded.website, booking_url = excluded.booking_url, mode = excluded.mode, matched = excluded.matched,
    status = 'unchecked', candidates = '[]', misses = 0, last_result = null, next_check_at = now();
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
  values (auth.uid(), 'set_booking_link', 'places', p_place::text,
          case when old.place_id is not null then jsonb_build_object('website', old.website, 'booking_url', old.booking_url, 'mode', old.mode) end,
          jsonb_build_object('website', site, 'booking_url', link, 'choice', p_choice), 'Book a table link');
end $$;

create or replace function public.admin_bookings_list(p_show text default 'shown', p_query text default null, p_limit integer default 25) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  q text := nullif(trim(coalesce(p_query, '')), '');
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(p_show in ('all', 'shown', 'review', 'none', 'unread', 'no_website'), 'Unknown filter');
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.name) from (
      select p.id, p.name, p.address, p.postcode, app.booking_website(p, b) as website, b.booking_url,
             coalesce(b.mode, 'auto') as mode, coalesce(b.status, 'unchecked') as status, b.last_result,
             coalesce(b.candidates, '[]') as candidates, b.checked_at
        from places p left join place_bookings b on b.place_id = p.id
       where p.kind = 'eat_drink' and p.active and not p.hidden
         and (q is null or position(lower(q) in lower(p.name)) > 0)
         and case p_show
               when 'all' then true
               when 'shown' then b.booking_url is not null and (b.mode = 'manual' or b.status = 'live')
               when 'review' then b.mode = 'auto' and b.status = 'review'
               when 'none' then b.mode = 'auto' and b.status = 'none'
               when 'unread' then b.mode = 'auto' and b.status in ('unreachable', 'blocked')
               else app.booking_website(p, b) is null and coalesce(b.mode, 'auto') = 'auto' end
       order by p.name limit least(greatest(p_limit, 1), 300)) x), '[]');
end $$;

revoke execute on function public.admin_set_booking_schedule(boolean, text), public.admin_bookings_status(),
  public.bookings_due(text, uuid), public.booking_save(uuid, jsonb, text),
  public.admin_set_booking(uuid, text, text, text), public.admin_bookings_list(text, text, integer) from public, anon;
grant execute on function public.admin_set_booking_schedule(boolean, text), public.admin_bookings_status(),
  public.admin_set_booking(uuid, text, text, text), public.admin_bookings_list(text, text, integer) to authenticated;
-- The scheduled run has no signed-in user: these two check the secret themselves.
grant execute on function public.bookings_due(text, uuid), public.booking_save(uuid, jsonb, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The first links: found on each business's own website on 23 December 2026 and matched to the
-- listing by hand. Businesses without online booking are included so the checks can spot it if
-- they start. Places are named by their Food Standards Agency number.
-- ---------------------------------------------------------------------------
insert into public.place_bookings (place_id, status, website, booking_url, matched)
select p.id, s.status, s.website, s.booking_url, 'hand'
  from (values
  ('315809', 'live', 'https://www.thetavernonthebay.co.uk/', 'https://www.sevenrooms.com/explore/thetavernonthebay/reservations/create/search'), -- Tavern on the Bay
  ('430461', 'live', 'https://dylansrestaurant.co.uk/restaurant/locations/menai-bridge', 'https://dylansrestaurant.co.uk/restaurant/book-a-table'), -- Dylan's
  ('457366', 'live', 'https://www.oystercatcheranglesey.co.uk/', 'https://www.oystercatcheranglesey.co.uk/book-a-table/'), -- The Oyster Catcher
  ('372131', 'live', 'https://sosbanandtheoldbutchers.com/', 'https://sosbanandtheoldbutchers.com/booking.html'), -- Sosban The Old Butchers
  ('988561', 'live', 'https://www.catch22anglesey.co.uk/', 'https://www.sevenrooms.com/explore/catch22anglesey/reservations/create/search/'), -- Catch 22
  ('90193', 'live', 'https://www.white-eagle.co.uk/', 'https://www.white-eagle.co.uk/book-a-table/'), -- White Eagle
  ('911944', 'live', 'https://themidlandtapas.com/', 'https://themidlandtapas.com/bookings-2'), -- The Midland Tapas and Wine Bar
  ('64367', 'live', 'https://www.shipinnredwharfbay.co.uk/', 'https://www.shipinnredwharfbay.co.uk/book'), -- The Ship Inn
  ('64076', 'live', 'https://www.theboathouseanglesey.com/', 'https://www.theboathouseanglesey.com/reservations'), -- The Old Boathouse
  ('116472', 'live', 'https://www.inncollectiongroup.com/bulls-head-inn/restaurant/', 'https://events-widget.liveres.co.uk/widget.html?siteId=ce2dbd3e-a14f-401f-bcf2-8fe694b2f0f1&stylingURL=n1y8G'), -- The Bull
  ('116442', 'live', 'https://bulkeleyhotel.co.uk/dining', 'https://bulkeleyhotel.co.uk/book-table'), -- Bulkeley Hotel
  ('132839', 'live', 'https://theseacroft.pub/', 'https://theseacroft.pub/booking/book-a-table/'), -- The Seacroft
  ('91992', 'live', 'https://www.oceansedgerestaurant.co.uk/', 'https://www.oceansedgerestaurant.co.uk/book'), -- Ocean's Edge
  ('119257', 'live', 'https://www.robinsonsbrewery.com/pubs/gazelle-hotel-menai-bridge/', 'https://web.dojo.app/create_booking/vendor/Q9N8hKHZbbu9-53aXaJbOTkLa-t_SJ6I5oRQxMoYX0Y_restaurant'), -- The Gazelle Hotel
  ('1532605', 'live', 'https://freckledangel.com/', 'https://booking.resdiary.com/widget/Standard/FreckledAngel/32291'), -- Freckled Angel
  ('1849115', 'live', 'https://feastbrothers.co.uk/', 'https://feastbrothers.co.uk/book-a-table'), -- Feast Brothers
  ('64783', 'live', 'https://thebreezehill.co.uk/', 'https://app.tableo.com/r/1rwpclO'), -- Breeze Hill Hotel
  ('118865', 'live', 'https://www.chefandbrewer.com/pubs/gwynedd/victoria-hotel', 'https://www.chefandbrewer.com/pubs/gwynedd/victoria-hotel/book'), -- Victoria Hotel
  ('90250', 'live', 'https://www.trearddurbayhotel.co.uk/', 'https://www.trearddurbayhotel.co.uk/?modal=booking'), -- Trearddur Bay Hotel
  ('188350', 'live', 'http://www.liverpoolarms.co.uk/', 'https://togo.uk.com/makebookingv2.aspx?venueid=2053&nv=true'), -- Liverpool Arms Hotel, Beaumaris
  ('94535', 'live', 'https://gadlys.co.uk/index.php/bay-view-restaurant-bar/', 'https://masterdiary.co.uk/book'), -- Gadlys Hotel
  ('118758', 'live', 'https://www.anglesey-arms.co.uk/', 'https://www.anglesey-arms.co.uk/?modal=booking'), -- Anglesey Arms Hotel
  ('129451', 'none', 'https://www.harrysbistro.com/', null), -- Harry's Bistro: telephone or email only
  ('90268', 'none', 'https://www.thestoresanglesey.com/', null), -- The Stores: telephone or email only
  ('114523', 'none', 'https://www.harbourfrontbistro.co.uk/', null), -- Harbour Front Bistro
  ('578218', 'none', 'https://beachcomberbarandgrill.com/', null), -- Beachcomber
  ('1958967', 'none', 'https://www.tydderw-moelfre.co.uk/en-GB', null), -- Ty Dderw: telephone only
  ('57872', 'none', 'https://www.robinsonsbrewery.com/pubs/kinmel-arms-moelfre/', null), -- Kinmel Arms
  ('315824', 'none', 'https://bishopsgatehotel.co.uk/', null), -- Bishopsgate House: rooms only
  ('466187', 'none', 'https://chateaurhianfa.co.uk/', null), -- Chateau Rhianfa: rooms only
  ('118851', 'none', 'https://www.robinsonsbrewery.com/pubs/bulkeley-arms-menai-bridge/', null), -- Bulkeley Arms: rooms only
  ('457362', 'none', 'https://valleyhotelanglesey.co.uk/', null), -- Valley Hotel: rooms only
  ('405714', 'none', 'http://www.californiahotel.wales/', null), -- California Hotel: rooms only
  ('356573', 'none', 'http://www.ogdllanddona.co.uk/', null), -- Owain Glyndwr
  ('60698', 'none', 'https://www.robinsonsbrewery.com/pubs/pilot-boat-dulas/', null), -- Pilot Boat
  ('528823', 'unchecked', 'https://www.standingstonespubholyhead.co.uk/', null), -- Standing Stones: website known, not read yet
  ('116501', 'none', 'https://www.robinsonsbrewery.com/pubs/george-dragon-beaumaris', null), -- George & Dragon: telephone or email only
  ('116437', 'none', 'https://the-bold-arms.ueniweb.com/', null) -- Bold Arms: telephone only
  ) as s (fsa_ref, status, website, booking_url)
  join public.places p on p.fsa_ref = s.fsa_ref and p.kind = 'eat_drink'
on conflict (place_id) do nothing;

-- Sage Kitchen has no website of its own, only a ResDiary listing, so an administrator decides.
insert into public.place_bookings (place_id, status, candidates)
select id, 'review', '["https://www.dishcult.com/restaurant/SageKitchen"]'
  from public.places where fsa_ref = '691346' and kind = 'eat_drink'
on conflict (place_id) do nothing;

-- Where the news bots already run on a schedule, the booking checks start by themselves.
do $$
declare
  feed app.feed_schedule;
begin
  select * into feed from app.feed_schedule;
  if feed.enabled and feed.function_url is not null and app.scheduling_available() then
    update app.booking_schedule set enabled = true, function_url = replace(feed.function_url, '/fetch-feeds', '/check-bookings'),
           secret = encode(extensions.gen_random_bytes(32), 'hex'), changed_at = now() where id;
    perform cron.schedule('mon-connect-bookings', '25 * * * *', 'select app.run_booking_checks()');
  end if;
end $$;
