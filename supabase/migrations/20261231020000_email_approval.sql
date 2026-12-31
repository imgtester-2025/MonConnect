-- New members can approve themselves by proving their email address, instead of waiting for staff. The owner asked
-- for it on 31 Dec 2026. It starts off: Admin → Settings turns it on, and off again to go back to approving everyone.
-- The proof is the code that Supabase Auth emails at sign-up. Entering it (or opening the link, if the email has
-- one) is what sets email_confirmed_at, which members can't set themselves.
insert into public.feature_flags (key, enabled, description) values
  ('signups.email_approval', false, 'New accounts are approved when they confirm their email address')
on conflict (key) do nothing;
insert into public.site_settings (key, value, is_public, description) values
  ('signups.listing_codes_per_day', '10', false, 'Most listing codes emailed to one member in a day'),
  ('signups.listing_codes_all_per_day', '60', false,
   'Most listing codes emailed to everyone in a day, so that sign-up emails keep a share of the email service''s daily limit')
on conflict (key) do nothing;

-- True while a code is the only thing that has approved the account. A member of staff authenticating it ends that, and
-- with it the codes for each listing. Members can't read this column; they have select on the first three only.
alter table public.signup_approvals add column by_email boolean not null default false;

-- Only accounts still waiting, never one that staff turned down. confirmation_sent_at is empty when an address was
-- marked as confirmed without an email going out, which proves nothing, so those still wait for staff.
create or replace function app.approve_by_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not app.flag_on('signups.email_approval', false) or new.confirmation_sent_at is null then return null; end if;
  update signup_approvals set state = 'approved', by_email = true, decided_at = now()
   where user_id = new.id and state = 'waiting';
  if found then
    insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
    values (null, 'signup_approved_by_email', 'signup_approvals', new.id::text,
            jsonb_build_object('state', 'waiting'), jsonb_build_object('state', 'approved'));
  end if;
  return null;
exception when others then
  -- Confirming the address must still work; the account just waits for staff.
  raise warning 'Account not approved by email: %', sqlerrm;
  return null;
end $$;
-- Named to run before welcome_member_confirmed, so the welcome message goes to an account that is already in.
create trigger approve_by_email after update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null) execute function app.approve_by_email();
revoke execute on function app.approve_by_email() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- A code for each listing, until staff authenticate the member
-- ---------------------------------------------------------------------------
create or replace function app.needs_listing_code(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from signup_approvals where user_id = p_user and state = 'approved' and by_email)
$$;

