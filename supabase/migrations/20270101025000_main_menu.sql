-- The order, names and groups of the site's main menu (Admin → Menu editor). An empty object is the menu the
-- site comes with, in src/lib/routes.ts. Otherwise `entries` lists the top row in order. Each entry is either
--   a link:  {"page": "whats-on"}
--   a group: {"group": "explore", "own": true, "items": [links]}
-- and may carry "en" and "cy" (a name that replaces the usual one) and "hidden". A group with "own" keeps the
-- links in the order given; any other runs from A to Z. A group's "photo" is one of the site's photos, or "none". The site ignores pages it doesn't have.
create or replace function app.check_main_menu() returns trigger
language plpgsql set search_path = public as $$
declare
  v_entries jsonb;
  v_all jsonb;
begin
  if new.key <> 'menu.main' or new.value = '{}' then return new; end if;
  v_entries := new.value -> 'entries';
  if jsonb_typeof(new.value) <> 'object' or jsonb_typeof(v_entries) is distinct from 'array' or new.value - 'entries' <> '{}' then
    raise exception 'The menu must be a list of links and groups' using errcode = 'check_violation';
  end if;
  if jsonb_array_length(v_entries) not between 1 and 50
     or exists (select 1 from jsonb_array_elements(v_entries) e
                 where jsonb_typeof(e) <> 'object' or (e ? 'page') = (e ? 'group')
                    or (e ? 'group' and jsonb_typeof(e -> 'items') is distinct from 'array') or (e ? 'page' and (e ? 'items' or e ? 'own' or e ? 'photo'))) then
    raise exception 'Each line of the menu must be a link or a group' using errcode = 'check_violation';
  end if;
  select jsonb_agg(x) into v_all from (
    select e - 'items' as x from jsonb_array_elements(v_entries) e
    union all
    select i from jsonb_array_elements(v_entries) e, jsonb_array_elements(case when e ? 'group' then e -> 'items' else '[]' end) i
  ) every;
  if exists (
    select 1 from jsonb_array_elements(v_all) x
     where jsonb_typeof(x) <> 'object'
        or coalesce(x ->> 'page', x ->> 'group', '') !~ '^[A-Za-z0-9/-]{1,60}$'
  ) or exists (
    select 1 from jsonb_array_elements(v_all) x, jsonb_each(x) f
     where not case
       when f.key in ('page', 'group') then jsonb_typeof(f.value) = 'string'
       when f.key in ('en', 'cy') then jsonb_typeof(f.value) = 'string' and char_length(btrim(f.value #>> '{}')) between 1 and 40
       when f.key = 'photo' then jsonb_typeof(f.value) = 'string' and f.value #>> '{}' ~ '^[a-z0-9-]{1,60}$'
       when f.key in ('hidden', 'own') then jsonb_typeof(f.value) = 'boolean'
       else false end
  ) then
    raise exception 'A menu line has something in it that can''t be used' using errcode = 'check_violation';
  end if;
  -- A link inside a group is never a group itself, and nothing is listed twice.
  if exists (select 1 from jsonb_array_elements(v_entries) e, jsonb_array_elements(case when e ? 'group' then e -> 'items' else '[]' end) i where not i ? 'page' or i ? 'group' or i ? 'own' or i ? 'photo')
     or exists (select 1 from jsonb_array_elements(v_all) x group by x ->> 'page', x ->> 'group' having count(*) > 1) then
    raise exception 'Each page and group can be in the menu once' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger site_settings_menu before insert or update on public.site_settings
  for each row execute function app.check_main_menu();

insert into public.site_settings (key, value, is_public, description) values
  ('menu.main', '{}', true, 'The order, names and groups of the main menu (Admin → Menu editor)')
on conflict (key) do nothing;
