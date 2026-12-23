-- Adverts that run themselves.
--
--   * A business chooses its advert while signing up (or later). An administrator checks the content once.
--   * The site then starts it, finds it a space, keeps it running while the plan lasts, and stops it.
--   * A full space no longer refuses an approved advert. It waits its turn, oldest approval first.
--   * None of this touches reviews, ratings, search order or moderation.

alter table public.advertising_campaigns
  -- Starts when approved and runs for as long as the plan includes it, instead of between two dates.
  add column automatic boolean not null default false,
  -- The site may choose any space the plan includes and the images fit.
  add column any_space boolean not null default false,
  -- Sent in before the plan or the directory entry was ready. Goes for checking by itself when they are.
  add column ready_at timestamptz,
  -- Approved, but not holding a place in its space at the moment.
  add column waiting_since timestamptz,
  add constraint any_space_is_automatic check (automatic or not any_space);
alter table public.advertising_campaigns drop constraint campaign_dates;
alter table public.advertising_campaigns add constraint campaign_dates
  check (ends_at > starts_at and (automatic or ends_at <= starts_at + interval '366 days'));

create or replace function app.guard_campaign_write() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' and new.automatic then
    new.starts_at := now();
    new.ends_at := now() + interval '365 days';
  end if;
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.booked_by_admin := false;
    new.moderation_note := null;
    new.decided_by := null;
    new.decided_at := null;
    new.weight := 1;
    new.priority := 0;
    new.ready_at := null;
    new.waiting_since := null;
    return new;
  end if;
  if old.status not in ('draft', 'rejected') then
    raise exception 'Only draft or rejected campaigns can be changed' using errcode = 'check_violation';
  end if;
  if new.status <> old.status or new.booked_by_admin <> old.booked_by_admin or new.weight <> old.weight
     or new.priority <> old.priority or new.organisation_id <> old.organisation_id or new.origin <> old.origin
     or new.automatic <> old.automatic or new.any_space <> old.any_space
     or new.ready_at is distinct from old.ready_at or new.waiting_since is distinct from old.waiting_since
     or new.decided_by is distinct from old.decided_by or new.moderation_note is distinct from old.moderation_note then
    raise exception 'That field cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;

-- A rejected advert can be cleared away, not only a draft.
drop policy campaigns_delete on public.advertising_campaigns;
create policy campaigns_delete on public.advertising_campaigns for delete to authenticated
  using (app.org_manager(organisation_id) and status in ('draft', 'rejected'));

create or replace function app.size_fits(p public.placements, p_width integer, p_height integer) returns boolean
language sql immutable as $$
  select (p_width = p.width and p_height = p.height)
      or coalesce(p_width = p.mobile_width and p_height = p.mobile_height, false)
$$;

create or replace function app.check_advertisement() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c advertising_campaigns;
  p placements;
begin
  select * into c from advertising_campaigns where id = new.campaign_id;
  select * into p from placements where code = c.placement_code;
  if c.any_space then
    if not exists (select 1 from placements x where x.active and app.size_fits(x, new.width, new.height)) then
      raise exception 'The image must match the size of an advert space' using errcode = 'check_violation';
    end if;
  elsif not app.size_fits(p, new.width, new.height) then
    raise exception 'The image must be % × % pixels (or the mobile size)', p.width, p.height using errcode = 'check_violation';
  end if;
  if not (split_part(new.image_path, '/', 1) = c.organisation_id::text
          or (new.origin = 'demo' and new.image_path like 'demo:/images/demo-ads/%')) then
    raise exception 'Advert images must be stored in the business''s folder' using errcode = 'check_violation';
  end if;
  if current_user in ('authenticated', 'anon') and c.status not in ('draft', 'rejected') then
    raise exception 'Only draft or rejected campaigns can be changed' using errcode = 'check_violation';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Which adverts may run, and where there is room
-- ---------------------------------------------------------------------------
-- Adverts that come with a plan need the plan and a published directory entry. Separate bookings need neither.
create or replace function app.campaign_may_run(c public.advertising_campaigns) returns boolean
language sql stable security definer set search_path = public as $$
  select (c.booked_by_admin or app.banner_allowed(c.organisation_id, c.placement_code))
     and exists (select 1 from organisations o where o.id = c.organisation_id and o.deleted_at is null
                   and case when c.booked_by_admin then o.directory_status <> 'suspended' else o.directory_status = 'published' end)
