-- Phase 5: revenue transparency. A share of all site revenue (25% by default, read from
-- site_settings) goes to a charity chosen for each calendar year; the rest pays for
-- hosting, maintenance and development. The public tally appears only when an
-- administrator switches on the charity.tally_public flag.
--
-- Figures come from recorded money only: paid Stripe invoices in the live environment,
-- plus income and donations an administrator records by hand. Nothing is estimated, and
-- the demo environment never reports test payments as revenue.

create table public.charity_years (
  id uuid primary key default gen_random_uuid(),
  year integer not null unique check (year between 2024 and 2100),
  name_en text not null check (char_length(trim(name_en)) between 2 and 150),
  name_cy text not null check (char_length(trim(name_cy)) between 2 and 150),
  registered_number text check (registered_number is null or registered_number ~ '^[A-Za-z0-9 -]{3,20}$'),
  website text check (website is null or website ~* '^https://[^\s"<>]+$'),
  description_en text check (description_en is null or char_length(description_en) <= 1000),
  description_cy text check (description_cy is null or char_length(description_cy) <= 1000),
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger charity_years_touch before update on public.charity_years for each row execute function app.touch_updated_at();
create trigger charity_years_origin_guard before insert or update of origin on public.charity_years
  for each row execute function app.guard_record_origin();
create trigger charity_years_audit after insert or update or delete on public.charity_years
  for each row execute function app.write_audit();

-- Money paid to the year's charity, with the bank or receipt reference.
create table public.charity_donations (
  id uuid primary key default gen_random_uuid(),
  charity_year integer not null references public.charity_years (year) on update cascade on delete restrict,
  amount_pence integer not null check (amount_pence > 0),
  paid_on date not null check (paid_on <= current_date),
  reference text not null check (char_length(trim(reference)) between 3 and 120),
  note text check (note is null or char_length(note) <= 500),
  recorded_by uuid default auth.uid() references auth.users (id) on delete set null,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now()
);
create trigger charity_donations_origin_guard before insert or update of origin on public.charity_donations
  for each row execute function app.guard_record_origin();
create trigger charity_donations_audit after insert or update or delete on public.charity_donations
  for each row execute function app.write_audit();

-- Income received outside Stripe, such as a standalone advertising booking paid by invoice.
create table public.offline_revenue (
  id uuid primary key default gen_random_uuid(),
  received_on date not null check (received_on <= current_date),
  amount_pence integer not null check (amount_pence > 0),
  description text not null check (char_length(trim(description)) between 3 and 200),
  organisation_id uuid references public.organisations (id) on delete set null,
  recorded_by uuid default auth.uid() references auth.users (id) on delete set null,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now()
);
create trigger offline_revenue_origin_guard before insert or update of origin on public.offline_revenue
  for each row execute function app.guard_record_origin();
create trigger offline_revenue_audit after insert or update or delete on public.offline_revenue
  for each row execute function app.write_audit();

alter table public.charity_years enable row level security;
alter table public.charity_donations enable row level security;
alter table public.offline_revenue enable row level security;

-- The chosen charities are public. Amounts are public only through charity_tally().
create policy charity_years_read on public.charity_years for select using (true);
create policy charity_years_admin on public.charity_years for all using (app.is_admin()) with check (app.is_admin());
create policy charity_donations_admin on public.charity_donations for all using (app.is_admin()) with check (app.is_admin());
create policy offline_revenue_admin on public.offline_revenue for all using (app.is_admin()) with check (app.is_admin());

revoke all on public.charity_years, public.charity_donations, public.offline_revenue from anon, authenticated;
grant select on public.charity_years to anon, authenticated;
grant insert, update, delete on public.charity_years to authenticated;
grant select, insert, delete on public.charity_donations, public.offline_revenue to authenticated;

-- Revenue, the charity's share and donations for one year. Returns null to the public
-- while the tally is switched off; administrators always see it.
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
    -- Paid invoices only; Stripe's livemode check keeps test payments out of a live database.
    select coalesce(sum(amount_pence), 0) into stripe_pence from payments
     where status = 'paid' and extract(year from paid_at at time zone 'Europe/London') = yr;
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
grant execute on function public.charity_tally(integer) to anon, authenticated;

-- Demonstration: a fictional charity for the current year, clearly marked.
alter function app.seed_demo_data() rename to seed_demo_promotions;
revoke execute on function app.seed_demo_promotions() from public, anon, authenticated;

create or replace function app.seed_demo_data() returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer;
  cid uuid;
begin
  n := app.seed_demo_promotions();
  insert into charity_years (year, name_en, name_cy, description_en, description_cy, origin)
  values (extract(year from now() at time zone 'Europe/London')::integer,
          'Demo: Example Island Charity (fictional)', 'Demo: Elusen Ynys Enghreifftiol (ffug)',
          'Demo record (fictional). The real charity for each year will be chosen and announced by Môn Connect.',
          'Cofnod demo (ffug). Bydd Môn Connect yn dewis ac yn cyhoeddi''r elusen go iawn ar gyfer pob blwyddyn.', 'demo')
  on conflict (year) do nothing
  returning id into cid;
  if cid is not null then
    perform app.register_demo('charity_years', cid::text);
    n := n + 1;
  end if;
  return n;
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
  delete from charity_donations where origin = 'demo';
  delete from offline_revenue where origin = 'demo';
  delete from charity_years where origin = 'demo' and not exists (
    select 1 from charity_donations d where d.charity_year = charity_years.year);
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
