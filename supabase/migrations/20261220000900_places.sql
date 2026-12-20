-- Môn Connect – Eat & Drink and Places to Visit (spec §4), filled from open data.
--
--   * places: one row per café, pub, restaurant, takeaway, beach, castle, museum, nature
--     reserve or other place to visit. A place can be built from several sources: the Food
--     Standards Agency (hygiene rating, OGL), DataMapWales (Cadw sites, bathing waters,
--     coastal awards, nature reserves and country parks, OGL) and OpenStreetMap (websites,
--     opening hours, facilities, ODbL). Each source keeps its own reference, so the same
--     place found twice is merged rather than listed twice.
--   * Administrators can correct a place: a corrected ("locked") place keeps its wording
--     and details through later imports; only the official hygiene rating still updates.
--     They can hide a place that shouldn't be listed, with a reason.
--   * Opening hours from OpenStreetMap are shown as text with their source. The site does
--     not work out "open now" unless an administrator has verified the place (spec §4).

create type public.place_kind as enum ('eat_drink', 'visit');
create type public.place_type as enum (
  'restaurant', 'cafe', 'pub', 'takeaway', 'bar', 'ice_cream',
  'beach', 'castle', 'historic_site', 'museum', 'gallery', 'nature_reserve', 'country_park', 'viewpoint',
  'attraction', 'park', 'garden', 'zoo'
);

