-- Puffin Card for residents (Brian, 23 Dec 2026).
-- A yearly card for people who live on Anglesey, free unless an administrator sets a fee. The paid card
-- stays alongside it as the visitor card and can be switched off separately. module.puffin_card still
-- switches the whole section off.
--   * Home address is checked once: by a code posted to the address, or by showing a document in person.
--     Documents are never uploaded or stored.
--   * The address is wiped from the application as soon as it is decided. Only a plastic card order keeps
--     a copy, until the usual address clear-out. The postcode stays, so a renewal needn't be checked again.
--   * The digital card is the default; a plastic one is made on request and always free without a smartphone.
--   * A fee is asked for only after the address check, so nobody pays and is then turned down.

-- ---------------------------------------------------------------------------
-- Card kinds on the existing tables
-- ---------------------------------------------------------------------------
alter table public.pass_options add column kind text not null default 'visitor' check (kind in ('visitor', 'resident'));
alter table public.pass_orders
  add column kind text not null default 'visitor' check (kind in ('visitor', 'resident')),
  add column plastic boolean not null default true;
alter table public.passes add column kind text not null default 'visitor' check (kind in ('visitor', 'resident'));

-- An administrator can add a resident who has no online account, so these cards have no member.
alter table public.pass_orders alter column user_id drop not null;
alter table public.passes alter column user_id drop not null;
alter table public.pass_orders add constraint pass_orders_member check (user_id is not null or kind = 'resident');
alter table public.passes add constraint passes_member check (user_id is not null or kind = 'resident');

insert into public.pass_options (code, kind, name_en, name_cy, description_en, description_cy, categories, position) values
  ('resident', 'resident', 'Resident card', 'Cerdyn preswylydd',
   'All card offers, for people who live on Anglesey.', 'Holl gynigion y cerdyn, i bobl sy''n byw ar Ynys Môn.',
   '{shopping_dining,drinks,places_to_visit}', 0);

insert into public.feature_flags (key, enabled, description) values
  ('pass.resident_card', false, 'Take applications for the resident Puffin Card'),
  ('pass.visitor_card', true, 'Sell the visitor Puffin Card (also needs a price and payments switched on)')
on conflict (key) do nothing;

insert into public.site_settings (key, value, is_public, description) values
  ('pass.resident_fee_pence', '0', true, 'Yearly fee for a resident Puffin Card, in pence (0 = free)'),
  ('pass.resident_plastic_fee_pence', '0', true, 'Fee for a plastic resident card, in pence (0 = free; always free without a smartphone)'),
  ('pass.resident_postcodes', '["LL58","LL59","LL60","LL61","LL62","LL63","LL64","LL65","LL66","LL67","LL68","LL69","LL70","LL71","LL72","LL73","LL74","LL75","LL76","LL77","LL78"]',
   true, 'Postcode areas that can apply for a resident Puffin Card'),
  ('pass.resident_proof_letter', 'true', true, 'Residents can prove their address with a code we post to them'),
  ('pass.resident_proof_place_en', '""', true, 'Where residents can show proof of address in person, in English (empty = not offered)'),
  ('pass.resident_proof_place_cy', '""', true, 'Where residents can show proof of address in person, in Welsh (empty = not offered)'),
  ('pass.resident_code_days', '42', false, 'Days a posted address code works for'),
  ('pass.resident_code_attempts', '10', false, 'Wrong tries allowed for each posted address code'),
  ('pass.resident_renewal_days', '30', false, 'Days before a resident card runs out that it can be renewed'),
  ('pass.resident_recheck_years', '3', false, 'Years before a resident''s address has to be checked again')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Applications
