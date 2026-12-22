-- Two switches for administrators:
--   1. Demo / live, on Admin → Launch. Live opens member sign-up at once. Search engines are let in by
--      the next site build, which reads launch_state (scripts/site-state.mjs in the deploy workflow).
--   2. The Puffin Card section, on Admin → Settings (feature flag module.puffin_card).

-- ---------------------------------------------------------------------------
-- Demo / live
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_site_live(p_live boolean, p_confirm text, p_reason text)
returns public.launch_stage
language plpgsql security definer set search_path = public as $$
declare
  before_row launch_state;
  next_env app_environment := case when p_live then 'live' else 'demo' end;
  next_stage launch_stage := case when p_live then 'public_live' else 'demo' end;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(p_live is not null, 'Choose demo or live');
  perform app.require(coalesce(p_confirm, '') = next_env::text, format('Type %s to confirm', next_env));
  perform app.require_reason(p_reason);
  select * into before_row from launch_state where id = 1 for update;
  perform app.require(before_row.environment <> next_env, format('The site is already %s', next_env));
  update launch_state set environment = next_env, stage = next_stage, changed_by = auth.uid(), changed_at = now() where id = 1;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
  values (auth.uid(), 'site_live_change', 'launch_state', 'singleton',
          jsonb_build_object('environment', before_row.environment, 'stage', before_row.stage),
          jsonb_build_object('environment', next_env, 'stage', next_stage), p_reason);
  return next_stage;
end $$;
revoke execute on function public.admin_set_site_live(boolean, text, text) from public, anon;
grant execute on function public.admin_set_site_live(boolean, text, text) to authenticated;

-- Going live must not turn Stripe test payments into reported revenue. Every payment recorded so far is
-- a test: the webhook refuses live events until production billing is approved.
alter table public.payments add column livemode boolean not null default false;

create or replace function public.charity_tally(p_year integer default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  yr integer := coalesce(p_year, extract(year from now() at time zone 'Europe/London')::integer);
  pct numeric := coalesce((app.setting('transparency.charity_percent') #>> '{}')::numeric, 25);
  live boolean := app.current_environment() = 'live';
  stripe_pence bigint := 0;
  offline_pence bigint := 0;
  donated_pence bigint := 0;
  ch charity_years;
begin
  if not (coalesce((select enabled from feature_flags where key = 'charity.tally_public'), false) or app.is_admin()) then
    return null;
  end if;
  select * into ch from charity_years where year = yr;
  if live then
    -- Real payments only: test payments are kept with livemode = false.
    select coalesce(sum(amount_pence), 0) into stripe_pence from payments
     where status = 'paid' and livemode and extract(year from paid_at at time zone 'Europe/London') = yr;
    select coalesce(sum(amount_pence), 0) into offline_pence from offline_revenue
     where origin = 'genuine' and extract(year from received_on) = yr;
    select coalesce(sum(amount_pence), 0) into donated_pence from charity_donations
     where origin = 'genuine' and charity_year = yr;
  end if;
  return jsonb_build_object(
    'year', yr,
    'percent', pct,
    'environment', app.current_environment(),
    'charity', case when ch.id is null then null else jsonb_build_object(
      'name_en', ch.name_en, 'name_cy', ch.name_cy, 'registered_number', ch.registered_number, 'website', ch.website,
      'origin', ch.origin) end,
    'revenue_pence', stripe_pence + offline_pence,
    'pledged_pence', floor((stripe_pence + offline_pence) * pct / 100),
    'donated_pence', donated_pence,
    'calculated_at', now()
  );
end $$;

-- ---------------------------------------------------------------------------
-- Puffin Card section. Off means no new orders, payments, offers list or partner discount.
-- Cards already issued are untouched: pass_verify, pass_scan, pass_record_visit and pass_wallet_data
-- don't look at this switch, so printed QR codes keep working, and so do refunds and admin tools.
-- ---------------------------------------------------------------------------
insert into public.feature_flags (key, enabled, description) values
  ('module.puffin_card', true, 'Puffin Card section (cards already issued keep working when it is off)')
on conflict (key) do nothing;

create or replace function app.puffin_card_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from feature_flags where key = 'module.puffin_card'), true)
$$;

create or replace function app.pass_ordering_mode() returns text
language sql stable security definer set search_path = public as $$
  select case when app.puffin_card_on()
               and coalesce((select enabled from feature_flags where key = 'billing.enabled'), false)
              then 'checkout' else 'closed' end
$$;

create or replace function public.pass_offers_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', po.id, 'category', po.category_code, 'title', po.title, 'details', po.details,
    'business', o.name, 'slug', o.slug, 'origin', po.origin) order by o.name, po.created_at), '[]')
  from pass_offers po join organisations o on o.id = po.organisation_id
  where app.puffin_card_on() and po.active and o.deleted_at is null and o.directory_status = 'published'
$$;

-- An unpaid order made before the switch went off can't be paid while it is off.
create or replace function public.pass_checkout_context(p_order uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'billing_enabled', app.pass_ordering_mode() = 'checkout',
    'order', (select jsonb_build_object('id', o.id, 'status', o.status, 'amount_pence', o.amount_pence,
                     'option', o.option_code, 'name_en', po.name_en, 'name_cy', po.name_cy)
              from pass_orders o join pass_options po on po.code = o.option_code
              where o.id = p_order and o.user_id = p_user))
$$;

create or replace function public.pass_partner_discount(p_org uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'percent', x.percent,
    'months', least(greatest(app.setting_int('pass.partner_discount_months', 12), 1), 36),
    'partner', app.is_pass_partner(p_org),
    'eligible', app.is_pass_partner(p_org) and x.percent > 0)
  from (select case when app.puffin_card_on()
                    then least(greatest(app.setting_int('pass.partner_discount_percent', 0), 0), 100) else 0 end percent) x
  where app.org_editor(p_org) or app.is_admin() or coalesce(auth.jwt() ->> 'role', '') = 'service_role'
$$;
