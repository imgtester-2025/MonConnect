-- Phase 7 (first part): Travel centre.
--
-- * transport_stops: bus stops, bus stations, railway stations, ferry terminals and taxi ranks
--   on Anglesey and within reach of it (Bangor), from NaPTAN as published on DataMapWales (OGL).
--   Imported by the import-transport Edge Function through admin_import_stops.
-- * rail_stations: the stations that get a live departure board. The board itself comes from
--   the rail-board Edge Function, which calls National Rail's Live Departure Board service
--   with a key kept in a Supabase secret. With no key the board says it is unavailable.
-- * travel_links: official links (ferries, roads and bridges, parking, EV charging, tides),
--   maintained by administrators.
-- Nothing here claims live bus positions: there is no authorised Anglesey feed yet.

create type public.stop_mode as enum ('bus', 'coach', 'rail', 'ferry', 'taxi');
create type public.travel_link_category as enum ('bus', 'rail', 'ferry', 'roads', 'parking', 'ev', 'tides', 'taxi', 'other');

create table public.transport_stops (
  id uuid primary key default gen_random_uuid(),
  atco_code text not null unique check (atco_code ~ '^[0-9A-Z]{4,20}$'),
  naptan_code text check (naptan_code is null or char_length(naptan_code) <= 20),
  name text not null check (char_length(trim(name)) between 1 and 120),
  name_cy text check (name_cy is null or char_length(name_cy) <= 120),
  indicator text check (indicator is null or char_length(indicator) <= 40),
  street text check (street is null or char_length(street) <= 120),
  landmark text check (landmark is null or char_length(landmark) <= 120),
  bearing text check (bearing is null or bearing ~ '^(N|NE|E|SE|S|SW|W|NW)$'),
  stop_type text not null check (stop_type ~ '^[A-Z]{3}$'),
  mode public.stop_mode not null,
  point extensions.geography(point, 4326) not null,
  community_id uuid references public.communities (id) on delete set null,
  active boolean not null default true,
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index transport_stops_point_idx on public.transport_stops using gist (point);
create index transport_stops_mode_idx on public.transport_stops (mode) where active;
create index transport_stops_community_idx on public.transport_stops (community_id);
create trigger transport_stops_touch before update on public.transport_stops for each row execute function app.touch_updated_at();

create or replace function app.stop_community() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.community_id := (select c.id from communities c where extensions.st_covers(c.boundary, new.point) limit 1);
  return new;
end $$;
create trigger transport_stops_community before insert or update of point on public.transport_stops
  for each row execute function app.stop_community();

alter table public.transport_stops enable row level security;
create policy transport_stops_read on public.transport_stops for select using (active or app.is_admin());
revoke all on public.transport_stops from anon, authenticated;
grant select on public.transport_stops to anon, authenticated;

create table public.rail_stations (
  crs text primary key check (crs ~ '^[A-Z]{3}$'),
  name_en text not null check (char_length(name_en) between 2 and 80),
  name_cy text check (name_cy is null or char_length(name_cy) <= 80),
  on_island boolean not null default true,
  sort integer not null default 0,
  active boolean not null default true
);
alter table public.rail_stations enable row level security;
create policy rail_stations_read on public.rail_stations for select using (active or app.is_admin());
create policy rail_stations_admin on public.rail_stations for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.rail_stations from anon, authenticated;
grant select on public.rail_stations to anon, authenticated;
grant insert, update, delete on public.rail_stations to authenticated;
create trigger rail_stations_audit after insert or update or delete on public.rail_stations
  for each row execute function app.write_audit();

-- The stations the specification names, west to east, with their National Rail codes.
insert into public.rail_stations (crs, name_en, name_cy, on_island, sort) values
  ('HHD', 'Holyhead', 'Caergybi', true, 10),
  ('VAL', 'Valley', 'Y Fali', true, 20),
  ('RHO', 'Rhosneigr', 'Rhosneigr', true, 30),
  ('TYC', 'Ty Croes', 'Tŷ Croes', true, 40),
  ('BOR', 'Bodorgan', 'Bodorgan', true, 50),
  ('LPG', 'Llanfairpwll', 'Llanfairpwll', true, 60),
  ('BNG', 'Bangor (Gwynedd)', 'Bangor (Gwynedd)', false, 70);

create table public.travel_links (
  id uuid primary key default gen_random_uuid(),
  category public.travel_link_category not null,
  title_en text not null check (char_length(trim(title_en)) between 2 and 120),
  title_cy text check (title_cy is null or char_length(title_cy) <= 120),
  description_en text check (description_en is null or char_length(description_en) <= 300),
  description_cy text check (description_cy is null or char_length(description_cy) <= 300),
  url text not null check (url ~* '^https://[^\s<>"]+$' and char_length(url) <= 300),
  sort integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger travel_links_touch before update on public.travel_links for each row execute function app.touch_updated_at();
create trigger travel_links_audit after insert or update or delete on public.travel_links
  for each row execute function app.write_audit();
alter table public.travel_links enable row level security;
create policy travel_links_read on public.travel_links for select using (active or app.is_admin());
create policy travel_links_admin on public.travel_links for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.travel_links from anon, authenticated;
grant select on public.travel_links to anon, authenticated;
grant insert, update, delete on public.travel_links to authenticated;

-- Official starting links. Administrators add, reword or switch them off in Admin → Travel.
insert into public.travel_links (category, title_en, title_cy, description_en, description_cy, url, sort) values
  ('bus', 'Traveline Cymru', 'Traveline Cymru', 'Bus timetables and journey planner for Wales.', 'Amserlenni bysiau a chynllunydd teithiau i Gymru.', 'https://www.traveline.cymru/', 10),
  ('rail', 'Transport for Wales', 'Trafnidiaeth Cymru', 'Train times, tickets and service updates on the North Wales line.', 'Amseroedd trenau, tocynnau a diweddariadau ar reilffordd y Gogledd.', 'https://tfw.wales/', 10),
  ('rail', 'National Rail', 'National Rail', 'Journey planner and disruption for the whole rail network.', 'Cynllunydd teithiau a tharfu ar draws y rhwydwaith rheilffyrdd.', 'https://www.nationalrail.co.uk/', 20),
  ('ferry', 'Stena Line', 'Stena Line', 'Holyhead to Dublin sailings and booking.', 'Hwyliau o Gaergybi i Ddulyn ac archebu.', 'https://www.stenaline.co.uk/', 10),
  ('ferry', 'Irish Ferries', 'Irish Ferries', 'Holyhead to Dublin sailings and booking.', 'Hwyliau o Gaergybi i Ddulyn ac archebu.', 'https://www.irishferries.com/', 20),
  ('roads', 'Traffic Wales', 'Traffig Cymru', 'Live incidents, roadworks and the A55, including the Britannia Bridge.', 'Digwyddiadau byw, gwaith ffordd a''r A55, gan gynnwys Pont Britannia.', 'https://traffic.wales/', 10),
  ('roads', 'Isle of Anglesey County Council', 'Cyngor Sir Ynys Môn', 'Local road closures, parking and council travel services.', 'Cau ffyrdd lleol, parcio a gwasanaethau teithio''r cyngor.', 'https://www.anglesey.gov.wales/', 20),
  ('tides', 'Admiralty EasyTide', 'Admiralty EasyTide', 'Official tide predictions for Holyhead, Amlwch, Beaumaris and Menai Bridge.', 'Rhagolygon llanw swyddogol ar gyfer Caergybi, Amlwch, Biwmares a Phorthaethwy.', 'https://easytide.admiralty.co.uk/', 10)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Import
-- ---------------------------------------------------------------------------
create or replace function public.admin_import_stops(p_rows jsonb, p_keep_codes text[] default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  r jsonb;
  pt geography;
  m stop_mode;
  added integer := 0;
  updated integer := 0;
  skipped integer := 0;
  retired integer := 0;
  reach integer := app.setting_int('travel.reach_m', 5000);
  was_insert boolean;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(jsonb_typeof(p_rows) = 'array', 'Rows must be a list');
  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      m := (r ->> 'mode')::stop_mode;
    exception when others then m := null;
    end;
    if m is null or coalesce(r ->> 'atco_code', '') !~ '^[0-9A-Z]{4,20}$' or char_length(trim(coalesce(r ->> 'name', ''))) < 1
       or coalesce(r ->> 'stop_type', '') !~ '^[A-Z]{3}$' or (r ->> 'lat') is null or (r ->> 'lon') is null then
      skipped := skipped + 1; continue;
    end if;
    pt := st_setsrid(st_makepoint((r ->> 'lon')::float8, (r ->> 'lat')::float8), 4326)::geography;
    -- On the island, or close enough to it to matter (Bangor and the Menai shore).
    if not exists (select 1 from communities c where st_dwithin(c.boundary, pt, reach)) then
      skipped := skipped + 1; continue;
    end if;
    insert into transport_stops (atco_code, naptan_code, name, indicator, street, landmark, bearing, stop_type, mode, point)
    values (r ->> 'atco_code', left(r ->> 'naptan_code', 20), left(trim(r ->> 'name'), 120), left(r ->> 'indicator', 40),
            left(r ->> 'street', 120), left(r ->> 'landmark', 120),
            case when r ->> 'bearing' ~ '^(N|NE|E|SE|S|SW|W|NW)$' then r ->> 'bearing' end, r ->> 'stop_type', m, pt)
    on conflict (atco_code) do update set
      naptan_code = excluded.naptan_code, name = excluded.name, indicator = excluded.indicator, street = excluded.street,
      landmark = excluded.landmark, bearing = excluded.bearing, stop_type = excluded.stop_type, mode = excluded.mode,
      point = excluded.point, active = true, checked_at = now()
    returning (xmax = 0) into was_insert;
    if was_insert then added := added + 1; else updated := updated + 1; end if;
  end loop;
  if p_keep_codes is not null then
    perform app.require(cardinality(p_keep_codes) > 0, 'A complete import needs at least one row');
    update transport_stops set active = false where active and atco_code <> all (p_keep_codes);
    get diagnostics retired = row_count;
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'stops_import', 'transport_stops', 'naptan',
          jsonb_build_object('added', added, 'updated', updated, 'skipped', skipped, 'retired', retired), 'Open data import');
  return jsonb_build_object('added', added, 'updated', updated, 'skipped', skipped, 'retired', retired);
end $$;
revoke execute on function public.admin_import_stops(jsonb, text[]) from public, anon;
grant execute on function public.admin_import_stops(jsonb, text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Public reads
-- ---------------------------------------------------------------------------
create or replace function app.stop_card(s public.transport_stops) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'atco_code', s.atco_code, 'naptan_code', s.naptan_code, 'name', s.name, 'name_cy', s.name_cy,
    'indicator', s.indicator, 'street', s.street, 'landmark', s.landmark, 'bearing', s.bearing, 'mode', s.mode,
    'stop_type', s.stop_type, 'community', app.community_brief(s.community_id),
    'lat', extensions.st_y(s.point::extensions.geometry), 'lon', extensions.st_x(s.point::extensions.geometry))
$$;

create or replace function public.stops_search(
  p_query text default null, p_mode public.stop_mode default null, p_community text default null,
  p_limit integer default 40, p_offset integer default 0
) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  q text := nullif(trim(regexp_replace(coalesce(p_query, ''), '[%_\\]', ' ', 'g')), '');
  rows jsonb;
  total integer;
begin
  with hits as (
    select s.* from transport_stops s
     where s.active
       and (p_mode is null or s.mode = p_mode)
       and (p_community is null or s.community_id = (select id from communities where slug = p_community))
       and (q is null or s.name ilike '%' || q || '%' or s.street ilike '%' || q || '%' or s.landmark ilike '%' || q || '%'
            or s.naptan_code = q
            or exists (select 1 from communities c where c.id = s.community_id and (c.name_en ilike '%' || q || '%' or c.name_cy ilike '%' || q || '%')))
  )
  select (select count(*) from hits),
         coalesce((select jsonb_agg(app.stop_card(h) order by h.name, h.indicator)
                   from (select * from hits order by name, indicator limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) h), '[]')
    into total, rows;
  return jsonb_build_object('total', total, 'rows', rows);
end $$;
grant execute on function public.stops_search(text, public.stop_mode, text, integer, integer) to anon, authenticated;

create or replace function public.stop_page(p_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = public, extensions as $$
declare
  s transport_stops;
begin
  select * into s from transport_stops where id = p_id and active;
  if not found then return null; end if;
  return app.stop_card(s) || jsonb_build_object(
    'checked_at', s.checked_at,
    'nearby', coalesce((
      select jsonb_agg(app.stop_card(n) || jsonb_build_object('distance_m', round(st_distance(n.point, s.point))) order by st_distance(n.point, s.point))
      from (select * from transport_stops n where n.active and n.id <> s.id and st_dwithin(n.point, s.point, 400)
            order by st_distance(n.point, s.point) limit 8) n), '[]'));
end $$;
grant execute on function public.stop_page(uuid) to anon, authenticated;

create or replace function public.admin_travel_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return jsonb_build_object(
    'stops', (select jsonb_object_agg(mode, n) from (select mode, count(*) n from transport_stops where active group by mode) x),
    'inactive', (select count(*) from transport_stops where not active),
    'last_import', (select max(created_at) from audit_logs where action = 'stops_import'));
end $$;
revoke execute on function public.admin_travel_summary() from public, anon;
grant execute on function public.admin_travel_summary() to authenticated;

insert into public.site_settings (key, value, is_public, description) values
  ('travel.reach_m', '5000', false, 'How far off the island a stop can be and still be listed (covers Bangor)'),
  ('travel.rail_stale_seconds', '300', true, 'After this many seconds a departure board is shown as out of date')
on conflict (key) do nothing;
insert into public.feature_flags (key, enabled, description) values
  ('module.travel', true, 'Travel centre')
on conflict (key) do nothing;