create table public.places (
  id uuid primary key default gen_random_uuid(),
  kind public.place_kind not null,
  type public.place_type not null,
  name text not null check (char_length(trim(name)) between 2 and 120),
  name_cy text check (name_cy is null or char_length(name_cy) <= 120),
  summary_en text check (summary_en is null or char_length(summary_en) <= 600),
  summary_cy text check (summary_cy is null or char_length(summary_cy) <= 600),
  address text check (address is null or char_length(address) <= 300),
  postcode text check (postcode is null or postcode ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$'),
  telephone text check (telephone is null or char_length(telephone) <= 40),
  website text check (website is null or (website ~* '^https?://[^\s<>"]+$' and char_length(website) <= 300)),
  point extensions.geography(point, 4326) not null,
  area extensions.geography(multipolygon, 4326),
  community_id uuid references public.communities (id) on delete set null,
  cuisine text[] not null default '{}',
  facilities jsonb not null default '{}' check (jsonb_typeof(facilities) = 'object'),
  opening_hours text check (opening_hours is null or char_length(opening_hours) <= 300),
  hygiene_rating text check (hygiene_rating is null or hygiene_rating ~ '^([0-5]|Exempt|AwaitingInspection|AwaitingPublication)$'),
  hygiene_rating_date date,
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  fsa_ref text unique,
  datamap_ref text unique,
  osm_ref text unique,
  organisation_id uuid references public.organisations (id) on delete set null,
  locked boolean not null default false,
  verified_at timestamptz,
  hidden boolean not null default false,
  hidden_reason text check (hidden_reason is null or char_length(hidden_reason) <= 300),
  checked_at timestamptz not null default now(),
  active boolean not null default true,
  origin public.data_origin not null default 'genuine',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint place_kind_matches_type check ((kind = 'eat_drink') = (type in ('restaurant', 'cafe', 'pub', 'takeaway', 'bar', 'ice_cream'))),
  constraint place_hidden_reason check (not hidden or char_length(trim(coalesce(hidden_reason, ''))) >= 5),
  constraint place_has_source check (num_nonnulls(fsa_ref, datamap_ref, osm_ref) > 0 or not active or origin = 'demo')
);
create index places_point_idx on public.places using gist (point);
create index places_list_idx on public.places (kind, type) where active and not hidden;
create index places_community_idx on public.places (community_id);
create index places_name_idx on public.places using gin (to_tsvector('simple', name || ' ' || coalesce(name_cy, '')));
create trigger places_touch before update on public.places for each row execute function app.touch_updated_at();
create trigger places_origin_guard before insert or update of origin on public.places
  for each row execute function app.guard_record_origin();
create trigger places_audit after update of hidden, locked, verified_at, name, summary_en, summary_cy or delete on public.places
  for each row execute function app.write_audit();

-- Files each place under the community it sits in, or the nearest one within places.shore_m
-- (beaches and headlands can fall just outside the simplified boundaries).
create or replace function app.place_community() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.area is not null then
    new.point := coalesce(extensions.st_pointonsurface(new.area::extensions.geometry)::extensions.geography, new.point);
  end if;
  new.community_id := coalesce(
    (select c.id from communities c where extensions.st_covers(c.boundary, new.point) limit 1),
    (select c.id from communities c where extensions.st_dwithin(c.boundary, new.point, app.setting_int('places.shore_m', 500))
      order by extensions.st_distance(c.boundary, new.point) limit 1));
  return new;
end $$;
create trigger places_community before insert or update of point, area on public.places
  for each row execute function app.place_community();

alter table public.places enable row level security;
create policy places_read on public.places for select using ((active and not hidden) or app.is_admin());
create policy places_admin_update on public.places for update to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.places from anon, authenticated;
grant select on public.places to anon, authenticated;
-- Administrators correct only the wording and these flags; imports go through admin_import_places.
grant update (name, name_cy, summary_en, summary_cy, telephone, website, opening_hours, type, kind, locked, verified_at,
              hidden, hidden_reason, organisation_id) on public.places to authenticated;

-- ---------------------------------------------------------------------------
-- Import
-- ---------------------------------------------------------------------------
create or replace function app.place_name_key(p text) returns text
language sql immutable as $$
  select regexp_replace(regexp_replace(lower(coalesce(p, '')), '&', 'and', 'g'), '[^a-z0-9]+|\m(the|ltd|limited)\M', '', 'g')
$$;

create or replace function public.admin_import_places(p_source text, p_rows jsonb, p_keep_refs text[] default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  r jsonb;
  ref text;
  pt geography;
  ar geography;
  existing places;
  match_m integer := app.setting_int('places.merge_distance_m', 150);
  added integer := 0;
  updated integer := 0;
  merged integer := 0;
  skipped integer := 0;
  retired integer := 0;
  typ place_type;
  v_facilities jsonb;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(p_source in ('fsa', 'datamap_wales', 'openstreetmap'), 'Unknown source');
  perform app.require(jsonb_typeof(p_rows) = 'array', 'Rows must be a list');

  for r in select value from jsonb_array_elements(p_rows) loop
    ref := left(r ->> 'source_ref', 120);
    begin
      typ := (r ->> 'type')::place_type;
    exception when others then
      typ := null;
    end;
    if ref is null or typ is null or char_length(trim(coalesce(r ->> 'name', ''))) < 2
       or (r ->> 'lat') is null or (r ->> 'lon') is null then
      skipped := skipped + 1; continue;
    end if;
    pt := st_setsrid(st_makepoint((r ->> 'lon')::float8, (r ->> 'lat')::float8), 4326)::geography;
    -- Only places on the island (or just off its shore).
    if not exists (select 1 from communities c where st_dwithin(c.boundary, pt, app.setting_int('places.shore_m', 500))) then
      skipped := skipped + 1; continue;
    end if;
    ar := null;
    if jsonb_typeof(r -> 'area') = 'object' then
      begin
        ar := st_multi(st_setsrid(st_geomfromgeojson(r ->> 'area'), 4326))::geography;
      exception when others then ar := null;
      end;
    end if;
    v_facilities := case when jsonb_typeof(r -> 'facilities') = 'object' then r -> 'facilities' else '{}' end;

    select * into existing from places
     where case p_source when 'fsa' then fsa_ref = ref when 'datamap_wales' then datamap_ref = ref else osm_ref = ref end;
    if not found then
      -- The same place from another source: same kind, matching name, close by.
      select * into existing from places p
       where p.kind = (case when typ in ('restaurant', 'cafe', 'pub', 'takeaway', 'bar', 'ice_cream') then 'eat_drink' else 'visit' end)::place_kind
         and case p_source when 'fsa' then p.fsa_ref is null when 'datamap_wales' then p.datamap_ref is null else p.osm_ref is null end
         and st_dwithin(p.point, pt, case when p.kind = 'visit' then match_m * 4 else match_m end)
         and (app.place_name_key(p.name) = app.place_name_key(r ->> 'name')
              or (char_length(app.place_name_key(r ->> 'name')) >= 5 and position(app.place_name_key(r ->> 'name') in app.place_name_key(p.name)) > 0)
              or (char_length(app.place_name_key(p.name)) >= 5 and position(app.place_name_key(p.name) in app.place_name_key(r ->> 'name')) > 0)
              or (r ->> 'name_cy' is not null and app.place_name_key(p.name_cy) = app.place_name_key(r ->> 'name_cy')))
       order by st_distance(p.point, pt) limit 1;
      if found then merged := merged + 1; end if;
    end if;

    if existing.id is null then
      insert into places (kind, type, name, name_cy, address, postcode, telephone, website, point, area, cuisine, facilities,
                          opening_hours, hygiene_rating, hygiene_rating_date, details, fsa_ref, datamap_ref, osm_ref)
      values ((case when typ in ('restaurant', 'cafe', 'pub', 'takeaway', 'bar', 'ice_cream') then 'eat_drink' else 'visit' end)::place_kind,
              typ, left(trim(r ->> 'name'), 120), left(r ->> 'name_cy', 120), left(r ->> 'address', 300),
              case when r ->> 'postcode' ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$' then r ->> 'postcode' end,
              left(r ->> 'telephone', 40), case when r ->> 'website' ~* '^https?://[^\s<>"]+$' then left(r ->> 'website', 300) end,
              pt, ar, coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(r -> 'cuisine') = 'array' then r -> 'cuisine' else '[]' end)), '{}'),
              v_facilities, left(r ->> 'opening_hours', 300),
              case when r ->> 'hygiene_rating' ~ '^([0-5]|Exempt|AwaitingInspection|AwaitingPublication)$' then r ->> 'hygiene_rating' end,
              (r ->> 'hygiene_rating_date')::date,
              coalesce(case when jsonb_typeof(r -> 'details') = 'object' then r -> 'details' end, '{}')
                || case when r ->> 'source_url' ~* '^https://' then jsonb_build_object(p_source || '_url', r ->> 'source_url') else '{}' end,
              case when p_source = 'fsa' then ref end, case when p_source = 'datamap_wales' then ref end, case when p_source = 'openstreetmap' then ref end);
      added := added + 1;
    else
      update places p set
        fsa_ref = case when p_source = 'fsa' then ref else p.fsa_ref end,
        datamap_ref = case when p_source = 'datamap_wales' then ref else p.datamap_ref end,
        osm_ref = case when p_source = 'openstreetmap' then ref else p.osm_ref end,
        -- The official hygiene rating always follows the Food Standards Agency.
        hygiene_rating = case when p_source = 'fsa' then case when r ->> 'hygiene_rating' ~ '^([0-5]|Exempt|AwaitingInspection|AwaitingPublication)$' then r ->> 'hygiene_rating' end else p.hygiene_rating end,
        hygiene_rating_date = case when p_source = 'fsa' then (r ->> 'hygiene_rating_date')::date else p.hygiene_rating_date end,
        -- OpenStreetMap usually has the best-written name; official sources fill in Welsh names.
        name = case when p.locked then p.name when p_source = 'openstreetmap' then left(trim(r ->> 'name'), 120) else p.name end,
        name_cy = case when p.locked then p.name_cy else coalesce(left(r ->> 'name_cy', 120), p.name_cy) end,
        address = coalesce(p.address, left(r ->> 'address', 300)),
        postcode = coalesce(p.postcode, case when r ->> 'postcode' ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$' then r ->> 'postcode' end),
        telephone = case when p.locked then p.telephone else coalesce(left(r ->> 'telephone', 40), p.telephone) end,
        website = case when p.locked then p.website else coalesce(case when r ->> 'website' ~* '^https?://[^\s<>"]+$' then left(r ->> 'website', 300) end, p.website) end,
        opening_hours = case when p.locked or p_source <> 'openstreetmap' then p.opening_hours else left(r ->> 'opening_hours', 300) end,
        cuisine = case when p_source = 'openstreetmap' and jsonb_typeof(r -> 'cuisine') = 'array' and jsonb_array_length(r -> 'cuisine') > 0
                       then array(select jsonb_array_elements_text(r -> 'cuisine')) else p.cuisine end,
        facilities = p.facilities || v_facilities,
        area = coalesce(ar, p.area),
        point = case when p_source = 'datamap_wales' and p.osm_ref is null then pt else p.point end,
        details = p.details || coalesce(case when jsonb_typeof(r -> 'details') = 'object' then r -> 'details' end, '{}')
                  || case when r ->> 'source_url' ~* '^https://' then jsonb_build_object(p_source || '_url', r ->> 'source_url') else '{}' end,
        checked_at = now(), active = true
      where p.id = existing.id;
      updated := updated + 1;
    end if;
    existing := null;
  end loop;

  -- A complete import: places this source no longer lists lose its reference, and a place
  -- no source lists any more is switched off rather than deleted.
  if p_keep_refs is not null then
    perform app.require(cardinality(p_keep_refs) > 0, 'A complete import needs at least one row');
    -- First switch off places this source was the last to list, then drop the stale references.
    update places set active = false
     where active and origin = 'genuine'
       and num_nonnulls(case when p_source = 'fsa' then null else fsa_ref end,
                        case when p_source = 'datamap_wales' then null else datamap_ref end,
                        case when p_source = 'openstreetmap' then null else osm_ref end) = 0
       and case p_source when 'fsa' then fsa_ref when 'datamap_wales' then datamap_ref else osm_ref end <> all (p_keep_refs);
    get diagnostics retired = row_count;
    if p_source = 'fsa' then
      update places set fsa_ref = null, hygiene_rating = null, hygiene_rating_date = null where fsa_ref is not null and fsa_ref <> all (p_keep_refs);
    elsif p_source = 'datamap_wales' then
      update places set datamap_ref = null where datamap_ref is not null and datamap_ref <> all (p_keep_refs);
    else
      update places set osm_ref = null where osm_ref is not null and osm_ref <> all (p_keep_refs);
    end if;
  end if;

  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'places_import', 'places', p_source,
          jsonb_build_object('added', added, 'updated', updated, 'merged', merged, 'skipped', skipped, 'retired', retired),
          'Open data import');
  return jsonb_build_object('added', added, 'updated', updated, 'merged', merged, 'skipped', skipped, 'retired', retired);
