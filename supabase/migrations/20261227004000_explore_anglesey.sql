-- Explore Anglesey: attractions and hidden gems by area, with what each costs to visit.
--
--   * explore_spots: one row per place. The areas are drawn in src/lib/explore-areas.json, and photos are matched
--     by slug in src/lib/content-photos.json. place_ref ties a spot to its page in Places to Visit by official reference.
--   * A hidden gem starts as 'waiting', so nobody but an administrator sees it until it is approved under
--     Admin > Eat, drink and visit. Some places can't cope with more visitors, or aren't safe to reach.
--   * Costs: entry and parking are 'free', 'paid', 'open' (no ticket, such as a beach) or 'none' (no car park).
--     Null means it isn't known, and the page says so. An amount needs the official page it was read on and the
--     date. Once it is older than explore.price_max_days, or past its own end date, the site stops showing it and
--     links to the page instead. Administrators are reminded from explore.recheck_days.
--
-- The Welsh is a draft for review. Facts were read on the pages named here on 27 December 2026.

create table public.explore_spots (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  area text not null check (area in ('holy-island', 'north-coast', 'east-coast', 'menai-strait', 'south-west', 'heart')),
  kind text not null check (kind in ('attraction', 'gem')),
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'declined')),
  type public.place_type not null,
  name_en text not null check (char_length(trim(name_en)) between 2 and 120),
  name_cy text not null check (char_length(trim(name_cy)) between 2 and 120),
  why_en text not null check (char_length(trim(why_en)) between 10 and 400),
  why_cy text not null check (char_length(trim(why_cy)) between 10 and 400),
  lat double precision not null check (lat between 53.0 and 53.5),
  lon double precision not null check (lon between -4.8 and -3.9),
  -- A postal address, where directions to it are better than to the position.
  destination text check (char_length(destination) <= 200),
  place_ref text check (char_length(place_ref) <= 120),
  entry text check (entry in ('open', 'free', 'paid')),
  entry_en text check (char_length(entry_en) <= 300),
  entry_cy text check (char_length(entry_cy) <= 300),
  entry_url text check (entry_url ~* '^https://[^\s<>"]+$'),
  entry_until date,
  entry_checked date not null default current_date,
  parking text check (parking in ('free', 'paid', 'none')),
  parking_en text check (char_length(parking_en) <= 300),
  parking_cy text check (char_length(parking_cy) <= 300),
  parking_url text check (parking_url ~* '^https://[^\s<>"]+$'),
  parking_until date,
  parking_checked date not null default current_date,
  toilets text check (toilets in ('yes', 'seasonal', 'no')),
  dogs text check (dogs in ('yes', 'leads', 'seasonal', 'no')),
  note_en text check (char_length(note_en) <= 300),
  note_cy text check (char_length(note_cy) <= 300),
  source_name text not null check (char_length(trim(source_name)) between 2 and 120),
  source_url text not null check (source_url ~* '^https://[^\s<>"]+$'),
  sort_order integer not null default 100,
  decided_at timestamptz,
  updated_at timestamptz not null default now(),
  -- Both languages or neither, and never an amount without the page it came from.
  constraint explore_entry_sourced check ((entry_en is null) = (entry_cy is null) and (entry_en is null or (entry is not null and entry_url is not null))),
  constraint explore_parking_sourced check ((parking_en is null) = (parking_cy is null) and (parking_en is null or (parking is not null and parking_url is not null))),
  constraint explore_note_both check ((note_en is null) = (note_cy is null))
);
create index explore_spots_area on public.explore_spots (area, sort_order) where status = 'approved';

create or replace function app.explore_decided() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status then
    new.decided_at := now();
  end if;
  return new;
end $$;
create trigger explore_spots_decided before update of status on public.explore_spots for each row execute function app.explore_decided();
create trigger explore_spots_touch before update on public.explore_spots for each row execute function app.touch_updated_at();
create trigger explore_spots_audit after insert or update or delete on public.explore_spots for each row execute function app.write_audit();

alter table public.explore_spots enable row level security;
create policy explore_spots_read on public.explore_spots for select using (status = 'approved' or app.is_admin());
create policy explore_spots_admin on public.explore_spots for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.explore_spots from anon, authenticated;
grant select on public.explore_spots to anon, authenticated;
grant insert, update, delete on public.explore_spots to authenticated;

insert into public.site_settings (key, value, is_public, description) values
  ('explore.recheck_days', '90', false, 'Explore Anglesey: days before an administrator is asked to check a price again'),
  ('explore.price_max_days', '180', true, 'Explore Anglesey: days after which a price that has not been checked is no longer shown')
on conflict (key) do nothing;

-- True while an amount can still be shown.
create or replace function app.explore_current(p_checked date, p_until date) returns boolean
language sql stable set search_path = public as $$
  select p_checked + app.setting_int('explore.price_max_days', 180) >= current_date and (p_until is null or p_until >= current_date)
$$;