create table public.listing_codes (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.marketplace_listings (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null,
  tries smallint not null default 0,
  expires_at timestamptz not null default now() + interval '1 hour',
  confirmed_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
create index listing_codes_listing_idx on public.listing_codes (listing_id, created_at desc);
create index listing_codes_user_idx on public.listing_codes (user_id, created_at desc);
create index listing_codes_recent_idx on public.listing_codes (created_at);
alter table public.listing_codes enable row level security;
-- Reached only through the functions below.
revoke all on public.listing_codes from anon, authenticated;

-- For the listing-code Edge Function, which makes the code, checks who is asking and sends the email.
create or replace function public.listing_code_issue(p_user uuid, p_listing uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  l marketplace_listings;
  cid uuid;
begin
  perform app.require(p_code ~ '^[0-9]{6}$', 'Bad code');
  -- One at a time, so that two requests together can't pass the limits.
  perform pg_advisory_xact_lock(hashtext('listing_codes'));
  select * into l from marketplace_listings where id = p_listing;
  if l.id is null or l.seller_id <> p_user or l.status <> 'draft' or app.member_status(p_user) in ('suspended', 'banned') then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not app.needs_listing_code(p_user)
     or exists (select 1 from listing_codes where listing_id = p_listing and confirmed_at is not null) then
    return jsonb_build_object('status', 'not_needed');
  end if;
  if exists (select 1 from listing_codes where listing_id = p_listing and created_at > now() - interval '1 minute') then
    return jsonb_build_object('status', 'too_soon');
  end if;
  if (select count(*) from listing_codes where user_id = p_user and created_at > now() - interval '1 day')
       >= app.setting_int('signups.listing_codes_per_day', 10)
     or (select count(*) from listing_codes where created_at > now() - interval '1 day')
       >= app.setting_int('signups.listing_codes_all_per_day', 60) then
    return jsonb_build_object('status', 'too_many');
  end if;
  insert into listing_codes (listing_id, user_id, code_hash) values (p_listing, p_user, app.sha256_hex(p_listing || ':' || p_code))
  returning id into cid;
  return jsonb_build_object('status', 'send', 'id', cid, 'title', l.title,
    'email', (select email from auth.users where id = p_user), 'locale', (select preferred_locale from profiles where id = p_user));
end $$;

-- An email that didn't go doesn't count, and can be asked for again at once.
create or replace function public.listing_code_failed(p_id uuid) returns void
language sql security definer set search_path = public as $$
  delete from listing_codes where id = p_id and confirmed_at is null
$$;

-- Answers rather than raising, so that a wrong try is counted. Only the newest code works, for five tries.
create or replace function public.marketplace_confirm_listing(p_listing uuid, p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  c listing_codes;
begin
  perform app.require_member();
  select * into c from listing_codes where listing_id = p_listing and user_id = auth.uid() order by created_at desc limit 1 for update;
  if c.id is null or c.confirmed_at is not null then return c.id is not null; end if;
  if c.expires_at <= now() or c.tries >= 5 then return false; end if;
  if c.code_hash = app.sha256_hex(p_listing || ':' || coalesce(p_code, '')) then
    update listing_codes set confirmed_at = now() where id = c.id;
    return true;
  end if;
  update listing_codes set tries = tries + 1 where id = c.id;
  return false;
end $$;

-- As before, plus the code.
create or replace function public.marketplace_submit_listing(p_listing uuid) returns public.listing_status
language plpgsql security definer set search_path = public as $$
declare
  l marketplace_listings;
begin
  perform app.require_member();
  select * into l from marketplace_listings where id = p_listing for update;
  perform app.require(found and l.seller_id = auth.uid(), 'Listing not found');
  perform app.require(l.status = 'draft', 'Only drafts can be submitted');
  -- The site looks for this error code, and then asks for the emailed code.
  if app.needs_listing_code(auth.uid())
     and not exists (select 1 from listing_codes where listing_id = p_listing and user_id = auth.uid() and confirmed_at is not null) then
    raise exception 'Type in the code we email you to publish this listing' using errcode = 'LC001';
  end if;
  return app.publish_or_queue(p_listing);
end $$;

-- ---------------------------------------------------------------------------
-- A reported member's new listings wait for staff until the report is dealt with
-- ---------------------------------------------------------------------------
create or replace function app.has_open_report(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from reports r
     where r.status in ('open', 'in_review')
       and (r.target_profile_id = p_user
         or exists (select 1 from marketplace_listings where id = r.target_listing_id and seller_id = p_user)
         or exists (select 1 from messages where id = r.target_message_id and sender_id = p_user)
         or exists (select 1 from reviews where id = r.target_review_id and author_id = p_user)
         or exists (select 1 from jobs where id = r.target_job_id and submitted_by = p_user)))
$$;

-- As before, plus open reports.
create or replace function app.listing_review_reasons(l public.marketplace_listings) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare
  st public.member_status := app.member_status(l.seller_id);
  cat public.categories;
  policy jsonb := coalesce(app.setting('moderation.policy'), '{}'::jsonb);
  reasons text[] := '{}';
  term text;
  haystack text := lower(l.title || ' ' || l.description);
begin
  if st in ('suspended', 'banned') then
    raise exception 'Your account cannot publish listings at the moment' using errcode = 'insufficient_privilege';
  end if;
  select * into cat from categories where id = l.category_id;
  if cat.prohibited or not cat.active then
    raise exception 'This category is not accepting listings' using errcode = 'check_violation';
  end if;
  if (select count(*) from marketplace_listings
       where seller_id = l.seller_id and id <> l.id
         and status in ('awaiting_approval', 'published', 'reserved'))
     >= app.setting_int('marketplace.max_active_listings', 20) then
    raise exception 'You have reached the limit of active listings' using errcode = 'check_violation';
  end if;

  if st = 'approval_required' then reasons := array_append(reasons, 'member_approval_required'); end if;
  if coalesce((policy ->> 'global_approval')::boolean, false) then reasons := array_append(reasons, 'global_approval'); end if;
  if coalesce((policy -> 'module_approval' ->> 'listing')::boolean, false) then
    reasons := array_append(reasons, 'module_approval:listing');
  end if;
  if cat.requires_approval then reasons := array_append(reasons, 'category_approval'); end if;

  -- Automated flags send the listing to a person; a flag is not proof of misconduct.
  if app.has_open_report(l.seller_id) then reasons := array_append(reasons, 'flag:reported'); end if;
  if haystack ~ '(https?://|www\.)' then reasons := array_append(reasons, 'flag:link'); end if;
  if exists (select 1 from marketplace_listings o
              where o.seller_id = l.seller_id and o.id <> l.id and lower(trim(o.title)) = lower(trim(l.title))
                and o.status in ('awaiting_approval', 'published', 'reserved')) then
    reasons := array_append(reasons, 'flag:duplicate');
  end if;
  for term in select jsonb_array_elements_text(coalesce(app.setting('marketplace.flagged_terms'), '[]'::jsonb)) loop
    if char_length(term) > 0 and position(lower(term) in haystack) > 0 then
      reasons := array_append(reasons, 'flag:keyword');
      exit;
    end if;
  end loop;

  -- Trusted members skip routine approval, never flags or individual restrictions.
  if st = 'trusted' then
    reasons := array(select r from unnest(reasons) r
                      where r not in ('global_approval', 'module_approval:listing', 'category_approval'));
  end if;
  return reasons;
end $$;

-- ---------------------------------------------------------------------------
-- Admin → Members → Waiting: people to approve, then people to authenticate
-- ---------------------------------------------------------------------------
create or replace function app.signups_waiting() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer from signup_approvals a join auth.users u on u.id = a.user_id
   where (a.state = 'waiting' or a.by_email) and u.email_confirmed_at is not null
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
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.by_email, x.created_at, x.id) from (
        select p.id, p.display_name, case when admin then u.email::text end as email,
               l.name_en as locality_en, l.name_cy as locality_cy, a.created_at, a.by_email
          from signup_approvals a
          join auth.users u on u.id = a.user_id
          join profiles p on p.id = a.user_id
          left join locations l on l.id = p.locality_id
         where (a.state = 'waiting' or a.by_email) and u.email_confirmed_at is not null
         order by a.by_email, a.created_at, p.id
         limit least(greatest(coalesce(p_limit, 50), 1), 200)) x), '[]'));
