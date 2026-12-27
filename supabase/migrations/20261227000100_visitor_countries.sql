-- Visitor statistics also count the country each visit came from.
--
-- Cloudflare, which carries every request to Supabase, works the country out from the internet address and adds it to
-- the request. Only that two-letter code is read, and only its total is kept. Towns are left out on purpose: they would
-- mean looking up each visitor's address, and are often wrong, above all on mobile phones.

alter table app.visit_breakdown drop constraint visit_breakdown_kind_check;
alter table app.visit_breakdown add constraint visit_breakdown_kind_check
  check (kind in ('page', 'source', 'device', 'language', 'country'));

-- The caller's own country as two letters, or 'unknown' (Cloudflare sends XX when it can't tell and T1 for Tor).
create or replace function public.my_country() returns text
language sql stable set search_path = public as $$
  select case when code ~ '^[A-Z]{2}$' and code <> 'XX' then code else 'unknown' end
    from (select nullif(current_setting('request.headers', true), '')::jsonb ->> 'cf-ipcountry' as code) h
$$;
grant execute on function public.my_country() to anon, authenticated;

-- As before, with the country.
create or replace function public.record_visit(
  p_visit text, p_page text, p_language text, p_view boolean, p_new boolean, p_source text, p_device text
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  token text;
  seen_views integer;
begin
  if coalesce(char_length(p_visit), 0) not between 16 and 64
     or coalesce(p_page, '') !~ '^[a-z][a-z/-]{0,39}$'
     or coalesce(p_language, '') not in ('en', 'cy') then
    return false;
  end if;
  -- The team's own visits would drown out everyone else's.
  if exists (select 1 from user_roles where user_id = auth.uid() and role in ('admin', 'moderator')) then
    return false;
  end if;

  token := app.sha256_hex(p_visit);
  update app.visits_now set seen_at = now(), page = p_page, views = views + (coalesce(p_view, false))::integer
   where visit_hash = token returning views into seen_views;
  if not found then
    delete from app.visits_now where seen_at < now() - interval '30 minutes';
    -- Far above anything real for this site: stops a script filling the table.
    if (select count(*) from app.visits_now where started_at > now() - interval '1 minute') >= 300 then
      return false;
    end if;
    insert into app.visits_now (visit_hash, page, views) values (token, p_page, coalesce(p_view, false)::integer)
    on conflict do nothing;
    if coalesce(p_new, false) then
      insert into app.visit_hours as h (hour, visits) values (date_trunc('hour', now()), 1)
      on conflict (hour) do update set visits = h.visits + 1;
      perform app.count_visit('language', p_language);
      perform app.count_visit('country', public.my_country());
      perform app.count_visit('source', case when p_source in ('facebook', 'instagram', 'google', 'search', 'social', 'site', 'app')
                                             then p_source else 'direct' end);
      perform app.count_visit('device', case when p_device in ('phone', 'tablet') then p_device else 'computer' end);
    end if;
  elsif seen_views > 500 then
    return false;
  end if;

  if coalesce(p_view, false) then
    insert into app.visit_hours as h (hour, views) values (date_trunc('hour', now()), 1)
    on conflict (hour) do update set views = h.views + 1;
    -- The site has far fewer pages than this, so anything past it is made up.
    perform app.count_visit('page', case
      when exists (select 1 from app.visit_breakdown where day = (now() at time zone 'Europe/London')::date and kind = 'page' and value = p_page)
        or (select count(*) from app.visit_breakdown where day = (now() at time zone 'Europe/London')::date and kind = 'page') < 150
      then p_page else 'other' end);
  end if;
  return true;
end $$;

-- The privacy notice now mentions the country.
update public.site_settings set value = '"2026-12-27"' where key = 'legal.terms_version';
