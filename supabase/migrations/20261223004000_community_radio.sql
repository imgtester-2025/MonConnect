-- Community radio: the site's own station.
-- The station itself (automatic playing, scheduling, live shows) runs on a hosted AzuraCast service.
-- This site holds the page people listen on, the form artists send music with, and the approvals:
--   * nothing can be approved without the permission the artist agreed to;
--   * music by PRS members, or registered with PPL, can't be approved until the licence number is entered;
--   * an approved track that is withdrawn or rejected stays on a to-do list until it is off the station.
-- Off until an administrator turns on module.radio.

insert into public.feature_flags (key, enabled, description) values
  ('module.radio', false, 'Community radio station')
on conflict (key) do nothing;

create type public.radio_track_status as enum ('waiting', 'approved', 'rejected', 'withdrawn');
create type public.radio_membership as enum ('no', 'yes', 'unsure');

create table public.radio_station (
  id smallint primary key default 1 check (id = 1),
  station_page text check (char_length(station_page) <= 300 and station_page ~ '^https://[a-zA-Z0-9.-]+(:[0-9]{2,5})?/public/[a-zA-Z0-9_.-]+$'),
  stream_url text check (char_length(stream_url) <= 500 and stream_url ~* '^https://[^\s<>"@]+$' and stream_url !~* '\.(m3u8?|pls|asx|xspf|html?)([?#]|$)'),
  prs_licence text check (char_length(btrim(prs_licence)) between 3 and 60),
  ppl_licence text check (char_length(btrim(ppl_licence)) between 3 and 60),
  max_waiting smallint not null default 5 check (max_waiting between 1 and 50),
  updated_at timestamptz not null default now()
);
comment on column public.radio_station.station_page is 'The station''s public page on AzuraCast, https://host/public/name. The radio-now function works out the rest from it';
comment on column public.radio_station.stream_url is 'Only needed when the address AzuraCast gives for the stream isn''t the right one';
comment on column public.radio_station.max_waiting is 'Tracks one member can have waiting for a decision';
insert into public.radio_station (id) values (1);

create table public.radio_tracks (
  id uuid primary key default gen_random_uuid(),
  status public.radio_track_status not null default 'waiting',
  title text not null check (char_length(btrim(title)) between 1 and 120),
  artist text not null check (char_length(btrim(artist)) between 1 and 120),
  hometown text check (char_length(hometown) <= 80),
  link text check (char_length(link) <= 300 and link ~* '^https://[^\s<>"]+$'),
  storage_path text not null unique check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(mp3|m4a)$'),
  strong_language boolean not null default false,
  writers_prs public.radio_membership not null default 'unsure',
  recording_ppl public.radio_membership not null default 'unsure',
  permission_name text not null check (char_length(btrim(permission_name)) between 2 and 120),
  permission_text text not null check (char_length(permission_text) between 40 and 4000),
  permission_at timestamptz not null default now(),
  -- Set by hand when an administrator adds the file to the station or takes it off.
  on_station boolean not null default false,
  submitted_by uuid references public.profiles (id) on delete set null,
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  decision_reason text check (char_length(decision_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'approved' or decided_at is not null)
);
comment on column public.radio_tracks.permission_text is 'The exact statements the person agreed to, in the language they read them';
create index radio_tracks_status on public.radio_tracks (status);
create index radio_tracks_submitted_by on public.radio_tracks (submitted_by);

create trigger radio_station_touch before update on public.radio_station for each row execute function app.touch_updated_at();
create trigger radio_station_audit after insert or update or delete on public.radio_station for each row execute function app.write_audit();
create trigger radio_tracks_touch before update on public.radio_tracks for each row execute function app.touch_updated_at();
create trigger radio_tracks_audit after update or delete on public.radio_tracks for each row execute function app.write_audit();

-- Someone who closes their account takes their music with them: it has to come off the station.
create or replace function app.radio_owner_left() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.submitted_by is not null and new.submitted_by is null then new.status := 'withdrawn'; end if;
  return new;
end $$;
create trigger radio_tracks_owner_left before update of submitted_by on public.radio_tracks for each row execute function app.radio_owner_left();

alter table public.radio_station enable row level security;
alter table public.radio_tracks enable row level security;
create policy radio_station_read on public.radio_station for select to authenticated using (app.is_admin());
create policy radio_station_edit on public.radio_station for update to authenticated using (app.is_admin()) with check (app.is_admin());
create policy radio_tracks_read on public.radio_tracks for select to authenticated using (submitted_by = auth.uid() or app.is_admin());
revoke all on public.radio_station, public.radio_tracks from anon, authenticated;
grant select, update on public.radio_station to authenticated;
-- Tracks change only through the checked operations below.
grant select on public.radio_tracks to authenticated;

create or replace function app.radio_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from feature_flags where key = 'module.radio'), false)
$$;

create or replace function app.radio_waiting(p_user uuid) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from radio_tracks where submitted_by = p_user and status = 'waiting'
$$;

