-- Reference data as a migration, so the Supabase GitHub integration applies it to
-- production too (seed files are only used for preview branches).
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
  ('notifications.push', false, 'Optional push notifications'),
  ('charity.tally_public', false, 'Show the public charity tally on the transparency page')
on conflict (key) do nothing;

insert into public.site_settings (key, value, is_public, description) values
  ('brand.name', '{"en": "Môn Connect", "cy": "Môn Connect"}', true, 'Site name (working name)'),
  ('homepage.sections', '["alerts", "quick_access", "latest_listings", "events", "discovery"]', true, 'Homepage module order'),
  ('marketplace.max_images', '5', true, 'Maximum photos per listing'),
  ('marketplace.default_expiry_days', '30', true, 'Default listing expiry in days'),
  ('marketplace.max_active_listings', '20', true, 'Live or pending listings allowed per member'),
  ('marketplace.max_new_listings_per_day', '10', true, 'New listings a member can create per day'),
  ('marketplace.max_saved_searches', '20', true, 'Saved searches per member'),
  ('marketplace.max_messages_per_hour', '60', false, 'Messages a member can send per hour'),
  ('marketplace.max_new_conversations_per_day', '20', false, 'Sellers a member can contact per day'),
  ('marketplace.max_identical_messages', '3', false, 'Conversations that can receive the same text within an hour'),
  ('marketplace.flagged_terms', '[]', false, 'Words that send a listing to a moderator (a flag is not proof of misconduct)'),
  ('business.max_enquiries_per_day', '10', false, 'Enquiries a member can send to businesses per day'),
  ('ads.repeat_advertiser_min_campaigns', '2', false, 'Reviewed campaigns before a business shows as a repeat advertiser'),
  ('moderation.policy', '{"global_approval": false, "module_approval": {"listing": false, "business": true}}', false, 'Approval required for everything, or per content kind'),
  ('transparency.charity_percent', '25', true, 'Share of all site revenue pledged to the year''s charity (percent)'),
  ('legal.terms_version', '"2026-12-draft"', true, 'Current terms and privacy notice version')
on conflict (key) do nothing;

-- Launch plans (spec §6.1). Prices are illustrative and editable; Stripe price ids are
-- added per environment by an administrator, never committed.
insert into public.subscription_plans (code, kind, name_en, name_cy, description_en, description_cy, rank) values
  ('basic', 'directory', 'Basic', 'Sylfaenol', 'Name, category, area served, contact details and website link.', 'Enw, categori, ardal a wasanaethir, manylion cyswllt a dolen i wefan.', 0),
  ('enhanced', 'directory', 'Enhanced', 'Gwell', 'Basic plus logo, cover image, full description and social links.', 'Sylfaenol a logo, delwedd clawr, disgrifiad llawn a dolenni cyfryngau cymdeithasol.', 10),
  ('premium', 'directory', 'Premium', 'Premiwm', 'Enhanced plus full business page, gallery, services and prices, enquiries and offers.', 'Gwell a thudalen fusnes lawn, oriel, gwasanaethau a phrisiau, ymholiadau a chynigion.', 20),
  ('island_advertiser', 'directory', 'Island Advertiser', 'Hysbysebwr yr Ynys', 'Premium plus banner placements, homepage exposure and campaign statistics.', 'Premiwm a lleoliadau baner, sylw ar yr hafan ac ystadegau ymgyrchoedd.', 30),
  ('advertiser_only', 'advertising', 'Standalone advertising', 'Hysbysebu yn unig', 'Image adverts without a premium directory plan, with an optional basic listing. Priced by arrangement.', 'Hysbysebion delwedd heb gynllun cyfeiriadur premiwm, gyda rhestriad sylfaenol dewisol. Pris drwy drefniant.', 5)
on conflict (code) do nothing;

insert into public.plan_entitlements (plan_code, feature, limit_value)
select p.plan_code, f.feature, f.limit_value
  from (values ('basic'), ('enhanced'), ('premium'), ('island_advertiser')) p(plan_code)
  join (values
    ('listing', null::int, 0), ('logo', null, 10), ('cover', null, 10), ('enhanced_description', null, 10),
    ('social_links', null, 10), ('full_page', null, 20), ('gallery', 12, 20), ('services', 30, 20), ('prices', null, 20),
    ('enquiries', null, 20), ('offers', 5, 20), ('banner_placements', null, 30), ('homepage_exposure', null, 30),
    ('campaign_analytics', null, 30)
  ) f(feature, limit_value, min_rank) on true
  join public.subscription_plans sp on sp.code = p.plan_code and sp.rank >= f.min_rank
on conflict do nothing;
insert into public.plan_entitlements (plan_code, feature, limit_value) values
  ('advertiser_only', 'listing', null), ('advertiser_only', 'banner_placements', null), ('advertiser_only', 'campaign_analytics', null)
on conflict do nothing;

insert into public.plan_prices (plan_code, billing_interval, amount_pence) values
  ('enhanced', 'month', 499), ('premium', 'month', 999), ('island_advertiser', 'month', 1999)
on conflict do nothing;

-- Advert placements (spec §7). Sizes are the standard IAB units named in the spec.
insert into public.placements (code, name_en, name_cy, width, height, mobile_width, mobile_height, max_active) values
  ('header', 'Header banner', 'Baner y pennawd', 728, 90, 320, 50, 3),
  ('homepage', 'Homepage banner', 'Baner yr hafan', 728, 90, 320, 100, 3),
  ('sidebar', 'Desktop sidebar', 'Bar ochr bwrdd gwaith', 300, 250, null, null, 4),
  ('in_content', 'In-content', 'O fewn cynnwys', 300, 250, null, null, 4),
  ('footer', 'Footer banner', 'Baner y troedyn', 728, 90, 320, 50, 3),
  ('directory_card', 'Business directory card', 'Cerdyn cyfeiriadur busnes', 300, 250, null, null, 3),
  ('marketplace', 'Marketplace slot', 'Slot marchnad', 300, 250, null, null, 3),
  ('category', 'Category sponsor', 'Noddwr categori', 300, 250, null, null, 2)
on conflict (code) do nothing;

-- A new database starts as the demonstration site. A live project is switched on the
-- admin Launch page (live environments cannot hold demo content). Demo content itself is
-- seeded by the nightly demo reset or by an administrator, never by a migration.
insert into public.launch_state (id, environment, stage) values (1, 'demo', 'demo') on conflict (id) do nothing;
