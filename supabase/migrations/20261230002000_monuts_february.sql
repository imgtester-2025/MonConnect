-- Mônuts in February: the shop from 1 to 22 February, and its Valentine's version from 8 to 14 February. The shorter
-- run shows where they overlap, so Valentine's takes over and then hands back. Both stay off until an administrator
-- switches them on.
alter table public.site_themes add column only_year smallint
  constraint site_themes_only_year check (only_year between 2026 and 2100);
comment on column public.site_themes.only_year is
  'The dates count only for the run starting in this year. Null repeats them every year.';

update public.site_themes set start_day = '02-01', end_day = '02-22' where id = 'monuts';
insert into public.site_themes (id, start_day, end_day) values
  ('monuts-valentines', '02-08', '02-14');
