-- A welcome message to each new member, in Messages on the site, by name and in their own language.
-- The owner asked for it on 28 Dec 2026. It goes once an account can be used: when staff approve it, or
-- when its email address is confirmed if it wasn't held. One row per member records that it has gone, so
-- nobody gets it twice. It starts off, so an administrator reads the wording before anyone is sent it.
insert into public.feature_flags (key, enabled, description) values
  ('members.welcome', false, 'Send each new member a welcome message')
on conflict (key) do nothing;

insert into public.site_settings (key, value, is_public, description) values
  ('members.welcome', jsonb_build_object(
    'subject_en', 'Welcome to Hello Anglesey, {name}',
    'body_en', E'Hello {name},\n\nThank you for joining Hello Anglesey. Your account is ready, so you can now post and message other members.\n\nThe site is new and we add to it all the time. If something isn''t working, or there''s something you''d like to see here, reply to this message and tell us.\n\nHello Anglesey',
    'subject_cy', 'Croeso i Helo Môn, {name}',
    'body_cy', E'Helo {name},\n\nDiolch am ymuno â Helo Môn. Mae eich cyfrif yn barod, felly gallwch bostio ac anfon neges at aelodau eraill nawr.\n\nMae''r wefan yn newydd ac rydym yn ychwanegu ati drwy''r amser. Os nad yw rhywbeth yn gweithio, neu os hoffech weld rhywbeth yma, atebwch y neges hon i ddweud wrthym.\n\nHelo Môn'
  ), false, 'Welcome message for new members. {name} becomes the member''s name')
on conflict (key) do nothing;

create or replace function app.check_welcome_setting() returns trigger
language plpgsql set search_path = public as $$
declare
  k text;
begin
  if new.key <> 'members.welcome' then return new; end if;
  foreach k in array array['subject_en', 'subject_cy', 'body_en', 'body_cy'] loop
    if jsonb_typeof(new.value -> k) is distinct from 'string'
       or char_length(trim(new.value ->> k)) not between 3 and (case when k like 'subject%' then 100 else 3000 end) then
      raise exception 'The welcome message needs a subject of 3 to 100 characters and a message of up to 3,000, in both languages'
        using errcode = 'check_violation';
    end if;
  end loop;
  return new;
end $$;
create trigger site_settings_welcome before insert or update on public.site_settings
  for each row execute function app.check_welcome_setting();