end $$;

-- As before, and approving someone who approved themselves authenticates them.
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
  perform app.require(a.state = 'waiting' or (p_approve and (a.state = 'declined' or a.by_email)), 'Someone has already decided this one');
  if not p_approve then
    perform app.require_reason(why);
  end if;

  update signup_approvals
     set state = case when p_approve then 'approved' else 'declined' end, reason = why, decided_by = auth.uid(), decided_at = now(), by_email = false
   where user_id = p_user;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
  values (auth.uid(), case when a.by_email then 'member_authenticated' when p_approve then 'signup_approved' else 'signup_declined' end, 'signup_approvals', p_user::text,
          jsonb_build_object('state', a.state), jsonb_build_object('state', case when p_approve then 'approved' else 'declined' end), why);

  select preferred_locale = 'cy' into welsh from profiles where id = p_user;
  if a.by_email then
    perform app.team_message(p_user,
      case when welsh then 'Mae eich cyfrif wedi''i ddilysu' else 'Your account has been authenticated' end,
      case when welsh then 'Diolch. Gallwch gyhoeddi hysbysebion nawr heb god drwy e-bost.'
           else 'Thank you. You can now publish listings without an emailed code.' end, app.default_origin());
  elsif p_approve then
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

do $$
declare
  fn text;
begin
  foreach fn in array array['app.needs_listing_code(uuid)', 'app.has_open_report(uuid)', 'public.listing_code_issue(uuid, uuid, text)',
                            'public.listing_code_failed(uuid)', 'public.marketplace_confirm_listing(uuid, text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
  end loop;
end $$;
grant execute on function public.marketplace_confirm_listing(uuid, text) to authenticated;
grant execute on function public.listing_code_issue(uuid, uuid, text), public.listing_code_failed(uuid) to service_role;
