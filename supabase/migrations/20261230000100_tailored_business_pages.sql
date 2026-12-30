-- Business pages that fit the kind of business (Island Advertiser).
--
--   * Each item on a page belongs to a list: products, services, packages, menu, rooms, treatments or
--     activities. The page's layout says which lists it offers and which comes first (src/lib/business/layouts.ts).
--   * The new feature `tailored_page` opens every list, the details that suit each one (what a package
--     includes, whether a product is in stock), the page type and the "Good to know" facts.
--     Which plans have it is data, like every other feature. Premium keeps the single list it had.
--   * When a plan is reduced nothing is deleted. business_page says whether the page is tailored, and only
--     as many items as the plan includes are public.
--   * Nothing is sold through the site. Stock, facts and registrations are the business's own statements.

-- ---------------------------------------------------------------------------
-- The feature, and who has it
-- ---------------------------------------------------------------------------
alter table public.plan_entitlements drop constraint plan_entitlements_feature_check;
alter table public.plan_entitlements add constraint plan_entitlements_feature_check check (feature in (
  'listing', 'logo', 'cover', 'enhanced_description', 'social_links', 'full_page', 'gallery',
  'services', 'prices', 'tailored_page', 'enquiries', 'offers', 'banner_placements', 'homepage_exposure', 'campaign_analytics'
));
insert into public.plan_entitlements (plan_code, feature, limit_value) values ('island_advertiser', 'tailored_page', null)
on conflict (plan_code, feature) do nothing;
-- Room for a shop's range. Left alone if an administrator has already changed it.
update public.plan_entitlements set limit_value = 150
 where plan_code = 'island_advertiser' and feature = 'services' and limit_value = 30;

update public.subscription_plans set
  description_en = 'Everything in Premium, plus a page built around your kind of business (a shop''s products by category, a trade''s services, packages side by side), room for 150 items, a banner advert in a standard space while your plan runs, and statistics showing views and clicks.',
  description_cy = 'Popeth yn Premiwm, a thudalen wedi''i llunio o gwmpas eich math chi o fusnes (cynhyrchion siop fesul categori, gwasanaethau crefftwr, pecynnau ochr yn ochr), lle i 150 o eitemau, hysbyseb baner mewn lle safonol tra bydd eich cynllun yn rhedeg, ac ystadegau edrychiadau a chliciau.'
 where code = 'island_advertiser'
   and description_en = 'Everything in Premium, plus a banner advert in a standard space while your plan runs, and statistics showing views and clicks.';

-- ---------------------------------------------------------------------------
-- Page types: one for businesses that sell set packages, such as web designers
-- ---------------------------------------------------------------------------
alter table public.categories drop constraint categories_page_layout_check;
alter table public.categories add constraint categories_page_layout_check check (page_layout in
  ('general', 'trades', 'food', 'accommodation', 'retail', 'wellbeing', 'attraction', 'services', 'packages'));

insert into public.categories (module, slug, name_en, name_cy, sort_order, page_layout) values
  ('businesses', 'web-design', 'Web design and marketing', 'Dylunio gwe a marchnata', 55, 'packages')
on conflict (module, slug) do nothing;
update public.categories set name_en = 'IT and computer support', name_cy = 'Cymorth TG a chyfrifiaduron'
 where module = 'businesses' and slug = 'it-web' and name_en = 'IT and web support';
-- Businesses can also choose an Eat and drink category; those pages need a menu too.
update public.categories set page_layout = 'food' where module = 'eat_drink' and page_layout = 'general';

-- ---------------------------------------------------------------------------
-- The business's own choices
-- ---------------------------------------------------------------------------
create or replace function app.short_lines(value text[], most integer, longest integer) returns boolean
language sql immutable as $$
  select cardinality(value) <= most
     and not exists (select 1 from unnest(value) x where x is null or char_length(trim(x)) not between 1 and longest)
$$;

