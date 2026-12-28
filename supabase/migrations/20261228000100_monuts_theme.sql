-- The Mônuts theme: the usual colours, with the Mônuts shop beside the windmill above the footer. It has no season,
-- so an administrator shows it until a date. It starts off.
insert into public.site_themes (id, start_day, end_day) values
  ('monuts', null, null);

-- Easter is the only theme that can come back every year without dates of its own.
alter table public.site_themes add constraint site_themes_yearly_dates
  check (not yearly or start_day is not null or id = 'easter');

-- Where clicking the shop leads. Empty until an administrator sets it (Admin → Themes).
alter table public.site_themes add column link_url text
  constraint site_themes_link_url check (link_url ~ '^https://[^[:space:]]+$' and length(link_url) <= 300);
