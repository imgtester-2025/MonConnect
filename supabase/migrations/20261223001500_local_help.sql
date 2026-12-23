-- Local help, part 2 of 2.
--
--   * help_lines: helplines and support services reached by phone or online. Each row was read at
--     the provider's own page or an official directory (source_url) on checked_at. The Christmas
--     notices hide themselves after notice_until.
--   * community_services gains defibrillators (OpenStreetMap, imported), and food banks and
--     advice offices kept by hand. Their opening hours and notes are in `details`:
--     hours_en, hours_cy, note_en, note_cy, notice_en, notice_cy, notice_until.
--
-- Points for the hand-kept rows are the Food Standards Agency's published positions for the same
-- postcode, so they only sort and measure; directions use the postal address.
--
-- A defibrillator's cabinet code is never stored: the 999 call handler gives it out.

create table public.help_lines (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  topic text not null check (topic in ('talk', 'older', 'money', 'home', 'safety')),
  name_en text not null check (char_length(trim(name_en)) between 2 and 120),
  name_cy text not null check (char_length(trim(name_cy)) between 2 and 120),
  about_en text not null check (char_length(about_en) <= 300),
  about_cy text not null check (char_length(about_cy) <= 300),
  telephone text check (telephone ~ '^[0-9][0-9 ]{1,19}$'),
  text_number text check (text_number ~ '^[0-9][0-9 ]{1,19}$'),
  hours_en text check (char_length(hours_en) <= 160),
  hours_cy text check (char_length(hours_cy) <= 160),
  website text check (website ~* '^https://[^\s]+$'),
  source_url text not null check (source_url ~* '^https://[^\s]+$'),
  notice_en text check (char_length(notice_en) <= 200),
  notice_cy text check (char_length(notice_cy) <= 200),
  notice_until date,
  sort_order integer not null default 100,
  checked_at date not null default current_date,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint help_line_reachable check (telephone is not null or website is not null)
);
create trigger help_lines_touch before update on public.help_lines for each row execute function app.touch_updated_at();
create trigger help_lines_audit after insert or update or delete on public.help_lines for each row execute function app.write_audit();

alter table public.help_lines enable row level security;
create policy help_lines_read on public.help_lines for select using (active or app.is_admin());
create policy help_lines_admin on public.help_lines for all to authenticated using (app.is_admin()) with check (app.is_admin());
grant select on public.help_lines to anon, authenticated;
grant insert, update, delete on public.help_lines to authenticated;

