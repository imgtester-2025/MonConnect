-- Messages between members and the Môn Connect team (admins and moderators).
--
-- * A member can start a conversation with the team ("Contact the team") and reply in it.
-- * Staff (admin or moderator, signed in with two-factor) see every conversation in Admin → Messages,
--   reply as "the Môn Connect team", close and reopen conversations, and can start one with a member.
-- * Members never see which staff member replied; staff do, for accountability.
-- * Tables are read through RLS and changed only through the checked functions below.
-- * Notifications are in-app only (app.notify). Email and push stay off until the owner enables them.

create table public.support_threads (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id) on delete cascade,
  subject text not null check (char_length(trim(subject)) between 3 and 120),
  status text not null default 'open' check (status in ('open', 'closed')),
  started_by_staff boolean not null default false,
  last_message_at timestamptz not null default now(),
  member_read_at timestamptz,
  staff_read_at timestamptz,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now()
);
create index support_threads_member_idx on public.support_threads (member_id, last_message_at desc);
create index support_threads_status_idx on public.support_threads (status, last_message_at desc);
create trigger support_threads_origin_guard before insert or update of origin on public.support_threads
  for each row execute function app.guard_record_origin();

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.support_threads (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null,
  from_staff boolean not null,
  body text not null check (char_length(trim(body)) between 1 and 4000),
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default clock_timestamp()
);
create index support_messages_thread_idx on public.support_messages (thread_id, created_at);
create index support_messages_sender_idx on public.support_messages (sender_id, created_at desc);
create trigger support_messages_origin_guard before insert or update of origin on public.support_messages
  for each row execute function app.guard_record_origin();

alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;

create policy support_threads_read on public.support_threads for select
  using (member_id = auth.uid() or app.is_staff());
create policy support_messages_read on public.support_messages for select
  using (exists (select 1 from public.support_threads t
                 where t.id = support_messages.thread_id and (t.member_id = auth.uid() or app.is_staff())));

revoke all on public.support_threads, public.support_messages from anon, authenticated;
-- Members read their own rows; sender_id is left out so they can't see which staff member replied.
grant select (id, member_id, subject, status, started_by_staff, last_message_at, member_read_at, origin, created_at)
  on public.support_threads to authenticated;
grant select (id, thread_id, from_staff, body, origin, created_at) on public.support_messages to authenticated;

insert into public.site_settings (key, value, is_public, description) values
  ('support.max_new_threads_per_day', '3', false, 'How many new conversations a member can start with the team in a day'),
  ('support.max_messages_per_hour', '20', false, 'How many messages a member can send to the team in an hour')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Member side
-- ---------------------------------------------------------------------------
create or replace function app.support_member_rate_check() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if (select count(*) from support_messages where sender_id = auth.uid() and not from_staff
        and created_at > now() - interval '1 hour') >= app.setting_int('support.max_messages_per_hour', 20) then
    raise exception 'You''ve sent a lot of messages in the last hour. Please wait a while.' using errcode = 'check_violation';
  end if;
end $$;

