-- Puffin Pass / Pâs Pâl: a yearly discount card that members buy and that we print and post.
-- Members choose which offer categories the card covers (each option has its own price, set
-- by an administrator) and one of several card designs. Businesses add their own card offers
-- per category. Staff check a card by scanning its QR code, which opens a public check page.
-- Payment is a one-off Stripe Checkout (no automatic renewal), test mode only until the owner
-- approves production billing. Delivery addresses are visible only to the member and admins,
-- and an administrator can clear them once cards have been posted.

-- ---------------------------------------------------------------------------
-- Configuration tables: categories, options (with prices) and designs
-- ---------------------------------------------------------------------------
create table public.pass_categories (
  code text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  name_en text not null,
  name_cy text not null,
  description_en text not null default '',
  description_cy text not null default '',
  position smallint not null default 0,
  active boolean not null default true
);

create table public.pass_options (
  code text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  name_en text not null,
  name_cy text not null,
  description_en text not null default '',
  description_cy text not null default '',
  categories text[] not null check (cardinality(categories) between 1 and 10),
  -- Null until an administrator sets the price; an option without a price can't be bought.
  amount_pence integer check (amount_pence is null or amount_pence between 0 and 100000),
  position smallint not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
create trigger pass_options_touch before update on public.pass_options for each row execute function app.touch_updated_at();

create table public.pass_designs (
  code text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  name_en text not null,
  name_cy text not null,
  position smallint not null default 0,
  active boolean not null default true
);

-- Every category named by an option must exist.
create or replace function app.check_pass_option() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from unnest(new.categories) c where c not in (select code from public.pass_categories)) then
    raise exception 'Unknown Puffin Pass category' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger pass_options_check before insert or update on public.pass_options
  for each row execute function app.check_pass_option();

-- ---------------------------------------------------------------------------
-- Orders and cards
-- ---------------------------------------------------------------------------
create type public.pass_order_status as enum (
  'awaiting_payment', 'paid', 'printing', 'posted', 'cancel_requested', 'cancelled', 'refunded'
);

create table public.pass_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  option_code text not null references public.pass_options (code),
  categories text[] not null,
  design_code text not null references public.pass_designs (code),
  name_on_card text not null check (char_length(trim(name_on_card)) between 2 and 26),
  address_line1 text check (address_line1 is null or char_length(address_line1) between 3 and 100),
  address_line2 text check (address_line2 is null or char_length(address_line2) <= 100),
  town text check (town is null or char_length(town) between 2 and 60),
  postcode text check (postcode is null or postcode ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$'),
  address_cleared_at timestamptz,
  amount_pence integer not null default 0 check (amount_pence >= 0),
  status public.pass_order_status not null default 'awaiting_payment',
  stripe_checkout_session_id text unique,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  paid_at timestamptz,
  printed_at timestamptz,
  posted_at timestamptz,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint address_present check (
    address_cleared_at is not null or (address_line1 is not null and town is not null and postcode is not null))
);
create index pass_orders_user_idx on public.pass_orders (user_id, created_at desc);
create index pass_orders_status_idx on public.pass_orders (status, created_at);
create trigger pass_orders_touch before update on public.pass_orders for each row execute function app.touch_updated_at();
create trigger pass_orders_origin_guard before insert or update of origin on public.pass_orders
  for each row execute function app.guard_record_origin();

create type public.pass_status as enum ('active', 'cancelled');

create table public.passes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  order_id uuid not null unique references public.pass_orders (id) on delete cascade,
  card_number text not null unique check (card_number ~ '^PP [0-9]{4} [0-9]{4}$'),
  -- The QR code holds only this random token, never the member's details.
  verify_token text not null unique check (verify_token ~ '^[a-f0-9]{32}$'),
  categories text[] not null,
  design_code text not null references public.pass_designs (code),
  name_on_card text not null,
  valid_from date not null,
  valid_until date not null,
  status public.pass_status not null default 'active',
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  constraint pass_dates check (valid_until > valid_from)
);
create index passes_user_idx on public.passes (user_id);
create trigger passes_origin_guard before insert or update of origin on public.passes
  for each row execute function app.guard_record_origin();

-- ---------------------------------------------------------------------------
-- Business offers for card holders, one per category per row
-- ---------------------------------------------------------------------------
create table public.pass_offers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  category_code text not null references public.pass_categories (code),
  title text not null check (char_length(trim(title)) between 3 and 80),
  details text check (details is null or char_length(details) <= 300),
  active boolean not null default true,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index pass_offers_org_idx on public.pass_offers (organisation_id);