$$;

create or replace function app.campaign_serving(c public.advertising_campaigns) returns boolean
language sql stable security definer set search_path = public as $$
  select c.status = 'approved' and c.waiting_since is null and now() between c.starts_at and c.ends_at
     and app.campaign_may_run(c)
     and exists (select 1 from placements p where p.code = c.placement_code and p.active)
$$;

-- Approved adverts holding a place in a space at any point between two times.
create or replace function app.space_taken(p_placement text, p_from timestamptz, p_until timestamptz, p_except uuid default null) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from advertising_campaigns
   where placement_code = p_placement and status = 'approved' and waiting_since is null
     and id is distinct from p_except and starts_at < p_until and ends_at > p_from
$$;

-- The space an advert can have now, or null when there's no room. The emptiest is chosen when any will do.
create or replace function app.find_space(c public.advertising_campaigns) returns text
language sql stable security definer set search_path = public as $$
  select x.code from (
    select p.code, p.max_active,
           app.space_taken(p.code, greatest(c.starts_at, now()), case when c.automatic then 'infinity' else c.ends_at end, c.id) taken
      from placements p
     where p.active
       and case when c.any_space and not c.booked_by_admin
                then exists (select 1 from advertisements a where a.campaign_id = c.id and app.size_fits(p, a.width, a.height))
                else p.code = c.placement_code end
       and (c.booked_by_admin or app.banner_allowed(c.organisation_id, p.code))) x
   where x.taken < x.max_active
   order by x.taken::numeric / x.max_active, (x.code = c.placement_code) desc, x.code
   limit 1
$$;

-- Room in each space today, for businesses choosing one. Real places only, never a made-up number.
create or replace function public.ad_spaces() returns table (code text, places integer, free integer)
language sql stable security definer set search_path = public as $$
  select p.code, p.max_active, greatest(p.max_active - app.space_taken(p.code, now(), 'infinity'), 0)
    from placements p where p.active order by p.code
$$;

-- Adverts to show in a placement, chosen by weight among serving campaigns. Only images that fit the space.
create or replace function public.ads_for_placement(
  p_placement text, p_category uuid default null, p_locality uuid default null, p_limit integer default 1
) returns table (advertisement_id uuid, image_path text, width integer, height integer, alt_text text,
                 destination_url text, organisation_name text, origin public.data_origin)
language sql volatile security definer set search_path = public as $$
  select a.id, a.image_path, a.width, a.height, a.alt_text, a.destination_url, o.name, a.origin
    from advertisements a
    join advertising_campaigns c on c.id = a.campaign_id
    join placements p on p.code = c.placement_code
    join organisations o on o.id = c.organisation_id
   where c.placement_code = p_placement and app.campaign_serving(c)
     and (not c.any_space or app.size_fits(p, a.width, a.height))
     and (c.target_category_id is null or c.target_category_id = p_category)
     and (c.target_locality_id is null or c.target_locality_id = p_locality)
   order by c.priority desc, -ln(greatest(random(), 1e-9)) / c.weight
   limit least(greatest(p_limit, 1), 4)
$$;

-- ---------------------------------------------------------------------------
-- Telling the business, in Messages, in each person's own language
-- ---------------------------------------------------------------------------
create or replace function app.tell_campaign(p_campaign uuid, p_event text) returns void
language plpgsql security definer set search_path = public as $$
declare
  c advertising_campaigns;
  m record;
  subject text;
  body text;
