-- Seasonal themes. The colours and artwork are in the site (src/app/seasons, src/lib/themes.ts); this table
-- says when each one shows. An administrator either lets a theme come back on its yearly dates or shows it now
-- until a date. Outside those dates the site has its usual style. Every theme starts off.
create table public.site_themes (
  id text primary key check (id ~ '^[a-z][a-z-]*$'),
  yearly boolean not null default false,
  -- "MM-DD", repeated every year. Both are null for Easter, whose dates the site works out.
  start_day text,
  end_day text,
  -- Shown by hand, up to and including this date, ahead of any yearly dates.
  shown_until date,
  updated_at timestamptz not null default now(),
  constraint site_themes_both_days check ((start_day is null) = (end_day is null)),
  -- make_date refuses days that don't exist. 2001 isn't a leap year, so 29 February is refused too.
  constraint site_themes_start_day check (start_day ~ '^\d\d-\d\d$' and make_date(2001, left(start_day, 2)::integer, right(start_day, 2)::integer) >= date '2001-01-01'),
  constraint site_themes_end_day check (end_day ~ '^\d\d-\d\d$' and make_date(2001, left(end_day, 2)::integer, right(end_day, 2)::integer) >= date '2001-01-01')
);
-- Only one theme at a time can be shown by hand.
create unique index site_themes_one_by_hand on public.site_themes ((true)) where shown_until is not null;

create trigger site_themes_touch before update on public.site_themes
  for each row execute function app.touch_updated_at();
create trigger site_themes_audit after insert or update or delete on public.site_themes
  for each row execute function app.write_audit();

alter table public.site_themes enable row level security;
create policy site_themes_read on public.site_themes for select using (true);
create policy site_themes_admin_update on public.site_themes for update using (app.is_admin()) with check (app.is_admin());
grant select on public.site_themes to anon, authenticated;
grant update on public.site_themes to authenticated;

insert into public.site_themes (id, start_day, end_day) values
  ('new-year', '12-31', '01-01'),
  ('st-dwynwen', '01-18', '01-25'),
  ('st-davids', '02-23', '03-01'),
  ('easter', null, null),
  ('spring', '03-20', '05-31'),
  ('summer', '07-01', '08-31'),
  ('autumn', '09-22', '11-30'),
  ('halloween', '10-24', '10-31'),
  ('bonfire', '11-01', '11-05'),
  ('christmas', '12-01', '01-06');

-- Shows one theme now, in place of any other shown by hand.
create or replace function public.admin_show_theme(p_theme text, p_until date) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  if p_until is null or p_until < (now() at time zone 'Europe/London')::date then
    raise exception 'Choose today or a later date' using errcode = 'check_violation';
  end if;
  update site_themes set shown_until = null where shown_until is not null and id <> p_theme;
  update site_themes set shown_until = p_until where id = p_theme;
  if not found then
    raise exception 'Theme not found' using errcode = 'no_data_found';
  end if;
end $$;
revoke execute on function public.admin_show_theme(text, date) from public, anon;
grant execute on function public.admin_show_theme(text, date) to authenticated;