insert into public.help_lines (slug, topic, name_en, name_cy, about_en, about_cy, telephone, text_number, hours_en, hours_cy,
                               website, source_url, notice_en, notice_cy, notice_until, sort_order, checked_at) values
  ('samaritans', 'talk', 'Samaritans', 'Y Samariaid', 'For anyone who is struggling, whatever it is. Free from any phone.', 'I unrhyw un sy''n ei chael hi''n anodd, beth bynnag ydyw. Am ddim o unrhyw ffôn.', '116 123', null, '24 hours a day, 365 days a year', '24 awr y dydd, 365 diwrnod y flwyddyn', 'https://www.samaritans.org/', 'https://www.samaritans.org/branches/bangor-north-wales/', null, null, null, 10, '2026-12-23'),
  ('samaritans-welsh', 'talk', 'Samaritans in Welsh', 'Y Samariaid yn Gymraeg', 'The Welsh language line, free to call.', 'Llinell Gymraeg, am ddim i''w ffonio.', '0808 164 0123', null, 'Every day, 7pm to 11pm', 'Bob dydd, 7pm i 11pm', 'https://www.samaritans.org/how-we-can-help/contact-samaritan/welsh-language-phone-line/', 'https://www.samaritans.org/how-we-can-help/contact-samaritan/welsh-language-phone-line/', null, null, null, 20, '2026-12-23'),
  ('nhs-111-mental-health', 'talk', 'NHS 111, option 2: urgent mental health help', 'GIG 111, opsiwn 2: cymorth iechyd meddwl brys', 'The North Wales mental health team, for people of any age, or if you are worried about someone. Free to call.', 'Tîm iechyd meddwl gogledd Cymru, i bobl o bob oed, neu os ydych yn poeni am rywun. Am ddim i''w ffonio.', '111', null, '24 hours a day, every day', '24 awr y dydd, bob dydd', null, 'https://bcuhb.nhs.wales/health-advice/mental-health-hub/111-press-2/', null, null, null, 30, '2026-12-23'),
  ('call-helpline', 'talk', 'C.A.L.L. mental health helpline for Wales', 'C.A.L.L., llinell gymorth iechyd meddwl Cymru', 'Someone to listen, and details of support near you.', 'Rhywun i wrando, a manylion cymorth yn eich ardal.', '0800 132 737', null, '24 hours a day, 365 days a year', '24 awr y dydd, 365 diwrnod y flwyddyn', 'https://callhelpline.org.uk/', 'https://callhelpline.org.uk/', null, null, null, 40, '2026-12-23'),
  ('childline', 'talk', 'Childline', 'Childline', 'For children and young people. Free, and you don''t need credit.', 'I blant a phobl ifanc. Am ddim, a does dim angen credyd.', '0800 1111', null, '24 hours a day, every day', '24 awr y dydd, bob dydd', 'https://www.childline.org.uk/', 'https://childline.org.uk/get-support/contacting-childline/', null, null, null, 50, '2026-12-23'),
  ('silver-line', 'older', 'The Silver Line', 'The Silver Line', 'Friendly conversation for people aged 55 and over. Calls are always free.', 'Sgwrs gyfeillgar i bobl 55 oed a hŷn. Mae galwadau bob amser am ddim.', '0800 470 8090', null, '24 hours a day, every day', '24 awr y dydd, bob dydd', 'https://www.thesilverline.org.uk/', 'https://www.thesilverline.org.uk/helpline/', null, null, null, 60, '2026-12-23'),
  ('age-uk-advice', 'older', 'Age UK Advice Line', 'Llinell Gyngor Age UK', 'Free advice for older people, their families and carers.', 'Cyngor am ddim i bobl hŷn, eu teuluoedd a''u gofalwyr.', '0800 678 1602', null, '8am to 7pm every day, including Christmas Day', '8am i 7pm bob dydd, gan gynnwys dydd Nadolig', 'https://www.ageuk.org.uk/', 'https://ageuk.org.uk/information-advice/support-christmas', null, null, null, 70, '2026-12-23'),
  ('age-cymru-gwynedd-mon', 'older', 'Age Cymru Gwynedd a Môn', 'Age Cymru Gwynedd a Môn', 'The local charity for older people.', 'Yr elusen leol i bobl hŷn.', '01286 677711', null, null, null, 'https://www.ageuk.org.uk/cymru/gwyneddamon/', 'https://www.ageuk.org.uk/cymru/gwyneddamon/about-us/contact-us/', 'Christmas opening is not confirmed.', 'Nid yw oriau agor y Nadolig wedi''u cadarnhau.', '2027-01-04', 80, '2026-12-23'),
  ('age-cymru-advice', 'older', 'Age Cymru Advice', 'Cyngor Age Cymru', 'Information and advice for older people in Wales.', 'Gwybodaeth a chyngor i bobl hŷn yng Nghymru.', '0300 303 44 98', null, 'Monday to Friday, 9am to 4pm', 'Dydd Llun i ddydd Gwener, 9am i 4pm', 'https://www.agecymru.wales/', 'https://www.agecymru.wales/information-advice/age-cymru-advice/', 'Christmas opening is not confirmed.', 'Nid yw oriau agor y Nadolig wedi''u cadarnhau.', '2027-01-04', 90, '2026-12-23'),
  ('council-adult-care', 'older', 'Council adult social care', 'Gofal cymdeithasol oedolion y Cyngor', 'If you or someone you know needs care or support at home.', 'Os oes angen gofal neu gymorth gartref arnoch chi neu rywun rydych yn ei adnabod.', '01248 752752', null, 'Office hours. Closed on public holidays', 'Oriau swyddfa. Ar gau ar wyliau cyhoeddus', 'https://www.anglesey.gov.wales/en/Contact-us.aspx', 'https://111.wales.nhs.uk/localservices/ViewLocalService.aspx?id=63329&s=Social+Care+and+Social+Services', null, null, null, 100, '2026-12-23'),
  ('council-social-out-of-hours', 'older', 'Council social services, out of hours', 'Gwasanaethau cymdeithasol y Cyngor, y tu allan i oriau', 'For urgent care concerns that can''t wait until the offices open.', 'Ar gyfer pryderon gofal brys na allant aros nes i''r swyddfeydd agor.', '01248 353551', null, 'When the council offices are closed', 'Pan fydd swyddfeydd y Cyngor ar gau', 'https://www.anglesey.gov.wales/en/Contact-us.aspx', 'https://www.anglesey.gov.wales/en/Contact-us.aspx', null, null, null, 110, '2026-12-23'),
  ('citizens-advice', 'money', 'Citizens Advice Ynys Môn', 'Cyngor ar Bopeth Ynys Môn', 'Free advice on benefits, debt, bills and housing.', 'Cyngor am ddim ar fudd-daliadau, dyled, biliau a thai.', '01407 762278', null, 'Monday to Friday, 9am to 4pm', 'Dydd Llun i ddydd Gwener, 9am i 4pm', 'https://www.citizensadvice.org.uk/local/ynys-mon/', 'https://www.citizensadvice.org.uk/local/ynys-mon/contact-us/0014K000009EMOaQAO/', 'Christmas opening is not confirmed.', 'Nid yw oriau agor y Nadolig wedi''u cadarnhau.', '2027-01-04', 120, '2026-12-23'),
  ('help-through-hardship', 'money', 'Help through Hardship', 'Help through Hardship', 'A free helpline if you can''t afford food or essentials, run by Trussell with Citizens Advice.', 'Llinell gymorth am ddim os na allwch fforddio bwyd neu hanfodion, gan Trussell a Chyngor ar Bopeth.', '0808 208 2138', null, 'Monday to Friday, 9am to 5pm. Closed on public holidays', 'Dydd Llun i ddydd Gwener, 9am i 5pm. Ar gau ar wyliau cyhoeddus', 'https://anglesey.foodbank.org.uk/help-and-advice/help-through-hardship-helpline', 'https://anglesey.foodbank.org.uk/help-and-advice/help-through-hardship-helpline', 'Closed from 5pm on 23 December 2026 until 9am on 4 January 2027.', 'Ar gau o 5pm ar 23 Rhagfyr 2026 tan 9am ar 4 Ionawr 2027.', '2027-01-04', 130, '2026-12-23'),
  ('council-welfare-rights', 'money', 'Council Welfare Rights', 'Hawliau Lles y Cyngor', 'Help to check and claim benefits, at the J.E. O''Toole Centre in Holyhead.', 'Help i wirio a hawlio budd-daliadau, yng Nghanolfan J.E. O''Toole yng Nghaergybi.', '01407 760208', null, null, null, 'https://www.anglesey.gov.wales/en/Residents/Benefits-and-grants/Welfare-Rights-and-other-organisations-that-can-help.aspx', 'https://www.anglesey.gov.wales/en/Residents/Benefits-and-grants/Cost-of-living/Organisations-that-can-help.aspx', 'Christmas opening is not confirmed.', 'Nid yw oriau agor y Nadolig wedi''u cadarnhau.', '2027-01-04', 140, '2026-12-23'),
  ('nest', 'home', 'Nest: a warmer home', 'Nyth: cartref cynhesach', 'Free energy advice from the Welsh Government scheme. If you have no heating or hot water, ask about help with repairs.', 'Cyngor ynni am ddim gan gynllun Llywodraeth Cymru. Os nad oes gennych wres na dŵr poeth, holwch am help gydag atgyweiriadau.', '0808 808 2244', null, 'Monday to Friday, 9am to 6pm', 'Dydd Llun i ddydd Gwener, 9am i 6pm', 'https://www.gov.wales/get-help-energy-efficiency-your-home-nest', 'https://www.gov.wales/get-help-energy-efficiency-your-home-nest', 'Christmas opening is not confirmed.', 'Nid yw oriau agor y Nadolig wedi''u cadarnhau.', '2027-01-04', 150, '2026-12-23'),
  ('warm-spaces', 'home', 'Warm spaces', 'Mannau cynnes', 'The council''s list of places to keep warm, including the leisure centres during their opening hours.', 'Rhestr y Cyngor o lefydd i gadw''n gynnes, gan gynnwys y canolfannau hamdden yn ystod eu horiau agor.', null, null, null, null, 'https://www.anglesey.gov.wales/en/Residents/Benefits-and-grants/Cost-of-living/Warm-spaces.aspx', 'https://www.anglesey.gov.wales/en/Residents/Benefits-and-grants/Cost-of-living/Warm-spaces.aspx', null, null, null, 160, '2026-12-23'),
  ('council-homeless', 'home', 'Council housing help', 'Cymorth tai y Cyngor', 'If you are homeless or might lose your home.', 'Os ydych yn ddigartref neu mewn perygl o golli eich cartref.', '01248 750057', null, 'Office hours. Closed on public holidays', 'Oriau swyddfa. Ar gau ar wyliau cyhoeddus', 'https://www.anglesey.gov.wales/en/Residents/Housing/Homeless-or-at-risk/Homelessness-advice.aspx', 'https://www.anglesey.gov.wales/en/Residents/Housing/Homeless-or-at-risk/Homelessness-advice.aspx', null, null, null, 170, '2026-12-23'),
  ('council-housing-out-of-hours', 'home', 'Council housing, out of hours', 'Tai y Cyngor, y tu allan i oriau', 'For housing emergencies on weekends and public holidays.', 'Ar gyfer argyfyngau tai ar benwythnosau a gwyliau cyhoeddus.', '0808 168 5652', null, 'When the council offices are closed', 'Pan fydd swyddfeydd y Cyngor ar gau', 'https://www.anglesey.gov.wales/en/Contact-us.aspx', 'https://www.anglesey.gov.wales/en/Contact-us.aspx', null, null, null, 180, '2026-12-23'),
  ('live-fear-free', 'safety', 'Live Fear Free', 'Byw Heb Ofn', 'For anyone affected by domestic abuse or sexual violence. Free and confidential, in Welsh or English. In danger now? Call 999.', 'I unrhyw un sy''n cael ei effeithio gan gam-drin domestig neu drais rhywiol. Am ddim ac yn gyfrinachol, yn Gymraeg neu Saesneg. Mewn perygl nawr? Ffoniwch 999.', '0808 80 10 800', '07860 077333', '24 hours a day, every day', '24 awr y dydd, bob dydd', 'https://www.gov.wales/live-fear-free', 'https://www.gov.wales/live-fear-free/contact-live-fear-free', null, null, null, 190, '2026-12-23');

