-- Donations to the year's charity. The site takes the card payment through Stripe Checkout, and
-- Stripe pays it straight into the charity's own Stripe account (Stripe Connect, direct charges).
-- The site never holds the money, so donations are never site income: they are kept here, apart
-- from public.payments, and charity_tally() doesn't count them towards the pledge.
--
-- Every donation is fixed to a year when it starts, so one made just before the charity changes
-- still reaches, and is counted for, the charity the donor saw.

insert into public.feature_flags (key, enabled, description) values
  ('donations.open', false, 'Take card donations for the year''s charity')
on conflict (key) do nothing;

insert into public.site_settings (key, value, is_public, description) values
  ('donations.min_pence', '200', true, 'Smallest donation, in pence'),
  ('donations.max_pence', '50000', true, 'Largest single donation, in pence'),
  ('donations.suggested_pence', '[500, 1000, 2000, 5000]', true, 'Donation amounts offered as buttons, in pence'),
  ('donations.fee_percent', '1.5', true, 'Usual card fee on a donation: the percentage. Used for the example donors see'),
  ('donations.fee_fixed_pence', '20', true, 'Usual card fee on a donation: the fixed part, in pence. Used for the example donors see'),
  ('donations.max_started_per_hour', '10', false, 'Donations one internet connection can start in an hour')
on conflict (key) do nothing;

-- The date the charity agreed in writing to donations being collected for it.
alter table public.charity_years add column agreed_on date;

-- Next year's charity can be lined up without being public before its year starts.
drop policy charity_years_read on public.charity_years;
create policy charity_years_read on public.charity_years for select
  using (year <= extract(year from now() at time zone 'Europe/London'));

-- ---------------------------------------------------------------------------
-- Tables. Only the Edge Functions (service role) write to them.
-- ---------------------------------------------------------------------------
create table public.donation_accounts (
  id uuid primary key default gen_random_uuid(),
  charity_year integer not null unique references public.charity_years (year) on update cascade on delete cascade,
  registered_number text not null,
  stripe_account_id text check (stripe_account_id ~ '^acct_\w+$'),
  livemode boolean not null default false,
  -- Stripe has finished its checks and the charity can take card payments.
  ready boolean not null default false,
  -- The charity's private set-up link, kept only as a hash.
  setup_token_hash text unique,
  updated_at timestamptz not null default now()
);
create trigger donation_accounts_touch before update on public.donation_accounts for each row execute function app.touch_updated_at();

-- No donor names or email addresses: Stripe and the charity hold those.
create table public.donations (
  id uuid primary key default gen_random_uuid(),
  charity_year integer not null references public.charity_years (year) on update cascade on delete restrict,
  stripe_account_id text not null,
  livemode boolean not null,
  amount_pence integer not null check (amount_pence > 0),
  status text not null default 'started' check (status in ('started', 'paid')),
  fee_pence integer check (fee_pence >= 0),
  refunded_pence integer not null default 0 check (refunded_pence between 0 and amount_pence),
  stripe_payment_intent_id text unique,
  ip_hash text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  check (status = 'started' or (paid_at is not null and fee_pence is not null and stripe_payment_intent_id is not null))
);
create index donations_year on public.donations (charity_year) where status = 'paid';
create index donations_ip on public.donations (ip_hash, created_at) where ip_hash is not null;

alter table public.donation_accounts enable row level security;
alter table public.donations enable row level security;
revoke all on public.donation_accounts, public.donations from anon, authenticated;
create policy donation_accounts_admin on public.donation_accounts for select using (app.is_admin());
create policy donations_admin on public.donations for select using (app.is_admin());
grant select (id, charity_year, registered_number, stripe_account_id, livemode, ready, updated_at) on public.donation_accounts to authenticated;
grant select (id, charity_year, livemode, amount_pence, status, fee_pence, refunded_pence, created_at, paid_at) on public.donations to authenticated;
grant all on public.donation_accounts, public.donations to service_role;