alter table public.organisations
  -- Null means the category decides.
  add column page_layout text check (page_layout in
    ('general', 'trades', 'food', 'accommodation', 'retail', 'wellbeing', 'attraction', 'services', 'packages')),
  add column page_facts text[] not null default '{}' check (array_position(page_facts, null) is null and page_facts <@ array[
    'free_quotes', 'free_consultation', 'emergency', 'evenings_weekends', 'home_visits', 'remote_help', 'walk_ins',
    'card_payments', 'monthly_payments', 'click_collect', 'local_delivery', 'gift_vouchers', 'takeaway',
    'dogs_welcome', 'family_friendly', 'parking', 'step_free', 'wifi']),
  add column registrations text check (registrations is null or char_length(trim(registrations)) between 2 and 300);
grant select (page_layout, page_facts, registrations) on public.organisations to anon, authenticated;

-- The first plan that includes a feature, for messages.
create or replace function app.plan_with(p_feature text) returns text
language sql stable security definer set search_path = public as $$
  select p.name_en from subscription_plans p join plan_entitlements e on e.plan_code = p.code
   where e.feature = p_feature and p.kind = 'directory' and p.active order by p.rank limit 1
$$;

create or replace function app.guard_tailored_page() returns trigger
language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') or app.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.page_layout := null;
    new.page_facts := '{}';
    new.registrations := null;
  -- Clearing is always allowed, so a reduced plan never blocks an edit.
  elsif ((new.page_layout is distinct from old.page_layout and new.page_layout is not null)
         or (new.page_facts <> old.page_facts and new.page_facts <> '{}')
         or (new.registrations is distinct from old.registrations and new.registrations is not null))
        and not app.org_has(new.id, 'tailored_page') then
    raise exception 'This needs the % plan or above', app.plan_with('tailored_page') using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger organisations_tailored_guard before insert or update on public.organisations
  for each row execute function app.guard_tailored_page();