begin
  select * into c from advertising_campaigns where id = p_campaign;
  for m in select pr.id, pr.preferred_locale loc from organisation_members om join profiles pr on pr.id = om.user_id
            where om.organisation_id = c.organisation_id and om.member_role in ('owner', 'manager') loop
    if m.loc = 'cy' then
      subject := case p_event when 'started' then 'Mae''ch hysbyseb wedi''i derbyn' when 'waiting' then 'Mae''ch hysbyseb yn aros am le'
                              when 'rejected' then 'Mae angen newid eich hysbyseb' else 'Mae''ch hysbyseb wedi gorffen' end;
      body := format('%s: ', c.name) || case p_event
        when 'started' then case when c.automatic
          then 'mae''r hysbyseb hon ar y wefan nawr. Bydd yn rhedeg tra bydd eich cynllun yn ei chynnwys, felly does dim byd arall i''w wneud.'
          else format('bydd yr hysbyseb hon yn rhedeg o %s tan %s. Does dim byd arall i''w wneud.', app.day_text(c.starts_at, m.loc), app.day_text(c.ends_at, m.loc)) end
        when 'waiting' then 'mae''r hysbyseb hon wedi''i derbyn. Bydd yn dechrau ar ei phen ei hun cyn gynted ag y bydd lle iddi a''ch busnes yn y cyfeiriadur.'
        when 'rejected' then format('allwn ni ddim rhedeg yr hysbyseb hon fel y mae. Nodyn gan yr adolygydd: %s', c.moderation_note)
        else 'mae''r dyddiadau a ddewisoch wedi dod i ben, felly mae''r hysbyseb hon wedi stopio.' end
        || E'\n\n' || 'Gallwch weld eich hysbysebion ar dudalen eich busnes, o dan Hysbysebion.';
    else
      subject := case p_event when 'started' then 'Your advert is approved' when 'waiting' then 'Your advert is waiting for a space'
                              when 'rejected' then 'Your advert needs a change' else 'Your advert has finished' end;
      body := format('%s: ', c.name) || case p_event
        when 'started' then case when c.automatic
          then 'this advert is on the site now. It runs for as long as your plan includes it, so there''s nothing else to do.'
          else format('this advert runs from %s to %s. There''s nothing else to do.', app.day_text(c.starts_at, m.loc), app.day_text(c.ends_at, m.loc)) end
        when 'waiting' then 'this advert is approved. It starts by itself as soon as there''s room for it and your business is in the directory.'
        when 'rejected' then format('we can''t run this advert as it is. Note from the reviewer: %s', c.moderation_note)
        else 'the dates you chose have passed, so this advert has stopped.' end
        || E'\n\n' || 'You can see your adverts on your business page, under Adverts.';
    end if;
    perform app.team_message(m.id, subject, body, c.origin);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- The part that runs the adverts
-- ---------------------------------------------------------------------------
-- One change to the running order at a time, so two adverts can't take the last place. Taken before any row lock.
create or replace function app.lock_campaigns() returns void
language sql as $$ select pg_advisory_xact_lock(hashtextextended('advert_running_order', 0)) $$;

-- Safe to run at any time, as often as needed. Runs every ten minutes, and at once when a plan, a business,
-- a space or a decision changes.
create or replace function app.run_campaigns() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c advertising_campaigns;
  space text;
  sent integer := 0;
  started integer := 0;
  parked integer := 0;
  ended integer := 0;
