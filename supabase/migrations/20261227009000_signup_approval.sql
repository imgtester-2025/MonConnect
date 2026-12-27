-- New accounts wait for a member of staff before they can post, message members or order anything. One switch
-- (Admin → Settings) turns this off for accounts made from then on; anyone already waiting stays on the list.
-- It starts on: the owner asked for it on 27 Dec 2026. Accounts that exist already carry on as they are, and so
-- does anyone who joins with an invitation link, because an administrator has already chosen them.
insert into public.feature_flags (key, enabled, description) values
  ('signups.approval', true, 'New accounts wait for a member of staff to approve them')
on conflict (key) do nothing;
-- The terms say so too.
update public.site_settings set value = '"2026-12-27.3"' where key = 'legal.terms_version';

-- A row only for accounts that were held. Approved ones keep theirs, as a record of who let them in.
create table public.signup_approvals (
  user_id uuid primary key references auth.users (id) on delete cascade,
  state text not null default 'waiting' check (state in ('waiting', 'approved', 'declined')),
  reason text check (char_length(reason) <= 500),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  constraint declined_needs_reason check (state <> 'declined' or reason is not null)
);
create index signup_approvals_waiting_idx on public.signup_approvals (created_at) where state = 'waiting';
alter table public.signup_approvals enable row level security;
revoke all on public.signup_approvals from anon, authenticated;
-- Members see where their own account stands, but not who decided. Staff use the functions below.
grant select (user_id, state, reason) on public.signup_approvals to authenticated;
create policy signup_approvals_own on public.signup_approvals for select using (user_id = auth.uid());

-- 'waiting' or 'declined' while an account is held back, otherwise null.
create or replace function app.signup_hold(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select state from signup_approvals where user_id = p_user and state <> 'approved'
$$;

-- Every check on posting already goes through here, so a held account is stopped by all of them.
create or replace function app.member_status(uid uuid) returns public.member_status
language sql stable security definer set search_path = public as $$
  select case
    when s.status is distinct from 'banned' and app.signup_hold(uid) is not null then 'suspended'::public.member_status
    when s.status in ('approval_required', 'suspended') and s.expires_at is not null and s.expires_at <= now()
      then 'active'::public.member_status
    else coalesce(s.status, 'active'::public.member_status)
  end
  from (select 1) one
  left join public.user_moderation_settings s on s.user_id = uid
$$;

create or replace function app.require_member() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(auth.uid() is not null, 'Sign in to continue');
  perform app.require(app.signup_hold(auth.uid()) is distinct from 'waiting', 'Your account is waiting for approval');
  perform app.require(app.member_status(auth.uid()) not in ('suspended', 'banned'),
                      'Your account cannot do this at the moment');
end $$;

-- As before, and notes for this transaction that the account came with a good invitation.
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
  perform set_config('app.invited_user', case when accepted then new.id::text else '' end, true);
  return new;
end $$;

create or replace function app.hold_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if app.flag_on('signups.approval', true) and coalesce(current_setting('app.invited_user', true), '') <> new.id::text then
    insert into signup_approvals (user_id) values (new.id);
  end if;
  return new;
end $$;
create trigger hold_signup after insert on auth.users
  for each row execute function app.hold_signup();

-- Card orders and applications are open to suspended members, but not to accounts nobody has approved yet.
create or replace function app.guard_approved() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if app.signup_hold(auth.uid()) is not null then
    raise exception 'Your account needs to be approved first' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger pass_orders_approved before insert on public.pass_orders
  for each row execute function app.guard_approved();
create trigger resident_applications_approved before insert on public.resident_applications
  for each row execute function app.guard_approved();

-- People who haven't confirmed their email can't sign in, so they are counted but not listed.
create or replace function app.signups_waiting() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from signup_approvals a join auth.users u on u.id = a.user_id
   where a.state = 'waiting' and u.email_confirmed_at is not null
$$;

create or replace function public.admin_signups(p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  admin boolean := app.is_admin();
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  return jsonb_build_object(
    'total', app.signups_waiting(),
    'unconfirmed', (select count(*) from signup_approvals a join auth.users u on u.id = a.user_id
                     where a.state = 'waiting' and u.email_confirmed_at is null),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id) from (
        select p.id, p.display_name, case when admin then u.email::text end as email,
               l.name_en as locality_en, l.name_cy as locality_cy, a.created_at
          from signup_approvals a
          join auth.users u on u.id = a.user_id
          join profiles p on p.id = a.user_id
          left join locations l on l.id = p.locality_id
         where a.state = 'waiting' and u.email_confirmed_at is not null
         order by a.created_at, p.id
         limit least(greatest(coalesce(p_limit, 50), 1), 200)) x), '[]'));
end $$;