-- The layout a business's page uses. Its own choice counts only while the plan includes it.
create or replace function app.org_layout(p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(case when app.org_has(o.id, 'tailored_page') then o.page_layout end, c.page_layout, 'general')
    from organisations o left join categories c on c.id = o.category_id where o.id = p_org
$$;

-- The list that comes first on each layout. Mirrors `lists[0]` in src/lib/business/layouts.ts.
create or replace function app.main_list(p_layout text) returns text
language sql immutable as $$
  select case p_layout when 'food' then 'menu' when 'accommodation' then 'rooms' when 'retail' then 'products'
    when 'wellbeing' then 'treatments' when 'attraction' then 'activities' when 'packages' then 'packages' else 'services' end
$$;

-- ---------------------------------------------------------------------------
-- Items: which list, and the details that suit it
-- ---------------------------------------------------------------------------
alter table public.business_services
  add column list text check (list in ('products', 'services', 'packages', 'menu', 'rooms', 'treatments', 'activities')),
  add column features text[] not null default '{}' check (app.short_lines(features, 12, 100)),
  add column availability text check (availability in ('in_stock', 'made_to_order', 'out_of_stock')),
  add column duration_text text check (duration_text is null or char_length(trim(duration_text)) between 1 and 60),
  add column sleeps smallint check (sleeps between 1 and 50),
  add column dietary text[] not null default '{}' check (array_position(dietary, null) is null and dietary <@ array['vegetarian', 'vegan', 'gluten_free']),
  add column featured boolean not null default false;

-- Existing items go in their page's main list. The write checks are off only for this statement, so items
-- kept for a business whose plan has ended are filed too.
alter table public.business_services disable trigger user;
update public.business_services set list = app.main_list(app.org_layout(organisation_id)) where list is null;
alter table public.business_services enable trigger user;
alter table public.business_services alter column list set not null;
create index business_services_org_idx on public.business_services (organisation_id, position);

create or replace function app.check_tailored_item() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  main text := app.main_list(app.org_layout(new.organisation_id));
  extra boolean;
begin
  new.list := coalesce(new.list, main);
  if tg_op = 'INSERT' then
    extra := new.list <> main or new.features <> '{}' or new.availability is not null or new.duration_text is not null
             or new.sleeps is not null or new.dietary <> '{}' or new.featured;
  else
    -- Only a new or changed detail needs the plan, so an old one never blocks changing a price.
    extra := (new.list <> old.list and new.list <> main)
             or (new.features <> old.features and new.features <> '{}')
             or (new.availability is distinct from old.availability and new.availability is not null)
             or (new.duration_text is distinct from old.duration_text and new.duration_text is not null)
             or (new.sleeps is distinct from old.sleeps and new.sleeps is not null)
             or (new.dietary <> old.dietary and new.dietary <> '{}')
             or (new.featured and not old.featured);
  end if;
  if extra and not app.org_has(new.organisation_id, 'tailored_page') then
    raise exception 'This needs the % plan or above', app.plan_with('tailored_page') using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger business_services_tailored before insert or update on public.business_services
  for each row execute function app.check_tailored_item();

-- Only as many items as the plan includes are public. The rest are kept for a later upgrade.
create or replace function app.item_within_limit(p_item uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from (select id, row_number() over (order by position, created_at, id) n
                                  from business_services where organisation_id = p_org) x
                  where x.id = p_item and x.n <= app.org_limit(p_org, 'services'))
$$;
drop policy business_services_read on public.business_services;
create policy business_services_read on public.business_services for select
  using (app.org_editor(organisation_id) or app.is_staff()
         or (app.item_within_limit(id, organisation_id) and exists (select 1 from organisations o where o.id = organisation_id)));

-- Saves the order of a business's items in one go. Runs as the caller, so row-level security decides.
create or replace function public.business_items_order(p_org uuid, p_items uuid[]) returns void
language sql security invoker set search_path = public as $$
  update business_services s set position = x.n - 1
    from unnest(p_items) with ordinality x(id, n)
   where s.id = x.id and s.organisation_id = p_org and s.position <> x.n - 1
$$;
revoke execute on function public.business_items_order(uuid, uuid[]) from public, anon;
grant execute on function public.business_items_order(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- The public page
-- ---------------------------------------------------------------------------
create or replace function public.business_page(p_slug text, p_preview text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  o organisations;
  preview boolean;
  result jsonb;
begin
  select * into o from organisations where slug = p_slug and deleted_at is null;
  if not found then return null; end if;
  preview := o.directory_status = 'draft' and app.preview_ok(o, p_preview)
             and not exists (select 1 from organisation_members where organisation_id = o.id);
  if not (o.directory_status = 'published' or app.org_editor(o.id) or app.is_staff() or preview) then
    return null;
  end if;
  select jsonb_build_object(
    'id', o.id, 'slug', o.slug, 'name', o.name, 'summary', o.summary, 'origin', o.origin,
    'status', o.directory_status, 'telephone', o.telephone, 'email', o.email, 'website', o.website,
    'address', o.address_text, 'is_mainland', o.is_mainland, 'serves_whole_island', o.serves_whole_island,
    'opening_hours', o.opening_hours, 'last_verified_at', o.last_verified_at, 'published_at', o.published_at,
    'claimed', exists (select 1 from organisation_members where organisation_id = o.id),
    'imported_source', o.imported_source,
    'sample', o.preview_token_hash is not null and not exists (select 1 from organisation_members where organisation_id = o.id),
    'preview', preview,
    'category', (select jsonb_build_object('slug', slug, 'name_en', name_en, 'name_cy', name_cy, 'layout', app.org_layout(o.id))
                   from categories where id = o.category_id),
    'locality', (select jsonb_build_object('slug', slug, 'name_en', name_en, 'name_cy', name_cy) from locations where id = o.locality_id),
    'service_localities', (select coalesce(jsonb_agg(jsonb_build_object('name_en', name_en, 'name_cy', name_cy) order by name_en), '[]')
                             from locations where id = any (o.service_locality_ids)),
    'logo_path', case when app.org_has(o.id, 'logo') then o.logo_path end,
    'cover_path', case when app.org_has(o.id, 'cover') then o.cover_path end,
    'description', case when app.org_has(o.id, 'enhanced_description') then o.description end,
    'social_links', case when app.org_has(o.id, 'social_links') then o.social_links else '{}'::jsonb end,
    'takes_enquiries', app.org_has(o.id, 'enquiries'),
    'full_page', app.org_has(o.id, 'full_page'),
    'tailored', app.org_has(o.id, 'tailored_page'),
    'facts', case when app.org_has(o.id, 'tailored_page') then to_jsonb(o.page_facts) else '[]'::jsonb end,
    'registrations', case when app.org_has(o.id, 'tailored_page') then o.registrations end
  ) into result;
  return result;
end $$;
