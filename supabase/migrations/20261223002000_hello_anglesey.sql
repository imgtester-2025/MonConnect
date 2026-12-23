-- The site is now called Hello Anglesey, or Helo Môn in Welsh.

update public.site_settings
set value = '{"en": "Hello Anglesey", "cy": "Helo Môn"}', description = 'Site name'
where key = 'brand.name'
  and value in ('{"en": "Môn Connect", "cy": "Môn Connect"}'::jsonb, '{"en": "Môn Connect", "cy": "Cyswllt Môn"}'::jsonb);

-- Notices the team has published carry the site's name as their source.
update public.community_updates set source_name = 'Hello Anglesey' where source_name in ('Môn Connect', 'Cyswllt Môn');

-- A few functions name the site in the messages they return. Only that text changes: each function
-- keeps its signature, security settings and grants.
do $$
declare
  f record;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('app', 'public') and p.prokind = 'f' and p.prosrc like '%Môn Connect%'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute replace(pg_get_functiondef(f.oid), 'Môn Connect', 'Hello Anglesey');
  end loop;
end $$;
