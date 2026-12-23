-- Môn Connect – Sport & Leisure, part 2 of 2: leisure centres, bowling greens, golf courses, clubs
-- and halls, held with the other places so they share the map, reviews, photos, My guide and the
-- administrator's tools.
--
--   * A new source, 'mon_connect': a short list of venues checked by hand against an official page
--     (supabase/functions/_shared/sport.ts), for venues OpenStreetMap lacks or has few details of.
--   * The import moves to app.import_places so this migration can fill the section when it is
--     deployed. public.admin_import_places checks for an administrator, then calls it.

create or replace function app.place_kind_of(p public.place_type) returns public.place_kind
language sql immutable as $$
  select (case when p in ('restaurant', 'cafe', 'pub', 'takeaway', 'bar', 'ice_cream') then 'eat_drink'
               when p in ('leisure_centre', 'fitness', 'golf', 'bowls', 'football', 'rugby', 'cricket', 'watersports', 'riding',
                          'climbing', 'motorsport', 'skate_park', 'cinema_arts', 'hall') then 'sport'
               else 'visit' end)::public.place_kind
$$;

alter table public.places add column listed_ref text unique;
comment on column public.places.listed_ref is 'The venue''s reference in Môn Connect''s own checked list';
alter table public.places
  drop constraint place_kind_matches_type,
  add constraint place_kind_matches_type check (kind = app.place_kind_of(type)),
  drop constraint place_has_source,
  add constraint place_has_source check (num_nonnulls(fsa_ref, datamap_ref, osm_ref, listed_ref) > 0 or not active or origin = 'demo');