begin
  perform app.lock_campaigns();

  -- 1. Dates that have passed.
  for c in update advertising_campaigns set status = 'ended', waiting_since = null
            where status = 'approved' and not automatic and ends_at <= now() returning * loop
    ended := ended + 1;
    perform app.tell_campaign(c.id, 'finished');
  end loop;

  -- 2. Adverts whose plan, directory entry or space has gone give up their place, and keep their approval.
  update advertising_campaigns x set waiting_since = now()
   where x.status = 'approved' and x.waiting_since is null
     and not (app.campaign_may_run(x) and exists (select 1 from placements p where p.code = x.placement_code and p.active));
  get diagnostics parked = row_count;

  -- 3. An advert that never needs renewing.
  update advertising_campaigns set ends_at = now() + interval '365 days'
   where status = 'approved' and automatic and waiting_since is null and ends_at < now() + interval '300 days';

  -- 4. Adverts chosen at sign-up go for checking once the plan and the business are ready.
  for c in select x.* from advertising_campaigns x join organisations o on o.id = x.organisation_id
            where x.status = 'draft' and x.ready_at is not null and o.deleted_at is null
              and o.directory_status in ('pending', 'published') and app.banner_allowed(x.organisation_id, x.placement_code)
              and exists (select 1 from advertisements a where a.campaign_id = x.id)
            order by x.ready_at, x.id loop
    begin
      update advertising_campaigns set status = 'pending_review', ready_at = null, moderation_note = null where id = c.id;
      sent := sent + 1;
    exception when insufficient_privilege then
      null; -- The plan's number of adverts is already in use. This one keeps waiting.
    end;
  end loop;

  -- 5. Approved adverts take free places, the longest waiting first.
  for c in select * from advertising_campaigns where status = 'approved' and waiting_since is not null order by waiting_since, decided_at, id loop
    continue when not app.campaign_may_run(c) and not c.any_space;
    continue when not c.booked_by_admin
      and not exists (select 1 from organisations where id = c.organisation_id and deleted_at is null and directory_status = 'published');
    space := app.find_space(c);
    continue when space is null;
    update advertising_campaigns
       set placement_code = space, waiting_since = null,
           starts_at = case when automatic then now() else starts_at end,
           ends_at = case when automatic then now() + interval '365 days' else ends_at end
     where id = c.id;
    started := started + 1;
    perform app.tell_campaign(c.id, 'started');
  end loop;
  return jsonb_build_object('sent_for_review', sent, 'started', started, 'waiting_again', parked, 'ended', ended);
end $$;

-- A problem with an advert must never stop a payment, a plan or a moderation decision. The next run tries again.
create or replace function app.campaigns_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform app.run_campaigns();
  return null;
exception when others then
  raise warning 'Adverts were not updated: %', sqlerrm;
  return null;
end $$;
create trigger subscriptions_run_campaigns after insert or delete or update of status, plan_code, current_period_end on public.subscriptions
  for each statement execute function app.campaigns_changed();
create trigger organisations_run_campaigns after update of directory_status, deleted_at on public.organisations
  for each row when (new.directory_status <> old.directory_status or new.deleted_at is distinct from old.deleted_at)
  execute function app.campaigns_changed();
create trigger placements_run_campaigns after update of active, max_active on public.placements
  for each statement execute function app.campaigns_changed();

