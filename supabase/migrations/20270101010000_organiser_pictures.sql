-- Organisers add a photo or poster to their own What's On events. Each picture waits for an administrator.
--   * event_picture_requests: the one picture waiting for, or turned down on, each event. What is already
--     on the event stays there until a new picture is approved.
--   * Waiting files are in the private event-pictures bucket, in the member's own folder, so nothing can be
--     opened from outside before it is approved. Approving copies the picture the administrator was shown
--     into the public event-posters bucket and records it in event_posters.

create table public.event_picture_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique references public.events (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  storage_path text not null unique check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  credit text check (credit is null or char_length(trim(credit)) between 2 and 120),
  rights_confirmed_at timestamptz not null,
  status text not null default 'waiting' check (status in ('waiting', 'rejected')),
  note text check (note is null or char_length(note) <= 500),
  decided_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint event_picture_rejection_has_note check (status <> 'rejected' or char_length(trim(coalesce(note, ''))) >= 5)
);
create index event_picture_requests_waiting_idx on public.event_picture_requests (created_at) where status = 'waiting';
create index event_picture_requests_user_idx on public.event_picture_requests (user_id);
create trigger event_picture_requests_touch before update on public.event_picture_requests for each row execute function app.touch_updated_at();
create trigger event_picture_requests_audit after update of status or delete on public.event_picture_requests
  for each row execute function app.write_audit();

alter table public.event_picture_requests enable row level security;
create policy event_picture_requests_read on public.event_picture_requests for select to authenticated
  using (user_id = auth.uid() or app.is_admin());
revoke all on public.event_picture_requests from anon, authenticated;
grant select on public.event_picture_requests to authenticated;

-- The member's own event, or an error.
create or replace function app.own_event(p_event uuid) returns public.events
language plpgsql security definer set search_path = public as $$
declare
  e events;
begin
  perform app.require(auth.uid() is not null, 'Sign in to continue');
  select * into e from events where id = p_event and submitted_by = auth.uid() and source_id is null and moderation <> 'removed' for update;
  perform app.require(found, 'Event not found');
  return e;
end $$;
revoke execute on function app.own_event(uuid) from public, anon, authenticated;

