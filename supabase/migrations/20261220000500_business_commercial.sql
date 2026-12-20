-- Phase 5: business directory, ownership claims, plans and entitlements, Stripe
-- subscriptions (test mode), advertising inventory and campaigns (spec §6, §7, §9.2).
--
-- Principles enforced here:
--   * Free Basic directory entries always remain possible.
--   * Plan features and limits are stored separately from billing identifiers.
--   * Only the verified Stripe webhook (service role) or an administrator's audited
--     complimentary grant changes paid entitlements. A browser redirect proves nothing.
--   * Webhooks are idempotent (event ids recorded once) and order-safe (older events
--     never overwrite newer state).
--   * Ownership claims are approved by administrators only.
--   * Adverts are labelled sponsored, need approval, respect placement capacity, and
--     count deduplicated, non-bot events only. No commercial table feeds moderation
--     or (in Phase 8) review scores.

-- ---------------------------------------------------------------------------
-- Business profile: organisations become directory entries
-- ---------------------------------------------------------------------------
create type public.directory_status as enum ('draft', 'pending', 'published', 'suspended');

alter table public.organisations
  add column slug text unique check (slug ~ '^[a-z0-9-]{3,80}$'),
  add column category_id uuid references public.categories (id),
  add column summary text check (summary is null or char_length(summary) <= 300),
  add column description text check (description is null or char_length(description) <= 3000),
  add column locality_id uuid references public.locations (id),
  add column address_text text check (address_text is null or char_length(address_text) <= 300),
  add column is_mainland boolean not null default false,
  add column serves_whole_island boolean not null default true,
  add column service_locality_ids uuid[] not null default '{}',
  add column social_links jsonb not null default '{}' check (jsonb_typeof(social_links) = 'object'),
  add column opening_hours jsonb check (opening_hours is null or jsonb_typeof(opening_hours) = 'object'),
  add column logo_path text,
  add column cover_path text,
  add column directory_status public.directory_status not null default 'draft',
  add column moderation_note text,
  add column published_at timestamptz,
  add column last_verified_at timestamptz,
  add column imported_source text,
  add column merged_into uuid references public.organisations (id);
create index organisations_directory_idx on public.organisations (directory_status, category_id, locality_id);
create index organisations_name_trgm_idx on public.organisations using gin (lower(name) extensions.gin_trgm_ops);

create or replace function app.slugify(value text) returns text
language sql immutable as $$
  select trim(both '-' from regexp_replace(lower(extensions.unaccent(value)), '[^a-z0-9]+', '-', 'g'))
$$;

-- Organisation helpers for the current user.
create or replace function app.org_editor(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.org_role(org) is not null
$$;
create or replace function app.org_manager(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app.org_role(org) in ('owner', 'manager'), false)
$$;

-- Directory categories come from the businesses or eat & drink lists.
create or replace function app.prepare_organisation() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  base text;
begin
  if new.slug is null then
    base := left(coalesce(nullif(app.slugify(new.name), ''), 'business'), 60);
    if char_length(base) < 3 then base := base || '-biz'; end if;
    new.slug := base || '-' || substr(replace(new.id::text, '-', ''), 1, 6);
  end if;
  if new.category_id is not null and (tg_op = 'INSERT' or new.category_id is distinct from old.category_id)
     and not exists (select 1 from categories where id = new.category_id and module in ('businesses', 'eat_drink')
                       and active and not prohibited) then
    raise exception 'Choose a business category' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger organisations_prepare before insert or update on public.organisations
  for each row execute function app.prepare_organisation();

-- The member who creates a business becomes its owner and gains the business role.
create or replace function app.organisation_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Only for businesses created through the API; seeds and imports set members themselves.
  if auth.uid() is not null and new.created_by = auth.uid() then
    insert into organisation_members (organisation_id, user_id, member_role, added_by)
    values (new.id, new.created_by, 'owner', new.created_by) on conflict do nothing;
    insert into user_roles (user_id, role) values (new.created_by, 'business') on conflict do nothing;
  end if;
  return null;
end $$;
create trigger organisations_created after insert on public.organisations
  for each row execute function app.organisation_created();

-- ---------------------------------------------------------------------------
-- Plans, entitlements and subscriptions
-- ---------------------------------------------------------------------------
create table public.subscription_plans (
  code text primary key check (code ~ '^[a-z0-9_]+$'),
  kind text not null check (kind in ('directory', 'advertising')),
  name_en text not null,
  name_cy text not null,
  description_en text not null default '',
  description_cy text not null default '',
  rank integer not null default 0,
  is_public boolean not null default true,
  active boolean not null default true
);

create table public.plan_entitlements (
  plan_code text not null references public.subscription_plans (code) on delete cascade,
  feature text not null check (feature in (
    'listing', 'logo', 'cover', 'enhanced_description', 'social_links', 'full_page', 'gallery',
    'services', 'prices', 'enquiries', 'offers', 'banner_placements', 'homepage_exposure', 'campaign_analytics'
  )),
  limit_value integer check (limit_value is null or limit_value >= 0),
  primary key (plan_code, feature)
);

-- Billing identifiers live apart from features, so prices can change without touching entitlements.
create table public.plan_prices (
  id uuid primary key default gen_random_uuid(),
  plan_code text not null references public.subscription_plans (code) on delete cascade,
  billing_interval text not null check (billing_interval in ('month', 'year')),
  amount_pence integer check (amount_pence is null or amount_pence >= 0),
  currency text not null default 'GBP' check (currency = 'GBP'),
  trial_days integer not null default 0 check (trial_days between 0 and 90),
  stripe_price_id text unique,
  active boolean not null default true,
  unique (plan_code, billing_interval)
);

create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'cancelled', 'incomplete', 'complimentary');

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  plan_code text not null references public.subscription_plans (code),
  status public.subscription_status not null,
  source text not null check (source in ('stripe', 'manual')),
  stripe_subscription_id text unique,
  stripe_customer_id text,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  stripe_updated_at timestamptz,
  granted_by uuid references auth.users (id) on delete set null,
  note text,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stripe_has_id check (source <> 'stripe' or stripe_subscription_id is not null),
  constraint manual_is_complimentary check (source <> 'manual' or status in ('complimentary', 'cancelled'))
);
create index subscriptions_org_idx on public.subscriptions (organisation_id, status);
create trigger subscriptions_touch before update on public.subscriptions for each row execute function app.touch_updated_at();
create trigger subscriptions_origin_guard before insert or update of origin on public.subscriptions
  for each row execute function app.guard_record_origin();

create table public.billing_customers (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  stripe_customer_id text not null unique,
  created_at timestamptz not null default now()
);

-- Every Stripe event is recorded once; a repeat delivery is acknowledged and ignored.
create table public.billing_events (
  stripe_event_id text primary key,
  event_type text not null,
  event_created timestamptz not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text
);