-- ---------------------------------------------------------------------------
create table public.resident_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'awaiting_proof' check (status in ('awaiting_proof', 'approved', 'declined', 'withdrawn')),
  proof text not null check (proof in ('letter', 'in_person')),
  design_code text not null references public.pass_designs (code),
  name_on_card text not null check (char_length(trim(name_on_card)) between 2 and 26),
  address_line1 text check (address_line1 is null or char_length(address_line1) between 3 and 100),
  address_line2 text check (address_line2 is null or char_length(address_line2) <= 100),
  town text check (town is null or char_length(town) between 2 and 60),
  postcode text check (postcode is null or postcode ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$'),
  plastic boolean not null default false,
  no_smartphone boolean not null default false,
  -- The fee is fixed when someone applies, so a later change never alters what they were told.
  amount_pence integer not null default 0 check (amount_pence between 0 and 100000),
  -- Only a hash of the posted code is kept; members can't read these columns (see the grant below).
  code_hash text,
  code_expires_at timestamptz,
  code_attempts smallint not null default 0,
  letter_sent_at timestamptz,
  verified_at timestamptz,
  decided_at timestamptz,
  decided_by uuid references auth.users (id) on delete set null,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  order_id uuid references public.pass_orders (id) on delete set null,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint resident_address_present check (
    status <> 'awaiting_proof' or (address_line1 is not null and town is not null and postcode is not null)),
  constraint resident_address_cleared check (
    status = 'awaiting_proof' or (address_line1 is null and address_line2 is null and town is null))
);
create unique index resident_applications_one_open on public.resident_applications (user_id) where status = 'awaiting_proof';
create index resident_applications_status_idx on public.resident_applications (status, created_at);
create index resident_applications_user_idx on public.resident_applications (user_id, created_at desc);
create trigger resident_applications_touch before update on public.resident_applications
  for each row execute function app.touch_updated_at();
create trigger resident_applications_origin_guard before insert or update of origin on public.resident_applications
  for each row execute function app.guard_record_origin();

alter table public.resident_applications enable row level security;
create policy resident_applications_read on public.resident_applications for select to authenticated
  using (user_id = auth.uid() or app.is_admin());
revoke all on public.resident_applications from anon, authenticated;
grant select (id, user_id, status, proof, design_code, name_on_card, address_line1, address_line2, town, postcode, plastic,
              no_smartphone, amount_pence, code_expires_at, letter_sent_at, verified_at, decided_at, decision_note, order_id,
              origin, created_at) on public.resident_applications to authenticated;

-- ---------------------------------------------------------------------------
-- What is open
-- ---------------------------------------------------------------------------
create or replace function app.flag_on(p_key text, p_default boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from feature_flags where key = p_key), p_default)
$$;

create or replace function app.pass_payments_on() returns boolean
language sql stable security definer set search_path = public as $$
  select app.puffin_card_on() and app.flag_on('billing.enabled', false)
$$;

-- The visitor card.
create or replace function app.pass_ordering_mode() returns text
language sql stable security definer set search_path = public as $$
  select case when app.pass_payments_on() and app.flag_on('pass.visitor_card', true) then 'checkout' else 'closed' end
$$;

create or replace function app.resident_fee(p_plastic boolean, p_no_smartphone boolean) returns integer
language sql stable security definer set search_path = public as $$
  select greatest(app.setting_int('pass.resident_fee_pence', 0), 0)
       + case when p_plastic and not p_no_smartphone then greatest(app.setting_int('pass.resident_plastic_fee_pence', 0), 0) else 0 end
$$;