-- Sends a picture for approval, in place of any sent before. Returns the old file's path to remove.
create or replace function public.event_picture_submit(p_event uuid, p_path text, p_rights boolean, p_credit text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  old_path text;
begin
  perform app.require_member();
  perform app.require((select enabled from feature_flags where key = 'module.events'), 'What''s On is not open yet');
  perform app.own_event(p_event);
  perform app.require(coalesce(p_rights, false), 'Confirm that you have the right to use this picture');
  perform app.require(split_part(coalesce(p_path, ''), '/', 1) = auth.uid()::text
                      and exists (select 1 from storage.objects where bucket_id = 'event-pictures' and name = p_path),
                      'The picture did not upload. Please try again');
  select storage_path into old_path from event_picture_requests where event_id = p_event;
  insert into event_picture_requests (event_id, user_id, storage_path, credit, rights_confirmed_at)
  values (p_event, auth.uid(), p_path, nullif(trim(p_credit), ''), now())
  on conflict (event_id) do update set
    user_id = excluded.user_id, storage_path = excluded.storage_path, credit = excluded.credit, rights_confirmed_at = now(),
    status = 'waiting', note = null, decided_by = null, created_at = now();
  return nullif(old_path, p_path);
end $$;

-- What the organiser sees on their form.
create or replace function public.event_picture_mine(p_event uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
           'poster', app.event_poster(e.id),
           'request', (select jsonb_build_object('path', r.storage_path, 'status', r.status, 'note', r.note, 'credit', r.credit)
                         from event_picture_requests r where r.event_id = e.id))
    from events e where e.id = p_event and e.submitted_by = auth.uid()
$$;

-- Takes back a picture that is waiting or was turned down. The page removes the file first.
create or replace function public.event_picture_cancel(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  path text;
begin
  perform app.own_event(p_event);
  select storage_path into path from event_picture_requests where event_id = p_event;
  perform app.require(not exists (select 1 from storage.objects where bucket_id = 'event-pictures' and name = path),
                      'The picture could not be removed. Please try again');
  delete from event_picture_requests where event_id = p_event;
end $$;

-- Takes the picture off the organiser's own event. The page removes the files first.
create or replace function public.event_picture_remove(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.own_event(p_event);
  perform app.require(not exists (select 1 from storage.objects where bucket_id = 'event-posters' and split_part(name, '/', 1) = p_event::text),
                      'The picture could not be removed. Please try again');
  delete from event_posters where event_id = p_event;
end $$;

-- Approves or turns down a waiting picture. p_seen is the file the administrator was shown: if the organiser
-- has sent another since, nothing happens. p_path is the public copy. Returns an old public path to remove.
create or replace function public.admin_event_picture_decide(p_id uuid, p_seen text, p_approve boolean, p_path text default null, p_note text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  r event_picture_requests;
  old_path text;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select * into r from event_picture_requests where id = p_id for update;
  perform app.require(found and r.status = 'waiting' and r.storage_path = p_seen, 'This picture has changed or been dealt with. Open the page again');
  if p_approve then
    perform app.require(split_part(coalesce(p_path, ''), '/', 1) = r.event_id::text, 'The poster must be stored under its own event');
    perform 1 from events where id = r.event_id and moderation <> 'removed';
    perform app.require(found, 'This event is no longer on the site');
    select storage_path into old_path from event_posters where event_id = r.event_id;
    insert into event_posters (event_id, storage_path, permission_note, credit)
    values (r.event_id, p_path, 'Sent by the member who listed the event. They confirmed on '
            || to_char(r.rights_confirmed_at at time zone 'Europe/London', 'DD/MM/YYYY') || ' that they have the right to use it.', r.credit)
    on conflict (event_id) do update set
      storage_path = excluded.storage_path, permission_note = excluded.permission_note, credit = excluded.credit, created_by = auth.uid();
    delete from event_picture_requests where id = p_id;
  else
    perform app.require(char_length(trim(coalesce(p_note, ''))) >= 5, 'Tell the organiser why');
    update event_picture_requests set status = 'rejected', note = trim(p_note), decided_by = auth.uid() where id = p_id;
  end if;
  perform app.notify(r.user_id, 'event_picture_decision',
                     jsonb_build_object('event_id', r.event_id, 'decision', case when p_approve then 'approved' else 'rejected' end, 'note', case when not p_approve then trim(p_note) end),
                     'event_picture:' || r.event_id);
  return nullif(old_path, p_path);
end $$;

do $$
declare
  fn text;
begin
  foreach fn in array array['event_picture_submit(uuid, text, boolean, text)', 'event_picture_mine(uuid)', 'event_picture_cancel(uuid)',
                            'event_picture_remove(uuid)', 'admin_event_picture_decide(uuid, text, boolean, text, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', fn);
    execute format('grant execute on function public.%s to authenticated', fn);
  end loop;
end $$;

-- An event whose picture files have gone takes the picture's record with it. If files are left, the record
-- stays so an administrator can find and remove them.
create or replace function app.clear_event_poster() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from event_posters where event_id = old.id
     and not exists (select 1 from storage.objects where bucket_id = 'event-posters' and split_part(name, '/', 1) = old.id::text);
  return old;
end $$;
revoke execute on function app.clear_event_poster() from public, anon, authenticated;
create trigger events_clear_poster before delete on public.events for each row execute function app.clear_event_poster();

create or replace function app.own_event_file(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from events where id::text = split_part(p_name, '/', 1) and submitted_by = auth.uid() and source_id is null)
$$;

-- Deleting a member now also takes the pictures they sent and those on their events.
create or replace function app.member_files(p_user uuid) returns table (bucket text, name text)
language sql stable security definer set search_path = public as $$
  select o.bucket_id, o.name from storage.objects o
   where (o.bucket_id in ('listing-images', 'radio', 'event-pictures') and split_part(o.name, '/', 1) = p_user::text)
      or (o.bucket_id in ('business-images', 'ad-creatives')
          and split_part(o.name, '/', 1) = any (app.sole_businesses(p_user)::text[]))
      or (o.bucket_id = 'event-posters'
          and split_part(o.name, '/', 1) in (select id::text from events where submitted_by = p_user))
$$;

do $$ begin
  if exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('event-pictures', 'event-pictures', false, 5242880, array['image/jpeg'])
    on conflict (id) do nothing;
    execute $p$create policy event_pictures_add on storage.objects for insert to authenticated
      with check (bucket_id = 'event-pictures' and (storage.foldername(name))[1] = auth.uid()::text
                  and app.member_status(auth.uid()) not in ('suspended', 'banned')
                  and not exists (select 1 from public.event_picture_requests r where r.storage_path = name))$p$;
    execute $p$create policy event_pictures_read on storage.objects for select to authenticated
      using (bucket_id = 'event-pictures' and ((storage.foldername(name))[1] = auth.uid()::text or app.is_admin()))$p$;
    execute $p$create policy event_pictures_remove on storage.objects for delete to authenticated
      using (bucket_id = 'event-pictures' and ((storage.foldername(name))[1] = auth.uid()::text or app.is_admin()))$p$;
    -- An organiser can take the picture off their own event, but never put one there.
    execute $p$create policy event_posters_own_read on storage.objects for select to authenticated
      using (bucket_id = 'event-posters' and app.own_event_file(name))$p$;
    execute $p$create policy event_posters_own_remove on storage.objects for delete to authenticated
      using (bucket_id = 'event-posters' and app.own_event_file(name))$p$;
  end if;
end $$;

-- As before, with pictures waiting for an answer.
create or replace function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
  admin boolean := app.is_admin();
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  select jsonb_build_object(
    'generated_at', now(),
    'environment', ls.environment,
    'stage', ls.stage,
    'maintenance_mode', ls.maintenance_mode,
    'members_total', (select count(*) from profiles where deleted_at is null),
    'members_new_7d', (select count(*) from profiles where deleted_at is null and created_at > now() - interval '7 days'),
    'members_restricted', (select count(*) from user_moderation_settings
                            where app.signup_hold(user_id) is null and app.member_status(user_id) in ('approval_required', 'suspended', 'banned')),
    'signups_waiting', app.signups_waiting(),
    'organisations_total', (select count(*) from organisations where deleted_at is null and not unclaimed),
    'businesses_published', (select count(*) from organisations where deleted_at is null and directory_status = 'published' and not unclaimed),
    'listings_live', (select count(*) from marketplace_listings
                       where status in ('published', 'reserved') and expires_at > now()),
    'listings_awaiting', (select count(*) from marketplace_listings where status = 'awaiting_approval'),
    'exchanges_confirmed', (select count(*) from marketplace_exchanges where status = 'confirmed'),
    'reports_open', (select count(*) from reports where status in ('open', 'in_review')),
    'queue_pending', (select count(*) from moderation_queue where status = 'pending'),
    'appeals_waiting', case when admin then (select count(*) from moderation_strikes
                                              where appealed_at is not null and appeal_decision is null and removed_at is null) end,
    'claims_pending', case when admin then (select count(*) from business_claims where status = 'pending') end,
    'campaigns_pending', case when admin then (select count(*) from advertising_campaigns where status = 'pending_review') end,
    'campaigns_live', case when admin then (select count(*) from advertising_campaigns c where app.campaign_serving(c)) end,
    'subscriptions_paid', case when admin then (select count(*) from subscriptions where source = 'stripe'
                                                 and status in ('active', 'trialing', 'past_due')) end,
    'subscriptions_complimentary', case when admin then (select count(*) from subscriptions where status = 'complimentary'
                                                          and (current_period_end is null or current_period_end > now())) end,
    'interest_total', case when admin then (select count(*) from interest_registrations where unsubscribed_at is null) end,
    'interest_verified', case when admin then (select count(*) from interest_registrations where verified_at is not null and unsubscribed_at is null) end,
    'radio_waiting', case when admin then (select count(*) from radio_tracks where status = 'waiting') end,
    -- Residents whose address letter hasn't gone out, or who are proving their address in person.
    'residents_waiting', case when admin then (select count(*) from resident_applications
                                                where status = 'awaiting_proof' and (proof = 'in_person' or letter_sent_at is null)) end,
    'card_orders_waiting', case when admin then (select count(*) from pass_orders where status in ('paid', 'printing', 'cancel_requested')) end,
    'card_partners_waiting', case when admin then (select count(*) from pass_business_interest i join organisations o on o.id = i.organisation_id
                                                    where i.contacted_at is null and o.deleted_at is null) end,
    'feeds_failing', case when admin then (select count(*) from feed_sources where active and last_status = 'error') end,
    'booking_links_waiting', case when admin then (select count(*) from place_bookings b join places p on p.id = b.place_id
                                                    where b.mode = 'auto' and b.status = 'review'
                                                      and p.kind = 'eat_drink' and p.active and not p.hidden) end,
    'jobs_failing', case when admin then (select count(*) from app.job_feed where enabled and last_status = 'error') end,
    'listings_to_check', case when admin then app.listings_to_check() end,
    'gems_waiting', case when admin then (select count(*) from explore_spots where status = 'waiting') end,
    'explore_prices_due', case when admin then (select count(*) from explore_spots s where app.explore_due(s)) end,
    'feedback_new', case when admin then (select count(*) from feedback where status = 'new') end,
    'event_pictures_waiting', case when admin then (select count(*) from event_picture_requests where status = 'waiting') end
  ) into result
  from launch_state ls where ls.id = 1;
  return result;
end $$;
