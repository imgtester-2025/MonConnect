-- The Islander, an independent yearly magazine about Anglesey, has a page of its own on the site.
--
--   * module.islander: starts off. While it is off the page, its menu link and everything below stay hidden.
--   * magazine: one row with the magazine's own links, price and description.
--   * magazine_editions: a volume is coming (with the month it is expected), in the shops, sold out, or a past edition. Its cover is optional and
--     is stored in the magazine-covers bucket as <edition>/<random>.jpg.
--   * magazine_stockists: where people can buy a copy.
--   * Visitors read all of it through magazine_page(); the tables themselves are for administrators.
--
-- Volumes, years, price and the month of the next one came from the owner of this site on 1 January 2027, who is in
-- touch with the publisher. Links and shops aren't known yet, so they are left empty and the page says so.

insert into public.feature_flags (key, enabled, description) values
  ('module.islander', false, 'The Islander magazine: its page and main menu link')
on conflict (key) do nothing;

create table public.magazine (
  id smallint primary key default 1 check (id = 1),
  instagram_url text check (instagram_url ~* '^https://(www\.)?instagram\.com/[^\s<>"]+$' and char_length(instagram_url) <= 300),
  buy_url text check (buy_url ~* '^https://[^\s<>"]+$' and char_length(buy_url) <= 300),
  price_pence integer check (price_pence between 0 and 100000),
  about_en text check (char_length(trim(about_en)) between 10 and 1500),
  about_cy text check (char_length(trim(about_cy)) between 10 and 1500),
  email text check (email ~* '^[^\s<>"@?&]+@[^\s<>"@?&]+\.[^\s<>"@?&]+$' and char_length(email) <= 254),
  -- Headings and other words an administrator has changed: {"en": {"buyTitle": "…"}, "cy": {…}}. The rest are the site's own.
  wording jsonb not null default '{}' check (jsonb_typeof(wording) = 'object' and char_length(wording::text) <= 12000),
  -- The main photo. Null shows the one that comes with the site.
  photo_path text check (photo_path ~ '^page/[0-9a-f-]{36}\.jpg$'),
  updated_at timestamptz not null default now()
);
create table public.magazine_editions (
  id uuid primary key default gen_random_uuid(),
  volume smallint not null unique check (volume between 1 and 200),
  year smallint not null check (year between 2000 and 2200),
  status text not null default 'coming' check (status in ('coming', 'in_shops', 'sold_out', 'past')),
  -- The first day of the month it is expected.
  due_month date check (extract(day from due_month) = 1),
  cover_path text unique check (cover_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  updated_at timestamptz not null default now(),
  constraint magazine_cover_own_folder check (split_part(cover_path, '/', 1) = id::text)
);
create table public.magazine_stockists (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  place text not null check (char_length(trim(place)) between 2 and 120),
  url text check (url ~* '^https://[^\s<>"]+$' and char_length(url) <= 300),
  updated_at timestamptz not null default now()
);

do $$
declare
  t text;
begin
  foreach t in array array['magazine', 'magazine_editions', 'magazine_stockists'] loop
    execute format('create trigger %1$s_touch before update on public.%1$I for each row execute function app.touch_updated_at()', t);
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$I for each row execute function app.write_audit()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %1$s_admin on public.%1$I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
revoke insert, delete on public.magazine from authenticated;

insert into public.magazine (id, price_pence, about_en, about_cy) values (1, 500,
  'A beautifully made magazine, published once a year, celebrating Anglesey and featuring its local businesses, produce and artisan makers.',
  'Cylchgrawn hardd sy''n cael ei gyhoeddi unwaith y flwyddyn, yn dathlu Ynys Môn a''i busnesau lleol, ei chynnyrch a''i chrefftwyr.');
insert into public.magazine_editions (volume, year, status, due_month) values
  (1, 2025, 'past', null), (2, 2026, 'in_shops', null), (3, 2027, 'coming', '2027-02-01');

-- Null while the page is switched off. A month that has passed without the edition coming out is left out, so the
-- page says "coming soon" and never shows a date gone by.
create or replace function public.magazine_page() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'instagram_url', m.instagram_url, 'buy_url', m.buy_url, 'price_pence', m.price_pence, 'about_en', m.about_en, 'about_cy', m.about_cy, 'photo_path', m.photo_path, 'email', m.email, 'wording', m.wording,
    'editions', coalesce((select jsonb_agg(jsonb_build_object(
        'volume', e.volume, 'year', e.year, 'status', e.status, 'cover_path', e.cover_path,
        'due_month', case when e.status = 'coming' and e.due_month >= date_trunc('month', now())::date then e.due_month end
      ) order by e.volume desc) from magazine_editions e), '[]'),
    'stockists', coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'place', s.place, 'url', s.url) order by s.place, s.name)
                             from magazine_stockists s), '[]'))
  from magazine m where m.id = 1 and app.flag_on('module.islander', false)
$$;
revoke execute on function public.magazine_page() from public;
grant execute on function public.magazine_page() to anon, authenticated;

do $$ begin
  if exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('magazine-covers', 'magazine-covers', true, 5242880, array['image/jpeg'])
    on conflict (id) do nothing;
    execute $p$create policy magazine_covers_read on storage.objects for select to authenticated
      using (bucket_id = 'magazine-covers' and app.is_admin())$p$;
    execute $p$create policy magazine_covers_add on storage.objects for insert to authenticated
      with check (bucket_id = 'magazine-covers' and app.is_admin())$p$;
    execute $p$create policy magazine_covers_remove on storage.objects for delete to authenticated
      using (bucket_id = 'magazine-covers' and app.is_admin())$p$;
  end if;
end $$;
