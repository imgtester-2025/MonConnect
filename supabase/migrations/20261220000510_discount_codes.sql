-- Phase 5: discount codes that administrators create, for example for businesses that
-- advertise repeatedly. A code can be open to anyone or tied to one business. Codes are
-- applied at Stripe Checkout (test mode until the owner approves production billing),
-- and Stripe enforces expiry and the redemption limit as well as this database.

alter table public.promo_codes
  add column percent_off integer not null default 10 check (percent_off between 1 and 100),
  add column applies_to text not null default 'advertising' check (applies_to in ('advertising', 'directory', 'any')),
  add column organisation_id uuid references public.organisations (id) on delete cascade,
  add column duration text not null default 'once' check (duration in ('once', 'repeating', 'forever')),
  add column duration_months integer check (duration_months is null or duration_months between 1 and 36),
  add column max_redemptions integer check (max_redemptions is null or max_redemptions > 0),
  add column times_redeemed integer not null default 0 check (times_redeemed >= 0),
  add column stripe_coupon_id text unique,
  add column reason text,
  add column created_by uuid default auth.uid() references auth.users (id) on delete set null,
  add column origin public.data_origin not null default app.default_origin(),
  add constraint promo_repeating_months check ((duration = 'repeating') = (duration_months is not null));
alter table public.promo_codes alter column percent_off drop default;
create index promo_codes_org_idx on public.promo_codes (organisation_id) where organisation_id is not null;
create trigger promo_codes_origin_guard before insert or update of origin on public.promo_codes
  for each row execute function app.guard_record_origin();

-- Codes change only through the functions below, so every change is audited.
revoke insert, update, delete on public.promo_codes from authenticated;
create policy promo_business_read on public.promo_codes for select
  using (organisation_id is not null and app.org_manager(organisation_id));

-- Plans that include banner adverts count as advertising for discount codes.
create or replace function app.plan_is_advertising(p_plan text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from plan_entitlements where plan_code = p_plan and feature = 'banner_placements')
$$;

create or replace function public.admin_create_promo_code(
  p_org uuid, p_percent integer, p_applies_to text, p_duration text, p_months integer,
  p_max integer, p_expires timestamptz, p_reason text
) returns text
language plpgsql security definer set search_path = public as $$
declare
  new_code text;
  o organisations;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  perform app.require(p_expires is null or p_expires > now(), 'The expiry date must be in the future');
  if p_org is not null then
    select * into o from organisations where id = p_org and deleted_at is null;
    perform app.require(found, 'Business not found');
  end if;
  for attempt in 1..5 loop
    new_code := 'MON-' || upper(encode(extensions.gen_random_bytes(4), 'hex'));
    begin
      insert into promo_codes (code, description, percent_off, applies_to, organisation_id, duration, duration_months,
                               max_redemptions, expires_at, reason, origin)
      values (new_code, p_reason, p_percent, p_applies_to, p_org, p_duration,
              case when p_duration = 'repeating' then p_months end, p_max, p_expires, p_reason,
              coalesce(o.origin, app.default_origin()));
      exit;
    exception when unique_violation then
      new_code := null;
    end;
  end loop;
  perform app.require(new_code is not null, 'Could not create a unique code, please try again');
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'promo_code_created', 'promo_codes', new_code,
          jsonb_build_object('organisation_id', p_org, 'percent_off', p_percent, 'applies_to', p_applies_to,
                             'duration', p_duration, 'max_redemptions', p_max, 'expires_at', p_expires), p_reason);
  if p_org is not null then
    perform app.notify(m.user_id, 'discount_code', jsonb_build_object('code', new_code, 'percent_off', p_percent, 'organisation_id', p_org),
                       'discount_code:' || new_code)
       from organisation_members m where m.organisation_id = p_org and m.member_role in ('owner', 'manager');
  end if;
  return new_code;
end $$;

create or replace function public.admin_set_promo_active(p_code text, p_active boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  update promo_codes set active = p_active where code = p_code;
  perform app.require(found, 'Code not found');
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), case when p_active then 'promo_code_enabled' else 'promo_code_disabled' end, 'promo_codes', p_code,
          jsonb_build_object('active', p_active), p_reason);
end $$;