insert into public.community_services (kind, name, name_cy, address, postcode, telephone, website, email, point,
                                       details, source, source_ref, source_url, checked_at)
select v.kind::public.community_service_kind, v.name, v.name_cy, v.address, v.postcode, v.telephone, v.website, v.email::extensions.citext,
       extensions.st_setsrid(extensions.st_makepoint(v.lon, v.lat), 4326)::extensions.geography,
       v.details::jsonb, 'manual', v.source_ref, v.source_url, '2026-12-23'
  from (values
  ('food_bank', 'Anglesey Food Bank', 'Banc Bwyd Ynys Môn', 'Holland Park Industrial Estate, Holyhead', 'LL65 2PU', '01407 880321', 'https://anglesey.foodbank.org.uk/emergency-food', 'info@anglesey.foodbank.org.uk', -4.62503, 53.30207,
   '{"hours_en": "Monday to Friday, 9.15am to 2pm", "hours_cy": "Dydd Llun i ddydd Gwener, 9.15am i 2pm", "note_en": "You need a food voucher, which a local support organisation can give you. Phone the food bank if you don''t have one.", "note_cy": "Mae angen taleb bwyd arnoch, y gall sefydliad cymorth lleol ei rhoi i chi. Ffoniwch y banc bwyd os nad oes gennych un.", "notice_en": "Christmas opening is not confirmed. Phone before you travel.", "notice_cy": "Nid yw oriau agor y Nadolig wedi''u cadarnhau. Ffoniwch cyn teithio.", "notice_until": "2027-01-04"}',
   'help/foodbank-holyhead', 'https://anglesey.foodbank.org.uk/locations/'),
  ('food_bank', 'Bwyd Da Môn community food hub', 'Hwb bwyd cymunedol Bwyd Da Môn', '34 Church Street, Llangefni', 'LL77 7DU', '01248 724307', null, null, -4.31131, 53.257073,
   '{"note_en": "A food club with low-cost groceries. No referral needed. Opening times are not confirmed, so phone first.", "note_cy": "Clwb bwyd gyda nwyddau rhad. Does dim angen atgyfeiriad. Nid yw''r oriau agor wedi''u cadarnhau, felly ffoniwch yn gyntaf."}',
   'help/bwyd-da-mon', 'https://connectanglesey.wales/activity/join-our-membership-based-food-club-at-the-bwyd-da-mon-community-hub'),
  ('advice', 'Citizens Advice Ynys Môn, Holyhead', 'Cyngor ar Bopeth Ynys Môn, Caergybi', '44 Market Street, Holyhead', 'LL65 1UN', '01407 762278', 'https://www.citizensadvice.org.uk/local/ynys-mon/', null, -4.63354, 53.30991,
   '{"hours_en": "Monday to Friday, 9am to 4pm. Advice drop-in: Thursday, 9am to 4pm", "hours_cy": "Dydd Llun i ddydd Gwener, 9am i 4pm. Cyngor galw heibio: dydd Iau, 9am i 4pm", "note_en": "Free advice on benefits, debt, housing and energy bills. Wheelchair accessible.", "note_cy": "Cyngor am ddim ar fudd-daliadau, dyled, tai a biliau ynni. Hygyrch i gadeiriau olwyn.", "notice_en": "Christmas opening is not confirmed. Phone before you travel.", "notice_cy": "Nid yw oriau agor y Nadolig wedi''u cadarnhau. Ffoniwch cyn teithio.", "notice_until": "2027-01-04"}',
   'help/citizens-advice-holyhead', 'https://www.citizensadvice.org.uk/local/ynys-mon/contact-us/0014K000009EMOaQAO/'),
  ('advice', 'Citizens Advice Ynys Môn, Llangefni', 'Cyngor ar Bopeth Ynys Môn, Llangefni', 'Canolfan Ebeneser, Bridge Street, Llangefni', 'LL77 7PN', '01407 762278', 'https://www.citizensadvice.org.uk/local/ynys-mon/', null, -4.30829, 53.25568,
   '{"hours_en": "Appointments: Monday to Friday, 9am to 4pm. Advice drop-in: Tuesday, 9am to 4pm", "hours_cy": "Apwyntiadau: dydd Llun i ddydd Gwener, 9am i 4pm. Cyngor galw heibio: dydd Mawrth, 9am i 4pm", "note_en": "Free advice on benefits, debt, housing and energy bills. Wheelchair accessible.", "note_cy": "Cyngor am ddim ar fudd-daliadau, dyled, tai a biliau ynni. Hygyrch i gadeiriau olwyn.", "notice_en": "Christmas opening is not confirmed. Phone before you travel.", "notice_cy": "Nid yw oriau agor y Nadolig wedi''u cadarnhau. Ffoniwch cyn teithio.", "notice_until": "2027-01-04"}',
   'help/citizens-advice-llangefni', 'https://www.citizensadvice.org.uk/local/ynys-mon/contact-us/0014K000009EMNZQA4/'),
  ('advice', 'Citizens Advice Ynys Môn, Amlwch', 'Cyngor ar Bopeth Ynys Môn, Amlwch', 'Town Council Offices, Llawr y Llan, Lôn Goch, Amlwch', 'LL68 9EN', '01407 762278', 'https://www.citizensadvice.org.uk/local/ynys-mon/', null, -4.34415, 53.40954,
   '{"hours_en": "Thursday, 9am to 4pm. Advice drop-in: Thursday, 9am to 1pm", "hours_cy": "Dydd Iau, 9am i 4pm. Cyngor galw heibio: dydd Iau, 9am i 1pm", "note_en": "Free advice on benefits, debt, housing and energy bills. Wheelchair accessible.", "note_cy": "Cyngor am ddim ar fudd-daliadau, dyled, tai a biliau ynni. Hygyrch i gadeiriau olwyn.", "notice_en": "Christmas opening is not confirmed. Phone before you travel.", "notice_cy": "Nid yw oriau agor y Nadolig wedi''u cadarnhau. Ffoniwch cyn teithio.", "notice_until": "2027-01-04"}',
   'help/citizens-advice-amlwch', 'https://www.citizensadvice.org.uk/local/ynys-mon/contact-us/0014K000009EMNYQA4/')
  ) v(kind, name, name_cy, address, postcode, telephone, website, email, lon, lat, details, source_ref, source_url)