create or replace function public.radio_submit(
  p_title text, p_artist text, p_hometown text, p_link text, p_path text, p_strong_language boolean,
  p_writers_prs public.radio_membership, p_recording_ppl public.radio_membership, p_permission_name text, p_permission_text text, p_agreed boolean
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
begin
  perform app.require_member();
  perform app.require(app.radio_on(), 'The radio isn''t taking music at the moment');
  perform app.require(coalesce(p_agreed, false), 'You need to agree to every permission before we can play your music');
  perform app.require(split_part(coalesce(p_path, ''), '/', 1) = auth.uid()::text, 'That file isn''t in your folder');
  perform app.require(app.radio_waiting(auth.uid()) < (select max_waiting from radio_station where id = 1),
                      'You already have as many tracks waiting as we allow. Please wait for a decision first');
  insert into radio_tracks (title, artist, hometown, link, storage_path, strong_language, writers_prs, recording_ppl, permission_name, permission_text, submitted_by)
  values (btrim(p_title), btrim(p_artist), nullif(btrim(p_hometown), ''), nullif(btrim(p_link), ''), p_path, coalesce(p_strong_language, false),
          coalesce(p_writers_prs, 'unsure'), coalesce(p_recording_ppl, 'unsure'), btrim(p_permission_name), p_permission_text, auth.uid())
  returning id into new_id;
  return new_id;
end $$;

/* Withdraws permission, whatever the track's state. Works while the radio is off or the account is limited. */
create or replace function public.radio_withdraw(p_track uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update radio_tracks set status = 'withdrawn' where id = p_track and submitted_by = auth.uid() and status <> 'withdrawn';
  perform app.require(found, 'That track isn''t yours to withdraw');
end $$;

create or replace function public.admin_radio_decide(
  p_track uuid, p_approve boolean, p_reason text,
  p_writers_prs public.radio_membership default null, p_recording_ppl public.radio_membership default null
) returns public.radio_track_status
language plpgsql security definer set search_path = public as $$
declare
  t radio_tracks;
  s radio_station;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(p_approve is not null, 'Choose approve or reject');
  select * into t from radio_tracks where id = p_track for update;
  perform app.require(t.id is not null, 'Track not found');
  perform app.require(t.status <> 'withdrawn', 'The artist has withdrawn this track');
  select * into s from radio_station where id = 1;
  if p_approve then
    perform app.require((coalesce(p_writers_prs, t.writers_prs) = 'no' or s.prs_licence is not null)
                    and (coalesce(p_recording_ppl, t.recording_ppl) = 'no' or s.ppl_licence is not null),
      'This track may belong to PRS or PPL members, so the station needs a licence to play it. Enter the licence number, or ask the artist to confirm they are not members');
  else
    perform app.require_reason(p_reason);
  end if;
  update radio_tracks set status = case when p_approve then 'approved' else 'rejected' end::radio_track_status,
         writers_prs = coalesce(p_writers_prs, writers_prs), recording_ppl = coalesce(p_recording_ppl, recording_ppl),
         decided_by = auth.uid(), decided_at = now(), decision_reason = nullif(btrim(p_reason), '')
   where id = p_track returning * into t;
  return t.status;
end $$;

/* Records that an administrator has added the file to the station, or taken it off. */
create or replace function public.admin_radio_on_station(p_track uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  update radio_tracks set on_station = p_on where id = p_track and (not p_on or status = 'approved');
  perform app.require(found, 'Only approved tracks can go on the station');
end $$;

create or replace function app.radio_can_upload(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select split_part(p_path, '/', 1) = auth.uid()::text and app.radio_on()
     and app.member_status(auth.uid()) not in ('suspended', 'banned')
     and app.radio_waiting(auth.uid()) < (select max_waiting from radio_station where id = 1)
$$;

revoke execute on function public.radio_submit(text, text, text, text, text, boolean, public.radio_membership, public.radio_membership, text, text, boolean) from public, anon;
revoke execute on function public.radio_withdraw(uuid) from public, anon;
revoke execute on function public.admin_radio_decide(uuid, boolean, text, public.radio_membership, public.radio_membership) from public, anon;
revoke execute on function public.admin_radio_on_station(uuid, boolean) from public, anon;
grant execute on function public.radio_submit(text, text, text, text, text, boolean, public.radio_membership, public.radio_membership, text, text, boolean) to authenticated;
grant execute on function public.radio_withdraw(uuid) to authenticated;
grant execute on function public.admin_radio_decide(uuid, boolean, text, public.radio_membership, public.radio_membership) to authenticated;
grant execute on function public.admin_radio_on_station(uuid, boolean) to authenticated;

-- A private bucket: only the artist and administrators can open a file. Listeners hear the station, not these.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage')
     and exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('radio', 'radio', false, 20971520, array['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a'])
    on conflict (id) do nothing;
    execute $p$create policy radio_files_read on storage.objects for select to authenticated
      using (bucket_id = 'radio' and (split_part(name, '/', 1) = auth.uid()::text or app.is_admin()))$p$;
    execute $p$create policy radio_files_upload on storage.objects for insert to authenticated
      with check (bucket_id = 'radio' and app.radio_can_upload(name))$p$;
    execute $p$create policy radio_files_remove on storage.objects for delete to authenticated
      using (bucket_id = 'radio' and (split_part(name, '/', 1) = auth.uid()::text or app.is_admin()))$p$;
  end if;
end $$;
