-- One switch (Admin → Settings) for everything about charity on the site: the commitment page, the donation
-- page, their links, and the promise wherever it is repeated. Nothing is deleted while it is off, and
-- donations can't be taken, whatever donations.open says.
-- It starts off: the owner asked for it to be hidden until they decide how the site will be run (27 Dec 2026).
insert into public.feature_flags (key, enabled, description) values
  ('module.charity', false, 'Show the charity commitment and donation pages, and mention them across the site')
on conflict (key) do nothing;

create or replace function app.donation_target() returns table (year integer, stripe_account_id text, livemode boolean)
language sql stable security definer set search_path = public as $$
  select c.year, a.stripe_account_id, a.livemode
    from charity_years c join donation_accounts a on a.charity_year = c.year
   where c.year = extract(year from now() at time zone 'Europe/London')::integer
     and app.flag_on('module.charity', false)
     and coalesce((select enabled from feature_flags where key = 'donations.open'), false)
     and c.agreed_on is not null and a.registered_number = c.registered_number
     and a.ready and a.stripe_account_id is not null
     -- Real money only on the live site, and Stripe's test money only before that.
     and a.livemode = (app.current_environment() = 'live')
$$;