on conflict (source, source_ref) do nothing;

-- As before, plus defibrillators, and the island's nearest food banks and advice offices at any distance.
create or replace function public.community_page(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  c communities;
  radius integer := app.setting_int('communities.nearby_km', 15) * 1000;
begin
  select * into c from communities where slug = p_slug and active;
  if not found then return null; end if;
  return jsonb_build_object(
    'community', jsonb_build_object(
      'slug', c.slug, 'name_en', c.name_en, 'name_cy', c.name_cy, 'ons_code', c.ons_code,
      'council_name_en', c.council_name_en, 'council_name_cy', c.council_name_cy,
      'council_website', c.council_website, 'council_email', c.council_email,
      'council_telephone', c.council_telephone, 'council_checked_at', c.council_checked_at,
      'lat', st_y(c.centre::geometry), 'lon', st_x(c.centre::geometry)),
    'places', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'name_en', name_en, 'name_cy', name_cy) order by name_en), '[]')
                 from locations where community_id = c.id and active),
    'wards', (select coalesce(jsonb_agg(jsonb_build_object(
                'slug', w.slug, 'name_en', w.name_en, 'name_cy', w.name_cy, 'seats', w.seats,
                'part_en', cw.part_en, 'part_cy', cw.part_cy,
                'councillors', (select coalesce(jsonb_agg(jsonb_build_object(
                                  'name', k.name, 'party', k.party, 'email', k.email, 'telephone', k.telephone,
                                  'profile_url', k.profile_url, 'checked_at', k.checked_at) order by k.name), '[]')
                                  from councillors k where k.ward_id = w.id and k.active)
              ) order by w.name_en), '[]')
              from community_wards cw join county_wards w on w.id = cw.ward_id where cw.community_id = c.id),
    'nearby', (select coalesce(jsonb_agg(x order by x ->> 'kind', (x ->> 'distance_m')::numeric), '[]') from (
                 select jsonb_build_object(
                   'kind', s.kind, 'name', s.name, 'name_cy', s.name_cy, 'address', s.address, 'postcode', s.postcode,
                   'telephone', s.telephone, 'website', s.website, 'email', s.email, 'details', s.details,
                   'source', s.source, 'source_url', s.source_url, 'licence', s.licence, 'checked_at', s.checked_at,
                   'lat', st_y(s.point::geometry), 'lon', st_x(s.point::geometry),
                   'inside', st_covers(c.boundary, s.point),
                   'distance_m', round(st_distance(c.centre, s.point))) x,
                   row_number() over (partition by s.kind order by st_covers(c.boundary, s.point) desc, st_distance(c.centre, s.point)) n
                   from community_services s
                  where s.active and s.point is not null and s.kind in ('gp_surgery', 'pharmacy', 'dentist', 'library', 'post_office', 'hospital', 'other', 'defibrillator', 'food_bank', 'advice')
                    and (st_dwithin(c.centre, s.point, radius) or s.kind in ('hospital', 'food_bank', 'advice'))
               ) ranked where n <= case (x ->> 'kind') when 'other' then 10 when 'defibrillator' then 5 when 'hospital' then 2 else 3 end),
    'police', (select coalesce(jsonb_agg(jsonb_build_object(
                 'name', s.name, 'name_cy', s.name_cy, 'telephone', s.telephone, 'email', s.email, 'details', s.details,
                 'source', s.source, 'source_url', s.source_url, 'licence', s.licence, 'checked_at', s.checked_at) order by s.name), '[]')
                 from community_services s
                where s.active and s.kind = 'police_team'
                  -- Boundaries from different bodies don't line up exactly, so a team counts when
                  -- at least a fifth of the smaller of the two areas overlaps.
                  and ((st_intersects(s.area, c.boundary)
                        and st_area(st_intersection(s.area::geometry, c.boundary::geometry)::geography)
                            / nullif(least(st_area(s.area), st_area(c.boundary)), 0) > 0.2)
                       or (s.area is null and st_covers(c.boundary, s.point)))),
    'buses', (select coalesce(jsonb_agg(jsonb_build_object(
                'name', s.name, 'details', s.details, 'source', s.source, 'source_url', s.source_url,
                'licence', s.licence, 'checked_at', s.checked_at)
                order by coalesce(nullif(regexp_replace(s.details ->> 'ref', '\D', '', 'g'), ''), '9999')::int, s.details ->> 'ref', s.name), '[]')
                from community_services s
               where s.active and s.kind = 'bus_route' and st_intersects(s.area, c.boundary)),
    'businesses', (select jsonb_build_object(
                     'count', count(*),
                     'sample', coalesce(jsonb_agg(jsonb_build_object('slug', o.slug, 'name', o.name, 'origin', o.origin,
                                 'category', jsonb_build_object('name_en', cat.name_en, 'name_cy', cat.name_cy)) order by o.name)
                                 filter (where o.rn <= 8), '[]'))
                     from (select o.*, row_number() over (order by o.name) rn from organisations o
                             join locations l on l.id = o.locality_id
                            where l.community_id = c.id and o.directory_status = 'published' and o.deleted_at is null) o
                     left join categories cat on cat.id = o.category_id),
    'stale_days', app.setting_int('communities.stale_days', 120)
  );
end $$;