-- The member hears about it in Messages on the site, in their own language.
create or replace function public.admin_decide_signup(p_user uuid, p_approve boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  a signup_approvals;
  welsh boolean;
  why text := nullif(trim(coalesce(p_reason, '')), '');
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require(p_user <> auth.uid(), 'You cannot approve your own account');
  perform app.require(p_approve is not null, 'Choose whether to approve the account');
  select * into a from signup_approvals where user_id = p_user for update;
  perform app.require(found, 'Member not found');
  perform app.require(a.state = 'waiting' or (a.state = 'declined' and p_approve), 'Someone has already decided this one');
  if not p_approve then
    perform app.require_reason(why);
  end if;

  update signup_approvals
     set state = case when p_approve then 'approved' else 'declined' end, reason = why, decided_by = auth.uid(), decided_at = now()
   where user_id = p_user;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
  values (auth.uid(), case when p_approve then 'signup_approved' else 'signup_declined' end, 'signup_approvals', p_user::text,
          jsonb_build_object('state', a.state), jsonb_build_object('state', case when p_approve then 'approved' else 'declined' end), why);

  select preferred_locale = 'cy' into welsh from profiles where id = p_user;
  if p_approve then
    perform app.team_message(p_user,
      case when welsh then 'Mae eich cyfrif wedi''i gymeradwyo' else 'Your account has been approved' end,
      case when welsh then 'Croeso. Gallwch bostio ac anfon neges at aelodau eraill nawr.'
           else 'Welcome. You can now post and message other members.' end, app.default_origin());
  else
    perform app.team_message(p_user,
      case when welsh then 'Doedd dim modd i ni gymeradwyo eich cyfrif' else 'We couldn''t approve your account' end,
      case when welsh then format(E'Y rheswm: %s\n\nOs ydych yn meddwl bod hyn yn anghywir, atebwch y neges hon.', why)
           else format(E'The reason: %s\n\nIf you think this is wrong, reply to this message.', why) end, app.default_origin());
  end if;
end $$;

-- Staff see "waiting" and "declined" as themselves, not as a suspension.
drop function public.admin_search_members(text, integer, integer);
create function public.admin_search_members(p_query text default '', p_limit integer default 25, p_offset integer default 0)
returns table (
  id uuid, display_name text, email text, locality text, roles text[], status public.member_status, signup text, signup_reason text,
  status_reason text, status_expires_at timestamptz, created_at timestamptz, origin public.data_origin, total_count bigint
)
language plpgsql stable security definer set search_path = public as $$
declare
  admin boolean := app.is_admin();
  q text := lower(trim(coalesce(p_query, '')));
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  return query
  select p.id, p.display_name,
         case when admin then u.email::text end,
         l.name_en,
         array(select r.role::text from user_roles r where r.user_id = p.id order by r.role),
         app.member_status(p.id), a.state, a.reason, s.reason, s.expires_at, p.created_at, p.origin,
         count(*) over ()
    from profiles p
    join auth.users u on u.id = p.id
    left join locations l on l.id = p.locality_id
    left join user_moderation_settings s on s.user_id = p.id
    left join signup_approvals a on a.user_id = p.id and a.state <> 'approved'
   where q = ''
      or lower(p.display_name) like '%' || q || '%'
      or (admin and lower(u.email::text) like '%' || q || '%')
   order by p.created_at desc
   limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
end $$;

create or replace function public.admin_support_thread(p_thread uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t support_threads;
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  select * into t from support_threads where id = p_thread;
  perform app.require(t.id is not null, 'Conversation not found');
  return jsonb_build_object(
    'id', t.id, 'subject', t.subject, 'status', t.status, 'origin', t.origin,
    'member_id', t.member_id, 'member_name', (select display_name from profiles where id = t.member_id),
    'member_status', app.member_status(t.member_id), 'member_signup', app.signup_hold(t.member_id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'from_staff', m.from_staff, 'body', m.body, 'created_at', m.created_at,
        'sender_name', p.display_name) order by m.created_at)
      from support_messages m left join profiles p on p.id = m.sender_id where m.thread_id = t.id), '[]'));
end $$;

-- The dashboard also counts people waiting to join, and doesn't call them restricted.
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
    'explore_prices_due', case when admin then (select count(*) from explore_spots s where app.explore_due(s)) end
  ) into result
  from launch_state ls where ls.id = 1;
  return result;
end $$;

do $$
declare
  fn text;
begin
  foreach fn in array array['app.signup_hold(uuid)', 'app.hold_signup()', 'app.guard_approved()', 'app.signups_waiting()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
  end loop;
  foreach fn in array array['public.admin_signups(integer)', 'public.admin_decide_signup(uuid, boolean, text)',
                            'public.admin_search_members(text, integer, integer)'] loop
    execute format('revoke execute on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;