create or replace function public.support_start(p_subject text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  tid uuid;
begin
  -- Suspended members can still write to the team, for example to ask about their account.
  perform app.require(auth.uid() is not null, 'Sign in to continue');
  perform app.require(char_length(trim(coalesce(p_subject, ''))) between 3 and 120, 'Add a subject of 3 to 120 characters');
  perform app.require(char_length(trim(coalesce(p_body, ''))) between 1 and 4000, 'Write a message of up to 4,000 characters');
  if (select count(*) from support_threads where member_id = auth.uid() and not started_by_staff
        and created_at > now() - interval '1 day') >= app.setting_int('support.max_new_threads_per_day', 3) then
    raise exception 'You''ve started several conversations today. Please reply in an existing one.' using errcode = 'check_violation';
  end if;
  perform app.support_member_rate_check();
  insert into support_threads (member_id, subject, member_read_at)
  values (auth.uid(), trim(p_subject), clock_timestamp()) returning id into tid;
  insert into support_messages (thread_id, sender_id, from_staff, body) values (tid, auth.uid(), false, trim(p_body));
  return tid;
end $$;

-- Replies from either side. A member's reply reopens a closed conversation.
create or replace function public.support_reply(p_thread uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  t support_threads;
  staff boolean := app.is_staff();
  mid uuid;
begin
  perform app.require(auth.uid() is not null, 'Sign in to continue');
  select * into t from support_threads where id = p_thread for update;
  perform app.require(t.id is not null and (t.member_id = auth.uid() or staff), 'Conversation not found');
  perform app.require(char_length(trim(coalesce(p_body, ''))) between 1 and 4000, 'Write a message of up to 4,000 characters');
  if t.member_id = auth.uid() then
    perform app.support_member_rate_check();
    insert into support_messages (thread_id, sender_id, from_staff, body, origin)
    values (p_thread, auth.uid(), false, trim(p_body), t.origin) returning id into mid;
    update support_threads set last_message_at = clock_timestamp(), member_read_at = clock_timestamp(), status = 'open' where id = p_thread;
  else
    insert into support_messages (thread_id, sender_id, from_staff, body, origin)
    values (p_thread, auth.uid(), true, trim(p_body), t.origin) returning id into mid;
    update support_threads set last_message_at = clock_timestamp(), staff_read_at = clock_timestamp() where id = p_thread;
    perform app.notify(t.member_id, 'support_reply', jsonb_build_object('thread_id', p_thread), 'support:' || p_thread);
  end if;
  return mid;
end $$;

create or replace function public.support_mark_read(p_thread uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from support_threads where id = p_thread and member_id = auth.uid()) then
    update support_threads set member_read_at = clock_timestamp() where id = p_thread;
  elsif app.is_staff() then
    update support_threads set staff_read_at = clock_timestamp() where id = p_thread;
  end if;
end $$;

-- The signed-in member's conversations with the team, newest first, with unread flags.
create or replace function public.support_my_threads() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'subject', t.subject, 'status', t.status, 'last_message_at', t.last_message_at,
           'origin', t.origin, 'started_by_staff', t.started_by_staff,
           'unread', exists (select 1 from support_messages m where m.thread_id = t.id and m.from_staff
                             and m.created_at > coalesce(t.member_read_at, '-infinity')))
         order by t.last_message_at desc), '[]')
  from support_threads t where t.member_id = auth.uid()
$$;

-- Unread counts for the header badge: buyer/seller messages and team replies.
create or replace function public.my_unread_messages() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'market', (select count(*) from messages m join conversations c on c.id = m.conversation_id
               where (c.buyer_id = auth.uid() or c.seller_id = auth.uid())
                 and m.sender_id is distinct from auth.uid() and m.read_at is null),
    'team', (select count(*) from support_threads t where t.member_id = auth.uid()
               and exists (select 1 from support_messages m where m.thread_id = t.id and m.from_staff
                           and m.created_at > coalesce(t.member_read_at, '-infinity'))),
    'staff', case when app.is_staff() then
               (select count(*) from support_threads t where t.status = 'open'
                  and exists (select 1 from support_messages m where m.thread_id = t.id and not m.from_staff
                              and m.created_at > coalesce(t.staff_read_at, '-infinity')))
             else 0 end)
  where auth.uid() is not null
$$;

-- ---------------------------------------------------------------------------
-- Staff side
-- ---------------------------------------------------------------------------
create or replace function public.admin_support_threads(p_status text default 'open', p_limit integer default 50)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  return coalesce((
    select jsonb_agg(row order by (row ->> 'last_message_at') desc)
    from (
      select jsonb_build_object(
        'id', t.id, 'subject', t.subject, 'status', t.status, 'last_message_at', t.last_message_at,
        'origin', t.origin, 'started_by_staff', t.started_by_staff,
        'member_id', t.member_id, 'member_name', p.display_name,
        'unread', exists (select 1 from support_messages m where m.thread_id = t.id and not m.from_staff
                          and m.created_at > coalesce(t.staff_read_at, '-infinity'))) as row
      from support_threads t join profiles p on p.id = t.member_id
      where p_status = 'all' or t.status = p_status
      order by t.last_message_at desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
    ) x), '[]');
end $$;

-- One conversation for staff, with the name of the staff member behind each reply.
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
    'member_status', app.member_status(t.member_id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'from_staff', m.from_staff, 'body', m.body, 'created_at', m.created_at,
        'sender_name', p.display_name) order by m.created_at)
      from support_messages m left join profiles p on p.id = m.sender_id where m.thread_id = t.id), '[]'));
end $$;

create or replace function public.admin_support_set_status(p_thread uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require(p_status in ('open', 'closed'), 'Unknown status');
  update support_threads set status = p_status where id = p_thread;
  perform app.require(found, 'Conversation not found');
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'support_' || p_status, 'support_threads', p_thread::text, jsonb_build_object('status', p_status));
end $$;

