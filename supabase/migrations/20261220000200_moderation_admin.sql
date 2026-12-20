-- Môn Connect — Phase 2: moderation and administration
-- Staff two-factor enforcement, reports, moderation queue, moderation action log,
-- and the audited functions the admin centre calls.

-- ---------------------------------------------------------------------------
-- Staff must have completed two-factor authentication (Supabase AAL2) for any
-- staff privilege to apply. Without it a moderator or admin is treated as a member.
-- ---------------------------------------------------------------------------
create or replace function app.mfa_verified() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;

create or replace function app.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select app.has_role('admin') and app.mfa_verified()
$$;

create or replace function app.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select (app.has_role('admin') or app.has_role('moderator')) and app.mfa_verified()
$$;

-- Whether a given account holds a staff role (independent of the caller's session).
create or replace function app.holds_staff_role(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = uid and role in ('admin', 'moderator'))
$$;

-- Generic append-only guard.
create or replace function app.append_only() returns trigger
language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'insufficient_privilege';
end $$;

-- Moderators may not change their own status or that of other staff; only admins may.
drop policy user_moderation_staff_write on public.user_moderation_settings;
create policy user_moderation_staff_write on public.user_moderation_settings for update
  using (user_id <> auth.uid() and (app.is_admin() or (app.is_staff() and not app.holds_staff_role(user_id))))
  with check (user_id <> auth.uid() and (app.is_admin() or (app.is_staff() and not app.holds_staff_role(user_id))));

-- Audit categories and translations too.
create trigger categories_audit after insert or update or delete on public.categories
  for each row execute function app.write_audit();
create trigger translations_audit after insert or update or delete on public.translations
  for each row execute function app.write_audit();

-- ---------------------------------------------------------------------------
-- Reports
-- Each target type has its own foreign key; exactly one is set. Later phases add
-- listing, message, event, review and advertisement targets and extend the check.
-- ---------------------------------------------------------------------------
create type public.report_reason as enum ('spam', 'scam', 'offensive', 'prohibited_item', 'misleading', 'safety', 'other');
create type public.report_status as enum ('open', 'in_review', 'actioned', 'dismissed');

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  target_profile_id uuid references public.profiles (id) on delete cascade,
  target_organisation_id uuid references public.organisations (id) on delete cascade,
  reason public.report_reason not null,
  details text check (details is null or char_length(details) <= 2000),
  status public.report_status not null default 'open',
  assigned_to uuid references auth.users (id) on delete set null,
  resolution_note text,
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint report_has_one_target check (num_nonnulls(target_profile_id, target_organisation_id) = 1),
  constraint report_not_self check (target_profile_id is distinct from reporter_id)
);
create index reports_status_idx on public.reports (status, created_at);
create unique index reports_one_open_per_profile on public.reports (reporter_id, target_profile_id)
  where status in ('open', 'in_review') and target_profile_id is not null;
create unique index reports_one_open_per_org on public.reports (reporter_id, target_organisation_id)
  where status in ('open', 'in_review') and target_organisation_id is not null;
create trigger reports_touch before update on public.reports for each row execute function app.touch_updated_at();
create trigger reports_origin_guard before insert or update of origin on public.reports
  for each row execute function app.guard_record_origin();

-- ---------------------------------------------------------------------------
-- Moderation queue: submissions held for approval by the publication policy.
-- ---------------------------------------------------------------------------
create type public.queue_status as enum ('pending', 'approved', 'rejected', 'changes_requested');

create table public.moderation_queue (
  id uuid primary key default gen_random_uuid(),
  content_kind text not null check (content_kind in ('listing', 'event', 'business', 'advertisement', 'review')),
  organisation_id uuid references public.organisations (id) on delete cascade,
  submitted_by uuid references auth.users (id) on delete set null,
  reasons text[] not null default '{}',
  status public.queue_status not null default 'pending',
  assigned_to uuid references auth.users (id) on delete set null,
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  constraint queue_has_one_target check (num_nonnulls(organisation_id) = 1)
);
create index moderation_queue_status_idx on public.moderation_queue (status, created_at);
create trigger moderation_queue_origin_guard before insert or update of origin on public.moderation_queue
  for each row execute function app.guard_record_origin();

-- ---------------------------------------------------------------------------
-- Moderation actions: append-only record of every decision, with its reason.
-- ---------------------------------------------------------------------------
create table public.moderation_actions (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  action text not null check (action in (
    'set_member_status', 'resolve_report', 'claim_report', 'decide_queue_item', 'grant_role', 'revoke_role'
  )),
  target_user_id uuid,
  report_id uuid references public.reports (id) on delete set null,
  queue_item_id uuid references public.moderation_queue (id) on delete set null,
  detail jsonb not null default '{}',
  reason text not null check (char_length(trim(reason)) > 0),
  created_at timestamptz not null default now()
);
create index moderation_actions_target_idx on public.moderation_actions (target_user_id, created_at desc);
create trigger moderation_actions_append_only before update or delete on public.moderation_actions
  for each row execute function app.append_only();