create table public.payments (
  stripe_invoice_id text primary key,
  organisation_id uuid references public.organisations (id) on delete set null,
  stripe_subscription_id text,
  amount_pence integer not null,
  currency text not null default 'GBP',
  status text not null check (status in ('paid', 'open', 'failed', 'void', 'uncollectible')),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.promo_codes (
  code text primary key check (code ~ '^[A-Z0-9_-]{3,40}$'),
  description text,
  stripe_promotion_code_id text unique,
  active boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

-- A subscription grants its plan while active, trialing or complimentary, and for a
-- 7-day grace period after a failed payment.
create or replace function app.org_active_plans(org uuid) returns setof text
language sql stable security definer set search_path = public as $$
  select 'basic'
  union
  select s.plan_code from subscriptions s
   where s.organisation_id = org
     and (s.status in ('active', 'trialing', 'complimentary')
          or (s.status = 'past_due' and s.current_period_end > now() - interval '7 days'))
     and (s.current_period_end is null or s.current_period_end > now()
          or s.status = 'past_due')
$$;

-- Limit for a feature: NULL when not entitled; a large number when unlimited.
create or replace function app.org_limit(org uuid, p_feature text) returns integer
language sql stable security definer set search_path = public as $$
  select max(coalesce(e.limit_value, 2147483647))
    from plan_entitlements e
    join subscription_plans p on p.code = e.plan_code and p.active
   where e.feature = p_feature and e.plan_code in (select app.org_active_plans(org))
$$;

create or replace function app.org_has(org uuid, p_feature text) returns boolean
language sql stable security definer set search_path = public as $$
  select app.org_limit(org, p_feature) is not null
$$;

create or replace function public.organisation_entitlements(p_org uuid)
returns table (feature text, limit_value integer)
language sql stable security definer set search_path = public as $$
  select e.feature, max(coalesce(e.limit_value, 2147483647))::int
    from plan_entitlements e
   where (app.org_editor(p_org) or app.is_staff())
     and e.plan_code in (select app.org_active_plans(p_org))
   group by e.feature
$$;

-- ---------------------------------------------------------------------------
-- Members can edit their business within their plan; status goes through checks.
-- ---------------------------------------------------------------------------
create or replace function app.guard_organisation_write() returns trigger
language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') or app.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.directory_status := 'draft';
    new.published_at := null;
    new.last_verified_at := null;
    new.imported_source := null;
    new.moderation_note := null;
    new.merged_into := null;
    new.logo_path := null;
    new.cover_path := null;
    new.social_links := '{}';
    new.description := null;
    return new;
  end if;
  if new.directory_status <> old.directory_status and not (new.directory_status = 'draft' and old.directory_status = 'pending') then
    raise exception 'Use the business actions to change its status' using errcode = 'check_violation';
  end if;
  if new.slug <> old.slug or new.published_at is distinct from old.published_at
     or new.last_verified_at is distinct from old.last_verified_at or new.imported_source is distinct from old.imported_source
     or new.moderation_note is distinct from old.moderation_note or new.merged_into is distinct from old.merged_into
     or new.created_by is distinct from old.created_by or new.origin <> old.origin then
    raise exception 'That field cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  if old.directory_status = 'suspended' then
    raise exception 'This business has been suspended by moderators' using errcode = 'check_violation';
  end if;
  if new.logo_path is distinct from old.logo_path and new.logo_path is not null and not app.org_has(new.id, 'logo') then
    raise exception 'A logo needs the Enhanced plan or above' using errcode = 'insufficient_privilege';
  end if;
  if new.cover_path is distinct from old.cover_path and new.cover_path is not null and not app.org_has(new.id, 'cover') then
    raise exception 'A cover image needs the Enhanced plan or above' using errcode = 'insufficient_privilege';
  end if;
  if new.social_links <> old.social_links and new.social_links <> '{}' and not app.org_has(new.id, 'social_links') then
    raise exception 'Social links need the Enhanced plan or above' using errcode = 'insufficient_privilege';
  end if;
  if new.description is distinct from old.description and new.description is not null
     and not app.org_has(new.id, 'enhanced_description') then
    raise exception 'A full description needs the Enhanced plan or above' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger organisations_guard before insert or update on public.organisations
  for each row execute function app.guard_organisation_write();

-- Links and images must be safe: https only, no credentials, storage paths in the business folder.
alter table public.organisations add constraint social_links_https check (
  not jsonb_path_exists(social_links, '$.* ? (!(@ like_regex "^https://[^\\s@/]+\\.[^\\s@]+$"))')
);
alter table public.organisations add constraint logo_in_folder check (logo_path is null or split_part(logo_path, '/', 1) = id::text);
alter table public.organisations add constraint cover_in_folder check (cover_path is null or split_part(cover_path, '/', 1) = id::text);

drop policy organisations_read on public.organisations;
create policy organisations_read on public.organisations for select using (
  (deleted_at is null and directory_status = 'published') or app.org_editor(id) or app.is_staff()
  or (created_by = auth.uid() and deleted_at is null)
);

-- ---------------------------------------------------------------------------
-- Business page content (each section needs the matching entitlement)
-- ---------------------------------------------------------------------------
create table public.business_images (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  storage_path text not null unique,
  alt_text text check (alt_text is null or char_length(alt_text) <= 200),
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  constraint image_in_folder check (split_part(storage_path, '/', 1) = organisation_id::text)
);

create table public.business_services (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 120),
  description text check (description is null or char_length(description) <= 500),
  price_text text check (price_text is null or char_length(price_text) <= 60),
  position smallint not null default 0,
  created_at timestamptz not null default now()
);

create table public.business_offers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 3 and 120),
  details text check (details is null or char_length(details) <= 1000),
  valid_from date,
  valid_until date,
  created_at timestamptz not null default now(),
  constraint offer_dates check (valid_until is null or valid_from is null or valid_until >= valid_from)
);

create table public.business_enquiries (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null,
  message text not null check (char_length(trim(message)) between 10 and 2000),
  reply text check (reply is null or char_length(trim(reply)) between 1 and 2000),
  replied_by uuid references public.profiles (id) on delete set null,
  replied_at timestamptz,
  read_at timestamptz,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now()
);
create index business_enquiries_org_idx on public.business_enquiries (organisation_id, created_at desc);
create index business_enquiries_sender_idx on public.business_enquiries (sender_id, created_at desc);
create trigger business_enquiries_origin_guard before insert or update of origin on public.business_enquiries
  for each row execute function app.guard_record_origin();

create or replace function app.check_business_content() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  feature text := case tg_table_name
    when 'business_images' then 'gallery'
    when 'business_services' then 'services'
    when 'business_offers' then 'offers'
  end;
  lim integer := app.org_limit(new.organisation_id, feature);
  used integer;
begin
  if lim is null then
    raise exception 'This needs the Premium plan or above' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then
    execute format('select count(*) from public.%I where organisation_id = $1', tg_table_name) into used using new.organisation_id;
    if used >= lim then
      raise exception 'Your plan''s limit for this section has been reached' using errcode = 'check_violation';
    end if;
  end if;
  if tg_table_name = 'business_services' then
    if to_jsonb(new) ->> 'price_text' is not null and not app.org_has(new.organisation_id, 'prices') then
      raise exception 'Prices need the Premium plan or above' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
create trigger business_images_check before insert on public.business_images for each row execute function app.check_business_content();
create trigger business_services_check before insert or update on public.business_services for each row execute function app.check_business_content();
create trigger business_offers_check before insert or update on public.business_offers for each row execute function app.check_business_content();

-- ---------------------------------------------------------------------------
-- Ownership claims (administrators decide)
-- ---------------------------------------------------------------------------
create type public.claim_status as enum ('pending', 'approved', 'rejected', 'withdrawn');

create table public.business_claims (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  claimant_id uuid not null references public.profiles (id) on delete cascade,
  evidence text not null check (char_length(trim(evidence)) between 10 and 2000),
  contact_phone text check (contact_phone is null or char_length(contact_phone) <= 40),
  status public.claim_status not null default 'pending',
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now()
);
create unique index business_claims_one_pending on public.business_claims (organisation_id, claimant_id) where status = 'pending';
create trigger business_claims_origin_guard before insert or update of origin on public.business_claims
  for each row execute function app.guard_record_origin();