end $$;
revoke execute on function public.admin_import_places(text, jsonb, text[]) from public, anon;
grant execute on function public.admin_import_places(text, jsonb, text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Public reads
-- ---------------------------------------------------------------------------
create or replace function app.place_card(p public.places) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'kind', p.kind, 'type', p.type, 'name', p.name, 'name_cy', p.name_cy,
    'summary_en', p.summary_en, 'summary_cy', p.summary_cy, 'address', p.address, 'postcode', p.postcode,
    'community', app.community_brief(p.community_id), 'cuisine', p.cuisine, 'facilities', p.facilities,
    'hygiene_rating', p.hygiene_rating, 'hygiene_rating_date', p.hygiene_rating_date,
    'free', p.details -> 'free', 'award_en', p.details ->> 'award_en', 'award_cy', p.details ->> 'award_cy',
    'designation', p.details ->> 'designation',
    'lat', extensions.st_y(p.point::extensions.geometry), 'lon', extensions.st_x(p.point::extensions.geometry),
    'origin', p.origin)
$$;

create or replace function public.places_list(
  p_kind public.place_kind, p_type public.place_type default null, p_community text default null,
  p_query text default null, p_filter text default null, p_min_hygiene integer default null,
  p_limit integer default 60, p_offset integer default 0
) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  q text := nullif(trim(coalesce(p_query, '')), '');
  rows jsonb;
  total integer;
