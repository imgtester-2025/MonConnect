-- Joining by invitation before the public launch, and free founding months that start on launch day.
--
--   * Stage private_beta is the invitation stage: anyone can look around, and an account needs an
--     invitation link made by an administrator. The database refuses any other new account.
--   * Founding businesses that join before public_live keep their free plan with no end date. When the
--     stage becomes public_live, every published one gets its full free months from that moment.

-- ---------------------------------------------------------------------------
-- Invitations. A link names the business it was made for; no email address is needed or kept.
-- ---------------------------------------------------------------------------
alter table public.beta_invitations
  alter column email drop not null,
  add column label text check (char_length(label) between 2 and 120);
insert into public.site_settings (key, value, is_public, description) values
  ('invitations.days', '30', false, 'Days before an unused invitation link stops working')
on conflict (key) do nothing;

create or replace function public.admin_create_invitation(p_label text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  token text := encode(extensions.gen_random_bytes(24), 'hex');
  name text := trim(coalesce(p_label, ''));
  inv beta_invitations;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(char_length(name) between 2 and 120, 'Enter the business name');
  -- Only the hash is stored, so the link can be shown once.
  insert into beta_invitations (label, token_hash, invited_by, expires_at)
  values (name, app.sha256_hex(token), auth.uid(),
          now() + make_interval(days => least(greatest(app.setting_int('invitations.days', 30), 1), 365)))
  returning * into inv;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'invitation_created', 'beta_invitations', inv.id::text, jsonb_build_object('label', name, 'expires_at', inv.expires_at));
  return jsonb_build_object('token', token, 'expires_at', inv.expires_at);
end $$;

create or replace function public.admin_revoke_invitation(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  update beta_invitations set revoked_at = now() where id = p_id and accepted_at is null and revoked_at is null;
  perform app.require(found, 'That invitation has already been used or cancelled');
  insert into audit_logs (actor_id, action, entity_type, entity_id) values (auth.uid(), 'invitation_revoked', 'beta_invitations', p_id::text);
end $$;

-- What the holder of a link may see: whether it still works, and the business it was made for.
create or replace function public.invitation_check(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('ok', true, 'label', label) from beta_invitations
                    where token_hash = app.sha256_hex(coalesce(p_token, ''))
                      and accepted_at is null and revoked_at is null and expires_at > now()),
                  jsonb_build_object('ok', false))
$$;

-- Runs before an account is stored, whichever way it is made, so hiding the form isn't the only lock.
create or replace function app.check_invitation() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  token text := new.raw_user_meta_data ->> 'invite';
  accepted boolean := false;
begin
  if token is not null then
    update beta_invitations set accepted_at = now()
     where token_hash = app.sha256_hex(token) and accepted_at is null and revoked_at is null and expires_at > now();
    accepted := found;
    new.raw_user_meta_data := new.raw_user_meta_data - 'invite';
  end if;
  if not accepted and (select stage from launch_state where id = 1) = 'private_beta' then
    raise exception 'Joining is by invitation at the moment' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger check_invitation before insert on auth.users
  for each row execute function app.check_invitation();

-- Demo to invitation only, without passing through a stage where anyone could join.
create or replace function public.admin_open_by_invitation(p_confirm text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  before_row launch_state;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(coalesce(p_confirm, '') = 'invitation', 'Type invitation to confirm');
  perform app.require_reason(p_reason);
  select * into before_row from launch_state where id = 1 for update;
  perform app.require(before_row.environment = 'demo', 'The site has already left demo');
  update launch_state set environment = 'live', stage = 'private_beta', changed_by = auth.uid(), changed_at = now() where id = 1;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
  values (auth.uid(), 'site_live_change', 'launch_state', 'singleton',
          jsonb_build_object('environment', before_row.environment, 'stage', before_row.stage),
          jsonb_build_object('environment', 'live', 'stage', 'private_beta'), p_reason);
end $$;

-- ---------------------------------------------------------------------------
-- Free founding months start on launch day
-- ---------------------------------------------------------------------------
create or replace function app.site_launched() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select stage = 'public_live' from launch_state where id = 1), false)
$$;