-- ---------------------------------------------------------------------------
-- Advertising
-- ---------------------------------------------------------------------------
create table public.placements (
  code text primary key check (code ~ '^[a-z_]+$'),
  name_en text not null,
  name_cy text not null,
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  mobile_width integer,
  mobile_height integer,
  max_active integer not null default 3 check (max_active between 0 and 50),
  price_note_en text,
  price_note_cy text,
  active boolean not null default true
);

create type public.campaign_status as enum ('draft', 'pending_review', 'approved', 'rejected', 'paused', 'ended');

create table public.advertising_campaigns (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 3 and 120),
  placement_code text not null references public.placements (code),
  status public.campaign_status not null default 'draft',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  weight integer not null default 1 check (weight between 1 and 10),
  priority integer not null default 0 check (priority between 0 and 10),
  target_category_id uuid references public.categories (id),
  target_locality_id uuid references public.locations (id),
  booked_by_admin boolean not null default false,
  moderation_note text,
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint campaign_dates check (ends_at > starts_at and ends_at <= starts_at + interval '366 days')
);
create index campaigns_serving_idx on public.advertising_campaigns (placement_code, status, starts_at, ends_at);
create trigger campaigns_touch before update on public.advertising_campaigns for each row execute function app.touch_updated_at();
create trigger campaigns_origin_guard before insert or update of origin on public.advertising_campaigns
  for each row execute function app.guard_record_origin();