alter table public.reports enable row level security;
alter table public.moderation_queue enable row level security;
alter table public.moderation_actions enable row level security;

create policy reports_insert_own on public.reports for insert to authenticated
  with check (reporter_id = auth.uid() and app.member_status(auth.uid()) <> 'banned');
create policy reports_read on public.reports for select using (reporter_id = auth.uid() or app.is_staff());

create policy queue_read on public.moderation_queue for select using (submitted_by = auth.uid() or app.is_staff());
create policy actions_read on public.moderation_actions for select using (app.is_staff());

grant select, insert on public.reports to authenticated;
grant select on public.moderation_queue, public.moderation_actions to authenticated;
revoke insert, update, delete on public.moderation_queue, public.moderation_actions from authenticated;
revoke update, delete on public.reports from authenticated;

-- ---------------------------------------------------------------------------
-- Audited operations used by the admin centre. Each checks authority itself,
-- validates input and records who did what and why, in one transaction.
-- ---------------------------------------------------------------------------
create or replace function app.require(condition boolean, message text) returns void
language plpgsql as $$
begin
  if not condition then
    raise exception '%', message using errcode = 'insufficient_privilege';
  end if;
end $$;

create or replace function app.require_reason(reason text) returns void
language plpgsql as $$
begin
  if coalesce(char_length(trim(reason)), 0) < 3 then
    raise exception 'A reason is required' using errcode = 'check_violation';
  end if;
end $$;

