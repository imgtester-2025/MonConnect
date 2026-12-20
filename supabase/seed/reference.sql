-- Genuine reference data (not demonstration content): localities and the
-- category lists named in the specification. Safe to run in every environment.
-- Points are approximate town centres for locality search; verify against
-- Ordnance Survey / NaPTAN before using them for distance-critical features.
-- Welsh names should be confirmed by a fluent Welsh speaker before launch.

insert into public.locations (slug, name_en, name_cy, aliases, kind, on_anglesey, point) values
  ('anglesey', 'Anglesey', 'Ynys Môn', '{"Isle of Anglesey","Môn","Mon"}', 'island', true, null),
  ('holyhead', 'Holyhead', 'Caergybi', '{"Holy Island"}', 'town', true, 'SRID=4326;POINT(-4.633 53.309)'),
  ('llangefni', 'Llangefni', 'Llangefni', '{}', 'town', true, 'SRID=4326;POINT(-4.311 53.256)'),
  ('beaumaris', 'Beaumaris', 'Biwmares', '{}', 'town', true, 'SRID=4326;POINT(-4.091 53.263)'),
  ('menai-bridge', 'Menai Bridge', 'Porthaethwy', '{"Porth Aethwy"}', 'town', true, 'SRID=4326;POINT(-4.163 53.226)'),
  ('amlwch', 'Amlwch', 'Amlwch', '{"Amlwch Port","Porth Amlwch"}', 'town', true, 'SRID=4326;POINT(-4.343 53.410)'),
  ('benllech', 'Benllech', 'Benllech', '{}', 'village', true, 'SRID=4326;POINT(-4.226 53.320)'),
  ('llanfairpwll', 'Llanfairpwll', 'Llanfairpwllgwyngyll', '{"Llanfair PG","Llanfairpwllgwyngyll","Llanfair Pwllgwyngyll"}', 'village', true, 'SRID=4326;POINT(-4.207 53.221)'),
  ('rhosneigr', 'Rhosneigr', 'Rhosneigr', '{}', 'village', true, 'SRID=4326;POINT(-4.507 53.229)'),
  ('valley', 'Valley', 'Y Fali', '{"Fali"}', 'village', true, 'SRID=4326;POINT(-4.563 53.283)'),
  ('cemaes', 'Cemaes', 'Cemaes', '{"Cemaes Bay","Cemais"}', 'village', true, 'SRID=4326;POINT(-4.450 53.413)'),
  ('moelfre', 'Moelfre', 'Moelfre', '{}', 'village', true, 'SRID=4326;POINT(-4.237 53.353)'),
  ('newborough', 'Newborough', 'Niwbwrch', '{}', 'village', true, 'SRID=4326;POINT(-4.360 53.160)'),
  ('pentraeth', 'Pentraeth', 'Pentraeth', '{}', 'village', true, 'SRID=4326;POINT(-4.215 53.277)'),
  ('gaerwen', 'Gaerwen', 'Gaerwen', '{}', 'village', true, 'SRID=4326;POINT(-4.272 53.221)'),
  ('bodedern', 'Bodedern', 'Bodedern', '{}', 'village', true, 'SRID=4326;POINT(-4.502 53.292)'),
  ('llannerch-y-medd', 'Llannerch-y-medd', 'Llannerch-y-medd', '{"Llanerchymedd"}', 'village', true, 'SRID=4326;POINT(-4.375 53.330)'),
  ('trearddur-bay', 'Trearddur Bay', 'Bae Trearddur', '{"Trearddur"}', 'village', true, 'SRID=4326;POINT(-4.616 53.278)'),
  ('brynsiencyn', 'Brynsiencyn', 'Brynsiencyn', '{}', 'village', true, 'SRID=4326;POINT(-4.268 53.177)'),
  ('aberffraw', 'Aberffraw', 'Aberffraw', '{}', 'village', true, 'SRID=4326;POINT(-4.462 53.190)'),
  ('malltraeth', 'Malltraeth', 'Malltraeth', '{}', 'village', true, 'SRID=4326;POINT(-4.392 53.193)'),
  ('bangor', 'Bangor', 'Bangor', '{}', 'mainland_town', false, 'SRID=4326;POINT(-4.129 53.228)'),
  ('caernarfon', 'Caernarfon', 'Caernarfon', '{}', 'mainland_town', false, 'SRID=4326;POINT(-4.276 53.139)')
on conflict (slug) do nothing;

update public.locations c set parent_id = p.id
  from public.locations p
 where p.slug = 'anglesey' and c.on_anglesey and c.slug <> 'anglesey' and c.parent_id is null;