create table public.advertisements (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.advertising_campaigns (id) on delete cascade,
  image_path text not null,
  width integer not null,
  height integer not null,
  alt_text text not null check (char_length(trim(alt_text)) between 3 and 200),
  destination_url text not null check (
    char_length(destination_url) <= 500 and destination_url ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(:[0-9]+)?(/[^\s"<>]*)?$'
  ),
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now()
);
create index advertisements_campaign_idx on public.advertisements (campaign_id);
create trigger advertisements_origin_guard before insert or update of origin on public.advertisements
  for each row execute function app.guard_record_origin();

-- Creatives match the placement's desktop or mobile size and live in the business's folder.
create or replace function app.check_advertisement() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c advertising_campaigns;
  p placements;
begin
  select * into c from advertising_campaigns where id = new.campaign_id;
  select * into p from placements where code = c.placement_code;
  if not ((new.width = p.width and new.height = p.height)
          or coalesce(new.width = p.mobile_width and new.height = p.mobile_height, false)) then
    raise exception 'The image must be % × % pixels (or the mobile size)', p.width, p.height using errcode = 'check_violation';
  end if;
  if not (split_part(new.image_path, '/', 1) = c.organisation_id::text
          or (new.origin = 'demo' and new.image_path like 'demo:/images/demo-ads/%')) then
    raise exception 'Advert images must be stored in the business''s folder' using errcode = 'check_violation';
  end if;
  if current_user in ('authenticated', 'anon') and c.status not in ('draft', 'rejected') then
    raise exception 'Only draft or rejected campaigns can be changed' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger advertisements_check before insert or update on public.advertisements
  for each row execute function app.check_advertisement();

create or replace function app.guard_campaign_write() returns trigger
language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.booked_by_admin := false;
    new.moderation_note := null;
    new.decided_by := null;
    new.decided_at := null;
    new.weight := 1;
    new.priority := 0;
    return new;
  end if;
  if old.status not in ('draft', 'rejected') then
    raise exception 'Only draft or rejected campaigns can be changed' using errcode = 'check_violation';
  end if;
  if new.status <> old.status or new.booked_by_admin <> old.booked_by_admin or new.weight <> old.weight
     or new.priority <> old.priority or new.organisation_id <> old.organisation_id or new.origin <> old.origin
     or new.decided_by is distinct from old.decided_by or new.moderation_note is distinct from old.moderation_note then
    raise exception 'That field cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger campaigns_guard before insert or update on public.advertising_campaigns
  for each row execute function app.guard_campaign_write();

create table public.ad_events (
  id bigint generated always as identity primary key,
  advertisement_id uuid not null references public.advertisements (id) on delete cascade,
  kind text not null check (kind in ('impression', 'click')),
  visitor_hash text not null,
  hour_bucket timestamptz not null,
  is_bot boolean not null default false,
  occurred_at timestamptz not null default now(),
  unique (advertisement_id, kind, visitor_hash, hour_bucket)
);
create index ad_events_ad_idx on public.ad_events (advertisement_id, kind, occurred_at);

-- A campaign is serving when approved, within its dates, and its business is entitled
-- to banner placements (or an administrator booked it as standalone advertising).
create or replace function app.campaign_serving(c public.advertising_campaigns) returns boolean
language sql stable security definer set search_path = public as $$
  select c.status = 'approved' and now() between c.starts_at and c.ends_at
     and (c.booked_by_admin or app.org_has(c.organisation_id, 'banner_placements'))
     and exists (select 1 from organisations o where o.id = c.organisation_id and o.deleted_at is null
                   and o.directory_status <> 'suspended')
     and exists (select 1 from placements p where p.code = c.placement_code and p.active)
$$;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.subscription_plans enable row level security;
alter table public.plan_entitlements enable row level security;
alter table public.plan_prices enable row level security;
alter table public.subscriptions enable row level security;
alter table public.billing_customers enable row level security;
alter table public.billing_events enable row level security;
alter table public.payments enable row level security;
alter table public.promo_codes enable row level security;
alter table public.business_images enable row level security;
alter table public.business_services enable row level security;
alter table public.business_offers enable row level security;
alter table public.business_enquiries enable row level security;
alter table public.business_claims enable row level security;
alter table public.placements enable row level security;
alter table public.advertising_campaigns enable row level security;
alter table public.advertisements enable row level security;
alter table public.ad_events enable row level security;

create policy plans_read on public.subscription_plans for select using (active and is_public or app.is_admin());
create policy plans_admin on public.subscription_plans for all using (app.is_admin()) with check (app.is_admin());
create policy entitlements_read on public.plan_entitlements for select using (true);
create policy entitlements_admin on public.plan_entitlements for all using (app.is_admin()) with check (app.is_admin());
create policy prices_read on public.plan_prices for select using (active or app.is_admin());
create policy prices_admin on public.plan_prices for all using (app.is_admin()) with check (app.is_admin());
create policy subscriptions_read on public.subscriptions for select using (app.org_editor(organisation_id) or app.is_admin());
create policy payments_read on public.payments for select using (app.org_manager(organisation_id) or app.is_admin());
create policy billing_customers_admin on public.billing_customers for select using (app.is_admin());
create policy billing_events_admin on public.billing_events for select using (app.is_admin());
create policy promo_admin on public.promo_codes for all using (app.is_admin()) with check (app.is_admin());

-- Public page sections show only while the business is entitled to them.
create policy business_images_read on public.business_images for select
  using (app.org_editor(organisation_id) or app.is_staff()
         or (app.org_has(organisation_id, 'gallery') and exists (select 1 from organisations o where o.id = organisation_id)));
create policy business_services_read on public.business_services for select
  using (app.org_editor(organisation_id) or app.is_staff()
         or (app.org_has(organisation_id, 'services') and exists (select 1 from organisations o where o.id = organisation_id)));
create policy business_offers_read on public.business_offers for select
  using (app.org_editor(organisation_id) or app.is_staff()
         or (app.org_has(organisation_id, 'offers') and (valid_until is null or valid_until >= current_date)
             and exists (select 1 from organisations o where o.id = organisation_id)));
create policy business_images_write on public.business_images for all to authenticated
  using (app.org_editor(organisation_id)) with check (app.org_editor(organisation_id));
create policy business_services_write on public.business_services for all to authenticated
  using (app.org_editor(organisation_id)) with check (app.org_editor(organisation_id));
create policy business_offers_write on public.business_offers for all to authenticated
  using (app.org_editor(organisation_id)) with check (app.org_editor(organisation_id));

create policy enquiries_read on public.business_enquiries for select
  using (sender_id = auth.uid() or app.org_editor(organisation_id));
create policy claims_read on public.business_claims for select
  using (claimant_id = auth.uid() or app.is_admin());

create policy placements_read on public.placements for select using (active or app.is_admin());
create policy placements_admin on public.placements for all using (app.is_admin()) with check (app.is_admin());
create policy campaigns_read on public.advertising_campaigns for select using (app.org_editor(organisation_id) or app.is_staff());
create policy campaigns_insert on public.advertising_campaigns for insert to authenticated
  with check (app.org_manager(organisation_id) and app.member_status(auth.uid()) not in ('suspended', 'banned'));
create policy campaigns_update on public.advertising_campaigns for update to authenticated
  using (app.org_manager(organisation_id)) with check (app.org_manager(organisation_id));
create policy campaigns_delete on public.advertising_campaigns for delete to authenticated
  using (app.org_manager(organisation_id) and status = 'draft');
create policy ads_read on public.advertisements for select using (
  exists (select 1 from advertising_campaigns c where c.id = campaign_id)
);
create policy ads_write on public.advertisements for all to authenticated
  using (exists (select 1 from advertising_campaigns c where c.id = campaign_id and app.org_manager(c.organisation_id)))
  with check (exists (select 1 from advertising_campaigns c where c.id = campaign_id and app.org_manager(c.organisation_id)));

revoke all on public.subscription_plans, public.plan_entitlements, public.plan_prices, public.subscriptions,
  public.billing_customers, public.billing_events, public.payments, public.promo_codes, public.business_images,
  public.business_services, public.business_offers, public.business_enquiries, public.business_claims,
  public.placements, public.advertising_campaigns, public.advertisements, public.ad_events from anon, authenticated;
grant select on public.subscription_plans, public.plan_entitlements, public.plan_prices, public.placements,
  public.business_images, public.business_services, public.business_offers to anon, authenticated;
grant select on public.subscriptions, public.payments, public.business_enquiries, public.business_claims,
  public.advertising_campaigns, public.advertisements, public.billing_customers, public.billing_events to authenticated;
grant insert, update, delete on public.business_images, public.business_services, public.business_offers,
  public.advertising_campaigns, public.advertisements to authenticated;
grant insert, update, delete on public.subscription_plans, public.plan_entitlements, public.plan_prices,
  public.placements, public.promo_codes to authenticated;
grant select on public.promo_codes to authenticated;
-- Subscriptions, payments, claims, enquiries and ad events change only through the functions below.

-- ---------------------------------------------------------------------------
-- Business operations
-- ---------------------------------------------------------------------------
create or replace function public.business_submit(p_org uuid) returns public.directory_status
language plpgsql security definer set search_path = public as $$
declare
  o organisations;
  policy jsonb := coalesce(app.setting('moderation.policy'), '{}'::jsonb);
  reasons text[] := '{}';
  st public.member_status;
begin
  perform app.require_member();
  perform app.require(app.org_manager(p_org), 'Only the owner or a manager can submit this business');
  select * into o from organisations where id = p_org for update;
  perform app.require(o.directory_status = 'draft', 'Only draft businesses can be submitted');
  perform app.require(o.category_id is not null and o.locality_id is not null and o.summary is not null,
                      'Add a category, area and short summary first');
  st := app.member_status(auth.uid());
  if st = 'approval_required' then reasons := array_append(reasons, 'member_approval_required'); end if;
  if coalesce((policy ->> 'global_approval')::boolean, false) then reasons := array_append(reasons, 'global_approval'); end if;
  if coalesce((policy -> 'module_approval' ->> 'business')::boolean, false) then
    reasons := array_append(reasons, 'module_approval:business');
  end if;
  if coalesce(o.website, '') ~* 'bit\.ly|tinyurl|t\.co/' then reasons := array_append(reasons, 'flag:short_link'); end if;
  if st = 'trusted' then
    reasons := array(select r from unnest(reasons) r where r not in ('global_approval', 'module_approval:business'));
  end if;

  if cardinality(reasons) = 0 then
    update organisations set directory_status = 'published', published_at = coalesce(published_at, now()) where id = p_org;
    return 'published';
  end if;
  update organisations set directory_status = 'pending' where id = p_org;
  insert into moderation_queue (content_kind, organisation_id, submitted_by, reasons, origin)
  values ('business', p_org, auth.uid(), reasons, o.origin);
  return 'pending';
end $$;

create or replace function public.business_claim(p_org uuid, p_evidence text, p_phone text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  claim_id uuid;
  o organisations;
begin
  perform app.require_member();
  select * into o from organisations where id = p_org and deleted_at is null and directory_status = 'published';
  perform app.require(found, 'Business not found');
  perform app.require(app.org_role(p_org) is null, 'You already manage this business');
  perform app.require((select count(*) from business_claims where claimant_id = auth.uid() and status = 'pending') < 5,
                      'You have too many claims waiting for review');
  begin
    insert into business_claims (organisation_id, claimant_id, evidence, contact_phone, origin)
    values (p_org, auth.uid(), trim(p_evidence), nullif(trim(coalesce(p_phone, '')), ''), o.origin)
    returning id into claim_id;
  exception when unique_violation then
    raise exception 'You already have a claim waiting for review' using errcode = 'check_violation';
  end;
  return claim_id;
end $$;

create or replace function public.admin_decide_claim(p_claim uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  c business_claims;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_note);
  select * into c from business_claims where id = p_claim for update;
  perform app.require(found and c.status = 'pending', 'This claim has already been decided');
  perform app.require(c.claimant_id <> auth.uid(), 'You cannot decide your own claim');
  update business_claims
     set status = case when p_approve then 'approved'::claim_status else 'rejected'::claim_status end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note
   where id = p_claim;
  if p_approve then
    insert into organisation_members (organisation_id, user_id, member_role, added_by)
    values (c.organisation_id, c.claimant_id, 'owner', auth.uid())
    on conflict (organisation_id, user_id) do update set member_role = 'owner';
    insert into user_roles (user_id, role, granted_by) values (c.claimant_id, 'business', auth.uid()) on conflict do nothing;
    update organisations set last_verified_at = now() where id = c.organisation_id;
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), case when p_approve then 'claim_approved' else 'claim_rejected' end, 'business_claims', p_claim::text,
          jsonb_build_object('organisation_id', c.organisation_id, 'claimant_id', c.claimant_id), p_note);
  perform app.notify(c.claimant_id, 'claim_decision',
                     jsonb_build_object('organisation_id', c.organisation_id, 'approved', p_approve, 'note', p_note),
                     'claim:' || p_claim);
end $$;

create or replace function public.admin_merge_organisations(p_keep uuid, p_remove uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  perform app.require(p_keep <> p_remove, 'Choose two different businesses');
  perform app.require(exists (select 1 from organisations where id = p_keep and deleted_at is null), 'Business to keep not found');
  perform app.require(exists (select 1 from organisations where id = p_remove and deleted_at is null), 'Duplicate not found');
  perform app.require(not exists (select 1 from subscriptions where organisation_id = p_remove
                                   and status in ('active', 'trialing', 'past_due', 'complimentary')),
                      'The duplicate has a live plan. End or move it first.');
  insert into organisation_members (organisation_id, user_id, member_role, added_by)
  select p_keep, user_id, member_role, auth.uid() from organisation_members where organisation_id = p_remove
  on conflict do nothing;
  update business_claims set organisation_id = p_keep where organisation_id = p_remove and status = 'pending'
     and not exists (select 1 from business_claims k where k.organisation_id = p_keep and k.claimant_id = business_claims.claimant_id and k.status = 'pending');
  update advertising_campaigns set organisation_id = p_keep where organisation_id = p_remove;
  update business_enquiries set organisation_id = p_keep where organisation_id = p_remove;
  update organisations set deleted_at = now(), merged_into = p_keep where id = p_remove;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'organisation_merge', 'organisations', p_remove::text, jsonb_build_object('merged_into', p_keep), p_reason);
end $$;

create or replace function public.moderation_set_business_status(p_org uuid, p_suspend boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  update organisations
     set directory_status = case when p_suspend then 'suspended'::directory_status else 'published'::directory_status end,
         moderation_note = p_reason
   where id = p_org and deleted_at is null;
  perform app.require(found, 'Business not found');
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), case when p_suspend then 'business_suspended' else 'business_restored' end, 'organisations', p_org::text, null, p_reason);
end $$;