-- An amount to check again: its end date has passed, or nobody has looked for a while.
create or replace function app.explore_due(s public.explore_spots) returns boolean
language sql stable set search_path = public as $$
  select s.status <> 'declined' and (
    (s.entry_en is not null and s.entry = 'paid' and (s.entry_checked + app.setting_int('explore.recheck_days', 90) <= current_date or s.entry_until < current_date))
    or (s.parking_en is not null and s.parking = 'paid' and (s.parking_checked + app.setting_int('explore.recheck_days', 90) <= current_date or s.parking_until < current_date)))
$$;

create or replace function app.explore_cost(p_kind text, p_en text, p_cy text, p_url text, p_checked date, p_until date) returns jsonb
language sql stable set search_path = public as $$
  select case when p_kind is not null then jsonb_build_object('kind', p_kind, 'url', p_url, 'checked', p_checked,
    'en', case when app.explore_current(p_checked, p_until) then p_en end,
    'cy', case when app.explore_current(p_checked, p_until) then p_cy end) end
$$;

-- What the page shows: approved places only, whoever is asking. An amount that is out of date is left out here.
create or replace function public.explore_spots_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'slug', s.slug, 'area', s.area, 'kind', s.kind, 'type', s.type, 'name_en', s.name_en, 'name_cy', s.name_cy,
    'why_en', s.why_en, 'why_cy', s.why_cy, 'lat', s.lat, 'lon', s.lon, 'destination', s.destination,
    'entry', app.explore_cost(s.entry, s.entry_en, s.entry_cy, s.entry_url, s.entry_checked, s.entry_until),
    'parking', app.explore_cost(s.parking, s.parking_en, s.parking_cy, s.parking_url, s.parking_checked, s.parking_until),
    'toilets', s.toilets, 'dogs', s.dogs, 'note_en', s.note_en, 'note_cy', s.note_cy,
    'source_name', s.source_name, 'source_url', s.source_url,
    'place_id', (select p.id from places p where s.place_ref in (p.datamap_ref, p.listed_ref, p.osm_ref) and p.active and not p.hidden limit 1)
  ) order by s.sort_order, s.name_en), '[]')
  from explore_spots s where s.status = 'approved'
$$;
grant execute on function public.explore_spots_list() to anon, authenticated;

create or replace function public.admin_explore_spots() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object('due', app.explore_due(s)) order by s.name_en) from explore_spots s), '[]');
end $$;
revoke execute on function public.admin_explore_spots() from public, anon;
grant execute on function public.admin_explore_spots() to authenticated;

