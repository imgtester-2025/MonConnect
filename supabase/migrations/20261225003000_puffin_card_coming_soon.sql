-- The Puffin Card can be announced as coming soon (Admin → Settings). While it is, the section stays on
-- the site but works as if it were off: no orders, applications, payments, offers list or partner
-- discount. Cards already issued keep working, as they do when the section is off.
-- It starts on: the owner asked for the card to be shown as coming soon (25 Dec 2026).
insert into public.feature_flags (key, enabled, description) values
  ('module.puffin_coming_soon', true, 'Show the Puffin Card as coming soon (nobody can order or apply for a card)')
on conflict (key) do nothing;

create or replace function app.puffin_card_on() returns boolean
language sql stable security definer set search_path = public as $$
  select app.flag_on('module.puffin_card', true) and not app.flag_on('module.puffin_coming_soon', false)
$$;