-- Enquiries are a member's message to a business and one reply, both on Môn Connect.
create or replace function public.business_send_enquiry(p_org uuid, p_message text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  eid uuid;
  o organisations;
begin
  perform app.require_member();
  select * into o from organisations where id = p_org and deleted_at is null and directory_status = 'published';
  perform app.require(found, 'Business not found');
  perform app.require(app.org_has(p_org, 'enquiries'), 'This business does not take enquiries on Môn Connect');
  perform app.require(app.org_role(p_org) is null, 'You manage this business');
  if (select count(*) from business_enquiries where sender_id = auth.uid() and created_at > now() - interval '1 day')
     >= app.setting_int('business.max_enquiries_per_day', 10) then
    raise exception 'You have sent the maximum number of enquiries for today' using errcode = 'check_violation';
  end if;
  insert into business_enquiries (organisation_id, sender_id, message, origin)
  values (p_org, auth.uid(), trim(p_message), o.origin) returning id into eid;
  perform app.notify(m.user_id, 'enquiry', jsonb_build_object('enquiry_id', eid, 'organisation_id', p_org), 'enquiry:' || eid)
     from organisation_members m where m.organisation_id = p_org;
  return eid;
end $$;

create or replace function public.business_reply_enquiry(p_enquiry uuid, p_reply text) returns void
language plpgsql security definer set search_path = public as $$
declare
  e business_enquiries;
begin
  perform app.require_member();
  select * into e from business_enquiries where id = p_enquiry for update;
  perform app.require(found and app.org_editor(e.organisation_id), 'Enquiry not found');
  perform app.require(e.reply is null, 'This enquiry already has a reply');
  update business_enquiries set reply = trim(p_reply), replied_by = auth.uid(), replied_at = now(), read_at = coalesce(read_at, now())
   where id = p_enquiry;
  perform app.notify(e.sender_id, 'enquiry_reply', jsonb_build_object('enquiry_id', p_enquiry), 'enquiry:' || p_enquiry);
end $$;

-- Public business page: only the sections the business is entitled to show.
create or replace function public.business_page(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  o organisations;
  result jsonb;
begin
  select * into o from organisations
   where slug = p_slug and deleted_at is null
     and (directory_status = 'published' or app.org_editor(id) or app.is_staff());
  if not found then return null; end if;
  select jsonb_build_object(
    'id', o.id, 'slug', o.slug, 'name', o.name, 'summary', o.summary, 'origin', o.origin,
    'status', o.directory_status, 'telephone', o.telephone, 'email', o.email, 'website', o.website,
    'address', o.address_text, 'is_mainland', o.is_mainland, 'serves_whole_island', o.serves_whole_island,
    'opening_hours', o.opening_hours, 'last_verified_at', o.last_verified_at, 'published_at', o.published_at,
    'claimed', exists (select 1 from organisation_members where organisation_id = o.id),
    'imported_source', o.imported_source,
    'category', (select jsonb_build_object('slug', slug, 'name_en', name_en, 'name_cy', name_cy) from categories where id = o.category_id),
    'locality', (select jsonb_build_object('slug', slug, 'name_en', name_en, 'name_cy', name_cy) from locations where id = o.locality_id),
    'service_localities', (select coalesce(jsonb_agg(jsonb_build_object('name_en', name_en, 'name_cy', name_cy) order by name_en), '[]')
                             from locations where id = any (o.service_locality_ids)),
    'logo_path', case when app.org_has(o.id, 'logo') then o.logo_path end,
    'cover_path', case when app.org_has(o.id, 'cover') then o.cover_path end,
    'description', case when app.org_has(o.id, 'enhanced_description') then o.description end,
    'social_links', case when app.org_has(o.id, 'social_links') then o.social_links else '{}'::jsonb end,
    'takes_enquiries', app.org_has(o.id, 'enquiries'),
    'full_page', app.org_has(o.id, 'full_page')
  ) into result;
  return result;
end $$;

-- ---------------------------------------------------------------------------
-- Billing (Stripe webhook, service role only) and complimentary access
-- ---------------------------------------------------------------------------
create or replace function public.billing_record_event(p_event_id text, p_type text, p_created timestamptz, p_payload jsonb)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  -- True when the event still needs processing: new, or recorded earlier but not finished
  -- (so Stripe's retry of a failed attempt is processed, and a repeat of a done one is not).
  insert into billing_events (stripe_event_id, event_type, event_created, payload)
  values (p_event_id, p_type, p_created, p_payload) on conflict do nothing;
  return exists (select 1 from billing_events where stripe_event_id = p_event_id and processed_at is null);
end $$;

create or replace function public.billing_mark_event(p_event_id text, p_error text default null) returns void
language sql security definer set search_path = public as $$
  update billing_events set processed_at = now(), error = p_error where stripe_event_id = p_event_id
$$;

create or replace function public.billing_set_customer(p_org uuid, p_customer text) returns void
language sql security definer set search_path = public as $$
  insert into billing_customers (organisation_id, stripe_customer_id) values (p_org, p_customer)
  on conflict (organisation_id) do update set stripe_customer_id = excluded.stripe_customer_id
$$;

-- Applies a Stripe subscription state. Events older than the stored state are ignored,
-- so out-of-order and repeated deliveries cannot roll entitlements back.
create or replace function public.billing_apply_subscription(
  p_event_created timestamptz, p_subscription text, p_customer text, p_org uuid, p_price text,
  p_status text, p_period_end timestamptz, p_cancel_at_period_end boolean
) returns text
language plpgsql security definer set search_path = public as $$
declare
  plan text;
  mapped public.subscription_status;
  existing subscriptions;
begin
  select plan_code into plan from plan_prices where stripe_price_id = p_price;
  if plan is null then
    raise exception 'Unknown Stripe price %', p_price using errcode = 'no_data_found';
  end if;
  perform app.require(exists (select 1 from organisations where id = p_org), 'Unknown business');
  mapped := case p_status
    when 'active' then 'active' when 'trialing' then 'trialing' when 'past_due' then 'past_due'
    when 'unpaid' then 'past_due' when 'incomplete' then 'incomplete'
    else 'cancelled' end;
  select * into existing from subscriptions where stripe_subscription_id = p_subscription for update;
  if found then
    if existing.stripe_updated_at is not null and existing.stripe_updated_at > p_event_created then
      return 'stale';
    end if;
    update subscriptions
       set plan_code = plan, status = mapped, current_period_end = p_period_end,
           cancel_at_period_end = coalesce(p_cancel_at_period_end, false), stripe_updated_at = p_event_created,
           stripe_customer_id = coalesce(p_customer, stripe_customer_id)
     where id = existing.id;
    return 'updated';
  end if;
  insert into subscriptions (organisation_id, plan_code, status, source, stripe_subscription_id, stripe_customer_id,
                             current_period_end, cancel_at_period_end, stripe_updated_at, origin)
  values (p_org, plan, mapped, 'stripe', p_subscription, p_customer, p_period_end,
          coalesce(p_cancel_at_period_end, false), p_event_created,
          (select origin from organisations where id = p_org));
  return 'created';
end $$;

create or replace function public.billing_record_invoice(
  p_invoice text, p_subscription text, p_amount integer, p_status text, p_paid_at timestamptz
) returns void
language sql security definer set search_path = public as $$
  insert into payments (stripe_invoice_id, organisation_id, stripe_subscription_id, amount_pence, status, paid_at)
  values (p_invoice, (select organisation_id from subscriptions where stripe_subscription_id = p_subscription),
          p_subscription, p_amount, p_status, p_paid_at)
  on conflict (stripe_invoice_id) do update set status = excluded.status, paid_at = excluded.paid_at
$$;

create or replace function public.billing_checkout_context(p_org uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  -- Used by the checkout function with the caller's id from their verified JWT.
  select jsonb_build_object(
    'is_manager', exists (select 1 from organisation_members where organisation_id = p_org and user_id = p_user
                            and member_role in ('owner', 'manager')),
    'name', (select name from organisations where id = p_org),
    'customer', (select stripe_customer_id from billing_customers where organisation_id = p_org),
    'billing_enabled', coalesce((select enabled from feature_flags where key = 'billing.enabled'), false),
    'environment', app.current_environment()
  )
$$;

create or replace function public.admin_grant_complimentary(p_org uuid, p_plan text, p_until timestamptz, p_reason text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  sid uuid;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  perform app.require(p_until is null or p_until > now(), 'The end date must be in the future');
  perform app.require(exists (select 1 from subscription_plans where code = p_plan and code <> 'basic'), 'Choose a paid plan');
  insert into subscriptions (organisation_id, plan_code, status, source, current_period_end, granted_by, note, origin)
  values (p_org, p_plan, 'complimentary', 'manual', p_until, auth.uid(), p_reason,
          (select origin from organisations where id = p_org))
  returning id into sid;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'complimentary_granted', 'subscriptions', sid::text,
          jsonb_build_object('organisation_id', p_org, 'plan', p_plan, 'until', p_until), p_reason);
  return sid;
end $$;

create or replace function public.admin_end_complimentary(p_subscription uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  update subscriptions set status = 'cancelled', current_period_end = now(), note = p_reason
   where id = p_subscription and source = 'manual' and status = 'complimentary';
  perform app.require(found, 'Complimentary access not found');
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'complimentary_ended', 'subscriptions', p_subscription::text, null, p_reason);
end $$;

-- ---------------------------------------------------------------------------
-- Advertising operations
-- ---------------------------------------------------------------------------
create or replace function public.campaign_submit(p_campaign uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  c advertising_campaigns;
begin
  perform app.require_member();
  select * into c from advertising_campaigns where id = p_campaign for update;
  perform app.require(found and app.org_manager(c.organisation_id), 'Campaign not found');
  perform app.require(c.status in ('draft', 'rejected'), 'Only draft or rejected campaigns can be submitted');
  perform app.require(c.ends_at > now(), 'The campaign end date has passed');
  perform app.require(exists (select 1 from advertisements where campaign_id = p_campaign), 'Add at least one advert image');
  perform app.require(app.org_has(c.organisation_id, 'banner_placements') or c.booked_by_admin,
                      'Banner adverts need the Island Advertiser plan or a standalone advertising booking');
  update advertising_campaigns set status = 'pending_review', moderation_note = null where id = p_campaign;
end $$;

create or replace function public.admin_campaign_action(p_campaign uuid, p_action text, p_note text default null)
returns public.campaign_status
language plpgsql security definer set search_path = public as $$
declare
  c advertising_campaigns;
  p placements;
  overlapping integer;
  next_status public.campaign_status;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select * into c from advertising_campaigns where id = p_campaign for update;
  perform app.require(found, 'Campaign not found');
  if p_action in ('reject', 'pause', 'end') then perform app.require_reason(p_note); end if;

  if p_action = 'approve' then
    perform app.require(c.status in ('pending_review', 'paused'), 'Only campaigns awaiting review or paused can be approved');
    perform app.require(exists (select 1 from advertisements where campaign_id = p_campaign), 'The campaign has no adverts');
    select * into p from placements where code = c.placement_code for update;
    select count(*) into overlapping from advertising_campaigns o
     where o.placement_code = c.placement_code and o.status = 'approved' and o.id <> c.id
       and o.starts_at < c.ends_at and o.ends_at > c.starts_at;
    if overlapping >= p.max_active then
      raise exception 'This placement is fully booked for those dates (% of %)', overlapping, p.max_active
        using errcode = 'check_violation';
    end if;
    next_status := 'approved';
  elsif p_action = 'reject' then
    perform app.require(c.status = 'pending_review', 'Only campaigns awaiting review can be rejected');
    next_status := 'rejected';
  elsif p_action = 'pause' then
    perform app.require(c.status = 'approved', 'Only approved campaigns can be paused');
    next_status := 'paused';
  elsif p_action = 'end' then
    perform app.require(c.status in ('approved', 'paused', 'pending_review'), 'This campaign cannot be ended');
    next_status := 'ended';
  elsif p_action = 'book' then
    -- Standalone advertising sold by the team, outside the self-serve plans.
    perform app.require_reason(p_note);
    update advertising_campaigns set booked_by_admin = true where id = p_campaign;
    insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
    values (auth.uid(), 'campaign_booked', 'advertising_campaigns', p_campaign::text, null, p_note);
    return c.status;
  else
    raise exception 'Unknown action' using errcode = 'check_violation';
  end if;

  update advertising_campaigns
     set status = next_status, moderation_note = p_note, decided_by = auth.uid(), decided_at = now()
   where id = p_campaign;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
  values (auth.uid(), 'campaign_' || p_action, 'advertising_campaigns', p_campaign::text,
          jsonb_build_object('status', c.status), jsonb_build_object('status', next_status), coalesce(p_note, 'Approved'));
  perform app.notify(c.created_by, 'campaign_decision',
                     jsonb_build_object('campaign_id', p_campaign, 'status', next_status, 'note', p_note), 'campaign:' || p_campaign);
  return next_status;
end $$;

-- Adverts to show in a placement, chosen by weight among serving campaigns.
create or replace function public.ads_for_placement(
  p_placement text, p_category uuid default null, p_locality uuid default null, p_limit integer default 1
) returns table (advertisement_id uuid, image_path text, width integer, height integer, alt_text text,
                 destination_url text, organisation_name text, origin public.data_origin)
language sql volatile security definer set search_path = public as $$
  select a.id, a.image_path, a.width, a.height, a.alt_text, a.destination_url, o.name, a.origin
    from advertisements a
    join advertising_campaigns c on c.id = a.campaign_id
    join organisations o on o.id = c.organisation_id
   where c.placement_code = p_placement and app.campaign_serving(c)
     and (c.target_category_id is null or c.target_category_id = p_category)
     and (c.target_locality_id is null or c.target_locality_id = p_locality)
   order by c.priority desc, -ln(greatest(random(), 1e-9)) / c.weight
   limit least(greatest(p_limit, 1), 4)
$$;

-- Records one impression or click per visitor per advert per hour. Bot traffic is kept
-- apart and never counted.
create or replace function public.record_ad_event(p_ad uuid, p_kind text, p_visitor text, p_is_bot boolean default false)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  c advertising_campaigns;
begin
  if p_kind not in ('impression', 'click') or coalesce(char_length(p_visitor), 0) not between 16 and 128 then
    return false;
  end if;
  select c2.* into c from advertisements a join advertising_campaigns c2 on c2.id = a.campaign_id where a.id = p_ad;
  if not found or not app.campaign_serving(c) then
    return false;
  end if;
  insert into ad_events (advertisement_id, kind, visitor_hash, hour_bucket, is_bot)
  values (p_ad, p_kind, app.sha256_hex(p_visitor), date_trunc('hour', now()), coalesce(p_is_bot, false))
  on conflict do nothing;
  return found;
end $$;

create or replace function public.campaign_stats(p_campaign uuid)
returns table (impressions bigint, clicks bigint, ctr numeric, bot_events bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  c advertising_campaigns;
begin
  select * into c from advertising_campaigns where id = p_campaign;
  perform app.require(found and (app.org_editor(c.organisation_id) or app.is_staff()), 'Campaign not found');
  return query
    select count(*) filter (where e.kind = 'impression' and not e.is_bot),
           count(*) filter (where e.kind = 'click' and not e.is_bot),
           case when count(*) filter (where e.kind = 'impression' and not e.is_bot) = 0 then null
                else round(100.0 * count(*) filter (where e.kind = 'click' and not e.is_bot)
                           / count(*) filter (where e.kind = 'impression' and not e.is_bot), 2) end,
           count(*) filter (where e.is_bot)
      from ad_events e join advertisements a on a.id = e.advertisement_id
     where a.campaign_id = p_campaign;
end $$;

-- ---------------------------------------------------------------------------
-- Moderation decisions now publish or return businesses too.
-- ---------------------------------------------------------------------------
create or replace function public.moderation_decide(
  p_item uuid, p_decision public.queue_status, p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  item moderation_queue;
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require(p_decision <> 'pending', 'Choose approve, reject or request changes');
  if p_decision in ('rejected', 'changes_requested') then
    perform app.require_reason(p_note);
  end if;
  update moderation_queue
     set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = p_note
   where id = p_item and status = 'pending'
  returning * into item;
  if not found then
    raise exception 'Item has already been decided' using errcode = 'check_violation';
  end if;

  if item.listing_id is not null then
    if p_decision = 'approved' then
      update marketplace_listings
         set status = 'published', published_at = coalesce(published_at, now()), moderation_note = null,
             moderation_reasons = '{}',
             expires_at = now() + make_interval(days => app.setting_int('marketplace.default_expiry_days', 30))
       where id = item.listing_id and status = 'awaiting_approval';
    else
      update marketplace_listings
         set status = case when p_decision = 'rejected' then 'rejected'::listing_status else 'draft'::listing_status end,
             moderation_note = p_note
       where id = item.listing_id and status = 'awaiting_approval';
    end if;
    perform app.notify(item.submitted_by, 'listing_decision',
                       jsonb_build_object('listing_id', item.listing_id, 'decision', p_decision, 'note', p_note),
                       'listing_decision:' || item.listing_id);
  elsif item.organisation_id is not null and item.content_kind = 'business' then
    update organisations
       set directory_status = case when p_decision = 'approved' then 'published'::directory_status else 'draft'::directory_status end,
           published_at = case when p_decision = 'approved' then coalesce(published_at, now()) else published_at end,
           moderation_note = p_note
     where id = item.organisation_id and directory_status = 'pending';
    perform app.notify(item.submitted_by, 'business_decision',
                       jsonb_build_object('organisation_id', item.organisation_id, 'decision', p_decision, 'note', p_note),
                       'business_decision:' || item.organisation_id);
  end if;

  insert into moderation_actions (actor_id, action, queue_item_id, listing_id, detail, reason)
  values (auth.uid(), 'decide_queue_item', p_item, item.listing_id, jsonb_build_object('decision', p_decision),
          coalesce(nullif(trim(p_note), ''), 'Approved'));
end $$;

-- Dashboard gains commercial counts (administrators only for money).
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
    'organisations_total', (select count(*) from organisations where deleted_at is null),
    'businesses_published', (select count(*) from organisations where deleted_at is null and directory_status = 'published'),
    'listings_live', (select count(*) from marketplace_listings
                       where status in ('published', 'reserved') and expires_at > now()),
    'listings_awaiting', (select count(*) from marketplace_listings where status = 'awaiting_approval'),
    'exchanges_confirmed', (select count(*) from marketplace_exchanges where status = 'confirmed'),
    'reports_open', (select count(*) from reports where status in ('open', 'in_review')),
    'queue_pending', (select count(*) from moderation_queue where status = 'pending'),
    'claims_pending', case when admin then (select count(*) from business_claims where status = 'pending') end,
    'campaigns_pending', case when admin then (select count(*) from advertising_campaigns where status = 'pending_review') end,
    'campaigns_live', case when admin then (select count(*) from advertising_campaigns c where app.campaign_serving(c)) end,
    'subscriptions_paid', case when admin then (select count(*) from subscriptions where source = 'stripe'
                                                 and status in ('active', 'trialing', 'past_due')) end,
    'subscriptions_complimentary', case when admin then (select count(*) from subscriptions where status = 'complimentary'
                                                          and (current_period_end is null or current_period_end > now())) end,
    'interest_total', case when admin then (select count(*) from interest_registrations where unsubscribed_at is null) end,
    'interest_verified', case when admin then (select count(*) from interest_registrations where verified_at is not null and unsubscribed_at is null) end
  ) into result
  from launch_state ls where ls.id = 1;
  return result;
end $$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.business_submit(uuid)', 'public.business_claim(uuid, text, text)',
    'public.admin_decide_claim(uuid, boolean, text)', 'public.admin_merge_organisations(uuid, uuid, text)',
    'public.moderation_set_business_status(uuid, boolean, text)', 'public.business_send_enquiry(uuid, text)',
    'public.business_reply_enquiry(uuid, text)', 'public.admin_grant_complimentary(uuid, text, timestamptz, text)',
    'public.admin_end_complimentary(uuid, text)', 'public.campaign_submit(uuid)',
    'public.admin_campaign_action(uuid, text, text)', 'public.campaign_stats(uuid)',
    'public.organisation_entitlements(uuid)',
    'public.moderation_decide(uuid, public.queue_status, text)', 'public.admin_dashboard()'
  ] loop
    execute format('revoke execute on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
  foreach fn in array array[
    'public.billing_record_event(text, text, timestamptz, jsonb)', 'public.billing_mark_event(text, text)',
    'public.billing_set_customer(uuid, text)',
    'public.billing_apply_subscription(timestamptz, text, text, uuid, text, text, timestamptz, boolean)',
    'public.billing_record_invoice(text, text, integer, text, timestamptz)',
    'public.billing_checkout_context(uuid, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end $$;
grant execute on function public.business_page(text), public.ads_for_placement(text, uuid, uuid, integer),
  public.record_ad_event(uuid, text, text, boolean) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage for business images and advert creatives (Supabase only)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
      ('business-images', 'business-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
      ('ad-creatives', 'ad-creatives', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
    execute $p$create policy business_images_upload on storage.objects for insert to authenticated
      with check (bucket_id in ('business-images', 'ad-creatives')
                  and app.org_editor(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy business_images_remove on storage.objects for delete to authenticated
      using (bucket_id in ('business-images', 'ad-creatives')
             and app.org_editor(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Demonstration businesses, plans and adverts: fictional and marked Demo.
-- ---------------------------------------------------------------------------
alter function app.seed_demo_data() rename to seed_demo_marketplace;
revoke execute on function app.seed_demo_marketplace() from public, anon, authenticated;

create or replace function app.seed_demo_data() returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer;
  shop uuid := (select id from organisations where name like 'Demo: Siop Enghraifft%' and origin = 'demo');
  cafe uuid := (select id from organisations where name like 'Demo: Caffi Ffug%' and origin = 'demo');
  plumber uuid := (select id from organisations where name like 'Demo: Example Plumbing%' and origin = 'demo');
  garage uuid;
  camp uuid;
  rec uuid;
  sioned uuid;
  rhys uuid;
begin
  n := app.seed_demo_marketplace();
  shop := (select id from organisations where name like 'Demo: Siop Enghraifft%' and origin = 'demo');
  cafe := (select id from organisations where name like 'Demo: Caffi Ffug%' and origin = 'demo');
  plumber := (select id from organisations where name like 'Demo: Example Plumbing%' and origin = 'demo');
  sioned := (select id from profiles where display_name = 'Demo – Sioned');
  rhys := (select id from profiles where display_name = 'Demo – Rhys');

  update organisations set
    category_id = (select id from categories where module = 'businesses' and slug = 'retail'),
    locality_id = (select id from locations where slug = 'llangefni'),
    summary = 'Demo business (fictional): a gift and homeware shop used to show a Premium page.',
    description = 'Demo business (fictional). This page shows what a Premium listing can include: a full description, services with prices, offers, a gallery and enquiries. None of it is real.',
    telephone = '01234 567890', website = 'https://example.com',
    social_links = '{"instagram": "https://example.com/demo-shop"}',
    opening_hours = '{"note": "Demo: opening hours are fictional"}',
    directory_status = 'published', published_at = now() - interval '20 days', last_verified_at = now() - interval '20 days'
  where id = shop;
  update organisations set
    category_id = (select id from categories where module = 'eat_drink' and slug = 'cafes'),
    locality_id = (select id from locations where slug = 'holyhead'),
    summary = 'Demo business (fictional): a café waiting for moderator approval.',
    directory_status = 'pending'
  where id = cafe;
  update organisations set
    category_id = (select id from categories where module = 'businesses' and slug = 'plumbers'),
    locality_id = (select id from locations where slug = 'beaumaris'),
    summary = 'Demo business (fictional): plumbing and heating, used to show adverts.',
    telephone = '01234 000000', serves_whole_island = true,
    directory_status = 'published', published_at = now() - interval '10 days'
  where id = plumber;

  insert into organisations (name, category_id, locality_id, summary, address_text, directory_status, published_at,
                             imported_source, origin)
  values ('Demo: Example Garage (fictional, unclaimed)',
          (select id from categories where module = 'businesses' and slug = 'garages'),
          (select id from locations where slug = 'amlwch'),
          'Demo record (fictional) showing an imported entry that its owner has not claimed yet.',
          'Demo address, Amlwch', 'published', now() - interval '30 days', 'Demo import (fictional)', 'demo')
  returning id into garage;
  perform app.register_demo('organisations', garage::text);

  -- Demo owners hold the business role, as a real owner would after creating or claiming a business.
  insert into user_roles (user_id, role)
  select distinct user_id, 'business'::app_role from organisation_members where organisation_id in (shop, cafe, plumber)
  on conflict do nothing;

  insert into subscriptions (organisation_id, plan_code, status, source, current_period_end, note, origin)
  values (shop, 'premium', 'complimentary', 'manual', now() + interval '1 year', 'Demo: complimentary access (fictional)', 'demo'),
         (plumber, 'island_advertiser', 'complimentary', 'manual', now() + interval '1 year', 'Demo: complimentary access (fictional)', 'demo');

  insert into business_services (organisation_id, name, description, price_text, position) values
    (shop, 'Gift wrapping', 'Demo service (fictional).', 'Demo: £2', 0),
    (shop, 'Local delivery', 'Demo service (fictional), within 5 miles.', 'Demo: from £4', 1);
  insert into business_offers (organisation_id, title, details, valid_until)
  values (shop, 'Demo offer: 10% off candles', 'Fictional example offer.', current_date + 30);

  insert into business_enquiries (organisation_id, sender_id, message, origin)
  values (shop, sioned, 'Demo enquiry (fictional): do you deliver to Benllech?', 'demo')
  returning id into rec;
  perform app.register_demo('business_enquiries', rec::text);

  insert into business_claims (organisation_id, claimant_id, evidence, origin)
  values (garage, rhys, 'Demo claim (fictional): I run this garage and can show a utility bill.', 'demo')
  returning id into rec;
  perform app.register_demo('business_claims', rec::text);

  insert into advertising_campaigns (organisation_id, name, placement_code, status, starts_at, ends_at, weight, origin)
  values (plumber, 'Demo campaign (fictional): winter boiler checks', 'homepage', 'approved', now() - interval '1 day',
          now() + interval '60 days', 1, 'demo')
  returning id into camp;
  perform app.register_demo('advertising_campaigns', camp::text);
  insert into advertisements (campaign_id, image_path, width, height, alt_text, destination_url, origin) values
    (camp, 'demo:/images/demo-ads/homepage-728x90.png', 728, 90, 'Demo advert for a fictional plumbing company', 'https://example.com/', 'demo'),
    (camp, 'demo:/images/demo-ads/homepage-320x100.png', 320, 100, 'Demo advert for a fictional plumbing company', 'https://example.com/', 'demo');

  insert into advertising_campaigns (organisation_id, name, placement_code, status, starts_at, ends_at, origin)
  values (plumber, 'Demo campaign (fictional): marketplace sidebar', 'marketplace', 'approved', now() - interval '1 day',
          now() + interval '60 days', 'demo')
  returning id into camp;
  perform app.register_demo('advertising_campaigns', camp::text);
  insert into advertisements (campaign_id, image_path, width, height, alt_text, destination_url, origin) values
    (camp, 'demo:/images/demo-ads/marketplace-300x250.png', 300, 250, 'Demo advert for a fictional plumbing company', 'https://example.com/', 'demo');

  return n + 12;
end $$;
revoke execute on function app.seed_demo_data() from public, anon, authenticated;