-- A different charity never inherits the last one's agreement, Stripe account or donations.
create or replace function app.charity_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.registered_number is distinct from old.registered_number then
    if exists (select 1 from donations where charity_year = old.year and livemode
                and (status = 'paid' or created_at > now() - interval '1 hour')) then
      raise exception 'Donations have already been taken for this year''s charity, so its number can''t be changed. Set the new charity for next year instead.'
        using errcode = 'check_violation';
    end if;
    delete from donations where charity_year = old.year;
    delete from donation_accounts where charity_year = old.year;
    if new.agreed_on is not distinct from old.agreed_on then new.agreed_on := null; end if;
  end if;
  return new;
end $$;
create trigger charity_years_changed before update on public.charity_years
  for each row execute function app.charity_changed();

-- ---------------------------------------------------------------------------
-- What visitors see
-- ---------------------------------------------------------------------------
-- The Stripe account that takes donations now, or no row while they are closed.
create or replace function app.donation_target() returns table (year integer, stripe_account_id text, livemode boolean)
language sql stable security definer set search_path = public as $$
  select c.year, a.stripe_account_id, a.livemode
    from charity_years c join donation_accounts a on a.charity_year = c.year
   where c.year = extract(year from now() at time zone 'Europe/London')::integer
     and coalesce((select enabled from feature_flags where key = 'donations.open'), false)
     and c.agreed_on is not null and a.registered_number = c.registered_number
     and a.ready and a.stripe_account_id is not null
     -- Real money only on the live site, and Stripe's test money only before that.
     and a.livemode = (app.current_environment() = 'live')
$$;
revoke execute on function app.donation_target() from public;

