-- Posters on What's On events. An administrator adds one after its organiser has agreed, and
-- records who agreed. The note stays with administrators; visitors get only the picture and
-- its optional credit line.
--   * event_posters: one per event. If the event is deleted the row stays, without an event,
--     so an administrator can still find and remove the files.
--   * Files are in the event-posters bucket: <event>/<random>.jpg, and <random>-small.jpg for lists.

create table public.event_posters (
  id uuid primary key default gen_random_uuid(),
  event_id uuid unique references public.events (id) on delete set null,
  storage_path text not null unique check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  permission_note text not null check (char_length(trim(permission_note)) between 5 and 500),
  credit text check (credit is null or char_length(trim(credit)) between 2 and 120),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger event_posters_touch before update on public.event_posters for each row execute function app.touch_updated_at();
create trigger event_posters_audit after insert or update or delete on public.event_posters
  for each row execute function app.write_audit();

alter table public.event_posters enable row level security;
create policy event_posters_admin_read on public.event_posters for select to authenticated using (app.is_admin());
revoke all on public.event_posters from anon, authenticated;
grant select on public.event_posters to authenticated;

-- What a visitor may see. The callers below only pass events the visitor can already read.
create or replace function app.event_poster(p_event uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('path', storage_path, 'credit', credit) from event_posters where event_id = p_event
$$;

-- Adds a poster or swaps the current one. Returns the old path so the page can remove its files.
create or replace function public.admin_event_poster_set(p_event uuid, p_path text, p_permission text, p_credit text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  old_path text;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(char_length(trim(coalesce(p_permission, ''))) >= 5, 'Record who gave permission to use the poster');
  perform app.require(split_part(coalesce(p_path, ''), '/', 1) = p_event::text, 'The poster must be stored under its own event');
  perform 1 from events where id = p_event and moderation = 'published' for update;
  perform app.require(found, 'Only published events can have a poster');
  select storage_path into old_path from event_posters where event_id = p_event;
  insert into event_posters (event_id, storage_path, permission_note, credit)
  values (p_event, p_path, trim(p_permission), nullif(trim(p_credit), ''))
  on conflict (event_id) do update set
    storage_path = excluded.storage_path, permission_note = excluded.permission_note, credit = excluded.credit, created_by = auth.uid();
  return nullif(old_path, p_path);
end $$;
revoke execute on function public.admin_event_poster_set(uuid, text, text, text) from public, anon;
grant execute on function public.admin_event_poster_set(uuid, text, text, text) to authenticated;

-- The page removes the files first. This refuses while any are left, so a poster an organiser
-- wants down can't stay reachable at its old address.
create or replace function public.admin_event_poster_remove(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  path text;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select storage_path into path from event_posters where id = p_id for update;
  perform app.require(found, 'Poster not found');
  perform app.require(not exists (select 1 from storage.objects where bucket_id = 'event-posters'
                                   and name in (path, replace(path, '.jpg', '-small.jpg'))),
                      'The picture could not be removed. Please try again');
  delete from event_posters where id = p_id;
end $$;
revoke execute on function public.admin_event_poster_remove(uuid) from public, anon;
grant execute on function public.admin_event_poster_remove(uuid) to authenticated;

-- The same public reads as before, with the poster added.
create or replace function public.events_list(
  p_from timestamptz default now(), p_to timestamptz default now() + interval '31 days',
  p_category public.event_category default null, p_community text default null,
  p_free boolean default null, p_limit integer default 200
) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  span_days integer := app.setting_int('events.max_range_days', 92);
  result jsonb;
begin
  perform app.require(p_to > p_from, 'The end of the range must be after the start');
  perform app.require(p_to - p_from <= make_interval(days => span_days), 'Choose a shorter date range');
  select coalesce(jsonb_agg(row order by row ->> 'occ_start', row ->> 'id'), '[]') into result
  from (
    select jsonb_build_object(
             'id', e.id, 'title_en', e.title_en, 'title_cy', e.title_cy, 'summary_en', e.summary_en, 'summary_cy', e.summary_cy,
             'category', e.category, 'occ_start', o.occ_start, 'occ_end', o.occ_end, 'all_day', e.all_day,
             'recurrence', e.recurrence, 'venue_name', e.venue_name, 'community', app.community_brief(e.community_id),
             'status', e.status, 'is_free', e.is_free, 'price_text', e.price_text, 'featured', e.featured,
             'source_name', e.source_name, 'origin', e.origin, 'poster', app.event_poster(e.id)) as row
      from events e
      cross join lateral app.event_occurrences(e.starts_at, e.ends_at, e.recurrence, e.recurrence_until, p_from, p_to) o
     where e.moderation = 'published'
       and (p_category is null or e.category = p_category)
       and (p_free is null or e.is_free = p_free)
       and (p_community is null or e.community_id = (select id from communities where slug = p_community))
     order by o.occ_start
     limit least(greatest(p_limit, 1), 500)
  ) x;
  return result;
end $$;
create or replace function public.event_page(p_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  e events;
begin
  select * into e from events where id = p_id;
  if not found then return null; end if;
  return to_jsonb(e) - 'moderation_reasons' - 'submitted_by' - 'source_id' - 'source_ref'
    || jsonb_build_object(
         'community', app.community_brief(e.community_id),
         'poster', app.event_poster(e.id),
         'mine', e.submitted_by is not distinct from auth.uid() and auth.uid() is not null,
         'next', coalesce((select jsonb_agg(jsonb_build_object('start', o.occ_start, 'end', o.occ_end) order by o.occ_start)
                             from (select * from app.event_occurrences(e.starts_at, e.ends_at, e.recurrence, e.recurrence_until,
                                                                       now(), now() + interval '1 year') limit 6) o), '[]'));
end $$;

do $$ begin
  if exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('event-posters', 'event-posters', true, 5242880, array['image/jpeg'])
    on conflict (id) do nothing;
    -- Storage removes a file only for someone who can also read its record.
    execute $p$create policy event_posters_files_read on storage.objects for select to authenticated
      using (bucket_id = 'event-posters' and app.is_admin())$p$;
    execute $p$create policy event_posters_files_add on storage.objects for insert to authenticated
      with check (bucket_id = 'event-posters' and app.is_admin())$p$;
    execute $p$create policy event_posters_files_remove on storage.objects for delete to authenticated
      using (bucket_id = 'event-posters' and app.is_admin())$p$;
  end if;
end $$;