create or replace function app.import_places(p_source text, p_rows jsonb, p_keep_refs text[] default null)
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
  perform app.require(p_source in ('fsa', 'datamap_wales', 'openstreetmap', 'mon_connect'), 'Unknown source');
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
     where case p_source when 'fsa' then fsa_ref when 'datamap_wales' then datamap_ref when 'mon_connect' then listed_ref else osm_ref end = ref;
    if not found then
      -- The same place from another source: same kind, matching name, close by.
      select * into existing from places p
       where p.kind = app.place_kind_of(typ)
         and case p_source when 'fsa' then p.fsa_ref when 'datamap_wales' then p.datamap_ref when 'mon_connect' then p.listed_ref else p.osm_ref end is null
         and st_dwithin(p.point, pt, case when p.kind = 'eat_drink' then match_m else match_m * 4 end)
         and (app.place_name_key(p.name) = app.place_name_key(r ->> 'name')
              or (char_length(app.place_name_key(r ->> 'name')) >= 5 and position(app.place_name_key(r ->> 'name') in app.place_name_key(p.name)) > 0)
              or (char_length(app.place_name_key(p.name)) >= 5 and position(app.place_name_key(p.name) in app.place_name_key(r ->> 'name')) > 0)
              or (r ->> 'name_cy' is not null and app.place_name_key(p.name_cy) = app.place_name_key(r ->> 'name_cy')))
       order by st_distance(p.point, pt) limit 1;
      if found then merged := merged + 1; end if;
    end if;

    if existing.id is null then
      insert into places (kind, type, name, name_cy, address, postcode, telephone, website, point, area, cuisine, facilities,
                          opening_hours, hygiene_rating, hygiene_rating_date, details, fsa_ref, datamap_ref, osm_ref, listed_ref)
      values (app.place_kind_of(typ),
              typ, left(trim(r ->> 'name'), 120), left(r ->> 'name_cy', 120), left(r ->> 'address', 300),
              case when r ->> 'postcode' ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$' then r ->> 'postcode' end,
              left(r ->> 'telephone', 40), case when r ->> 'website' ~* '^https?://[^\s<>"]+$' then left(r ->> 'website', 300) end,
              pt, ar, coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(r -> 'cuisine') = 'array' then r -> 'cuisine' else '[]' end)), '{}'),
              v_facilities, left(r ->> 'opening_hours', 300),
              case when r ->> 'hygiene_rating' ~ '^([0-5]|Exempt|AwaitingInspection|AwaitingPublication)$' then r ->> 'hygiene_rating' end,
              (r ->> 'hygiene_rating_date')::date,
              coalesce(case when jsonb_typeof(r -> 'details') = 'object' then r -> 'details' end, '{}')
                || case when r ->> 'source_url' ~* '^https://' then jsonb_build_object(p_source || '_url', r ->> 'source_url') else '{}' end,
              case when p_source = 'fsa' then ref end, case when p_source = 'datamap_wales' then ref end, case when p_source = 'openstreetmap' then ref end,
              case when p_source = 'mon_connect' then ref end);
      added := added + 1;
    else
      update places p set
        fsa_ref = case when p_source = 'fsa' then ref else p.fsa_ref end,
        datamap_ref = case when p_source = 'datamap_wales' then ref else p.datamap_ref end,
        osm_ref = case when p_source = 'openstreetmap' then ref else p.osm_ref end,
        listed_ref = case when p_source = 'mon_connect' then ref else p.listed_ref end,
        -- The official hygiene rating always follows the Food Standards Agency.
        hygiene_rating = case when p_source = 'fsa' then case when r ->> 'hygiene_rating' ~ '^([0-5]|Exempt|AwaitingInspection|AwaitingPublication)$' then r ->> 'hygiene_rating' end else p.hygiene_rating end,
        hygiene_rating_date = case when p_source = 'fsa' then (r ->> 'hygiene_rating_date')::date else p.hygiene_rating_date end,
        -- Môn Connect's checked list names its own venues. Otherwise OpenStreetMap usually has
        -- the best-written name, and official sources fill in Welsh names.
        name = case when p.locked then p.name when p_source = 'mon_connect' or (p_source = 'openstreetmap' and p.listed_ref is null) then left(trim(r ->> 'name'), 120) else p.name end,
        name_cy = case when p.locked or (p_source = 'openstreetmap' and p.listed_ref is not null and p.name_cy is not null) then p.name_cy
                       else coalesce(left(r ->> 'name_cy', 120), p.name_cy) end,
        address = coalesce(p.address, left(r ->> 'address', 300)),
        postcode = coalesce(p.postcode, case when r ->> 'postcode' ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$' then r ->> 'postcode' end),
        telephone = case when p.locked or (p_source = 'openstreetmap' and p.listed_ref is not null and p.telephone is not null) then p.telephone else coalesce(left(r ->> 'telephone', 40), p.telephone) end,
        website = case when p.locked or (p_source = 'openstreetmap' and p.listed_ref is not null and p.website is not null) then p.website else coalesce(case when r ->> 'website' ~* '^https?://[^\s<>"]+$' then left(r ->> 'website', 300) end, p.website) end,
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
                        case when p_source = 'openstreetmap' then null else osm_ref end,
                        case when p_source = 'mon_connect' then null else listed_ref end) = 0
       and case p_source when 'fsa' then fsa_ref when 'datamap_wales' then datamap_ref when 'mon_connect' then listed_ref else osm_ref end <> all (p_keep_refs);
    get diagnostics retired = row_count;
    if p_source = 'fsa' then
      update places set fsa_ref = null, hygiene_rating = null, hygiene_rating_date = null where fsa_ref is not null and fsa_ref <> all (p_keep_refs);
    elsif p_source = 'datamap_wales' then
      update places set datamap_ref = null where datamap_ref is not null and datamap_ref <> all (p_keep_refs);
    elsif p_source = 'mon_connect' then
      update places set listed_ref = null where listed_ref is not null and listed_ref <> all (p_keep_refs);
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
revoke execute on function app.import_places(text, jsonb, text[]) from public, anon, authenticated;