-- Businesses that have run at least the configured number of reviewed campaigns.
create or replace function public.admin_repeat_advertisers()
returns table (organisation_id uuid, name text, origin public.data_origin, campaigns_run bigint,
               last_campaign_end timestamptz, live_codes bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return query
    select o.id, o.name, o.origin, count(c.id), max(c.ends_at),
           (select count(*) from promo_codes p where p.organisation_id = o.id and p.active
              and (p.expires_at is null or p.expires_at > now())
              and (p.max_redemptions is null or p.times_redeemed < p.max_redemptions))
      from organisations o
      join advertising_campaigns c on c.organisation_id = o.id and c.status in ('approved', 'paused', 'ended')
     where o.deleted_at is null
     group by o.id
    having count(c.id) >= app.setting_int('ads.repeat_advertiser_min_campaigns', 2)
     order by count(c.id) desc, o.name;
end $$;

-- Billing (service role): check a code for a checkout and keep Stripe's ids.
create or replace function public.billing_promo_for_checkout(p_org uuid, p_code text, p_plan text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p promo_codes;
begin
  select * into p from promo_codes where code = upper(trim(p_code));
  if not found or not p.active then return jsonb_build_object('ok', false, 'error', 'promo_invalid'); end if;
  if p.expires_at is not null and p.expires_at <= now() then return jsonb_build_object('ok', false, 'error', 'promo_expired'); end if;
  if p.max_redemptions is not null and p.times_redeemed >= p.max_redemptions then
    return jsonb_build_object('ok', false, 'error', 'promo_used_up');
  end if;
  if p.organisation_id is not null and p.organisation_id <> p_org then
    return jsonb_build_object('ok', false, 'error', 'promo_invalid');
  end if;
  if (p.applies_to = 'advertising' and not app.plan_is_advertising(p_plan))
     or (p.applies_to = 'directory' and app.plan_is_advertising(p_plan)) then
    return jsonb_build_object('ok', false, 'error', 'promo_wrong_plan');
  end if;
  return jsonb_build_object(
    'ok', true, 'code', p.code, 'percent_off', p.percent_off, 'duration', p.duration, 'duration_months', p.duration_months,
    'max_redemptions', p.max_redemptions, 'times_redeemed', p.times_redeemed, 'expires_at', p.expires_at,
    'organisation_id', p.organisation_id, 'stripe_coupon_id', p.stripe_coupon_id,
    'stripe_promotion_code_id', p.stripe_promotion_code_id);
end $$;

create or replace function public.billing_set_promo_stripe(p_code text, p_coupon text, p_promotion text) returns void
language sql security definer set search_path = public as $$
  update promo_codes set stripe_coupon_id = p_coupon, stripe_promotion_code_id = p_promotion where code = p_code
$$;

-- Counted once per Stripe event (billing_record_event already drops repeats).
create or replace function public.billing_record_promo_redemption(p_promotion text) returns void
language sql security definer set search_path = public as $$
  update promo_codes set times_redeemed = times_redeemed + 1 where stripe_promotion_code_id = p_promotion
$$;

revoke execute on function public.admin_create_promo_code(uuid, integer, text, text, integer, integer, timestamptz, text),
  public.admin_set_promo_active(text, boolean, text), public.admin_repeat_advertisers() from public, anon;
grant execute on function public.admin_create_promo_code(uuid, integer, text, text, integer, integer, timestamptz, text),
  public.admin_set_promo_active(text, boolean, text), public.admin_repeat_advertisers() to authenticated;
revoke execute on function public.billing_promo_for_checkout(uuid, text, text), public.billing_set_promo_stripe(text, text, text),
  public.billing_record_promo_redemption(text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.billing_promo_for_checkout(uuid, text, text), public.billing_set_promo_stripe(text, text, text),
      public.billing_record_promo_redemption(text) to service_role;
  end if;
end $$;
revoke execute on function app.plan_is_advertising(text) from public, anon;

-- Demonstration: the fictional plumber has run two campaigns and holds a repeat-advertiser code.
alter function app.seed_demo_data() rename to seed_demo_business;
revoke execute on function app.seed_demo_business() from public, anon, authenticated;

create or replace function app.seed_demo_data() returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  n := app.seed_demo_business();
  insert into promo_codes (code, description, percent_off, applies_to, organisation_id, duration, max_redemptions,
                           expires_at, reason, origin)
  select 'DEMO-REPEAT15', 'Demo code (fictional) for a repeat advertiser', 15, 'advertising', o.id, 'once', 1,
         now() + interval '90 days', 'Demo: repeat advertiser (fictional)', 'demo'
    from organisations o where o.name like 'Demo: Example Plumbing%' and o.origin = 'demo';
  perform app.register_demo('promo_codes', 'DEMO-REPEAT15');
  return n + 1;
end $$;
revoke execute on function app.seed_demo_data() from public, anon, authenticated;

create or replace function app.reset_demo_data(p_actor uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  run_id uuid;
  removed integer;
  seeded integer;
begin
  if app.current_environment() <> 'demo' then
    raise exception 'Demonstration data can only be reset in the demo environment' using errcode = 'insufficient_privilege';
  end if;
  insert into migration_runs (kind, started_by) values ('demo_reset', p_actor) returning id into run_id;

  delete from reports where origin = 'demo';
  delete from moderation_queue where origin = 'demo';
  delete from marketplace_listings where origin = 'demo';
  delete from promo_codes where origin = 'demo';
  delete from organisations where origin = 'demo';
  -- Only seeded sample accounts are removed; staff accounts on the demo site are kept.
  delete from auth.users u
   where u.id::text in (select record_id from demo_data_registry where table_name = 'auth.users');
  get diagnostics removed = row_count;
  delete from demo_data_registry;

  seeded := app.seed_demo_data();
  update migration_runs set finished_at = now(), status = 'succeeded',
         summary = jsonb_build_object('accounts_removed', removed, 'records_seeded', seeded)
   where id = run_id;
  return run_id;
end $$;
revoke execute on function app.reset_demo_data(uuid) from public, anon, authenticated;