create index pass_offers_category_idx on public.pass_offers (category_code) where active;
create trigger pass_offers_touch before update on public.pass_offers for each row execute function app.touch_updated_at();
create trigger pass_offers_origin_guard before insert or update of origin on public.pass_offers
  for each row execute function app.guard_record_origin();

create or replace function app.check_pass_offer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from pass_offers where organisation_id = new.organisation_id and id <> new.id)
     >= app.setting_int('pass.max_offers_per_business', 6) then
    raise exception 'This business already has the most card offers allowed' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from pass_categories where code = new.category_code and active) then
    raise exception 'That card category is not available' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger pass_offers_check before insert or update on public.pass_offers
  for each row execute function app.check_pass_offer();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.pass_categories enable row level security;
alter table public.pass_options enable row level security;
alter table public.pass_designs enable row level security;
alter table public.pass_orders enable row level security;
alter table public.passes enable row level security;
alter table public.pass_offers enable row level security;

create policy pass_categories_read on public.pass_categories for select using (active or app.is_admin());
create policy pass_options_read on public.pass_options for select using (active or app.is_admin());
create policy pass_designs_read on public.pass_designs for select using (active or app.is_admin());
-- Configuration changes go through audited admin functions only.

create policy pass_orders_read on public.pass_orders for select to authenticated
  using (user_id = auth.uid() or app.is_admin());
create policy passes_read on public.passes for select to authenticated
  using (user_id = auth.uid() or app.is_admin());

create policy pass_offers_read on public.pass_offers for select
  using (app.org_editor(organisation_id) or app.is_staff()
         or (active and exists (select 1 from organisations o where o.id = organisation_id
                                and o.deleted_at is null and o.directory_status = 'published')));
create policy pass_offers_write on public.pass_offers for all to authenticated
  using (app.org_editor(organisation_id)) with check (app.org_editor(organisation_id));

revoke all on public.pass_categories, public.pass_options, public.pass_designs, public.pass_orders,
  public.passes, public.pass_offers from anon, authenticated;
grant select on public.pass_categories, public.pass_options, public.pass_designs, public.pass_offers to anon, authenticated;
grant select on public.pass_orders, public.passes to authenticated;
grant insert, update, delete on public.pass_offers to authenticated;

-- ---------------------------------------------------------------------------
-- Reference data and settings
-- ---------------------------------------------------------------------------
insert into public.pass_categories (code, name_en, name_cy, description_en, description_cy, position) values
  ('shopping_dining', 'Shopping and dining', 'Siopa a bwyta',
   'Offers at local shops, cafés and restaurants.', 'Cynigion mewn siopau, caffis a bwytai lleol.', 1),
  ('drinks', 'Drinks', 'Diodydd',
   'Offers at pubs, bars and coffee spots.', 'Cynigion mewn tafarndai, bariau a mannau coffi.', 2),
  ('places_to_visit', 'Places to visit', 'Lleoedd i ymweld â nhw',
   'Offers at attractions, activities and days out.', 'Cynigion mewn atyniadau, gweithgareddau a diwrnodau allan.', 3);

insert into public.pass_options (code, name_en, name_cy, description_en, description_cy, categories, position) values
  ('shopping_dining', 'Shopping and dining', 'Siopa a bwyta',
   'Card offers at shops, cafés and restaurants.', 'Cynigion y cerdyn mewn siopau, caffis a bwytai.', '{shopping_dining}', 1),
  ('drinks', 'Drinks', 'Diodydd',
   'Card offers at pubs, bars and coffee spots.', 'Cynigion y cerdyn mewn tafarndai, bariau a mannau coffi.', '{drinks}', 2),
  ('places_to_visit', 'Places to visit', 'Lleoedd i ymweld â nhw',
   'Card offers at attractions and days out.', 'Cynigion y cerdyn mewn atyniadau a diwrnodau allan.', '{places_to_visit}', 3),
  ('everything', 'Everything', 'Popeth',
   'All three: shopping and dining, drinks and places to visit.', 'Y tri: siopa a bwyta, diodydd a lleoedd i ymweld â nhw.',
   '{shopping_dining,drinks,places_to_visit}', 4);