-- Whether donations are open and for whom, with the public account of every year that has had any.
-- Counts only completed, real donations: test ones are never reported.
create or replace function public.donation_page() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'environment', app.current_environment(),
    'charity', (select jsonb_build_object('year', c.year, 'name_en', c.name_en, 'name_cy', c.name_cy,
        'registered_number', c.registered_number, 'website', c.website,
        'description_en', c.description_en, 'description_cy', c.description_cy)
      from app.donation_target() d join charity_years c on c.year = d.year),
    'min_pence', app.setting_int('donations.min_pence', 200),
    'max_pence', app.setting_int('donations.max_pence', 50000),
    'suggested_pence', coalesce(app.setting('donations.suggested_pence'), '[]'::jsonb),
    'fee_percent', coalesce((app.setting('donations.fee_percent') #>> '{}')::numeric, 1.5),
    'fee_fixed_pence', app.setting_int('donations.fee_fixed_pence', 20),
    'years', coalesce((select jsonb_agg(y order by y.year desc) from (
      select c.year, c.name_en, c.name_cy, count(*)::integer as donations,
             sum(n.amount_pence)::bigint as given_pence,
             sum(n.refunded_pence)::bigint as refunded_pence,
             sum(n.fee_pence)::bigint as fee_pence,
             sum(n.amount_pence - n.refunded_pence - n.fee_pence)::bigint as charity_pence
        from donations n join charity_years c on c.year = n.charity_year
       where n.livemode and n.status = 'paid'
       group by c.year, c.name_en, c.name_cy) y), '[]'::jsonb))
$$;
grant execute on function public.donation_page() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Called by the Edge Functions only
-- ---------------------------------------------------------------------------
create or replace function public.donation_start(p_amount integer, p_ip_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  target record;
  ch charity_years;
  new_id uuid;
begin
  -- The scrambled internet address is only for the hourly limit, and abandoned donations are cleared.
  update donations set ip_hash = null where ip_hash is not null and created_at < now() - interval '1 day';
  delete from donations where status = 'started' and created_at < now() - interval '30 days';

  select * into target from app.donation_target();
  if target.year is null then return jsonb_build_object('error', 'closed'); end if;
  if p_amount is null or p_amount < app.setting_int('donations.min_pence', 200) or p_amount > app.setting_int('donations.max_pence', 50000) then
    return jsonb_build_object('error', 'amount');
  end if;
  if p_ip_hash is not null and (select count(*) from donations where ip_hash = p_ip_hash and created_at > now() - interval '1 hour')
      >= app.setting_int('donations.max_started_per_hour', 10) then
    return jsonb_build_object('error', 'rate_limited');
  end if;
  select * into ch from charity_years where year = target.year;
  insert into donations (charity_year, stripe_account_id, livemode, amount_pence, ip_hash)
  values (target.year, target.stripe_account_id, target.livemode, p_amount, p_ip_hash) returning id into new_id;
  return jsonb_build_object('id', new_id, 'amount_pence', p_amount, 'account', target.stripe_account_id, 'livemode', target.livemode,
    'name_en', ch.name_en, 'name_cy', ch.name_cy, 'registered_number', ch.registered_number);
end $$;

-- Safe to repeat: Stripe can send the same event more than once. False when the donation isn't one of ours.
create or replace function public.donation_mark_paid(
  p_donation uuid, p_account text, p_livemode boolean, p_payment text, p_amount integer, p_fee integer, p_refunded integer, p_paid_at timestamptz)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update donations set status = 'paid', stripe_payment_intent_id = p_payment, amount_pence = p_amount, fee_pence = p_fee,
         refunded_pence = least(p_amount, greatest(refunded_pence, p_refunded)), paid_at = coalesce(paid_at, p_paid_at)
   where id = p_donation and stripe_account_id = p_account and livemode = p_livemode;
  return found;
end $$;

-- The total refunded or lost to a dispute so far. Events can arrive out of order, so it never goes down.
create or replace function public.donation_set_refunded(p_payment text, p_account text, p_refunded integer) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update donations set refunded_pence = least(amount_pence, greatest(refunded_pence, p_refunded))
   where stripe_payment_intent_id = p_payment and stripe_account_id = p_account;
  return found;
end $$;

revoke execute on function public.donation_start(integer, text),
  public.donation_mark_paid(uuid, text, boolean, text, integer, integer, integer, timestamptz),
  public.donation_set_refunded(text, text, integer) from public, anon, authenticated;
grant execute on function public.donation_start(integer, text),
  public.donation_mark_paid(uuid, text, boolean, text, integer, integer, integer, timestamptz),
  public.donation_set_refunded(text, text, integer) to service_role;

-- An administrator gets a new private link for a year's charity to connect its Stripe account.
-- A charity already connected for another year keeps its account.
create or replace function public.admin_donation_setup(p_year integer) returns text
language plpgsql security definer set search_path = public as $$
declare
  ch charity_years;
  token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  live boolean := app.current_environment() = 'live';
  known donation_accounts;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select * into ch from charity_years where year = p_year;
  if ch.id is null or ch.registered_number is null or ch.agreed_on is null then
    raise exception 'Save the charity with its registered number and the date it agreed first' using errcode = 'check_violation';
  end if;
  select * into known from donation_accounts
   where registered_number = ch.registered_number and livemode = live and stripe_account_id is not null
   order by charity_year = p_year desc, charity_year desc limit 1;
  insert into donation_accounts (charity_year, registered_number, stripe_account_id, livemode, ready, setup_token_hash)
  values (p_year, ch.registered_number, known.stripe_account_id, live, coalesce(known.ready, false), encode(sha256(convert_to(token, 'UTF8')), 'hex'))
  on conflict (charity_year) do update set registered_number = excluded.registered_number, stripe_account_id = excluded.stripe_account_id,
    livemode = excluded.livemode, ready = excluded.ready, setup_token_hash = excluded.setup_token_hash;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'donation_setup_link', 'donation_accounts', p_year::text, jsonb_build_object('charity', ch.name_en));
  return token;
end $$;
revoke execute on function public.admin_donation_setup(integer) from public, anon;
grant execute on function public.admin_donation_setup(integer) to authenticated;