create or replace function app.resident_place(p_locale text) returns text
language sql stable security definer set search_path = public as $$
  select nullif(trim(coalesce(app.setting('pass.resident_proof_place_' || p_locale) #>> '{}', '')), '')
$$;

create or replace function app.resident_letter_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((app.setting('pass.resident_proof_letter') #>> '{}')::boolean, true)
$$;

-- open, closed, or payments_off (there is a fee but payments are switched off).
create or replace function app.resident_state() returns text
language sql stable security definer set search_path = public as $$
  select case
    when not (app.puffin_card_on() and app.flag_on('pass.resident_card', false)) then 'closed'
    when app.resident_fee(false, false) > 0 and not app.pass_payments_on() then 'payments_off'
    else 'open' end
$$;

create or replace function app.resident_postcode_ok(p_postcode text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app.setting('pass.resident_postcodes'), '[]') ? split_part(p_postcode, ' ', 1)
$$;
revoke execute on function app.flag_on(text, boolean), app.pass_payments_on(), app.resident_fee(boolean, boolean),
  app.resident_place(text), app.resident_letter_on(), app.resident_state(), app.resident_postcode_ok(text)
  from public, anon, authenticated;

create or replace function public.pass_catalogue() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.position) from pass_categories c where c.active), '[]'),
    'options', coalesce((select jsonb_agg(jsonb_build_object(
        'code', o.code, 'name_en', o.name_en, 'name_cy', o.name_cy, 'description_en', o.description_en,
        'description_cy', o.description_cy, 'categories', o.categories, 'amount_pence', o.amount_pence) order by o.position)
      from pass_options o where o.active and o.kind = 'visitor'), '[]'),
    'designs', coalesce((select jsonb_agg(to_jsonb(d) order by d.position) from pass_designs d where d.active), '[]'),
    'valid_months', app.setting_int('pass.valid_months', 12),
    'ordering', app.pass_ordering_mode(),
    'visitor', app.flag_on('pass.visitor_card', true),
    'payments', app.pass_payments_on(),
    'resident', jsonb_build_object(
      'state', app.resident_state(),
      'fee_pence', app.resident_fee(false, false),
      'plastic_fee_pence', app.resident_fee(true, false) - app.resident_fee(false, false),
      'postcodes', coalesce(app.setting('pass.resident_postcodes'), '[]'),
      'renewal_days', app.setting_int('pass.resident_renewal_days', 30),
      'letter', app.resident_letter_on(),
      'place_en', app.resident_place('en'),
      'place_cy', app.resident_place('cy')),
    'wallet_google', app.flag_on('pass.wallet_google', false),
    'wallet_apple', app.flag_on('pass.wallet_apple', false)
  )
$$;

-- ---------------------------------------------------------------------------
-- Issuing. A renewed resident card runs on from the end of the current one.
-- ---------------------------------------------------------------------------
create or replace function app.issue_pass(p_order uuid) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  o pass_orders;
  pid uuid;
  num text;
  runs_from date := current_date;
begin
  select * into o from pass_orders where id = p_order for update;
  select id into pid from passes where order_id = p_order;
  if pid is not null then return pid; end if;
  if o.kind = 'resident' and o.user_id is not null then
    select greatest(current_date, coalesce(max(valid_until), current_date)) into runs_from
      from passes where user_id = o.user_id and kind = 'resident' and status = 'active';
  end if;
  loop
    num := 'PC ' || lpad((floor(random() * 10000))::int::text, 4, '0') || ' ' || lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (select 1 from passes where card_number = num);
  end loop;
  insert into passes (user_id, order_id, kind, card_number, verify_token, categories, design_code, name_on_card,
                      valid_from, valid_until, origin)
  values (o.user_id, o.id, o.kind, num, encode(extensions.gen_random_bytes(16), 'hex'), o.categories, o.design_code,
          o.name_on_card, current_date,
          (runs_from + make_interval(months => app.setting_int('pass.valid_months', 12)))::date, o.origin)
  returning id into pid;
  return pid;
end $$;
revoke execute on function app.issue_pass(uuid) from public, anon, authenticated;

-- Turns a checked application into a card: at once if it's free, otherwise when the fee is paid.
create or replace function app.resident_approve(p_app uuid, p_verified timestamptz, p_by uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a resident_applications;
  oid uuid;
begin
  select * into a from resident_applications where id = p_app and status = 'awaiting_proof' for update;
  perform app.require(a.id is not null, 'Application not found');
  insert into pass_orders (user_id, option_code, kind, plastic, categories, design_code, name_on_card, address_line1, address_line2,
                           town, postcode, address_cleared_at, amount_pence, status, origin)
  values (a.user_id, 'resident', 'resident', a.plastic,
          (select array_agg(code order by position) from pass_categories where active),
          a.design_code, a.name_on_card,
          case when a.plastic then a.address_line1 end, case when a.plastic then a.address_line2 end,
          case when a.plastic then a.town end, case when a.plastic then a.postcode end,
          case when not a.plastic then now() end,
          a.amount_pence, case when a.amount_pence > 0 then 'awaiting_payment' else 'paid' end::pass_order_status, a.origin)
  returning id into oid;
  update resident_applications
     set status = 'approved', verified_at = p_verified, decided_at = now(), decided_by = p_by, order_id = oid,
         address_line1 = null, address_line2 = null, town = null, code_hash = null
   where id = a.id;
  if a.amount_pence = 0 then perform app.issue_pass(oid); end if;
  return oid;
end $$;
revoke execute on function app.resident_approve(uuid, timestamptz, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Member functions
-- ---------------------------------------------------------------------------
create or replace function public.resident_apply(
  p_name text, p_design text, p_line1 text, p_line2 text, p_town text, p_postcode text,
  p_proof text, p_plastic boolean, p_no_smartphone boolean, p_declared boolean
) returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  pc text := app.normalise_postcode(p_postcode);
  plastic boolean := coalesce(p_plastic, false);
  no_phone boolean := coalesce(p_plastic, false) and coalesce(p_no_smartphone, false);
  fee integer;
  aid uuid;
  verified timestamptz;
begin
  perform app.require(me is not null, 'Please sign in first');
  perform app.require(app.resident_state() = 'open', 'Resident card applications are not open');
  perform app.require(coalesce(p_declared, false), 'Please confirm that you live at this address');
  perform app.require(char_length(trim(coalesce(p_name, ''))) between 2 and 26, 'The name on the card must be 2 to 26 characters');
  perform app.require(exists (select 1 from pass_designs where code = p_design and active), 'That card design is not available');
  perform app.require(char_length(trim(coalesce(p_line1, ''))) between 3 and 100 and char_length(trim(coalesce(p_town, ''))) between 2 and 60,
                      'Please enter your address');
  perform app.require(pc ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$', 'Please enter a full UK postcode');
  perform app.require(app.resident_postcode_ok(pc), 'Resident cards are not available for that postcode');
  perform app.require((p_proof = 'letter' and app.resident_letter_on())
                      or (p_proof = 'in_person' and app.resident_place('en') is not null), 'Please choose how to prove your address');
  fee := app.resident_fee(plastic, no_phone);
  perform app.require(fee = 0 or app.pass_payments_on(), 'Card payments are not open yet');

  perform pg_advisory_xact_lock(hashtext('resident_apply' || me::text));
  perform app.require(not exists (select 1 from resident_applications where user_id = me and status = 'awaiting_proof'),
                      'You have already applied. Finish or withdraw that application first.');
  perform app.require(not exists (select 1 from pass_orders where user_id = me and kind = 'resident'
                                  and status in ('awaiting_payment', 'cancel_requested')),
                      'You already have a resident card order in progress');
  perform app.require(not exists (select 1 from passes where user_id = me and kind = 'resident' and status = 'active'
                                  and valid_until > current_date + app.setting_int('pass.resident_renewal_days', 30)),
                      'You already have a resident card');

  insert into resident_applications (user_id, proof, design_code, name_on_card, address_line1, address_line2, town, postcode,
                                     plastic, no_smartphone, amount_pence)
  values (me, p_proof, p_design, trim(p_name), trim(p_line1), nullif(trim(coalesce(p_line2, '')), ''), trim(p_town), pc,
          plastic, no_phone, fee)
  returning id into aid;

  -- Same person, same postcode, checked recently: no need to prove it again.
  select max(verified_at) into verified from resident_applications
   where user_id = me and status = 'approved' and postcode = pc and lower(name_on_card) = lower(trim(p_name))
     and verified_at > now() - make_interval(years => app.setting_int('pass.resident_recheck_years', 3));
  if verified is not null then
    perform app.resident_approve(aid, verified, null);
    return 'approved';
  end if;
  return 'awaiting_proof';
end $$;

-- Returns a result rather than raising, so that a wrong try is counted.
create or replace function public.resident_confirm_code(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare
  a resident_applications;
begin
  perform app.require(auth.uid() is not null, 'Please sign in first');
  perform app.require(app.puffin_card_on(), 'The Puffin Card is not available at the moment');
  select * into a from resident_applications where user_id = auth.uid() and status = 'awaiting_proof' for update;
  if a.id is null or a.code_hash is null then return 'no_code'; end if;
  if a.code_expires_at < now() then return 'expired'; end if;
  if a.code_attempts >= app.setting_int('pass.resident_code_attempts', 10) then return 'too_many'; end if;
  if a.code_hash <> app.resident_code_hash(a.id, p_code) then
    update resident_applications set code_attempts = code_attempts + 1 where id = a.id;
    return 'wrong';
  end if;
  perform app.resident_approve(a.id, now(), null);
  return 'approved';
end $$;

create or replace function app.resident_code_hash(p_app uuid, p_code text) returns text
language sql immutable as $$
  select encode(sha256(convert_to(p_app::text || ':' || regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'), 'UTF8')), 'hex')
$$;
revoke execute on function app.resident_code_hash(uuid, text) from public, anon, authenticated;

create or replace function public.resident_withdraw() returns void
language plpgsql security definer set search_path = public as $$
begin
  update resident_applications
     set status = 'withdrawn', address_line1 = null, address_line2 = null, town = null, postcode = null, code_hash = null
   where user_id = auth.uid() and status = 'awaiting_proof';
  perform app.require(found, 'Application not found');
end $$;

-- ---------------------------------------------------------------------------
-- The visitor order, payment and check functions, now aware of the kind of card
-- ---------------------------------------------------------------------------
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
  perform app.require(app.pass_ordering_mode() <> 'closed', 'Puffin Card orders are not open yet');
  select * into opt from pass_options where code = p_option and active and kind = 'visitor';
  perform app.require(opt.code is not null, 'That card option is not available');
  perform app.require(opt.amount_pence is not null, 'That card option has no price yet');
  perform app.require(exists (select 1 from pass_designs where code = p_design and active), 'That card design is not available');
  perform app.require(char_length(trim(coalesce(p_name, ''))) between 2 and 26, 'The name on the card must be 2 to 26 characters');
  perform app.require(pc ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$', 'Please enter a full UK postcode');
  perform app.require((select count(*) from pass_orders where user_id = auth.uid() and status = 'awaiting_payment')
                      < app.setting_int('pass.max_open_orders', 3), 'You already have unpaid card orders. Finish or cancel one first.');
  insert into pass_orders (user_id, option_code, categories, design_code, name_on_card, address_line1, address_line2,
                           town, postcode, amount_pence)
  values (auth.uid(), opt.code, opt.categories, p_design, trim(p_name), trim(p_line1), nullif(trim(coalesce(p_line2, '')), ''),
          trim(p_town), pc, opt.amount_pence)
  returning id into oid;
  return oid;
end $$;

create or replace function public.pass_checkout_context(p_order uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'billing_enabled', case when (select kind from pass_orders where id = p_order) = 'resident'
                            then app.pass_payments_on() else app.pass_ordering_mode() = 'checkout' end,
    'order', (select jsonb_build_object('id', o.id, 'status', o.status, 'amount_pence', o.amount_pence,
                     'option', o.option_code, 'name_en', po.name_en, 'name_cy', po.name_cy)
              from pass_orders o join pass_options po on po.code = o.option_code
              where o.id = p_order and o.user_id = p_user))
$$;

create or replace function public.pass_verify(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_build_object(
      'found', true,
      'kind', p.kind,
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
-- Administration
-- ---------------------------------------------------------------------------
-- Digital-only cards need no printing, so the queue shows them only when a refund is due.
create or replace function public.admin_pass_orders(p_status public.pass_order_status default null, p_limit integer default 200)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return coalesce((select jsonb_agg(r order by r.created_at) from (
    select o.id, o.status, o.kind, o.plastic, o.user_id is null added_by_admin, o.option_code, o.categories, o.design_code,
           o.name_on_card, o.address_line1, o.address_line2,
           o.town, o.postcode, o.address_cleared_at, o.amount_pence, o.cancel_reason, o.paid_at, o.printed_at, o.posted_at,
           o.created_at, o.origin, pr.display_name member, p.card_number, p.verify_token, p.valid_until, p.status pass_status
    from pass_orders o
    left join profiles pr on pr.id = o.user_id
    left join passes p on p.order_id = o.id
    where ((p_status is null and o.status <> 'awaiting_payment') or o.status = p_status)
      and (o.plastic or o.status = 'cancel_requested' or (p_status is not null and o.status <> 'paid'))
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
    (o.status = 'paid' and p_status = 'printing' and o.plastic) or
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

create or replace function public.admin_set_resident_card(
  p_open boolean, p_visitor boolean, p_fee_pence integer, p_plastic_fee_pence integer,
  p_letter boolean, p_place_en text, p_place_cy text, p_postcodes text[], p_reason text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  codes text[] := (select array_agg(distinct upper(trim(c)) order by upper(trim(c))) from unnest(p_postcodes) c where trim(c) <> '');
  en text := trim(coalesce(p_place_en, ''));
  cy text := trim(coalesce(p_place_cy, ''));
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  perform app.require(p_open is not null and p_visitor is not null and p_letter is not null, 'Choose on or off');
  perform app.require(coalesce(p_fee_pence between 0 and 10000 and p_plastic_fee_pence between 0 and 10000, false),
                      'Fees must be between £0 and £100');
  -- Stripe refuses card payments below 30p.
  perform app.require(not (p_fee_pence between 1 and 29 or p_plastic_fee_pence between 1 and 29), 'A fee must be at least 30p');
  perform app.require((en = '') = (cy = ''), 'Give the place in both English and Welsh');
  perform app.require(char_length(en) <= 300 and char_length(cy) <= 300, 'The place must be 300 characters or fewer');
  perform app.require(p_letter or en <> '', 'Keep at least one way to prove an address');
  perform app.require(codes is not null and not exists (select 1 from unnest(codes) c where c !~ '^[A-Z]{1,2}[0-9][A-Z0-9]?$'),
                      'Give at least one postcode area, such as LL77');
  update feature_flags set enabled = p_open where key = 'pass.resident_card';
  update feature_flags set enabled = p_visitor where key = 'pass.visitor_card';
  update site_settings s set value = v.value
    from (values ('pass.resident_fee_pence', to_jsonb(p_fee_pence)),
                 ('pass.resident_plastic_fee_pence', to_jsonb(p_plastic_fee_pence)),
                 ('pass.resident_proof_letter', to_jsonb(p_letter)),
                 ('pass.resident_proof_place_en', to_jsonb(en)),
                 ('pass.resident_proof_place_cy', to_jsonb(cy)),
                 ('pass.resident_postcodes', to_jsonb(codes))) v (key, value)
   where s.key = v.key and s.value is distinct from v.value;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'resident_card_settings', 'site_settings', 'pass.resident',
          jsonb_build_object('open', p_open, 'visitor', p_visitor, 'fee_pence', p_fee_pence, 'plastic_fee_pence', p_plastic_fee_pence,
                             'letter', p_letter, 'place_en', en, 'postcodes', codes), p_reason);
end $$;

create or replace function public.admin_resident_applications(p_status text default 'awaiting_proof', p_limit integer default 200)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return coalesce((select jsonb_agg(r order by r.created_at) from (
    select a.id, a.status, a.proof, a.design_code, a.name_on_card, a.address_line1, a.address_line2, a.town, a.postcode, a.plastic,
           a.no_smartphone, a.amount_pence, a.letter_sent_at, a.code_expires_at, a.decided_at, a.decision_note, a.created_at, a.origin,
           pr.display_name member, o.status order_status, p.card_number, p.valid_until, p.status pass_status,
           (select count(*) from resident_applications b where b.postcode = a.postcode and b.id <> a.id and b.user_id <> a.user_id
             and b.status in ('awaiting_proof', 'approved'))::int same_postcode
    from resident_applications a
    left join profiles pr on pr.id = a.user_id
    left join pass_orders o on o.id = a.order_id
    left join passes p on p.order_id = a.order_id
    where a.status = p_status
    order by a.created_at desc limit greatest(1, least(p_limit, 500))) r), '[]');
end $$;

-- Makes a fresh code for each letter and returns it once, for printing. An earlier letter's code stops working.
create or replace function public.admin_resident_letters(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  a resident_applications;
  raw bytea;
  code text;
  expires timestamptz := now() + make_interval(days => app.setting_int('pass.resident_code_days', 42));
  letters jsonb := '[]';
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(coalesce(cardinality(p_ids), 0) between 1 and 100, 'Choose between 1 and 100 letters');
  for a in select * from resident_applications where id = any (p_ids) and status = 'awaiting_proof' and proof = 'letter'
           order by created_at for update loop
    raw := extensions.gen_random_bytes(8);
    select string_agg(substr(alphabet, (get_byte(raw, i) % 32) + 1, 1), '' order by i) into code from generate_series(0, 7) i;
    update resident_applications
       set code_hash = app.resident_code_hash(a.id, code), code_expires_at = expires, code_attempts = 0, letter_sent_at = now()
     where id = a.id;
    letters := letters || jsonb_build_object('id', a.id, 'name', a.name_on_card, 'address_line1', a.address_line1,
      'address_line2', a.address_line2, 'town', a.town, 'postcode', a.postcode, 'code', left(code, 4) || ' ' || right(code, 4),
      'expires', (expires at time zone 'Europe/London')::date);
  end loop;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'resident_letters', 'resident_applications', null,
          jsonb_build_object('count', jsonb_array_length(letters)), 'Address code letters printed');
  return letters;
end $$;

-- Approve after seeing proof in person; decline an application; or withdraw a card already given.
create or replace function public.admin_resident_decide(p_id uuid, p_approve boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  a resident_applications;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  select * into a from resident_applications where id = p_id for update;
  perform app.require(a.id is not null, 'Application not found');
  if p_approve then
    perform app.resident_approve(a.id, now(), auth.uid());
  else
    perform app.require(a.status in ('awaiting_proof', 'approved'), 'This application is already closed');
    update resident_applications
       set status = 'declined', decision_note = left(trim(p_reason), 500), decided_at = now(), decided_by = auth.uid(),
           address_line1 = null, address_line2 = null, town = null, postcode = null, code_hash = null, verified_at = null
     where id = a.id;
    -- Later renewals must prove the address again.
    update resident_applications set verified_at = null where user_id = a.user_id and verified_at is not null;
    update pass_orders
       set status = case when amount_pence > 0 and status in ('paid', 'printing', 'posted') then 'cancel_requested' else 'cancelled' end::pass_order_status
     where id = a.order_id and status in ('awaiting_payment', 'paid', 'printing', 'posted');
    if a.status = 'approved' then
      update passes set status = 'cancelled' where user_id = a.user_id and kind = 'resident' and status = 'active';
    end if;
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
  values (auth.uid(), 'resident_decision', 'resident_applications', a.id::text, jsonb_build_object('status', a.status),
          jsonb_build_object('status', case when p_approve then 'approved' else 'declined' end), p_reason);
end $$;

-- For a resident without an online account, whose proof of address an administrator has seen: a plastic card, no fee.
create or replace function public.admin_resident_add(
  p_name text, p_design text, p_line1 text, p_line2 text, p_town text, p_postcode text, p_reason text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pc text := app.normalise_postcode(p_postcode);
  oid uuid;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  perform app.require(app.puffin_card_on(), 'The Puffin Card section is switched off');
  perform app.require(char_length(trim(coalesce(p_name, ''))) between 2 and 26, 'The name on the card must be 2 to 26 characters');
  perform app.require(exists (select 1 from pass_designs where code = p_design and active), 'That card design is not available');
  perform app.require(char_length(trim(coalesce(p_line1, ''))) between 3 and 100 and char_length(trim(coalesce(p_town, ''))) between 2 and 60,
                      'Please enter the address');
  perform app.require(pc ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$', 'Please enter a full UK postcode');
  perform app.require(app.resident_postcode_ok(pc), 'Resident cards are not available for that postcode');
  insert into pass_orders (option_code, kind, categories, design_code, name_on_card, address_line1, address_line2, town, postcode,
                           amount_pence, status)
  values ('resident', 'resident', (select array_agg(code order by position) from pass_categories where active), p_design, trim(p_name),
          trim(p_line1), nullif(trim(coalesce(p_line2, '')), ''), trim(p_town), pc, 0, 'paid')
  returning id into oid;
  perform app.issue_pass(oid);
  insert into audit_logs (actor_id, action, entity_type, entity_id, reason)
  values (auth.uid(), 'resident_added', 'pass_orders', oid::text, p_reason);
  return oid;
end $$;

create or replace function public.admin_resident_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return (select jsonb_build_object(
    'residents', count(distinct coalesce(p.user_id, p.id)),
    'plastic', count(distinct coalesce(p.user_id, p.id)) filter (where o.plastic),
    'waiting', (select count(*) from resident_applications where status = 'awaiting_proof'),
    'letters_to_send', (select count(*) from resident_applications where status = 'awaiting_proof' and proof = 'letter' and letter_sent_at is null),
    'businesses', (select count(distinct po.organisation_id) from pass_offers po join organisations g on g.id = po.organisation_id
                   where po.active and g.deleted_at is null and g.directory_status = 'published'),
    'offers', (select count(*) from pass_offers po join organisations g on g.id = po.organisation_id
               where po.active and g.deleted_at is null and g.directory_status = 'published'))
    from passes p join pass_orders o on o.id = p.order_id
    where p.kind = 'resident' and p.status = 'active' and current_date between p.valid_from and p.valid_until);
end $$;

-- Also closes applications nobody finished, wiping their addresses.
create or replace function public.admin_pass_clear_addresses() returns integer
language plpgsql security definer set search_path = public as $$
declare
  cleared integer;
  stale integer;
  keep interval := make_interval(days => app.setting_int('pass.address_retention_days', 90));
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  update pass_orders
     set address_line1 = null, address_line2 = null, town = null, postcode = null, address_cleared_at = now()
   where address_cleared_at is null
     and status in ('posted', 'cancelled', 'refunded')
     and coalesce(posted_at, updated_at) < now() - keep;
  get diagnostics cleared = row_count;
  update resident_applications
     set status = 'withdrawn', address_line1 = null, address_line2 = null, town = null, postcode = null, code_hash = null
   where status = 'awaiting_proof' and greatest(created_at, coalesce(code_expires_at, created_at)) < now() - keep;
  get diagnostics stale = row_count;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'pass_clear_addresses', 'pass_orders', null,
          jsonb_build_object('cleared', cleared, 'applications', stale), 'Address retention');
  return cleared + stale;
end $$;

revoke execute on function
  public.resident_apply(text, text, text, text, text, text, text, boolean, boolean, boolean),
  public.resident_confirm_code(text), public.resident_withdraw(),
  public.admin_set_resident_card(boolean, boolean, integer, integer, boolean, text, text, text[], text),
  public.admin_resident_applications(text, integer), public.admin_resident_letters(uuid[]),
  public.admin_resident_decide(uuid, boolean, text),
  public.admin_resident_add(text, text, text, text, text, text, text), public.admin_resident_stats()
  from public, anon;
grant execute on function
  public.resident_apply(text, text, text, text, text, text, text, boolean, boolean, boolean),
  public.resident_confirm_code(text), public.resident_withdraw(),
  public.admin_set_resident_card(boolean, boolean, integer, integer, boolean, text, text, text[], text),
  public.admin_resident_applications(text, integer), public.admin_resident_letters(uuid[]),
  public.admin_resident_decide(uuid, boolean, text),
  public.admin_resident_add(text, text, text, text, text, text, text), public.admin_resident_stats()
  to authenticated;