-- Moderators can require approval or suspend temporarily; trusted status and bans are admin decisions.
create or replace function public.moderation_set_member_status(
  p_user uuid, p_status public.member_status, p_reason text, p_expires_at timestamptz default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  before_status public.member_status;
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require(p_user <> auth.uid(), 'You cannot change your own status');
  perform app.require(not app.holds_staff_role(p_user) or app.is_admin(), 'Only administrators can restrict staff accounts');
  perform app.require(p_status not in ('trusted', 'banned') or app.is_admin(), 'Only administrators can set trusted or banned status');
  perform app.require_reason(p_reason);
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'Expiry must be in the future' using errcode = 'check_violation';
  end if;

  select status into before_status from public.user_moderation_settings where user_id = p_user for update;
  if not found then
    raise exception 'Member not found' using errcode = 'no_data_found';
  end if;

  update public.user_moderation_settings
     set status = p_status, reason = p_reason, expires_at = p_expires_at, set_by = auth.uid()
   where user_id = p_user;

  insert into public.moderation_actions (actor_id, action, target_user_id, detail, reason)
  values (auth.uid(), 'set_member_status', p_user,
          jsonb_build_object('from', before_status, 'to', p_status, 'expires_at', p_expires_at), p_reason);
end $$;

create or replace function public.moderation_claim_report(p_report uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  update public.reports set status = 'in_review', assigned_to = auth.uid()
   where id = p_report and status = 'open';
  if not found then
    raise exception 'Report is not open' using errcode = 'check_violation';
  end if;
  insert into public.moderation_actions (actor_id, action, report_id, reason)
  values (auth.uid(), 'claim_report', p_report, 'Assigned to self');
end $$;

create or replace function public.moderation_resolve_report(
  p_report uuid, p_outcome public.report_status, p_note text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require(p_outcome in ('actioned', 'dismissed'), 'Outcome must be actioned or dismissed');
  perform app.require_reason(p_note);
  update public.reports
     set status = p_outcome, resolution_note = p_note, resolved_by = auth.uid(), resolved_at = now(),
         assigned_to = coalesce(assigned_to, auth.uid())
   where id = p_report and status in ('open', 'in_review');
  if not found then
    raise exception 'Report is already resolved' using errcode = 'check_violation';
  end if;
  insert into public.moderation_actions (actor_id, action, report_id, detail, reason)
  values (auth.uid(), 'resolve_report', p_report, jsonb_build_object('outcome', p_outcome), p_note);
end $$;

create or replace function public.moderation_decide(
  p_item uuid, p_decision public.queue_status, p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require(p_decision <> 'pending', 'Choose approve, reject or request changes');
  if p_decision in ('rejected', 'changes_requested') then
    perform app.require_reason(p_note);
  end if;
  update public.moderation_queue
     set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = p_note
   where id = p_item and status = 'pending';
  if not found then
    raise exception 'Item has already been decided' using errcode = 'check_violation';
  end if;
  insert into public.moderation_actions (actor_id, action, queue_item_id, detail, reason)
  values (auth.uid(), 'decide_queue_item', p_item, jsonb_build_object('decision', p_decision),
          coalesce(nullif(trim(p_note), ''), 'Approved'));
end $$;

create or replace function public.admin_set_role(
  p_user uuid, p_role public.app_role, p_grant boolean, p_reason text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  perform app.require(not (p_user = auth.uid() and p_role = 'admin' and not p_grant),
                      'You cannot remove your own administrator role');
  perform app.require(not (p_role = 'member' and not p_grant), 'The member role cannot be removed');
  if p_grant then
    insert into public.user_roles (user_id, role, granted_by) values (p_user, p_role, auth.uid())
    on conflict do nothing;
  else
    delete from public.user_roles where user_id = p_user and role = p_role;
  end if;
  insert into public.moderation_actions (actor_id, action, target_user_id, detail, reason)
  values (auth.uid(), case when p_grant then 'grant_role' else 'revoke_role' end, p_user,
          jsonb_build_object('role', p_role), p_reason);
end $$;

-- Launch-stage changes need the stage name typed back as confirmation and a reason.
create or replace function public.admin_set_launch_stage(
  p_stage public.launch_stage, p_confirm text, p_reason text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(p_confirm = p_stage::text, 'Type the stage name to confirm');
  perform app.require_reason(p_reason);
  update public.launch_state set stage = p_stage, changed_by = auth.uid(), changed_at = now() where id = 1;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'launch_stage_change', 'launch_state', 'singleton', jsonb_build_object('stage', p_stage), p_reason);
end $$;

create or replace function public.admin_set_maintenance(p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  update public.launch_state set maintenance_mode = p_on, changed_by = auth.uid(), changed_at = now() where id = 1;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'maintenance_change', 'launch_state', 'singleton', jsonb_build_object('maintenance_mode', p_on), p_reason);
end $$;

-- Real counts only. Interest-registry numbers are shown to administrators only.
create or replace function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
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
                            where app.member_status(user_id) in ('approval_required', 'suspended', 'banned')),
    'organisations_total', (select count(*) from organisations where deleted_at is null),
    'reports_open', (select count(*) from reports where status in ('open', 'in_review')),
    'queue_pending', (select count(*) from moderation_queue where status = 'pending'),
    'interest_total', case when app.is_admin() then (select count(*) from interest_registrations where unsubscribed_at is null) end,
    'interest_verified', case when app.is_admin() then (select count(*) from interest_registrations where verified_at is not null and unsubscribed_at is null) end
  ) into result
  from launch_state ls where ls.id = 1;
  return result;
end $$;

-- Member search. Email addresses are visible to administrators only.
create or replace function public.admin_search_members(p_query text default '', p_limit integer default 25, p_offset integer default 0)
returns table (
  id uuid, display_name text, email text, locality text, roles text[], status public.member_status,
  status_reason text, status_expires_at timestamptz, created_at timestamptz, total_count bigint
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
         app.member_status(p.id), s.reason, s.expires_at, p.created_at,
         count(*) over ()
    from profiles p
    join auth.users u on u.id = p.id
    left join locations l on l.id = p.locality_id
    left join user_moderation_settings s on s.user_id = p.id
   where q = ''
      or lower(p.display_name) like '%' || q || '%'
      or (admin and lower(u.email::text) like '%' || q || '%')
   order by p.created_at desc
   limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
end $$;

revoke execute on function public.moderation_set_member_status(uuid, public.member_status, text, timestamptz) from public, anon;
revoke execute on function public.moderation_claim_report(uuid) from public, anon;
revoke execute on function public.moderation_resolve_report(uuid, public.report_status, text) from public, anon;
revoke execute on function public.moderation_decide(uuid, public.queue_status, text) from public, anon;
revoke execute on function public.admin_set_role(uuid, public.app_role, boolean, text) from public, anon;
revoke execute on function public.admin_set_launch_stage(public.launch_stage, text, text) from public, anon;
revoke execute on function public.admin_set_maintenance(boolean, text) from public, anon;
revoke execute on function public.admin_dashboard() from public, anon;
revoke execute on function public.admin_search_members(text, integer, integer) from public, anon;
grant execute on function public.moderation_set_member_status(uuid, public.member_status, text, timestamptz) to authenticated;
grant execute on function public.moderation_claim_report(uuid) to authenticated;
grant execute on function public.moderation_resolve_report(uuid, public.report_status, text) to authenticated;
grant execute on function public.moderation_decide(uuid, public.queue_status, text) to authenticated;
grant execute on function public.admin_set_role(uuid, public.app_role, boolean, text) to authenticated;
grant execute on function public.admin_set_launch_stage(public.launch_stage, text, text) to authenticated;
grant execute on function public.admin_set_maintenance(boolean, text) to authenticated;
grant execute on function public.admin_dashboard() to authenticated;
grant execute on function public.admin_search_members(text, integer, integer) to authenticated;
grant execute on all functions in schema app to anon, authenticated;