insert into public.categories (module, slug, name_en, name_cy, sort_order) values
  ('eat_drink', 'restaurants', 'Restaurants', 'Bwytai', 10),
  ('eat_drink', 'pubs', 'Pubs', 'Tafarndai', 20),
  ('eat_drink', 'bars', 'Bars', 'Bariau', 30),
  ('eat_drink', 'cafes', 'Cafés', 'Caffis', 40),
  ('eat_drink', 'takeaways', 'Takeaways', 'Bwyd i fynd', 50),
  ('eat_drink', 'fish-and-chips', 'Fish and chip shops', 'Siopau sglodion', 60),
  ('eat_drink', 'bakeries', 'Bakeries', 'Poptai', 70),
  ('eat_drink', 'ice-cream', 'Ice cream parlours', 'Parlyrau hufen iâ', 80),
  ('eat_drink', 'fine-dining', 'Fine dining', 'Bwyta cain', 90),
  ('eat_drink', 'carveries', 'Carveries', 'Cerfdai', 100),
  ('places', 'beaches', 'Beaches', 'Traethau', 10),
  ('places', 'castles', 'Castles', 'Cestyll', 20),
  ('places', 'landmarks', 'Landmarks', 'Tirnodau', 30),
  ('places', 'historic-buildings', 'Historic buildings', 'Adeiladau hanesyddol', 40),
  ('places', 'museums', 'Museums', 'Amgueddfeydd', 50),
  ('places', 'walks', 'Walking and coastal paths', 'Llwybrau cerdded ac arfordirol', 60),
  ('places', 'nature-reserves', 'Nature reserves', 'Gwarchodfeydd natur', 70),
  ('places', 'family', 'Family attractions', 'Atyniadau i deuluoedd', 80),
  ('places', 'outdoor-water', 'Outdoor and water activities', 'Gweithgareddau awyr agored a dŵr', 90),
  ('places', 'viewpoints', 'Scenic viewpoints', 'Golygfannau', 100),
  ('places', 'rainy-day', 'Rainy-day activities', 'Gweithgareddau diwrnod glawog', 110),
  ('events', 'shows', 'Shows', 'Sioeau', 10),
  ('events', 'festivals', 'Festivals', 'Gwyliau', 20),
  ('events', 'live-music', 'Live music', 'Cerddoriaeth fyw', 30),
  ('events', 'markets', 'Markets', 'Marchnadoedd', 40),
  ('events', 'sports', 'Sports', 'Chwaraeon', 50),
  ('events', 'charity', 'Charity', 'Elusen', 60),
  ('events', 'community', 'School and community', 'Ysgol a chymuned', 70),
  ('events', 'welsh-culture', 'Welsh cultural events', 'Digwyddiadau diwylliant Cymreig', 80),
  ('freebay', 'furniture', 'Furniture', 'Dodrefn', 10),
  ('freebay', 'appliances', 'Appliances', 'Offer trydanol', 20),
  ('freebay', 'garden', 'Garden', 'Gardd', 30),
  ('freebay', 'diy', 'DIY', 'DIY', 40),
  ('freebay', 'electronics', 'Electronics', 'Electroneg', 50),
  ('freebay', 'clothing', 'Clothing', 'Dillad', 60),
  ('freebay', 'toys', 'Toys', 'Teganau', 70),
  ('freebay', 'household', 'Household goods', 'Nwyddau cartref', 80),
  ('freebay', 'books', 'Books', 'Llyfrau', 90),
  ('for_sale', 'furniture', 'Furniture', 'Dodrefn', 10),
  ('for_sale', 'appliances', 'Appliances', 'Offer trydanol', 20),
  ('for_sale', 'garden', 'Garden', 'Gardd', 30),
  ('for_sale', 'diy', 'DIY and tools', 'DIY ac offer', 40),
  ('for_sale', 'electronics', 'Electronics', 'Electroneg', 50),
  ('for_sale', 'clothing', 'Clothing', 'Dillad', 60),
  ('for_sale', 'toys', 'Toys', 'Teganau', 70),
  ('for_sale', 'household', 'Household goods', 'Nwyddau cartref', 80),
  ('for_sale', 'books', 'Books', 'Llyfrau', 90),
  ('businesses', 'trades', 'Trades', 'Crefftau', 10),
  ('businesses', 'builders', 'Builders', 'Adeiladwyr', 20),
  ('businesses', 'plumbers', 'Plumbers', 'Plymwyr', 30),
  ('businesses', 'electricians', 'Electricians', 'Trydanwyr', 40),
  ('businesses', 'it-web', 'IT and web support', 'Cymorth TG a gwe', 50),
  ('businesses', 'garages', 'Garages', 'Garejis', 60),
  ('businesses', 'cleaning', 'Cleaning', 'Glanhau', 70),
  ('businesses', 'gardening', 'Gardening', 'Garddio', 80),
  ('businesses', 'accommodation', 'Accommodation', 'Llety', 90),
  ('businesses', 'retail', 'Retail', 'Manwerthu', 100),
  ('businesses', 'professional', 'Professional services', 'Gwasanaethau proffesiynol', 110),
  ('businesses', 'taxis', 'Taxis', 'Tacsis', 120),
  ('businesses', 'hospitality', 'Hospitality', 'Lletygarwch', 130),
  ('businesses', 'wellbeing', 'Wellbeing', 'Llesiant', 140),
  ('businesses', 'agriculture', 'Agriculture', 'Amaethyddiaeth', 150),
  ('businesses', 'pets', 'Pets', 'Anifeiliaid anwes', 160)
on conflict (module, slug) do nothing;

insert into public.feature_flags (key, enabled, description) values
  ('module.travel', true, 'Travel centre pages'),
  ('module.eat_drink', true, 'Eat & Drink directory'),
  ('module.places', true, 'Places to Visit directory'),
  ('module.events', true, 'What''s On'),
  ('module.freebay', true, 'Freebay marketplace'),
  ('module.for_sale', true, 'For Sale marketplace'),
  ('module.businesses', true, 'Business directory'),
  ('module.updates', true, 'Island Updates'),
  ('billing.enabled', false, 'Paid billing (must stay off in demo and private beta)'),
  ('notifications.email', false, 'Real email notifications'),
  ('notifications.push', false, 'Optional push notifications')
on conflict (key) do nothing;

insert into public.site_settings (key, value, is_public, description) values
  ('brand.name', '{"en": "Môn Connect", "cy": "Môn Connect"}', true, 'Site name (working name)'),
  ('homepage.sections', '["alerts", "quick_access", "latest_listings", "events", "discovery"]', true, 'Homepage module order'),
  ('marketplace.max_images', '5', true, 'Maximum photos per listing'),
  ('marketplace.default_expiry_days', '30', true, 'Default listing expiry in days'),
  ('legal.terms_version', '"2026-12-draft"', true, 'Current terms and privacy notice version')
on conflict (key) do nothing;