create table public.welcome_messages (
  user_id uuid primary key references auth.users (id) on delete cascade,
  outcome text not null check (outcome in ('sent', 'skipped')),
  thread_id uuid references public.support_threads (id) on delete set null,
  skipped_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index welcome_messages_recent_idx on public.welcome_messages (created_at desc);
alter table public.welcome_messages enable row level security;
-- Read and changed only through the functions below.
revoke all on public.welcome_messages from anon, authenticated;

-- Members who can use their account and have no record yet. Staff don't need a welcome.
create or replace function app.welcome_due(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from auth.users u join profiles p on p.id = u.id
                  where u.id = p_user and u.email_confirmed_at is not null and p.deleted_at is null)
     and not exists (select 1 from welcome_messages where user_id = p_user)
     and not app.holds_staff_role(p_user)
     and app.member_status(p_user) not in ('suspended', 'banned')
$$;

-- Someone who gave no name is 'Member', which is no way to greet anyone, so the name is left out.
create or replace function app.welcome_text(p_text text, p_name text) returns text
language sql immutable as $$
  select case when p_name = 'Member' then regexp_replace(p_text, ',?\s*\{name\}', '', 'gi')
              else regexp_replace(p_text, '\{name\}', replace(p_name, '\', '\\'), 'gi') end
$$;

-- Returns the conversation's id, so the record can point at it.
drop function app.team_message(uuid, text, text, public.data_origin);
create function app.team_message(p_member uuid, p_subject text, p_body text, p_origin public.data_origin) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  tid uuid;
begin
  insert into support_threads (member_id, subject, started_by_staff, staff_read_at, origin)
  values (p_member, left(p_subject, 120), true, clock_timestamp(), p_origin) returning id into tid;
  insert into support_messages (thread_id, sender_id, from_staff, body, origin) values (tid, null, true, p_body, p_origin);
  perform app.notify(p_member, 'support_reply', jsonb_build_object('thread_id', tid), 'support:' || tid);
  return tid;
end $$;

-- True if the message went. The record is made first, so of two calls at once only one can send. A failure
-- undoes the record and never stops the sign-up or approval that led here: the member stays due.
create or replace function app.send_welcome(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  wording jsonb;
  who profiles;
  lang text;
  tid uuid;
begin
  if not app.flag_on('members.welcome', false) or not app.welcome_due(p_user) then return false; end if;
  insert into welcome_messages (user_id, outcome) values (p_user, 'sent') on conflict (user_id) do nothing;
  if not found then return false; end if;
  select value into strict wording from site_settings where key = 'members.welcome';
  select * into strict who from profiles where id = p_user;
  lang := who.preferred_locale::text;
  tid := app.team_message(p_user, app.welcome_text(wording ->> ('subject_' || lang), who.display_name),
                          left(app.welcome_text(wording ->> ('body_' || lang), who.display_name), 4000), app.default_origin());
  update welcome_messages set thread_id = tid where user_id = p_user;
  return true;
exception when others then
  raise warning 'Welcome message not sent: %', sqlerrm;
  return false;
end $$;

create or replace function app.welcome_confirmed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform app.send_welcome(new.id);
  return null;
end $$;
-- Named to run after the triggers that make the profile and hold the account.
create trigger welcome_member after insert on auth.users
  for each row when (new.email_confirmed_at is not null) execute function app.welcome_confirmed();
create trigger welcome_member_confirmed after update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null) execute function app.welcome_confirmed();

-- As before, but a member who gets the welcome message isn't also sent the short approval one.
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
    if not app.send_welcome(p_user) then
      perform app.team_message(p_user,
        case when welsh then 'Mae eich cyfrif wedi''i gymeradwyo' else 'Your account has been approved' end,
        case when welsh then 'Croeso. Gallwch bostio ac anfon neges at aelodau eraill nawr.'
             else 'Welcome. You can now post and message other members.' end, app.default_origin());
    end if;
  else
    perform app.team_message(p_user,
      case when welsh then 'Doedd dim modd i ni gymeradwyo eich cyfrif' else 'We couldn''t approve your account' end,
      case when welsh then format(E'Y rheswm: %s\n\nOs ydych yn meddwl bod hyn yn anghywir, atebwch y neges hon.', why)
           else format(E'The reason: %s\n\nIf you think this is wrong, reply to this message.', why) end, app.default_origin());
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Admin → Members → Welcome message
-- ---------------------------------------------------------------------------
create or replace function public.admin_welcome() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return jsonb_build_object(
    'enabled', app.flag_on('members.welcome', false),
    'wording', (select value from site_settings where key = 'members.welcome'),
    'due_total', (select count(*) from profiles where app.welcome_due(id)),
    -- "written_at" is when a member of staff last wrote to them by hand, in case they have been welcomed already.
    'due', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id) from (
        select p.id, p.display_name, p.created_at,
               (select max(m.created_at) from support_messages m join support_threads t on t.id = m.thread_id
                 where t.member_id = p.id and m.from_staff and m.sender_id is not null) as written_at
          from profiles p where app.welcome_due(p.id) order by p.created_at, p.id limit 100) x), '[]'),
    'done_total', (select count(*) from welcome_messages),
    'done', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id) from (
        select p.id, p.display_name, w.outcome, w.created_at, coalesce(t.member_read_at >= w.created_at, false) as read
          from welcome_messages w join profiles p on p.id = w.user_id left join support_threads t on t.id = w.thread_id
         order by w.created_at desc, p.id limit 100) x), '[]'));
end $$;

-- Switching on sends to everyone who is due, and so does calling it again while on. Returns how many went.
create or replace function public.admin_set_welcome(p_enabled boolean) returns integer
language plpgsql security definer set search_path = public as $$
declare
  sent integer := 0;
  member uuid;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(p_enabled is not null, 'Choose on or off');
  update feature_flags set enabled = p_enabled where key = 'members.welcome' and enabled <> p_enabled;
  if p_enabled then
    for member in select id from profiles where app.welcome_due(id) order by created_at loop
      if app.send_welcome(member) then sent := sent + 1; end if;
    end loop;
  end if;
  return sent;
end $$;

-- For someone who has been welcomed another way.
create or replace function public.admin_skip_welcome(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(app.welcome_due(p_user), 'This member isn''t waiting for a welcome message');
  insert into welcome_messages (user_id, outcome, skipped_by) values (p_user, 'skipped', auth.uid()) on conflict (user_id) do nothing;
end $$;

do $$
declare
  fn text;
begin
  foreach fn in array array['app.check_welcome_setting()', 'app.welcome_due(uuid)', 'app.welcome_text(text, text)', 'app.send_welcome(uuid)',
                            'app.welcome_confirmed()', 'app.team_message(uuid, text, text, public.data_origin)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
  end loop;
  foreach fn in array array['public.admin_welcome()', 'public.admin_set_welcome(boolean)', 'public.admin_skip_welcome(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;