insert into public.pass_designs (code, name_en, name_cy, position) values
  ('clifftop', 'Clifftop', 'Pen y clogwyn', 1),
  ('puffin_island', 'Puffin Island', 'Ynys Seiriol', 2),
  ('beach_huts', 'Beach huts', 'Cytiau traeth', 3),
  ('big_beak', 'Big beak', 'Pig fawr', 4),
  ('dark_skies', 'Dark skies', 'Awyr dywyll', 5),
  ('cymraeg', 'Welsh first', 'Cymraeg yn gyntaf', 6);

insert into public.site_settings (key, value, is_public, description) values
  ('pass.valid_months', '12', true, 'How many months a Puffin Pass is valid for'),
  ('pass.max_open_orders', '3', false, 'Unpaid Puffin Pass orders a member can have at once'),
  ('pass.max_offers_per_business', '6', false, 'Puffin Pass offers each business can list'),
  ('pass.address_retention_days', '90', false, 'Days after posting before a delivery address can be cleared')
on conflict (key) do nothing;

insert into public.feature_flags (key, enabled, description) values
  ('pass.wallet_google', false, 'Offer "Add to Google Wallet" (needs the Google Wallet issuer secrets)'),
  ('pass.wallet_apple', false, 'Offer "Add to Apple Wallet" (needs the Apple pass certificate secrets)')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function app.pass_ordering_mode() returns text
language sql stable security definer set search_path = public as $$
  select case
    when coalesce((select enabled from feature_flags where key = 'billing.enabled'), false) then 'checkout'
    when app.current_environment() = 'demo' then 'demo'
    else 'closed' end
$$;

create or replace function app.normalise_postcode(p text) returns text
language sql immutable as $$
  select regexp_replace(upper(regexp_replace(coalesce(p, ''), '\s', '', 'g')), '^(.+)(.{3})$', '\1 \2')
$$;

-- Creates the card for a paid order (idempotent) and returns its id.
create or replace function app.issue_pass(p_order uuid) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  o pass_orders;
  pid uuid;
  num text;
begin
  select * into o from pass_orders where id = p_order for update;
  select id into pid from passes where order_id = p_order;
  if pid is not null then return pid; end if;
  loop
    num := 'PP ' || lpad((floor(random() * 10000))::int::text, 4, '0') || ' ' || lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (select 1 from passes where card_number = num);
  end loop;
  insert into passes (user_id, order_id, card_number, verify_token, categories, design_code, name_on_card,
                      valid_from, valid_until, origin)
  values (o.user_id, o.id, num, encode(extensions.gen_random_bytes(16), 'hex'), o.categories, o.design_code,
          o.name_on_card, current_date,
          (current_date + make_interval(months => app.setting_int('pass.valid_months', 12)))::date, o.origin)
  returning id into pid;
  return pid;
end $$;
revoke execute on function app.issue_pass(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Public and member functions
-- ---------------------------------------------------------------------------
create or replace function public.pass_catalogue() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.position) from pass_categories c where c.active), '[]'),
    'options', coalesce((select jsonb_agg(jsonb_build_object(
        'code', o.code, 'name_en', o.name_en, 'name_cy', o.name_cy, 'description_en', o.description_en,
        'description_cy', o.description_cy, 'categories', o.categories, 'amount_pence', o.amount_pence) order by o.position)
      from pass_options o where o.active), '[]'),
    'designs', coalesce((select jsonb_agg(to_jsonb(d) order by d.position) from pass_designs d where d.active), '[]'),
    'valid_months', app.setting_int('pass.valid_months', 12),
    'ordering', app.pass_ordering_mode(),
    'wallet_google', coalesce((select enabled from feature_flags where key = 'pass.wallet_google'), false),
    'wallet_apple', coalesce((select enabled from feature_flags where key = 'pass.wallet_apple'), false)
  )
$$;

-- Offers from published businesses, for the public "where to use it" list.
create or replace function public.pass_offers_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', po.id, 'category', po.category_code, 'title', po.title, 'details', po.details,
    'business', o.name, 'slug', o.slug, 'origin', po.origin) order by o.name, po.created_at), '[]')
  from pass_offers po join organisations o on o.id = po.organisation_id
  where po.active and o.deleted_at is null and o.directory_status = 'published'
$$;

