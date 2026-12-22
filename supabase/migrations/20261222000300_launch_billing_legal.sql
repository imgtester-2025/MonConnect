-- Launch setup: live Stripe prices created on demand, and who runs the site for the legal pages.

-- Set from Stripe's livemode flag by the webhook. (Also added by the site switches migration.)
alter table public.payments add column if not exists livemode boolean not null default false;

-- Every Stripe price ever used for a plan. A changed price makes a new Stripe price, while
-- businesses already paying the old one keep their plan when their next events arrive.
create table public.stripe_plan_prices (
  stripe_price_id text primary key,
  plan_code text not null references public.subscription_plans (code) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.stripe_plan_prices enable row level security;
create policy stripe_plan_prices_admin on public.stripe_plan_prices for select using (app.is_admin());
revoke all on public.stripe_plan_prices from anon, authenticated;
grant select on public.stripe_plan_prices to authenticated;
insert into public.stripe_plan_prices (stripe_price_id, plan_code)
  select stripe_price_id, plan_code from public.plan_prices where stripe_price_id is not null
  on conflict do nothing;

create or replace function public.billing_set_plan_price(p_plan_price uuid, p_stripe_price text) returns void
language plpgsql security definer set search_path = public as $$
declare
  plan text;
begin
  update plan_prices set stripe_price_id = p_stripe_price where id = p_plan_price returning plan_code into plan;
  perform app.require(plan is not null, 'Unknown plan price');
  insert into stripe_plan_prices (stripe_price_id, plan_code) values (p_stripe_price, plan) on conflict do nothing;
end $$;
revoke execute on function public.billing_set_plan_price(uuid, text) from public, anon, authenticated;
grant execute on function public.billing_set_plan_price(uuid, text) to service_role;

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
    select plan_code into plan from stripe_plan_prices where stripe_price_id = p_price;
  end if;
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

-- Who runs the site. Shown on the privacy, terms and help pages; the pages say so while it is empty.
insert into public.site_settings (key, value, is_public, description) values
  ('legal.operator', '{"name": "", "company_number": "", "address": "", "email": "", "ico_number": ""}', true,
   'Who runs the site (shown on the privacy, terms and help pages)')
on conflict (key) do nothing;

create or replace function app.check_operator_setting() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.key = 'legal.operator' then
    if jsonb_typeof(new.value) <> 'object' then
      raise exception 'The operator details must be a list of fields' using errcode = 'check_violation';
    end if;
    if exists (select 1 from jsonb_each(new.value) e
               where e.key not in ('name', 'company_number', 'address', 'email', 'ico_number')
                  or jsonb_typeof(e.value) <> 'string' or char_length(e.value #>> '{}') > 300) then
      raise exception 'The operator details can only hold name, company number, address, email and ICO number' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger site_settings_operator before insert or update on public.site_settings
  for each row execute function app.check_operator_setting();

-- The first published terms and privacy notice.
update public.site_settings set value = '"2026-12-22"' where key = 'legal.terms_version' and value = '"2026-12-draft"';