begin
  perform app.require(p_filter is null or p_filter in ('wheelchair', 'dogs', 'vegetarian', 'vegan', 'outdoor_seating', 'free_entry'), 'Unknown filter');
  with hits as (
    select p.* from places p
     where p.active and not p.hidden and p.kind = p_kind
       and (p_type is null or p.type = p_type)
       and (p_community is null or p.community_id = (select id from communities where slug = p_community))
       and (q is null or p.name ilike '%' || q || '%' or p.name_cy ilike '%' || q || '%' or array_to_string(p.cuisine, ' ') ilike '%' || q || '%'
            or exists (select 1 from communities c where c.id = p.community_id and (c.name_en ilike '%' || q || '%' or c.name_cy ilike '%' || q || '%')))
       and (p_filter is null or (p_filter = 'free_entry' and ((p.details ->> 'free')::boolean or (p.facilities ->> 'free_entry')::boolean))
            or (p.facilities ->> p_filter)::boolean)
       and (p_min_hygiene is null or (p.hygiene_rating ~ '^[0-5]$' and p.hygiene_rating::integer >= p_min_hygiene))
  )
  select (select count(*) from hits),
         coalesce((select jsonb_agg(app.place_card(h) order by h.name) from (select * from hits order by name limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) h), '[]')
    into total, rows;
  return jsonb_build_object('total', total, 'rows', rows);