-- Staff start a conversation with a member (for example about a listing or their account).
create or replace function public.admin_support_start(p_member uuid, p_subject text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  tid uuid;
  member_origin public.data_origin;
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require(exists (select 1 from profiles where id = p_member), 'Member not found');
  perform app.require(char_length(trim(coalesce(p_subject, ''))) between 3 and 120, 'Add a subject of 3 to 120 characters');
  perform app.require(char_length(trim(coalesce(p_body, ''))) between 1 and 4000, 'Write a message of up to 4,000 characters');
  insert into support_threads (member_id, subject, started_by_staff, staff_read_at)
  values (p_member, trim(p_subject), true, clock_timestamp()) returning id, origin into tid, member_origin;
  insert into support_messages (thread_id, sender_id, from_staff, body, origin)
  values (tid, auth.uid(), true, trim(p_body), member_origin);
  perform app.notify(p_member, 'support_reply', jsonb_build_object('thread_id', tid), 'support:' || tid);
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'support_start', 'support_threads', tid::text, jsonb_build_object('member_id', p_member));
  return tid;
end $$;

revoke execute on function app.support_member_rate_check() from public, anon, authenticated;
revoke execute on function public.support_start(text, text), public.support_reply(uuid, text),
  public.support_mark_read(uuid), public.support_my_threads(), public.my_unread_messages(),
  public.admin_support_threads(text, integer), public.admin_support_thread(uuid),
  public.admin_support_set_status(uuid, text), public.admin_support_start(uuid, text, text) from public, anon;
grant execute on function public.support_start(text, text), public.support_reply(uuid, text),
  public.support_mark_read(uuid), public.support_my_threads(), public.my_unread_messages(),
  public.admin_support_threads(text, integer), public.admin_support_thread(uuid),
  public.admin_support_set_status(uuid, text), public.admin_support_start(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Demonstration: two fictional conversations with the team.
-- ---------------------------------------------------------------------------
create or replace function app.seed_demo_support() returns integer
language plpgsql security definer set search_path = public as $$
declare
  gwen uuid := (select id from profiles where display_name = 'Demo – Gwen');
  huw uuid := (select id from profiles where display_name = 'Demo – Huw');
  t1 uuid;
  t2 uuid;
  mid uuid;
begin
  delete from support_threads where origin = 'demo';
  if gwen is null or huw is null then return 0; end if;
  insert into support_threads (member_id, subject, last_message_at, member_read_at, staff_read_at, origin)
  values (gwen, 'Demo: Changing the name on my Puffin Pass', now() - interval '1 day', now() - interval '1 day',
          now() - interval '20 hours', 'demo') returning id into t1;
  perform app.register_demo('support_threads', t1::text);
  insert into support_messages (thread_id, sender_id, from_staff, body, created_at, origin) values
    (t1, gwen, false, 'Demo message: I spelt my surname wrong on my Puffin Pass order. Can it be changed before it''s printed?',
     now() - interval '1 day', 'demo'),
    (t1, null, true, 'Demo reply: No problem, we''ve corrected it. Your card will be posted this week.',
     now() - interval '20 hours', 'demo');
  for mid in select id from support_messages where thread_id = t1 loop
    perform app.register_demo('support_messages', mid::text);
  end loop;
  insert into support_threads (member_id, subject, last_message_at, member_read_at, origin)
  values (huw, 'Demo: Question about a Freebay listing', now() - interval '3 hours', now() - interval '3 hours', 'demo')
  returning id into t2;
  perform app.register_demo('support_threads', t2::text);
  insert into support_messages (thread_id, sender_id, from_staff, body, created_at, origin)
  values (t2, huw, false, 'Demo message: How long does a Freebay listing stay up before I need to renew it?',
          now() - interval '3 hours', 'demo') returning id into mid;
  perform app.register_demo('support_messages', mid::text);
  return 2;
end $$;
revoke execute on function app.seed_demo_support() from public, anon, authenticated;

alter function app.seed_demo_data() rename to seed_demo_before_support;
revoke execute on function app.seed_demo_before_support() from public, anon, authenticated;
create or replace function app.seed_demo_data() returns integer
language plpgsql security definer set search_path = public as $$
begin
  return app.seed_demo_before_support() + app.seed_demo_support();
end $$;
revoke execute on function app.seed_demo_data() from public, anon, authenticated;