insert into public.explore_spots (slug, area, kind, status, type, name_en, name_cy, why_en, why_cy, lat, lon, destination, place_ref,
  entry, entry_en, entry_cy, entry_url, entry_until, parking, parking_en, parking_cy, parking_url, parking_until,
  toilets, dogs, note_en, note_cy, source_name, source_url, sort_order) values
  ('south-stack-lighthouse', 'holy-island', 'attraction', 'approved', 'attraction', 'South Stack Lighthouse', 'Goleudy Ynys Lawd', 'A working lighthouse on its own small island, reached down 400 steps cut into the cliff. Thousands of seabirds nest here in spring and summer.', 'Goleudy sy''n dal i weithio ar ei ynys fechan ei hun, i lawr 400 o risiau yn y clogwyn. Mae miloedd o ada''r môr yn nythu yma yn y gwanwyn a''r haf.', 53.30676, -4.69923, 'South Stack Lighthouse, Holyhead, LL65 1YH', null, 'paid', 'Adult £10, child up to 16 £5, concession £8, family of up to 5 £25.', 'Oedolyn £10, plentyn hyd at 16 oed £5, consesiwn £8, teulu o hyd at 5 £25.', 'https://www.trinityhouse.co.uk/lighthouse-visitor-centres/south-stack-lighthouse-visitor-centre', null, 'paid', null, null, 'https://cadw.gov.wales/visit/places-to-visit/holyhead-mountain-hut-circles', null, 'yes', 'yes', 'The lighthouse was closed for essential maintenance in December 2026. Check that it has reopened before you travel. High winds can also close the island.', 'Roedd y goleudy ar gau ar gyfer gwaith cynnal a chadw hanfodol ym mis Rhagfyr 2026. Gwiriwch ei fod wedi ailagor cyn teithio. Gall gwyntoedd cryfion gau''r ynys hefyd.', 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/south-stack-lighthouse', 10),
  ('breakwater-country-park', 'holy-island', 'attraction', 'approved', 'country_park', 'Holyhead Breakwater Country Park', 'Parc Gwledig Morglawdd Caergybi', 'The old quarry that supplied stone for the breakwater. It has a lake, a visitor centre, a café and paths to North Stack and Holyhead Mountain.', 'Yr hen chwarel a roddodd y cerrig ar gyfer y morglawdd. Mae yma lyn, canolfan ymwelwyr, caffi a llwybrau i Ynys Arw a Mynydd Twr.', 53.31641, -4.66441, null, 'country_park/Breakwater Quarry', 'open', null, null, null, null, 'paid', 'Up to 1 hour £1.50, 2 hours £4, 4 hours £6, 12 hours £10. Charges apply 8am to 8pm.', 'Hyd at 1 awr £1.50, 2 awr £4, 4 awr £6, 12 awr £10. Codir tâl rhwng 8am ac 8pm.', 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/holyhead-breakwater-country-park', null, 'yes', 'yes', null, null, 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/holyhead-breakwater-park', 20),
  ('trearddur-bay', 'holy-island', 'attraction', 'approved', 'beach', 'Trearddur Bay', 'Bae Trearddur', 'A wide sandy beach with rock pools, slipways and cafés close by. Buoys mark the bathing area.', 'Traeth tywod llydan gyda phyllau creigiog, llithrfeydd a chaffis gerllaw. Mae bwiaun nodi''r ardal ymdrochi.', 53.2789, -4.61563, null, 'bathing/40000', 'open', null, null, null, null, 'paid', 'Up to 1 hour £1.50, 2 hours £4, 4 hours £8, 12 hours £12. Charges apply 8am to 8pm.', 'Hyd at 1 awr £1.50, 2 awr £4, 4 awr £8, 12 awr £12. Codir tâl rhwng 8am ac 8pm.', 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/trearddur-bay-lon-st-ffraid', null, 'yes', 'seasonal', 'The Lôn St Ffraid car park has a height limit of 6 feet 6 inches.', 'Uchder mwyaf maes parcio Lôn St Ffraid yw 6 troedfedd 6 modfedd.', 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/trearddur-bay', 30),
  ('penrhos-feilw', 'holy-island', 'gem', 'waiting', 'historic_site', 'Penrhos Feilw Standing Stones', 'Meini Hirion Penrhosfeilw', 'Two Bronze Age stones, each about 3 metres tall, standing side by side in a field with Holyhead Mountain behind them.', 'Dau faen o''r Oes Efydd, y ddau tua 3 metr o uchder, yn sefyll ochr yn ochr mewn cae gyda Mynydd Twr y tu ôl iddynt.', 53.29563, -4.66175, null, 'cadw/AN017', 'free', null, null, 'https://cadw.gov.wales/visit/places-to-visit/penrhosfeilw-standing-stones', null, 'none', null, null, 'https://cadw.gov.wales/visit/places-to-visit/penrhosfeilw-standing-stones', null, null, null, null, null, 'Cadw', 'https://cadw.gov.wales/visit/places-to-visit/penrhosfeilw-standing-stones', 40),
  ('rhoscolyn', 'holy-island', 'gem', 'waiting', 'viewpoint', 'Rhoscolyn and its sea arches', 'Rhoscolyn a''i bwâu môr', 'A sheltered sandy beach, with a clifftop walk to two natural arches: Bwa Gwyn, the white arch, and Bwa Du, the black arch.', 'Traeth tywod cysgodol, gyda llwybr pen clogwyn i ddau fwa naturiol: Bwa Gwyn a Bwa Du.', 53.24544, -4.59079, null, 'bathing/39995', 'open', null, null, null, null, 'paid', 'Up to 1 hour £1.50, 2 hours £4, 4 hours £8, 12 hours £12. Charges apply 8am to 8pm.', 'Hyd at 1 awr £1.50, 2 awr £4, 4 awr £8, 12 awr £12. Codir tâl rhwng 8am ac 8pm.', 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/rhoscolyn-beach-car-park', null, 'seasonal', 'yes', 'The walk to the arches follows high cliff edges. Keep children and dogs close.', 'Maer llwybr at y bwâu yn dilyn ymylon clogwyni uchel. Cadwch blant a chŵn yn agos.', 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/landscape/rhoscolyn', 50),
  ('church-bay', 'north-coast', 'attraction', 'approved', 'beach', 'Church Bay and Swtan', 'Porth Swtan', 'A sand and pebble beach beneath cliffs. Swtan, a thatched cottage restored to how it was in 1910, stands nearby and is a small museum.', 'Traeth tywod a cherrig mân o dan glogwyni. Gerllaw mae Swtan, bwthyn to gwellt wedi''i adfer fel yr oedd yn 1910, sy''n amgueddfa fechan.', 53.37157, -4.55515, null, 'bathing/40030', 'open', null, null, null, null, 'paid', 'Up to 1 hour £1.50, 2 hours £4, 4 hours £8, 12 hours £12. Charges apply 8am to 8pm.', 'Hyd at 1 awr £1.50, 2 awr £4, 4 awr £8, 12 awr £12. Codir tâl rhwng 8am ac 8pm.', 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/church-bay-swtan', null, 'seasonal', 'yes', 'The path down to the beach is steep. Check with the museum for its opening times and charges.', 'Maer llwybr i lawr i''r traeth yn serth. Holwch yr amgueddfa am ei horiau agor a''i phrisiau.', 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/porth-swtan', 10),
  ('cemaes', 'north-coast', 'attraction', 'approved', 'beach', 'Cemaes Bay', 'Bae Cemaes', 'A sheltered beach and a small harbour on the north coast, close to the northernmost tip of Wales.', 'Traeth cysgodol a harbwr bach ar arfordir y gogledd, yn agos at fan mwyaf gogleddol Cymru.', 53.4142, -4.4492, null, 'bathing/40050', 'open', null, null, null, null, 'free', null, null, 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/cemaes-bay-wylfa', null, 'yes', 'seasonal', 'The free car park is Wylfa, on the west side of the village.', 'Y maes parcio am ddim yw Wylfa, ar ochr orllewinol y pentref.', 'Isle of Anglesey County Council', 'https://www.anglesey.gov.wales/en/Residents/Public-toilets/Public-toilets-on-Anglesey.aspx', 20),
  ('parys-mountain', 'north-coast', 'attraction', 'approved', 'attraction', 'Parys Mountain', 'Mynydd Parys', 'An old copper mine in reds, oranges, purples and yellows. A path runs around the top of the Great Opencast, dug with picks, shovels and gunpowder.', 'Hen waith copr yn goch, oren, porffor a melyn. Mae llwybr o amgylch pen y Great Opencast, a gloddiwyd â chaib, rhaw a phowdr gwn.', 53.3869, -4.3445, null, null, 'open', null, null, null, null, null, null, null, null, null, null, null, 'Stay on the marked paths. The ground hides old mine workings.', 'Cadwch at y llwybrau sydd wedi''u marcio. Mae hen weithfeydd o dan y ddaear.', 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/landscape/parys-mountain', 30),
  ('cemlyn-bay', 'north-coast', 'gem', 'waiting', 'nature_reserve', 'Cemlyn Bay', 'Bae Cemlyn', 'A curved shingle ridge between the open sea and a lagoon. In summer the lagoon is home to the only breeding colony of Sandwich terns in Wales.', 'Cefnen o raean rhwng y môr agored a lagŵn. Yn yr haf mae''r lagŵn yn gartref i''r unig nythfa o fôr-wenoliaid pigddu yng Nghymru.', 53.40879, -4.5048, null, null, 'open', null, null, null, null, 'free', null, null, 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/cemlyn-tyddyn-sydney', null, null, null, 'Follow the wardens'' signs while the terns are nesting. The car park has a height limit of 6 feet 6 inches.', 'Dilynwch arwyddion y wardeniaid tra bo''r môr-wenoliaid yn nythu. Uchder mwyaf y maes parcio yw 6 troedfedd 6 modfedd.', 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/landscape/cemlyn-bay', 40),
  ('point-lynas', 'north-coast', 'gem', 'waiting', 'viewpoint', 'Porth Eilian and Point Lynas', 'Porth Eilian a Thrwyn Eilian', 'A small cove below a headland with a white, square lighthouse. A good place to look for porpoises, dolphins and seals.', 'Cildraeth bach o dan bentir gyda goleudy gwyn, sgwâr. Lle da i chwilio am lamidyddion, dolffiniaid a morloi.', 53.41042, -4.29712, null, null, 'open', null, null, null, null, 'free', null, null, 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/llaneilian-fagwyr-isaf', null, 'seasonal', null, null, null, 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/landscape/amlwch-to-llaneilian', 50),
  ('benllech', 'east-coast', 'attraction', 'approved', 'beach', 'Benllech Beach', 'Traeth Benllech', 'One of the island''s most popular beaches, with fine golden sand that stretches a long way out at low tide. A beach wheelchair can be booked.', 'Un o draethau mwyaf poblogaidd yr ynys, gyda thywod euraidd sy''n ymestyn ymhell ar drai. Gellir archebu cadair olwyn traeth.', 53.31834, -4.21918, null, 'bathing/40100', 'open', null, null, null, null, 'paid', 'Up to 1 hour £1.50, 2 hours £4, 4 hours £8, 12 hours £12. Charges apply 8am to 8pm.', 'Hyd at 1 awr £1.50, 2 awr £4, 4 awr £8, 12 awr £12. Codir tâl rhwng 8am ac 8pm.', 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/benllech-lower-wendon', null, 'yes', 'seasonal', null, null, 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/benllech-beach', 10),
  ('din-lligwy', 'east-coast', 'attraction', 'approved', 'historic_site', 'Din Lligwy', 'Din Llugwy', 'The stone walls of a village from late Roman times, with the outlines of round huts and workshops still clear on the ground.', 'Waliau cerrig pentref o ddiwedd oes y Rhufeiniaid, gydag olion cytiau crwn a gweithdai i''w gweld yn glir o hyd.', 53.3503, -4.2594, null, 'cadw/AN023', 'free', null, null, 'https://cadw.gov.wales/visit/places-to-visit/din-llugwy-romano-british-village', null, null, null, null, null, null, null, null, 'Open 10am to 4pm. Closed 24 to 26 December and 1 January.', 'Ar agor 10am i 4pm. Ar gau 24 i 26 Rhagfyr ac 1 Ionawr.', 'Cadw', 'https://cadw.gov.wales/visit/places-to-visit/din-llugwy-romano-british-village', 20),
  ('moelfre', 'east-coast', 'attraction', 'approved', 'viewpoint', 'Moelfre', 'Moelfre', 'A fishing village around a pebble beach. The coast path leads north to Lligwy Bay and south to Traeth Bychan.', 'Pentref pysgota o amgylch traeth cerrig mân. Mae llwybr yr arfordir yn arwain i''r gogledd i Fae Lligwy ac i''r de i Draeth Bychan.', 53.3519, -4.23803, null, null, 'open', null, null, null, null, 'free', null, null, 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/moelfre-swn-yr-afon', null, 'seasonal', null, null, null, 'Isle of Anglesey County Council', 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/moelfre-swn-yr-afon', 30),
  ('capel-lligwy', 'east-coast', 'gem', 'waiting', 'historic_site', 'Capel Lligwy', 'Capel Llugwy', 'A roofless 12th-century chapel on its own in a field above Lligwy Bay. It may be all that is left of a lost community.', 'Capel heb do o''r 12fed ganrif, ar ei ben ei hun mewn cae uwchben Bae Lligwy. Efallai mai dyma''r cyfan sy''n weddill o gymuned goll.', 53.3522, -4.2565, null, 'cadw/AN056', 'free', null, null, 'https://cadw.gov.wales/visit/places-to-visit/capel-llugwy', null, null, null, null, null, null, null, 'no', 'Open 10am to 4pm. Closed 24 to 26 December and 1 January. Din Lligwy is a short walk away.', 'Ar agor 10am i 4pm. Ar gau 24 i 26 Rhagfyr ac 1 Ionawr. Mae Din Llugwy yn daith gerdded fer oddi yma.', 'Cadw', 'https://cadw.gov.wales/visit/places-to-visit/capel-llugwy', 40),
  ('red-wharf-bay', 'east-coast', 'gem', 'waiting', 'beach', 'Red Wharf Bay', 'Traeth Coch', 'A huge sweep of sand when the tide is out, with wading birds on the shore and red squirrels in the forest behind.', 'Ehangder enfawr o dywod ar drai, gydag adar hirgoes ar y lan a gwiwerod coch yn y goedwig y tu ôl.', 53.30593, -4.20752, null, null, 'open', null, null, null, null, 'free', null, null, 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/pentraeth-red-wharf-bay', null, 'seasonal', 'yes', 'Check the tide times before you walk out. The bay is wide and the sea can come in quickly.', 'Gwiriwch amserau''r llanw cyn cerdded allan. Mae''r bae yn llydan a''r môr yn gallu dod i mewn yn gyflym.', 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/wildlife/red-wharf-bay-and-pentraeth-forest', 50),
  ('beaumaris-castle', 'menai-strait', 'attraction', 'approved', 'castle', 'Beaumaris Castle', 'Castell Biwmares', 'Edward I''s last castle in Wales and a World Heritage Site: rings of walls inside a water-filled moat, never finished.', 'Castell olaf Edward I yng Nghymru a Safle Treftadaeth y Byd: cylchoedd o waliau y tu mewn i ffos llawn dŵr, heb eu gorffen erioed.', 53.2648, -4.0898, null, 'cadw/AN001', 'paid', 'Adult £10.40, age 5 to 17 and students £7.20, age 65 and over £9.30, family of up to 5 £33.30. Under 5s, disabled visitors and a companion free.', 'Oedolyn £10.40, 5 i 17 oed a myfyrwyr £7.20, 65 oed a hŷn £9.30, teulu o hyd at 5 £33.30. Am ddim i blant dan 5, ymwelwyr anabl a chydymaith.', 'https://cadw.gov.wales/visit/places-to-visit/beaumaris-castle', '2027-03-31', 'paid', 'Up to 1 hour £1.50, 2 hours £4, 4 hours £8, 12 hours £12. Charges apply 8am to 8pm.', 'Hyd at 1 awr £1.50, 2 awr £4, 4 awr £8, 12 awr £12. Codir tâl rhwng 8am ac 8pm.', 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/beaumaris-castle-car-and-coach-park', null, 'yes', 'yes', null, null, 'Cadw', 'https://cadw.gov.wales/visit/places-to-visit/beaumaris-castle', 10),
  ('beaumaris-gaol', 'menai-strait', 'attraction', 'approved', 'museum', 'Beaumaris Gaol', 'Carchar Biwmares', 'A Victorian prison with its cells, dim corridors and condemned cell. Local tradition says a prisoner cursed the church clock across the road.', 'Carchar o oes Fictoria gyda''i gelloedd, ei goridorau tywyll a''i gell y condemniedig. Yn ôl traddodiad, melltithiodd carcharor gloc yr eglwys gyferbyn.', 53.26335, -4.09508, 'Beaumaris Gaol, Steeple Lane, Beaumaris, LL58 8EP', null, 'paid', null, null, 'https://www.visitanglesey.co.uk/en-gb/explore/beaumaris-gaol', null, 'paid', 'Up to 1 hour £1.50, 2 hours £4, 4 hours £8, 12 hours £12. Charges apply 8am to 8pm.', 'Hyd at 1 awr £1.50, 2 awr £4, 4 awr £8, 12 awr £12. Codir tâl rhwng 8am ac 8pm.', 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/beaumaris-castle-car-and-coach-park', null, 'yes', null, 'Check the opening days before you travel.', 'Gwiriwch y diwrnodau agor cyn teithio.', 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/beaumaris-gaol', 20),
  ('penmon', 'menai-strait', 'attraction', 'approved', 'historic_site', 'Penmon Priory and Point', 'Priordy a Thrwyn Penmon', 'A 13th-century priory, carved crosses, a holy well and a dovecote. A road leads on to the black and white lighthouse facing Puffin Island.', 'Priordy o''r 13eg ganrif, croesau cerfiedig, ffynnon sanctaidd a cholomendy. Mae ffordd yn arwain ymlaen at y goleudy du a gwyn gyferbyn ag Ynys Seiriol.', 53.3055, -4.0568, null, 'cadw/AN027', 'free', null, null, 'https://cadw.gov.wales/visit/places-to-visit/penmon-priory-cross-and-st-seiriols-well', null, 'paid', null, null, 'https://cadw.gov.wales/visit/places-to-visit/penmon-priory-cross-and-st-seiriols-well', null, null, null, 'The car park isn''t run by Cadw. Its charges are shown on site.', 'Nid Cadw sy''n rhedeg y maes parcio. Mae''r prisiau i''w gweld yno.', 'Cadw', 'https://cadw.gov.wales/visit/places-to-visit/penmon-priory-cross-and-st-seiriols-well', 30),
  ('plas-newydd', 'menai-strait', 'attraction', 'approved', 'attraction', 'Plas Newydd House and Garden', 'Plas Newydd', 'A grand house on the shore of the Menai Strait, known for Rex Whistler''s largest painting. It has gardens, woodland walks and a play area.', 'Plasty ar lan Afon Menai, sy''n enwog am ddarlun mwyaf Rex Whistler. Mae yma erddi, llwybrau coediog a man chwarae.', 53.2032, -4.2177, 'Plas Newydd, Llanfairpwllgwyngyll, LL61 6DQ', 'plas-newydd', 'paid', 'Garden and grounds until 5 February: adult £9, age 5 to 17 £4.50, family of up to 5 £22.50, before Gift Aid. Under 5s free.', 'Gardd a thiroedd tan 5 Chwefror: oedolyn £9, 5 i 17 oed £4.50, teulu o hyd at 5 £22.50, cyn Cymorth Rhodd. Am ddim i blant dan 5.', 'https://www.nationaltrust.org.uk/visit/wales/plas-newydd-house-and-garden', '2027-02-05', 'free', null, null, 'https://www.nationaltrust.org.uk/visit/wales/plas-newydd-house-and-garden', null, 'yes', null, null, null, 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/plas-newydd-country-house-and-garden', 40),
  ('bryn-celli-ddu', 'menai-strait', 'attraction', 'approved', 'historic_site', 'Bryn Celli Ddu', 'Bryn Celli Ddu', 'A Stone Age tomb under a grass mound. At sunrise on the longest day of the year, light shines down the passage into the chamber.', 'Beddrod o Oes y Cerrig o dan dwmpath glaswellt. Ar doriad gwawr diwrnod hiraf y flwyddyn, mae''r golau''n tywynnu i lawr y cyntedd i''r siambr.', 53.2077, -4.2361, null, 'cadw/AN002', 'free', null, null, 'https://cadw.gov.wales/visit/places-to-visit/bryn-celli-ddu-chambered-tomb', null, 'free', 'Lay-by opposite the footpath.', 'Cilfan gyferbyn â''r llwybr troed.', 'https://cadw.gov.wales/visit/places-to-visit/bryn-celli-ddu-chambered-tomb', null, null, 'yes', null, null, 'Cadw', 'https://cadw.gov.wales/visit/places-to-visit/bryn-celli-ddu-chambered-tomb', 50),
  ('church-island', 'menai-strait', 'gem', 'waiting', 'viewpoint', 'Church Island', 'Ynys Tysilio', 'A tiny island with an old church, reached by a causeway from the woods at Menai Bridge. The Belgian Promenade leads on to the suspension bridge.', 'Ynys fechan gyda hen eglwys, ar draws sarn o''r coed ym Mhorthaethwy. Mae Promenâd y Belgiaid yn arwain ymlaen at y bont grog.', 53.2246, -4.1722, null, null, 'open', null, null, null, null, 'paid', null, null, 'https://www.visitanglesey.co.uk/en-gb/explore/wildlife/coed-cyrnol-and-church-island', null, null, null, 'The island is a cemetery. Please keep to the paths.', 'Mynwent yw''r ynys. Cadwch at y llwybrau, os gwelwch yn dda.', 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/wildlife/coed-cyrnol-and-church-island', 60),
  ('aberlleiniog-castle', 'menai-strait', 'gem', 'waiting', 'castle', 'Aberlleiniog Castle', 'Castell Aberlleiniog', 'A little-known Norman castle on a mound, hidden in a quiet woodland nature reserve with paths and boardwalks.', 'Castell Normanaidd anadnabyddus ar domen, ynghudd mewn gwarchodfa natur goediog a thawel gyda llwybrau pren.', 53.29242, -4.07729, null, null, 'free', null, null, 'https://www.visitanglesey.co.uk/en-gb/explore/aberlleiniog-castle', null, 'free', null, null, 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/penmon-lleiniog', null, null, 'yes', 'Park at Lleiniog beach or in Llangoed village. The beach car park has a height limit of 6 feet 6 inches.', 'Parciwch wrth draeth Lleiniog neu ym mhentref Llangoed. Uchder mwyaf maes parcio''r traeth yw 6 troedfedd 6 modfedd.', 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/aberlleiniog-castle', 70),
  ('llanddwyn', 'south-west', 'attraction', 'approved', 'beach', 'Llanddwyn Beach and Island', 'Traeth ac Ynys Llanddwyn', 'A long beach backed by forest, with views of Eryri. At its end is Ynys Llanddwyn, the tidal island of St Dwynwen, the Welsh patron saint of lovers.', 'Traeth hir gyda choedwig y tu ôl iddo a golygfeydd o Eryri. Yn y pen draw mae Ynys Llanddwyn, ynys lanw Santes Dwynwen, nawddsant cariadon Cymru.', 53.14468, -4.38506, null, 'nnr/00011', 'open', null, null, null, null, 'paid', 'Up to 30 minutes free, 2 hours £5, then 70p for every 20 minutes, all day £15. Charges apply 6am to midnight. The machine takes contactless only.', 'Hyd at 30 munud am ddim, 2 awr £5, yna 70c am bob 20 munud, trwy''r dydd £15. Codir tâl rhwng 6am a hanner nos. Dim ond taliadau digyswllt y mae''r peiriant yn eu derbyn.', 'https://cyfoethnaturiolcymru.gov.uk/days-out/places-to-visit/north-west-wales/newborough/?lang=en', null, 'yes', 'seasonal', 'The highest tides cut the island off. Check the tide times before you cross.', 'Maer llanw uchaf yn ynysu''r ynys. Gwiriwch amserau''r llanw cyn croesi.', 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/llanddwyn-beach', 10),
  ('barclodiad-y-gawres', 'south-west', 'attraction', 'approved', 'historic_site', 'Barclodiad y Gawres', 'Barclodiad y Gawres', 'A Stone Age tomb on a headland above Porth Trecastell. Five of its stones are carved with zigzags and spirals.', 'Beddrod o Oes y Cerrig ar bentir uwchben Porth Trecastell. Mae pump o''i gerrig wedi''u cerfio â llinellau igam-ogam a throellau.', 53.2072, -4.5035, null, 'cadw/AN032', 'free', null, null, 'https://cadw.gov.wales/visit/places-to-visit/barclodiad-y-gawres-chambered-tomb', null, null, null, null, null, null, null, 'yes', 'Seen from outside, 10am to 4pm. The coast here is eroding, so take care on the lower path.', 'Iw weld o''r tu allan, 10am i 4pm. Mae''r arfordir yn erydu yma, felly cymerwch ofal ar y llwybr isaf.', 'Cadw', 'https://cadw.gov.wales/visit/places-to-visit/barclodiad-y-gawres-chambered-tomb', 20),
  ('rhosneigr', 'south-west', 'attraction', 'approved', 'beach', 'Rhosneigr', 'Rhosneigr', 'Two broad sandy beaches known for watersports, with dunes, rocky outcrops and a boardwalk around part of Llyn Maelog.', 'Dau draeth tywod llydan sy''n adnabyddus am chwaraeon dŵr, gyda thwyni, creigiau a llwybr pren wrth Lyn Maelog.', 53.22734, -4.51983, null, 'bathing/39990', 'open', null, null, null, null, 'paid', 'Up to 1 hour £1.50, 2 hours £4, 4 hours £8, 12 hours £12. Charges apply 8am to 8pm.', 'Hyd at 1 awr £1.50, 2 awr £4, 4 awr £8, 12 awr £12. Codir tâl rhwng 8am ac 8pm.', 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/rhosneigr-library-1', null, 'yes', 'yes', null, null, 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/rhosneigr-beach', 30),
  ('sea-zoo', 'south-west', 'attraction', 'approved', 'zoo', 'Anglesey Sea Zoo', 'Sŵ Môr Môn', 'An aquarium of more than 150 species from the seas around the island, with a lobster hatchery and a seahorse nursery.', 'Acwariwm gyda mwy na 150 o rywogaethau o''r moroedd o amgylch yr ynys, gyda deorfa cimychiaid a meithrinfa morfeirch.', 53.1638, -4.2788, 'Anglesey Sea Zoo, Brynsiencyn, LL61 6TQ', 'anglesey-sea-zoo', 'paid', 'Adult £13.95, age 3 to 15 £12.50, age 60 and over, students and concessions £12.95. Family tickets from £25.95. Under 3s and carers free.', 'Oedolyn £13.95, 3 i 15 oed £12.50, 60 oed a hŷn, myfyrwyr a chonsesiynau £12.95. Tocynnau teulu o £25.95. Am ddim i blant dan 3 a gofalwyr.', 'https://www.angleseyseazoo.co.uk/opening-times-prices/', null, 'free', null, null, 'https://www.angleseyseazoo.co.uk/visiting/facilities/', null, 'yes', 'no', 'It opens on fewer days in winter, so check before you travel. There are free outdoor pens for dogs.', 'Mae ar agor ar lai o ddyddiau yn y gaeaf, felly gwiriwch cyn teithio. Mae corlannau am ddim i gŵn y tu allan.', 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/anglesey-sea-zoo', 40),
  ('llys-rhosyr', 'south-west', 'gem', 'waiting', 'historic_site', 'Llys Rhosyr', 'Llys Rhosyr', 'The foundations of a court of the princes of Gwynedd, and the only one in Wales with remains you can visit.', 'Sylfeini un o lysoedd tywysogion Gwynedd, a''r unig un yng Nghymru ag olion y gellir ymweld â nhw.', 53.1621, -4.3662, null, 'cadw/AN129', 'free', null, null, 'https://cadw.gov.wales/visit/places-to-visit/llys-rhosyr', null, 'free', null, null, 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/newborough-church-street', null, null, 'leads', 'Park in Church Street, Newborough, about 450 metres away.', 'Parciwch yn Stryd yr Eglwys, Niwbwrch, tua 450 metr i ffwrdd.', 'Cadw', 'https://cadw.gov.wales/visit/places-to-visit/llys-rhosyr', 50),
  ('oriel-mon', 'heart', 'attraction', 'approved', 'museum', 'Oriel Môn', 'Oriel Môn', 'The island''s museum and art gallery, with work by Charles Tunnicliffe and Kyffin Williams, a café and a play area.', 'Amgueddfa ac oriel gelf yr ynys, gyda gwaith Charles Tunnicliffe a Kyffin Williams, caffi a man chwarae.', 53.26364, -4.31091, 'Oriel Môn, Rhosmeirch, Llangefni, LL77 7TQ', null, 'free', null, null, 'https://www.visitanglesey.co.uk/en-gb/explore/oriel-mon', null, 'free', null, null, 'https://www.visitanglesey.co.uk/en-gb/explore/oriel-mon', null, 'yes', 'no', null, null, 'Oriel Môn', 'https://www.orielmon.org/en/about-us/plan-your-visit', 10),
  ('dingle', 'heart', 'attraction', 'approved', 'nature_reserve', 'The Dingle, Llangefni', 'Nant y Pandy, Llangefni', 'A wooded valley beside the river Cefni, with boardwalks, wooden sculptures and bluebells in spring. Look for kingfishers and dippers.', 'Dyffryn coediog ger Afon Cefni, gyda llwybrau pren, cerfluniau pren a chlychaur gog yn y gwanwyn. Chwiliwch am las y dorlan a bronwen y dŵr.', 53.2603, -4.3189, null, 'lnr/NANT Y PANDY (THE DINGLE)', 'open', null, null, null, null, 'paid', 'Up to 1 hour £1, 2 hours £1.50, 4 hours £3, 12 hours £5. Charges apply 8am to 8pm.', 'Hyd at 1 awr £1, 2 awr £1.50, 4 awr £3, 12 awr £5. Codir tâl rhwng 8am ac 8pm.', 'https://www.anglesey.gov.wales/en/residents/parking-roads-and-travel/parking/car-parks/llangefni-dingle', null, null, null, null, null, 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/wildlife/dingle-local-nature-reserve', 20),
  ('llyn-cefni', 'heart', 'gem', 'waiting', 'nature_reserve', 'Llyn Cefni', 'Llyn Cefni', 'A quiet lake in the middle of the island, crossed by a disused railway. The Lôn Las Cefni path leads here from the Dingle in Llangefni.', 'Llyn tawel yng nghanol yr ynys, gyda hen reilffordd yn ei groesi. Mae llwybr Lôn Las Cefni yn arwain yma o Nant y Pandy yn Llangefni.', 53.27111, -4.33556, null, null, 'open', null, null, null, null, null, null, null, null, null, null, null, null, null, 'Visit Anglesey', 'https://www.visitanglesey.co.uk/en-gb/explore/landscape/llyn-cefni', 30);
update public.explore_spots set entry_checked = '2026-12-27', parking_checked = '2026-12-27' where true;

-- The dashboard also counts hidden gems to approve and prices to check again.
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
    'organisations_total', (select count(*) from organisations where deleted_at is null and not unclaimed),
    'businesses_published', (select count(*) from organisations where deleted_at is null and directory_status = 'published' and not unclaimed),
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
    'booking_links_waiting', case when admin then (select count(*) from place_bookings b join places p on p.id = b.place_id
                                                    where b.mode = 'auto' and b.status = 'review'
                                                      and p.kind = 'eat_drink' and p.active and not p.hidden) end,
    'jobs_failing', case when admin then (select count(*) from app.job_feed where enabled and last_status = 'error') end,
    'listings_to_check', case when admin then app.listings_to_check() end,
    'gems_waiting', case when admin then (select count(*) from explore_spots where status = 'waiting') end,
    'explore_prices_due', case when admin then (select count(*) from explore_spots s where app.explore_due(s)) end
  ) into result
  from launch_state ls where ls.id = 1;
  return result;
end $$;