end $$;
grant execute on function public.places_list(public.place_kind, public.place_type, text, text, text, integer, integer, integer) to anon, authenticated;

create or replace function public.place_page(p_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = public, extensions as $$
declare
  p places;
begin
  select * into p from places where id = p_id;
  if not found then return null; end if;
  return app.place_card(p) || jsonb_build_object(
    'telephone', p.telephone, 'website', p.website, 'opening_hours', p.opening_hours, 'details', p.details,
    'verified_at', p.verified_at, 'checked_at', p.checked_at, 'hidden', p.hidden,
    'sources', to_jsonb(array_remove(array[case when p.fsa_ref is not null then 'fsa' end,
                                           case when p.datamap_ref is not null then 'datamap_wales' end,
                                           case when p.osm_ref is not null then 'openstreetmap' end], null)),
    'business', (select jsonb_build_object('slug', o.slug, 'name', o.name) from organisations o
                  where o.id = p.organisation_id and o.directory_status = 'published'),
    'nearby', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'name_cy', n.name_cy, 'type', n.type, 'kind', n.kind,
                                                            'distance_m', round(st_distance(n.point, p.point))) order by st_distance(n.point, p.point))
                          from (select * from places n where n.id <> p.id and n.active and not n.hidden
                                  and st_dwithin(n.point, p.point, app.setting_int('places.nearby_m', 1500))
                                  and n.kind <> p.kind
                                order by st_distance(n.point, p.point) limit 6) n), '[]'));
end $$;
grant execute on function public.place_page(uuid) to anon, authenticated;

create or replace function public.admin_places_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return jsonb_build_object(
    'eat_drink', (select count(*) from places where kind = 'eat_drink' and active and not hidden),
    'visit', (select count(*) from places where kind = 'visit' and active and not hidden),
    'hidden', (select count(*) from places where hidden),
    'fsa', (select count(*) from places where fsa_ref is not null),
    'datamap_wales', (select count(*) from places where datamap_ref is not null),
    'openstreetmap', (select count(*) from places where osm_ref is not null),
    'last_import', (select max(created_at) from audit_logs where action = 'places_import'));
end $$;
revoke execute on function public.admin_places_summary() from public, anon;
grant execute on function public.admin_places_summary() to authenticated;

insert into public.site_settings (key, value, is_public, description) values
  ('places.merge_distance_m', '150', false, 'How close two records with the same name must be to count as one place (four times this for places to visit)'),
  ('places.nearby_m', '1500', true, 'How far to look for things nearby on a place page'),
  ('places.shore_m', '500', false, 'How far off the community boundaries a place can be and still count as on the island')
on conflict (key) do nothing;
insert into public.feature_flags (key, enabled, description) values
  ('module.eat_drink', true, 'Eat & Drink listings'),
  ('module.places', true, 'Places to Visit listings')
on conflict (key) do nothing;