create or replace function public.admin_import_places(p_source text, p_rows jsonb, p_keep_refs text[] default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return app.import_places(p_source, p_rows, p_keep_refs);
end $$;

create or replace function public.admin_places_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return jsonb_build_object(
    'eat_drink', (select count(*) from places where kind = 'eat_drink' and active and not hidden),
    'visit', (select count(*) from places where kind = 'visit' and active and not hidden),
    'sport', (select count(*) from places where kind = 'sport' and active and not hidden),
    'hidden', (select count(*) from places where hidden),
    'fsa', (select count(*) from places where fsa_ref is not null),
    'datamap_wales', (select count(*) from places where datamap_ref is not null),
    'openstreetmap', (select count(*) from places where osm_ref is not null),
    'mon_connect', (select count(*) from places where listed_ref is not null),
    'last_import', (select max(created_at) from audit_logs where action = 'places_import'));
end $$;

-- One-line changes to longer functions. Each stops the migration if the text isn't there exactly once.
create function pg_temp.amend(p_function regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  def text := pg_get_functiondef(p_function);
begin
  if cardinality(string_to_array(def, p_old)) <> 2 then raise exception '% should have "%" once', p_function, p_old; end if;
  execute replace(def, p_old, p_new);
end $$;
-- Photos are matched by reference, so cards return the new one too.
select pg_temp.amend('app.place_card(public.places)', 'p.fsa_ref, p.osm_ref]', 'p.fsa_ref, p.osm_ref, p.listed_ref]');
select pg_temp.amend('public.place_page(uuid)', 'case when p.osm_ref is not null then ''openstreetmap'' end]',
                     'case when p.osm_ref is not null then ''openstreetmap'' end, case when p.listed_ref is not null then ''mon_connect'' end]');
select pg_temp.amend('public.places_list(public.place_kind, public.place_type, text, text, text, integer, integer, integer)',
                     '''outdoor_seating'', ''free_entry'')', '''outdoor_seating'', ''free_entry'', ''swimming_pool'', ''gym'', ''sports_hall'')');
-- Sports venues are reviewed on experience, facilities, accessibility and value, like attractions.
select pg_temp.amend('public.review_submit(public.review_target, uuid, integer, jsonb, text, text, date, text)',
                     'case when kind = ''visit'' then ''attraction''', 'case when kind <> ''eat_drink'' then ''attraction''');
select pg_temp.amend('public.review_mine(public.review_target, uuid)',
                     'case when kind = ''visit'' then ''attraction''', 'case when kind <> ''eat_drink'' then ''attraction''');

-- The first listings. Later imports (Admin → Places) refresh them. The checked list goes first,
-- so OpenStreetMap adds to a venue that's on both rather than listing it twice.
select app.import_places('mon_connect', $rows$[
  {"source_ref": "holyhead-leisure-centre", "type": "leisure_centre", "name": "Holyhead Leisure Centre", "name_cy": "Canolfan Hamdden Caergybi", "address": "Kingsland Road, Holyhead", "postcode": "LL65 2YE", "telephone": "01407 764111", "lat": 53.29553, "lon": -4.62927, "facilities": {"swimming_pool": true, "gym": true, "sports_hall": true}, "website": "https://www.anglesey.gov.wales/en/Residents/Leisure/Leisure-centres/Holyhead-Leisure-Centre/Holyhead-Leisure-Centre.aspx", "source_url": "https://www.anglesey.gov.wales/en/Residents/Leisure/Leisure-centres/Holyhead-Leisure-Centre/Holyhead-Leisure-Centre.aspx"},
  {"source_ref": "plas-arthur-leisure-centre", "type": "leisure_centre", "name": "Plas Arthur Leisure Centre", "name_cy": "Canolfan Hamdden Plas Arthur", "address": "Glanhwfa Road, Llangefni", "postcode": "LL77 7QX", "telephone": "01248 722966", "lat": 53.25606, "lon": -4.31803, "facilities": {"swimming_pool": true, "gym": true, "sports_hall": true, "all_weather_pitch": true}, "website": "https://www.anglesey.gov.wales/en/Residents/Leisure/Leisure-centres/Plas-Arthur-Leisure-Centre/Plas-Arthur-Leisure-Centre.aspx", "source_url": "https://www.anglesey.gov.wales/en/Residents/Leisure/Leisure-centres/Plas-Arthur-Leisure-Centre/Plas-Arthur-Leisure-Centre.aspx"},
  {"source_ref": "amlwch-leisure-centre", "type": "leisure_centre", "name": "Amlwch Leisure Centre", "name_cy": "Canolfan Hamdden Amlwch", "address": "Pentrefelin, Amlwch", "postcode": "LL68 9TH", "telephone": "01407 830060", "lat": 53.40319, "lon": -4.34927, "facilities": {"swimming_pool": true, "gym": true, "sports_hall": true}, "website": "https://www.anglesey.gov.wales/en/Residents/Leisure/Leisure-centres/Amlwch-Leisure-Centre/Amlwch-Leisure-Centre.aspx", "source_url": "https://www.anglesey.gov.wales/en/Residents/Leisure/Leisure-centres/Amlwch-Leisure-Centre/Amlwch-Leisure-Centre.aspx"},
  {"source_ref": "david-hughes-leisure-centre", "type": "leisure_centre", "name": "David Hughes Leisure Centre", "name_cy": "Canolfan Hamdden David Hughes", "address": "Pentraeth Road, Menai Bridge", "postcode": "LL59 5SS", "telephone": "01248 715653", "lat": 53.228204, "lon": -4.177137, "facilities": {"gym": true, "sports_hall": true, "dance_studio": true, "all_weather_pitch": true, "wheelchair": true}, "website": "https://www.anglesey.gov.wales/en/Residents/Leisure/Leisure-centres/David-Hughes-Leisure-Centre/David-Hughes-Leisure-Centre.aspx", "source_url": "https://www.anglesey.gov.wales/en/Residents/Leisure/Leisure-centres/David-Hughes-Leisure-Centre/David-Hughes-Leisure-Centre.aspx"},
  {"source_ref": "llangefni-rugby-club", "type": "rugby", "name": "Llangefni Rugby Club", "name_cy": "Clwb Rygbi Llangefni", "address": "Cae Smyrna, Glanhwfa Road, Llangefni", "postcode": "LL77 7EU", "lat": 53.254997, "lon": -4.311673, "website": "https://www.clwbrygbillangefni.co.uk/", "source_url": "https://www.clwbrygbillangefni.co.uk/contact-us"},
  {"source_ref": "menai-bridge-rugby-club", "type": "rugby", "name": "Menai Bridge Rugby Club", "name_cy": "Clwb Rygbi Porthaethwy", "address": "Mona Road, Menai Bridge", "postcode": "LL59 5EB", "lat": 53.225737, "lon": -4.166959, "source_url": "https://ratings.food.gov.uk/business/118682"},
  {"source_ref": "holyhead-sailing-club", "type": "watersports", "name": "Holyhead Sailing Club", "name_cy": "Clwb Hwylio Caergybi", "address": "Beach Road, Porthyfelin, Holyhead", "postcode": "LL65 1YD", "lat": 53.3178576, "lon": -4.6412728, "source_url": "https://ratings.food.gov.uk/business/430444"},
  {"source_ref": "red-wharf-bay-sailing-club", "type": "watersports", "name": "Red Wharf Bay Sailing and Watersports Club", "name_cy": "Clwb Hwylio a Chwaraeon Dŵr Traeth Coch", "address": "Traeth Bychan", "lat": 53.3386, "lon": -4.230246, "website": "https://www.redwharfbaysc.co.uk/", "source_url": "https://www.redwharfbaysc.co.uk/"},
  {"source_ref": "trearddur-bay-football-club", "type": "football", "name": "Trearddur Bay Football Club", "name_cy": "Clwb Pêl-droed Bae Trearddur", "address": "Lôn Isallt, Trearddur Bay", "postcode": "LL65 2UN", "lat": 53.280213, "lon": -4.623223, "source_url": "https://ratings.food.gov.uk/business/133231"},
  {"source_ref": "anglesey-riding-centre", "type": "riding", "name": "Anglesey Riding Centre", "name_cy": "Canolfan Farchogaeth Ynys Môn", "address": "Tal-y-Foel, Dwyran", "postcode": "LL61 6LQ", "telephone": "01248 430377", "lat": 53.1495, "lon": -4.29973, "source_url": "https://www.visitwales.com/activity/activity/anglesey-riding-centre-527321"}
]$rows$);
-- © OpenStreetMap contributors, Open Database Licence. Read 23 December 2026.
select app.import_places('openstreetmap', $rows$[
  {"source_ref": "node/9820706752", "type": "hall", "name": "David Hughes Community Centre", "lat": 53.2649358, "lon": -4.0912572, "details": {"wikidata": "Q29485122"}, "source_url": "https://www.openstreetmap.org/node/9820706752"},
  {"source_ref": "node/10062385382", "type": "watersports", "name": "Royal Anglesey Yacht Club", "address": "6-7 Green Edge", "postcode": "LL58 8BY", "website": "https://royalangleseyyc.org.uk/", "lat": 53.2638589, "lon": -4.0892798, "source_url": "https://www.openstreetmap.org/node/10062385382"},
  {"source_ref": "node/11038779904", "type": "watersports", "name": "Funsport", "lat": 53.228907, "lon": -4.5223745, "source_url": "https://www.openstreetmap.org/node/11038779904"},
  {"source_ref": "node/12121923513", "type": "hall", "name": "St Gwenfaen's Village Hall", "lat": 53.2505339, "lon": -4.594433, "source_url": "https://www.openstreetmap.org/node/12121923513"},
  {"source_ref": "node/12211750559", "type": "football", "name": "Valley Football Club", "lat": 53.2793194, "lon": -4.5630629, "details": {"description": "Senior Team Junior Grassroots Mixed Teams"}, "source_url": "https://www.openstreetmap.org/node/12211750559"},
  {"source_ref": "way/29261164", "type": "football", "name": "Llandegfan Football Club", "lat": 53.2394508, "lon": -4.1583799, "source_url": "https://www.openstreetmap.org/way/29261164"},
  {"source_ref": "way/29319359", "type": "bowls", "name": "Menai Bridge Crown Green Bowls Club", "lat": 53.22331, "lon": -4.1615677, "source_url": "https://www.openstreetmap.org/way/29319359"},
  {"source_ref": "way/30046416", "type": "football", "name": "Menai Bridge Football Field", "lat": 53.2251858, "lon": -4.1655706, "source_url": "https://www.openstreetmap.org/way/30046416"},
  {"source_ref": "way/35272553", "type": "football", "name": "Maes Eilian football ground", "name_cy": "Cae pêl-droed Maes Eilian", "lat": 53.2244543, "lon": -4.20905, "source_url": "https://www.openstreetmap.org/way/35272553"},
  {"source_ref": "way/37253779", "type": "bowls", "name": "Llanfairpwll Crown Green Bowls Club", "lat": 53.2226291, "lon": -4.2062769, "source_url": "https://www.openstreetmap.org/way/37253779"},
  {"source_ref": "way/47370176", "type": "hall", "name": "Pentraeth Memorial Hall", "name_cy": "Neuadd Goffa Pentraeth", "lat": 53.2826586, "lon": -4.2125043, "source_url": "https://www.openstreetmap.org/way/47370176"},
  {"source_ref": "way/88743155", "type": "golf", "name": "Bull Bay Golf Club", "name_cy": "Clwb Golff Porth Llechog", "address": "Ffordd Porth Llechog", "postcode": "LL68 9RY", "website": "https://bullbaygc.co.uk/", "lat": 53.4131987, "lon": -4.3682343, "source_url": "https://www.openstreetmap.org/way/88743155"},
  {"source_ref": "way/88837679", "type": "football", "name": "Amlwch FC", "lat": 53.409388, "lon": -4.3530829, "source_url": "https://www.openstreetmap.org/way/88837679"},
  {"source_ref": "way/88879415", "type": "football", "name": "Cemaes Bay FC", "lat": 53.4068012, "lon": -4.4550783, "details": {"wikidata": "Q2944188"}, "source_url": "https://www.openstreetmap.org/way/88879415"},
  {"source_ref": "way/89370233", "type": "leisure_centre", "name": "Amlwch Leisure Centre", "name_cy": "Canolfan Hamdden Amlwch", "lat": 53.4031889, "lon": -4.3492663, "source_url": "https://www.openstreetmap.org/way/89370233"},
  {"source_ref": "way/89416643", "type": "golf", "name": "Mon Golf Complex", "website": "https://www.golfmon.co.uk/", "lat": 53.2647263, "lon": -4.3078399, "source_url": "https://www.openstreetmap.org/way/89416643"},
  {"source_ref": "way/89502181", "type": "bowls", "name": "Benllech Crown Green Bowls Club", "lat": 53.3221175, "lon": -4.2253121, "source_url": "https://www.openstreetmap.org/way/89502181"},
  {"source_ref": "way/92875255", "type": "watersports", "name": "Holyhead Marina", "lat": 53.3199489, "lon": -4.6402203, "source_url": "https://www.openstreetmap.org/way/92875255"},
  {"source_ref": "way/94417324", "type": "leisure_centre", "name": "Plas Arthur Leisure Centre", "name_cy": "Canolfan Hamdden Plas Arthur", "lat": 53.2561242, "lon": -4.3179556, "source_url": "https://www.openstreetmap.org/way/94417324"},
  {"source_ref": "way/94555148", "type": "bowls", "name": "Llanerchymedd Crown Green Bowls Club", "lat": 53.3312694, "lon": -4.3785222, "source_url": "https://www.openstreetmap.org/way/94555148"},
  {"source_ref": "way/106821581", "type": "bowls", "name": "Beaumaris Town Crown Green Bowls Club", "lat": 53.264909, "lon": -4.0882319, "source_url": "https://www.openstreetmap.org/way/106821581"},
  {"source_ref": "way/108758188", "type": "football", "name": "Holyhead Hotspurs", "lat": 53.2958611, "lon": -4.6307053, "source_url": "https://www.openstreetmap.org/way/108758188"},
  {"source_ref": "way/108758189", "type": "leisure_centre", "name": "Holyhead Leisure Centre", "name_cy": "Canolfan Hamdden Caergybi", "lat": 53.2955316, "lon": -4.6292703, "source_url": "https://www.openstreetmap.org/way/108758189"},
  {"source_ref": "way/108770550", "type": "leisure_centre", "name": "Canolfan Beaumaris", "lat": 53.2651046, "lon": -4.093246, "source_url": "https://www.openstreetmap.org/way/108770550"},
  {"source_ref": "way/122724965", "type": "golf", "name": "Storws Wen Golf Club", "website": "https://www.storwswengolfclub.com/", "lat": 53.3175125, "lon": -4.2532528, "details": {"wikidata": "Q7620359"}, "source_url": "https://www.openstreetmap.org/way/122724965"},
  {"source_ref": "way/132067395", "type": "cricket", "name": "Menai Bridge Cricket Club", "lat": 53.2275715, "lon": -4.1743254, "source_url": "https://www.openstreetmap.org/way/132067395"},
  {"source_ref": "way/143876639", "type": "hall", "name": "Canolfan Iorwerth Rowlands Centre", "lat": 53.2635591, "lon": -4.0947409, "source_url": "https://www.openstreetmap.org/way/143876639"},
  {"source_ref": "way/160095803", "type": "cinema_arts", "name": "Empire Cinema", "address": "39 Stanley Street, Holyhead", "postcode": "LL65 1HL", "website": "https://holyheadcinema.co.uk/", "lat": 53.3127322, "lon": -4.6332323, "source_url": "https://www.openstreetmap.org/way/160095803"},
  {"source_ref": "way/176488555", "type": "golf", "name": "Baron Hill Golf Club", "website": "https://www.baronhill.co.uk/", "lat": 53.2568929, "lon": -4.1141325, "source_url": "https://www.openstreetmap.org/way/176488555"},
  {"source_ref": "way/179274670", "type": "hall", "name": "Neuadd Glannau Ffraw", "lat": 53.1909105, "lon": -4.4649026, "source_url": "https://www.openstreetmap.org/way/179274670"},
  {"source_ref": "way/256711036", "type": "skate_park", "name": "Holyhead Skate Park", "name_cy": "Parc Sglefrio Caergybi", "lat": 53.3115136, "lon": -4.6423961, "source_url": "https://www.openstreetmap.org/way/256711036"},
  {"source_ref": "way/256711038", "type": "bowls", "name": "Holyhead Crown Green Bowls Club", "lat": 53.3114381, "lon": -4.6429588, "source_url": "https://www.openstreetmap.org/way/256711038"},
  {"source_ref": "way/264840724", "type": "motorsport", "name": "Anglesey Circuit", "name_cy": "Trac Môn", "lat": 53.190417, "lon": -4.4982187, "details": {"wikidata": "Q4763391"}, "source_url": "https://www.openstreetmap.org/way/264840724"},
  {"source_ref": "way/285572801", "type": "football", "name": "Gaerwen FC", "lat": 53.2205936, "lon": -4.2783621, "source_url": "https://www.openstreetmap.org/way/285572801"},
  {"source_ref": "way/323120784", "type": "golf", "name": "Henllys Golf Club", "lat": 53.2792415, "lon": -4.1012157, "source_url": "https://www.openstreetmap.org/way/323120784"},
  {"source_ref": "way/343920225", "type": "hall", "name": "Y Ganolfan, Brynsiencyn", "address": "Ffordd Barras", "lat": 53.179094, "lon": -4.2697411, "source_url": "https://www.openstreetmap.org/way/343920225"},
  {"source_ref": "way/367141142", "type": "bowls", "name": "Rhosneigr Tennis and Bowling Club", "name_cy": "Clwb Tennis a Bowlio Rhosneigr", "website": "https://clubspark.lta.org.uk/RhosneigrSportsClub", "lat": 53.2349198, "lon": -4.5116269, "source_url": "https://www.openstreetmap.org/way/367141142"},
  {"source_ref": "way/367319084", "type": "bowls", "name": "Trearddur Bay Bowling Green", "name_cy": "Lawnt Fowlio Bae Trearddur", "lat": 53.2817117, "lon": -4.620173, "source_url": "https://www.openstreetmap.org/way/367319084"},
  {"source_ref": "way/397513224", "type": "hall", "name": "Rhosneigr Village Hall", "address": "High Street, Rhosneigr", "postcode": "LL64 5UX", "lat": 53.2274163, "lon": -4.5209103, "source_url": "https://www.openstreetmap.org/way/397513224"},
  {"source_ref": "way/442097972", "type": "hall", "name": "Llanddona Village Hall", "name_cy": "Neuadd Bentref Llanddona", "lat": 53.2929021, "lon": -4.1377029, "source_url": "https://www.openstreetmap.org/way/442097972"},
  {"source_ref": "way/478156965", "type": "bowls", "name": "Peibio Crown Green Bowls Club", "lat": 53.3064708, "lon": -4.6172878, "source_url": "https://www.openstreetmap.org/way/478156965"},
  {"source_ref": "way/517910904", "type": "football", "name": "Aberffraw Football Club", "name_cy": "Clwb Pêl-droed Aberffraw", "website": "https://www.pitchero.com/clubs/cpdaberffraw/", "lat": 53.2278414, "lon": -4.482516, "source_url": "https://www.openstreetmap.org/way/517910904"},
  {"source_ref": "way/517914286", "type": "golf", "name": "Anglesey Golf Course", "address": "Station Road", "postcode": "LL64 5QX", "website": "https://angleseygolfclub.co.uk/", "lat": 53.2425012, "lon": -4.5139929, "source_url": "https://www.openstreetmap.org/way/517914286"},
  {"source_ref": "way/518028729", "type": "golf", "name": "Beach Golf Course", "postcode": "LL65 2YT", "lat": 53.2785804, "lon": -4.6121156, "source_url": "https://www.openstreetmap.org/way/518028729"},
  {"source_ref": "way/736375138", "type": "bowls", "name": "Llangefni Crown Green Bowls Club", "lat": 53.2590912, "lon": -4.3095554, "source_url": "https://www.openstreetmap.org/way/736375138"},
  {"source_ref": "way/779320208", "type": "skate_park", "name": "Beaumaris Skate Park", "name_cy": "Parc Sglefrio Biwmares", "lat": 53.2629158, "lon": -4.0995883, "source_url": "https://www.openstreetmap.org/way/779320208"},
  {"source_ref": "way/793320576", "type": "cinema_arts", "name": "Ucheldre Centre", "address": "Mill Bank, Holyhead", "postcode": "LL65 1TE", "website": "https://www.ucheldre.org/", "lat": 53.3093822, "lon": -4.6383278, "facilities": {"wheelchair": true}, "opening_hours": "Mo-Sa 10:00-17:00; Su 14:00-17:00", "details": {"wikidata": "Q7876690"}, "source_url": "https://www.openstreetmap.org/way/793320576"},
  {"source_ref": "way/916756827", "type": "hall", "name": "Llandegfan Parish Hall", "name_cy": "Neuadd y Plwyf Llandegfan", "lat": 53.2441664, "lon": -4.1514653, "source_url": "https://www.openstreetmap.org/way/916756827"},
  {"source_ref": "way/978792129", "type": "fitness", "name": "Island Pilates", "lat": 53.2254738, "lon": -4.1632287, "source_url": "https://www.openstreetmap.org/way/978792129"},
  {"source_ref": "way/1086948947", "type": "climbing", "name": "The Indy Climbing Wall", "website": "https://www.indyclimbingwall.co.uk/", "lat": 53.2188453, "lon": -4.1991968, "source_url": "https://www.openstreetmap.org/way/1086948947"},
  {"source_ref": "way/1088531112", "type": "hall", "name": "Llangoed Village Hall", "name_cy": "Canolfan Llangoed", "address": "Llangoed", "postcode": "LL58 8NY", "lat": 53.2968495, "lon": -4.087531, "source_url": "https://www.openstreetmap.org/way/1088531112"},
  {"source_ref": "way/1169744983", "type": "hall", "name": "David Hughes Village Hall", "address": "High Street, Cemaes", "postcode": "LL67 0HL", "lat": 53.4115597, "lon": -4.4526455, "source_url": "https://www.openstreetmap.org/way/1169744983"},
  {"source_ref": "way/1174860111", "type": "hall", "name": "Llanfachraeth Village Hall", "name_cy": "Neuadd Bentref Llanfachraeth", "postcode": "LL65 4UL", "lat": 53.3115363, "lon": -4.5306385, "source_url": "https://www.openstreetmap.org/way/1174860111"},
  {"source_ref": "way/1231393030", "type": "skate_park", "name": "Menai Bridge Skate Park", "name_cy": "Parc Sglefrio Porthaethwy", "lat": 53.2300283, "lon": -4.1685234, "source_url": "https://www.openstreetmap.org/way/1231393030"},
  {"source_ref": "way/1243490635", "type": "motorsport", "name": "Cartio Môn", "lat": 53.2750263, "lon": -4.5014096, "source_url": "https://www.openstreetmap.org/way/1243490635"},
  {"source_ref": "way/1273632330", "type": "hall", "name": "Caergeiliog Village Hall", "name_cy": "Y Neuadd Caergeiliog", "address": "Ffordd Caergybi, Caergeiliog", "lat": 53.2749012, "lon": -4.5338045, "source_url": "https://www.openstreetmap.org/way/1273632330"},
  {"source_ref": "way/1276049045", "type": "hall", "name": "Talwrn Village Hall", "name_cy": "Neuadd Pentref Talwrn", "lat": 53.2696116, "lon": -4.2649839, "source_url": "https://www.openstreetmap.org/way/1276049045"},
  {"source_ref": "way/1322085495", "type": "hall", "name": "St Michael's Church Hall Valley", "address": "Lon Gardener, Holyhead", "postcode": "LL65 3DN", "telephone": "+44 1407 740039", "lat": 53.2845123, "lon": -4.5631473, "opening_hours": "Th 16:00-18:00; Fr 12:00-14:00; Su 11:00-13:00; Mo 18:00-20:00", "source_url": "https://www.openstreetmap.org/way/1322085495"},
  {"source_ref": "way/1377199828", "type": "football", "name": "Gwalchmai Football Club", "name_cy": "CPD Gwalchmai", "lat": 53.2547229, "lon": -4.4087232, "source_url": "https://www.openstreetmap.org/way/1377199828"},
  {"source_ref": "way/1377824310", "type": "football", "name": "CPD Glantraeth FC", "lat": 53.2026001, "lon": -4.3795353, "source_url": "https://www.openstreetmap.org/way/1377824310"},
  {"source_ref": "relation/10677648", "type": "golf", "name": "Holyhead Golf Club", "website": "https://www.holyheadgolfclub.co.uk/", "lat": 53.2893843, "lon": -4.6318634, "details": {"wikidata": "Q24883782"}, "source_url": "https://www.openstreetmap.org/relation/10677648"}
]$rows$);