-- ---------------------------------------------------------------------------
-- What businesses and administrators do
-- ---------------------------------------------------------------------------
create or replace function public.campaign_submit(p_campaign uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  c advertising_campaigns;
  ready boolean;
begin
  perform app.require_member();
  perform app.lock_campaigns();
  select * into c from advertising_campaigns where id = p_campaign for update;
  perform app.require(found and app.org_manager(c.organisation_id), 'Campaign not found');
  perform app.require(c.status in ('draft', 'rejected'), 'Only draft or rejected campaigns can be submitted');
  perform app.require(c.automatic or c.ends_at > now(), 'The campaign end date has passed');
  perform app.require(exists (select 1 from advertisements where campaign_id = p_campaign), 'Add at least one advert image');
  if c.automatic then
    perform app.require(not exists (select 1 from placements where code = c.placement_code and premium)
                        or app.banner_allowed(c.organisation_id, c.placement_code),
                        'This space is booked separately. Choose another, or ask the Môn Connect team to book it.');
    ready := app.banner_allowed(c.organisation_id, c.placement_code)
             and exists (select 1 from organisations where id = c.organisation_id and directory_status in ('pending', 'published'));
    if not ready then
      -- Kept until the plan and the directory entry are there. Nobody has to check it before then.
      update advertising_campaigns set status = 'draft', ready_at = now(), moderation_note = null where id = p_campaign;
      return;
    end if;
  end if;
  perform app.require(app.org_has(c.organisation_id, 'banner_placements') or c.booked_by_admin,
                      'Banner adverts need the Island Advertiser plan or a standalone advertising booking');
  update advertising_campaigns set status = 'pending_review', moderation_note = null, ready_at = null where id = p_campaign;
end $$;

-- Takes an advert down so the business can change or replace it. It is checked again before it returns.
create or replace function public.campaign_withdraw(p_campaign uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  c advertising_campaigns;
begin
  perform app.require_member();
  perform app.lock_campaigns();
  select * into c from advertising_campaigns where id = p_campaign for update;
  perform app.require(found and app.org_manager(c.organisation_id), 'Campaign not found');
  perform app.require(not c.booked_by_admin, 'Ask the Môn Connect team to change this booking');
  perform app.require(c.status in ('pending_review', 'approved', 'paused') or (c.status = 'draft' and c.ready_at is not null),
                      'This advert isn''t running or waiting');
  update advertising_campaigns set status = 'draft', ready_at = null, waiting_since = null where id = p_campaign;
  perform app.run_campaigns();
end $$;

create or replace function public.admin_campaign_action(p_campaign uuid, p_action text, p_note text default null)
returns public.campaign_status
language plpgsql security definer set search_path = public as $$
declare
  c advertising_campaigns;
  next_status public.campaign_status;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.lock_campaigns();
  select * into c from advertising_campaigns where id = p_campaign for update;
  perform app.require(found, 'Campaign not found');
  if p_action in ('reject', 'pause', 'end') then perform app.require_reason(p_note); end if;

  if p_action = 'approve' then
    perform app.require(c.status in ('pending_review', 'paused'), 'Only campaigns awaiting review or paused can be approved');
    perform app.require(exists (select 1 from advertisements where campaign_id = p_campaign), 'The campaign has no adverts');
    perform app.require(c.automatic or c.ends_at > now(), 'The campaign''s dates have passed');
    next_status := 'approved';
  elsif p_action = 'reject' then
    perform app.require(c.status = 'pending_review', 'Only campaigns awaiting review can be rejected');
    next_status := 'rejected';
  elsif p_action = 'pause' then
    perform app.require(c.status = 'approved', 'Only approved campaigns can be paused');
    next_status := 'paused';
  elsif p_action = 'end' then
    perform app.require(c.status in ('approved', 'paused', 'pending_review'), 'This campaign cannot be ended');
    next_status := 'ended';
  elsif p_action = 'book' then
    -- Standalone advertising sold by the team, outside the self-serve plans. Sold by the month, so it needs dates.
    perform app.require_reason(p_note);
    perform app.require(not c.automatic, 'A standalone booking needs start and end dates');
    update advertising_campaigns set booked_by_admin = true where id = p_campaign;
    insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
    values (auth.uid(), 'campaign_booked', 'advertising_campaigns', p_campaign::text, null, p_note);
    perform app.run_campaigns();
    return c.status;
  else
    raise exception 'Unknown action' using errcode = 'check_violation';
  end if;

  -- An approved advert joins the queue, and run_campaigns gives it a place at once when there is one.
  update advertising_campaigns
     set status = next_status, moderation_note = p_note, decided_by = auth.uid(), decided_at = now(),
         waiting_since = case when next_status = 'approved' then now() end
   where id = p_campaign;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
  values (auth.uid(), 'campaign_' || p_action, 'advertising_campaigns', p_campaign::text,
          jsonb_build_object('status', c.status), jsonb_build_object('status', next_status), coalesce(p_note, 'Approved'));
  perform app.notify(c.created_by, 'campaign_decision',
                     jsonb_build_object('campaign_id', p_campaign, 'status', next_status, 'note', p_note), 'campaign:' || p_campaign);
  perform app.run_campaigns();
  if next_status = 'rejected' then
    perform app.tell_campaign(p_campaign, 'rejected');
  elsif exists (select 1 from advertising_campaigns where id = p_campaign and status = 'approved' and waiting_since is not null) then
    perform app.tell_campaign(p_campaign, 'waiting');
  end if;
  return next_status;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('mon-connect-adverts', '*/10 * * * *', 'select app.run_campaigns()');
  end if;
end $$;

revoke execute on function app.run_campaigns(), app.tell_campaign(uuid, text), app.lock_campaigns(), app.campaigns_changed(),
  app.find_space(public.advertising_campaigns), app.space_taken(text, timestamptz, timestamptz, uuid) from public, anon, authenticated;
revoke execute on function public.campaign_withdraw(uuid), public.ad_spaces() from public, anon;
grant execute on function public.campaign_withdraw(uuid) to authenticated;
grant execute on function public.ad_spaces() to anon, authenticated;