create or replace function public.founding_offer() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'open', x.enabled and x.taken < x.places, 'enabled', x.enabled, 'places', x.places, 'taken', x.taken,
    'left', greatest(x.places - x.taken, 0), 'months', x.months, 'plan', p.code, 'name_en', p.name_en, 'name_cy', p.name_cy,
    'launched', app.site_launched())
  from (select coalesce((select enabled from feature_flags where key = 'founding.open'), false) enabled,
               least(greatest(app.setting_int('founding.places', 50), 0), 1000) places,
               least(greatest(app.setting_int('founding.months', 6), 1), 24) months,
               (select count(*) from founding_members)::int taken) x
  join subscription_plans p on p.code = app.founding_plan()
$$;

-- Returns the date the free months end, or null when they are waiting for launch day.
create or replace function public.founding_join(p_org uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  o organisations;
  offer jsonb;
  ends timestamptz;
  sid uuid;
  months integer;
  loc locale_code;
  launched boolean;
begin
  perform app.require_member();
  perform app.require(app.org_manager(p_org), 'Only the owner or a manager can take a founding place');
  -- One at a time, so the last place can't be given out twice. The launch waits its turn too.
  perform pg_advisory_xact_lock(hashtextextended('founding_offer', 0));
  select * into o from organisations where id = p_org and deleted_at is null for update;
  perform app.require(found, 'Business not found');
  perform app.require(not exists (select 1 from founding_members where organisation_id = p_org), 'This business already has a founding place');
  offer := public.founding_offer();
  perform app.require((offer ->> 'enabled')::boolean, 'The founding offer is not open at the moment');
  perform app.require((offer ->> 'left')::int > 0, 'All the founding places have been taken');
  perform app.require(o.directory_status in ('pending', 'published'), 'Submit your business to the directory first');
  months := (offer ->> 'months')::int;
  launched := (offer ->> 'launched')::boolean;
  if launched then ends := now() + make_interval(months => months); end if;
  insert into subscriptions (organisation_id, plan_code, status, source, current_period_end, note, origin)
  values (p_org, offer ->> 'plan', 'complimentary', 'manual', ends, 'Founding business offer', o.origin) returning id into sid;
  insert into founding_members (organisation_id, joined_by, plan_code, months, started_at, subscription_id, origin)
  values (p_org, auth.uid(), offer ->> 'plan', months,
          case when launched and o.directory_status = 'published' then now() end, sid, o.origin);
  update organisations set founding_business = true where id = p_org;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'founding_joined', 'founding_members', p_org::text,
          jsonb_build_object('plan', offer ->> 'plan', 'until', ends));
  if not launched then
    select preferred_locale into loc from profiles where id = auth.uid();
    if loc = 'cy' then
      perform app.team_message(auth.uid(), 'Mae''ch lle sefydlu wedi''i gadw',
        format('Mae gan %s le sefydlu ar Helo Môn. Gallwch chi adeiladu eich tudalen a defnyddio''ch cynllun %s am ddim nawr.', o.name, offer ->> 'name_cy')
        || E'\n\n' || format('Fydd eich %s mis am ddim ddim yn dechrau tan y diwrnod y bydd Helo Môn yn lansio i bawb, felly dydy ymuno''n gynnar ddim yn defnyddio dim ohonyn nhw. Bydd y cloc yn dechrau''n awtomatig, ac fe anfonwn ni neges atoch chi gyda''r dyddiad gorffen.', months), o.origin);
    else
      perform app.team_message(auth.uid(), 'Your founding place is saved',
        format('%s has a founding place on Hello Anglesey. You can build your page and use your free %s plan now.', o.name, offer ->> 'name_en')
        || E'\n\n' || format('Your %s free months don''t start until the day Hello Anglesey launches to everyone, so joining early uses none of them. The clock starts automatically, and we''ll send you a message with the end date.', months), o.origin);
    end if;
  end if;
  return ends;
end $$;

-- After launch, time spent waiting for a moderator still doesn't use up the free months.
create or replace function app.founding_published() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  f founding_members;
begin
  if not app.site_launched() then return null; end if;
  update founding_members set started_at = now()
   where organisation_id = new.id and started_at is null returning * into f;
  if found then
    update subscriptions set current_period_end = now() + make_interval(months => f.months), reminders_sent = '{}'
     where id = f.subscription_id and status = 'complimentary';
  end if;
  return null;
end $$;