create or replace function public.pass_create_order(
  p_option text, p_design text, p_name text, p_line1 text, p_line2 text, p_town text, p_postcode text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  opt pass_options;
  pc text := app.normalise_postcode(p_postcode);
  oid uuid;
begin
  perform app.require(auth.uid() is not null, 'Please sign in first');
  perform app.require(app.pass_ordering_mode() <> 'closed', 'Puffin Pass orders are not open yet');
  select * into opt from pass_options where code = p_option and active;
  perform app.require(opt.code is not null, 'That card option is not available');
  perform app.require(app.pass_ordering_mode() = 'demo' or opt.amount_pence is not null, 'That card option has no price yet');
  perform app.require(exists (select 1 from pass_designs where code = p_design and active), 'That card design is not available');
  perform app.require(char_length(trim(coalesce(p_name, ''))) between 2 and 26, 'The name on the card must be 2 to 26 characters');
  perform app.require(pc ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$', 'Please enter a full UK postcode');
  perform app.require((select count(*) from pass_orders where user_id = auth.uid() and status = 'awaiting_payment')
                      < app.setting_int('pass.max_open_orders', 3), 'You already have unpaid card orders. Finish or cancel one first.');
  insert into pass_orders (user_id, option_code, categories, design_code, name_on_card, address_line1, address_line2,
                           town, postcode, amount_pence)
  values (auth.uid(), opt.code, opt.categories, p_design, trim(p_name), trim(p_line1), nullif(trim(coalesce(p_line2, '')), ''),
          trim(p_town), pc, case when app.pass_ordering_mode() = 'demo' then 0 else opt.amount_pence end)
  returning id into oid;
  return oid;
end $$;

-- On the demonstration site there is no payment: the card is issued straight away and marked Demo.
create or replace function public.pass_demo_complete(p_order uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  o pass_orders;
begin
  perform app.require(app.current_environment() = 'demo' and app.pass_ordering_mode() = 'demo',
                      'Demo cards can only be made on the demonstration site');
  select * into o from pass_orders where id = p_order and user_id = auth.uid() for update;
  perform app.require(o.id is not null, 'Order not found');
  perform app.require(o.status = 'awaiting_payment', 'This order has already been completed');
  update pass_orders set status = 'paid', paid_at = now(), origin = 'demo' where id = o.id;
  return app.issue_pass(o.id);
end $$;

-- Before printing a member can cancel; a paid order becomes a refund request for an admin.
create or replace function public.pass_request_cancel(p_order uuid, p_reason text default null) returns public.pass_order_status
language plpgsql security definer set search_path = public as $$
declare
  o pass_orders;
  next_status pass_order_status;
begin
  select * into o from pass_orders where id = p_order and user_id = auth.uid() for update;
  perform app.require(o.id is not null, 'Order not found');
  perform app.require(o.status in ('awaiting_payment', 'paid'), 'This order can no longer be cancelled here. Please contact us.');
  next_status := case when o.status = 'awaiting_payment' or o.amount_pence = 0 then 'cancelled' else 'cancel_requested' end;
  update pass_orders set status = next_status, cancel_reason = left(nullif(trim(coalesce(p_reason, '')), ''), 500) where id = o.id;
  if next_status = 'cancelled' then
    update passes set status = 'cancelled' where order_id = o.id;
  end if;
  return next_status;
end $$;

-- What a member of staff at a business sees after scanning a card. No address, email or full name.
create or replace function public.pass_verify(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_build_object(
      'found', true,
      'valid', p.status = 'active' and current_date between p.valid_from and p.valid_until,
      'status', p.status,
      'name', split_part(p.name_on_card, ' ', 1)
              || coalesce(' ' || nullif(left(split_part(p.name_on_card, ' ', 2), 1), '') || '.', ''),
      'card_end', right(p.card_number, 4),
      'valid_until', p.valid_until,
      'categories', p.categories,
      'design', p.design_code,
      'demo', p.origin = 'demo')
    from passes p where p.verify_token = lower(p_token)), jsonb_build_object('found', false))
$$;

-- ---------------------------------------------------------------------------
-- Payment (called only by the pass-checkout and stripe-webhook Edge Functions)
-- ---------------------------------------------------------------------------
create or replace function public.pass_checkout_context(p_order uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'billing_enabled', coalesce((select enabled from feature_flags where key = 'billing.enabled'), false),
    'order', (select jsonb_build_object('id', o.id, 'status', o.status, 'amount_pence', o.amount_pence,
                     'option', o.option_code, 'name_en', po.name_en, 'name_cy', po.name_cy)
              from pass_orders o join pass_options po on po.code = o.option_code
              where o.id = p_order and o.user_id = p_user))
$$;

create or replace function public.pass_set_checkout_session(p_order uuid, p_session text) returns void
language sql security definer set search_path = public as $$
  update pass_orders set stripe_checkout_session_id = p_session where id = p_order and status = 'awaiting_payment'
$$;

create or replace function public.pass_mark_paid(p_order uuid, p_session text, p_amount integer) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  o pass_orders;
begin
  select * into o from pass_orders where id = p_order for update;
  if o.id is null then raise exception 'Unknown pass order %', p_order; end if;
  if o.status = 'awaiting_payment' then
    update pass_orders set status = 'paid', paid_at = now(), stripe_checkout_session_id = p_session where id = o.id;
  end if;
  insert into payments (stripe_invoice_id, organisation_id, stripe_subscription_id, amount_pence, status, paid_at)
  values (p_session, null, null, p_amount, 'paid', now()) on conflict (stripe_invoice_id) do nothing;
  return app.issue_pass(o.id);
end $$;

-- ---------------------------------------------------------------------------
-- Administration
-- ---------------------------------------------------------------------------
create or replace function public.admin_pass_orders(p_status public.pass_order_status default null, p_limit integer default 200)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return coalesce((select jsonb_agg(r order by r.created_at) from (
    select o.id, o.status, o.option_code, o.categories, o.design_code, o.name_on_card, o.address_line1, o.address_line2,
           o.town, o.postcode, o.address_cleared_at, o.amount_pence, o.cancel_reason, o.paid_at, o.printed_at, o.posted_at,
           o.created_at, o.origin, pr.display_name member, p.card_number, p.verify_token, p.valid_until, p.status pass_status
    from pass_orders o
    left join profiles pr on pr.id = o.user_id
    left join passes p on p.order_id = o.id
    where (p_status is null and o.status <> 'awaiting_payment') or o.status = p_status
    order by o.created_at limit greatest(1, least(p_limit, 500))) r), '[]');
end $$;

create or replace function public.admin_pass_set_status(p_order uuid, p_status public.pass_order_status, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  o pass_orders;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(char_length(trim(coalesce(p_reason, ''))) >= 3, 'Please give a reason');
  select * into o from pass_orders where id = p_order for update;
  perform app.require(o.id is not null, 'Order not found');
  perform app.require(
    (o.status = 'paid' and p_status = 'printing') or
    (o.status = 'printing' and p_status in ('posted', 'paid')) or
    (o.status in ('paid', 'printing', 'cancel_requested') and p_status in ('refunded', 'cancelled')) or
    (o.status = 'cancel_requested' and p_status = 'paid'),
    'That change of status is not allowed');
  update pass_orders set status = p_status,
         printed_at = case when p_status = 'printing' then now() else printed_at end,
         posted_at = case when p_status = 'posted' then now() else posted_at end
   where id = o.id;
  if p_status in ('refunded', 'cancelled') then
    update passes set status = 'cancelled' where order_id = o.id;
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
  values (auth.uid(), 'pass_order_status', 'pass_orders', o.id::text, jsonb_build_object('status', o.status),
          jsonb_build_object('status', p_status), p_reason);
end $$;

create or replace function public.admin_pass_set_option(p_code text, p_amount_pence integer, p_active boolean, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  before_row pass_options;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(char_length(trim(coalesce(p_reason, ''))) >= 3, 'Please give a reason');
  perform app.require(p_amount_pence is null or p_amount_pence between 0 and 100000, 'Price must be between £0 and £1,000');
  select * into before_row from pass_options where code = p_code for update;
  perform app.require(before_row.code is not null, 'Option not found');
  update pass_options set amount_pence = p_amount_pence, active = p_active where code = p_code;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
  values (auth.uid(), 'pass_option', 'pass_options', p_code,
          jsonb_build_object('amount_pence', before_row.amount_pence, 'active', before_row.active),
          jsonb_build_object('amount_pence', p_amount_pence, 'active', p_active), p_reason);
end $$;

create or replace function public.admin_pass_set_design(p_code text, p_active boolean, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(char_length(trim(coalesce(p_reason, ''))) >= 3, 'Please give a reason');
  update pass_designs set active = p_active where code = p_code;
  perform app.require(found, 'Design not found');
  perform app.require(exists (select 1 from pass_designs where active), 'At least one design must stay available');
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'pass_design', 'pass_designs', p_code, jsonb_build_object('active', p_active), p_reason);
end $$;

-- Clears delivery addresses of orders posted (or closed) longer ago than the retention setting.
create or replace function public.admin_pass_clear_addresses() returns integer
language plpgsql security definer set search_path = public as $$
declare
  cleared integer;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  update pass_orders
     set address_line1 = null, address_line2 = null, town = null, postcode = null, address_cleared_at = now()
   where address_cleared_at is null
     and status in ('posted', 'cancelled', 'refunded')
     and coalesce(posted_at, updated_at) < now() - make_interval(days => app.setting_int('pass.address_retention_days', 90));
  get diagnostics cleared = row_count;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'pass_clear_addresses', 'pass_orders', null, jsonb_build_object('cleared', cleared), 'Address retention');
  return cleared;
end $$;

revoke execute on function public.pass_catalogue(), public.pass_offers_list(), public.pass_verify(text) from public;
grant execute on function public.pass_catalogue(), public.pass_offers_list(), public.pass_verify(text) to anon, authenticated;
revoke execute on function public.pass_create_order(text, text, text, text, text, text, text),
  public.pass_demo_complete(uuid), public.pass_request_cancel(uuid, text),
  public.admin_pass_orders(public.pass_order_status, integer), public.admin_pass_set_status(uuid, public.pass_order_status, text),
  public.admin_pass_set_option(text, integer, boolean, text), public.admin_pass_set_design(text, boolean, text),
  public.admin_pass_clear_addresses() from public, anon;
grant execute on function public.pass_create_order(text, text, text, text, text, text, text),
  public.pass_demo_complete(uuid), public.pass_request_cancel(uuid, text),
  public.admin_pass_orders(public.pass_order_status, integer), public.admin_pass_set_status(uuid, public.pass_order_status, text),
  public.admin_pass_set_option(text, integer, boolean, text), public.admin_pass_set_design(text, boolean, text),
  public.admin_pass_clear_addresses() to authenticated;
-- Payment functions are for the Edge Functions' service role only.
revoke execute on function public.pass_checkout_context(uuid, uuid), public.pass_set_checkout_session(uuid, text),
  public.pass_mark_paid(uuid, text, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Demonstration content: card offers at the fictional businesses, and one sample card
-- ---------------------------------------------------------------------------
create or replace function app.seed_demo_pass() returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer := 0;
  org record;
  uid uuid;
  oid uuid;
  rid uuid;
  offers constant text[][] := array[
    ['Caffi Ffug', 'shopping_dining', 'Demo: 10% off food', 'Fictional example offer. Weekdays only.'],
    ['Caffi Ffug', 'drinks', 'Demo: Free hot drink with any breakfast', 'Fictional example offer.'],
    ['Siop Enghraifft', 'shopping_dining', 'Demo: 10% off when you spend £20', 'Fictional example offer.'],
    ['Example Inn', 'drinks', 'Demo: £1 off your first drink', 'Fictional example offer. One per visit.'],
    ['Example Inn', 'shopping_dining', 'Demo: Free dessert with any main', 'Fictional example offer. Sunday to Thursday.'],
    ['Example Farm Park', 'places_to_visit', 'Demo: 2 for 1 entry', 'Fictional example offer. School holidays excluded.']
  ];
begin
  -- Cards made by staff trying the demo are cleared on every reset too.
  delete from pass_orders where origin = 'demo';
  -- Two more fictional, published businesses so every card category has an example offer.
  insert into organisations (name, category_id, locality_id, summary, directory_status, published_at, origin)
  values ('Demo: Example Inn (fictional pub)', (select id from categories where module = 'eat_drink' and slug = 'pubs'),
          (select id from locations where slug = 'beaumaris'), 'Demo business (fictional): a pub used to show Puffin Pass offers.',
          'published', now() - interval '5 days', 'demo'),
         ('Demo: Example Farm Park (fictional)', null, (select id from locations where slug = 'llangefni'),
          'Demo business (fictional): a day out used to show Puffin Pass offers.', 'published', now() - interval '5 days', 'demo');
  for i in 1 .. array_length(offers, 1) loop
    select id into org from organisations where origin = 'demo' and name like '%' || offers[i][1] || '%' limit 1;
    continue when org.id is null;
    insert into pass_offers (organisation_id, category_code, title, details, origin)
    values (org.id, offers[i][2], offers[i][3], offers[i][4], 'demo') returning id into rid;
    perform app.register_demo('pass_offers', rid::text);
    n := n + 1;
  end loop;
  select p.id into uid from profiles p
   where p.display_name = 'Demo – Gwen' and p.id::text in (select record_id from demo_data_registry where table_name = 'auth.users')
   limit 1;
  if uid is not null then
    insert into pass_orders (user_id, option_code, categories, design_code, name_on_card, address_line1, town, postcode,
                             amount_pence, status, paid_at, origin)
    values (uid, 'everything', '{shopping_dining,drinks,places_to_visit}', 'puffin_island', 'Demo Gwen',
            '1 Demo Street (fictional)', 'Llangefni', 'LL77 7ZZ', 0, 'paid', now(), 'demo')
    returning id into oid;
    perform app.register_demo('pass_orders', oid::text);
    perform app.issue_pass(oid);
    n := n + 1;
  end if;
  return n;
end $$;
revoke execute on function app.seed_demo_pass() from public, anon, authenticated;

alter function app.seed_demo_data() rename to seed_demo_before_pass;
revoke execute on function app.seed_demo_before_pass() from public, anon, authenticated;
create or replace function app.seed_demo_data() returns integer
language plpgsql security definer set search_path = public as $$
begin
  return app.seed_demo_before_pass() + app.seed_demo_pass();
end $$;
revoke execute on function app.seed_demo_data() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Partner discount: businesses with a live card offer get money off their listing plan and
-- adverts. The percentage is an admin setting (0 switches it off); the Stripe coupon is applied
-- by billing-checkout. It never affects ratings, reviews or moderation.
-- ---------------------------------------------------------------------------
insert into public.site_settings (key, value, is_public, description) values
  ('pass.partner_discount_percent', '0', true, 'Discount (%) on listing plans and adverts for businesses with a live Puffin Pass offer. 0 = off'),
  ('pass.partner_discount_months', '12', true, 'How many months the Puffin Pass partner discount lasts on a subscription')
on conflict (key) do nothing;

create or replace function app.is_pass_partner(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from pass_offers where organisation_id = p_org and active)
$$;

-- The discount a business would get now, for its own managers and for the checkout function.
create or replace function public.pass_partner_discount(p_org uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'percent', least(greatest(app.setting_int('pass.partner_discount_percent', 0), 0), 100),
    'months', least(greatest(app.setting_int('pass.partner_discount_months', 12), 1), 36),
    'partner', app.is_pass_partner(p_org),
    'eligible', app.is_pass_partner(p_org) and app.setting_int('pass.partner_discount_percent', 0) between 1 and 100)
  where app.org_editor(p_org) or app.is_admin() or coalesce(auth.jwt() ->> 'role', '') = 'service_role'
$$;
revoke execute on function public.pass_partner_discount(uuid) from public, anon;
grant execute on function public.pass_partner_discount(uuid) to authenticated;
revoke execute on function app.is_pass_partner(uuid) from public, anon, authenticated;

-- The Edge Functions call these with the service role key.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.pass_checkout_context(uuid, uuid), public.pass_set_checkout_session(uuid, text),
      public.pass_mark_paid(uuid, text, integer), public.pass_partner_discount(uuid) to service_role;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Wallet passes: what the pass-wallet Edge Function needs to build a Google or Apple Wallet
-- pass for a card, found by its QR token. Only active, in-date cards are returned.
-- ---------------------------------------------------------------------------
create or replace function public.pass_wallet_data(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'google', coalesce((select enabled from feature_flags where key = 'pass.wallet_google'), false),
    'apple', coalesce((select enabled from feature_flags where key = 'pass.wallet_apple'), false),
    'pass', (select jsonb_build_object(
        'id', p.id, 'card_number', p.card_number, 'verify_token', p.verify_token, 'name_on_card', p.name_on_card,
        'design', p.design_code, 'valid_until', p.valid_until, 'demo', p.origin = 'demo',
        'categories_en', (select string_agg(c.name_en, ', ' order by c.position) from pass_categories c where c.code = any (p.categories)),
        'categories_cy', (select string_agg(c.name_cy, ', ' order by c.position) from pass_categories c where c.code = any (p.categories)))
      from passes p
      where p.verify_token = lower(p_token) and p.status = 'active' and current_date between p.valid_from and p.valid_until))
$$;
revoke execute on function public.pass_wallet_data(text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.pass_wallet_data(text) to service_role;
  end if;
end $$;