-- Launch day. Each place starts once: going back to an earlier stage and launching again doesn't restart it.
create or replace function app.founding_launch() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  f record;
  m record;
  ends timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('founding_offer', 0));
  for f in select fm.organisation_id, fm.months, fm.subscription_id, o.name, o.directory_status, fm.origin, p.name_en, p.name_cy
             from founding_members fm join organisations o on o.id = fm.organisation_id
             join subscription_plans p on p.code = fm.plan_code
            where fm.started_at is null and o.deleted_at is null loop
    ends := now() + make_interval(months => f.months);
    update subscriptions set current_period_end = ends, reminders_sent = '{}'
     where id = f.subscription_id and status = 'complimentary';
    -- One still waiting for approval starts again, in full, when it is published.
    continue when f.directory_status <> 'published';
    update founding_members set started_at = now() where organisation_id = f.organisation_id;
    for m in select pr.id, pr.preferred_locale loc from organisation_members om join profiles pr on pr.id = om.user_id
              where om.organisation_id = f.organisation_id and om.member_role in ('owner', 'manager') loop
      if m.loc = 'cy' then
        perform app.team_message(m.id, 'Mae Helo Môn wedi lansio',
          format('Mae Helo Môn ar agor i bawb erbyn hyn, ac mae''ch %s mis am ddim wedi dechrau. Mae cynllun %s am ddim i %s tan %s.', f.months, f.name_cy, f.name, app.day_text(ends, m.loc))
          || E'\n\n' || 'Byddwn ni''n eich atgoffa cyn iddo ddod i ben. Does dim byd yn cael ei godi''n awtomatig.', f.origin);
      else
        perform app.team_message(m.id, 'Hello Anglesey has launched',
          format('Hello Anglesey is now open to everyone, and your %s free months have started. The %s plan is free for %s until %s.', f.months, f.name_en, f.name, app.day_text(ends, m.loc))
          || E'\n\n' || 'We''ll remind you before it ends. Nothing is charged automatically.', f.origin);
      end if;
    end loop;
  end loop;
  return null;
end $$;
create trigger launch_state_founding after update of stage on public.launch_state
  for each row when (new.stage = 'public_live' and old.stage <> 'public_live')
  execute function app.founding_launch();

-- Anyone who took a place before this change, on a site that hasn't launched, waits for launch day too.
update public.subscriptions s set current_period_end = null, reminders_sent = '{}'
  from public.founding_members f
 where f.subscription_id = s.id and s.status = 'complimentary' and not app.site_launched();
update public.founding_members set started_at = null where started_at is not null and not app.site_launched();

create or replace function public.admin_founding_members() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id, 'name', o.name, 'slug', o.slug, 'status', o.directory_status, 'joined_at', f.joined_at,
      'started', f.started_at is not null, 'plan', f.plan_code, 'ends_at', s.current_period_end,
      'free_now', coalesce(s.status = 'complimentary' and (s.current_period_end is null or s.current_period_end > now()), false),
      'paying', app.org_pays(o.id), 'reminders_sent', coalesce(cardinality(s.reminders_sent), 0),
      'email', coalesce(o.email, (select u.email from organisation_members m join auth.users u on u.id = m.user_id
                                   where m.organisation_id = o.id and m.member_role = 'owner' order by m.user_id limit 1))
    ) order by f.joined_at)
    from founding_members f join organisations o on o.id = f.organisation_id
    left join subscriptions s on s.id = f.subscription_id), '[]');
end $$;

-- A place waiting for launch day has no end date to hold a first payment back to, so it can't be sold a plan yet.
create or replace function public.billing_checkout_context(p_org uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  -- Used by the checkout function with the caller's id from their verified JWT.
  select jsonb_build_object(
    'is_manager', exists (select 1 from organisation_members where organisation_id = p_org and user_id = p_user
                            and member_role in ('owner', 'manager')),
    'name', (select name from organisations where id = p_org),
    'customer', (select stripe_customer_id from billing_customers where organisation_id = p_org),
    'billing_enabled', coalesce((select enabled from feature_flags where key = 'billing.enabled'), false)
      and not exists (select 1 from founding_members f join subscriptions s on s.id = f.subscription_id
                       where f.organisation_id = p_org and s.status = 'complimentary' and s.current_period_end is null),
    'environment', app.current_environment()
  )
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function app.check_invitation(), app.founding_launch() from public, anon, authenticated;
revoke execute on function public.admin_create_invitation(text), public.admin_revoke_invitation(uuid),
  public.admin_open_by_invitation(text, text) from public, anon;
grant execute on function public.admin_create_invitation(text), public.admin_revoke_invitation(uuid),
  public.admin_open_by_invitation(text, text) to authenticated;
revoke execute on function public.invitation_check(text) from public;
grant execute on function public.invitation_check(text) to anon, authenticated;
grant execute on function app.site_launched() to anon, authenticated;
