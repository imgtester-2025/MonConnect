-- The moderation bot: checks members' posts as they are sent in, blocks clear breaches and keeps
-- a three-strike record against the account.
--
-- * Word rules (moderation_rules) run inside the database at the moment of posting, so they can't
--   be skipped. A 'block' rule refuses the post and gives a strike; a 'hold' rule sends the post
--   to a person, with no strike.
-- * An optional AI check reads listings' wording and photos in the moderate-content Edge Function.
--   The listing waits, unseen, until the answer comes back. It is off until an administrator turns
--   it on, and stops for the month at a set number of checks.
-- * Strikes belong to the account, not the display name. By default the second puts the member's
--   posts on approval and the third bans them. One post gives at most one strike a day, and a
--   strike only counts for something posted after the member was told about the last one.
-- * Automatic decisions can always be put to a person (UK GDPR Articles 22A to 22D, and the
--   complaints duty in section 21 of the Online Safety Act 2023): members ask for a review and an
--   administrator decides. Nothing here lets the bot decide a review.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
insert into public.site_settings (key, value, is_public, description) values
  ('moderation.bot.mode', '"on"', false, 'Moderation bot: off, suggest (everything it would block goes to a person, no strikes) or on'),
  ('moderation.bot.approval_at', '2', false, 'Strikes at which a member''s posts wait for approval'),
  ('moderation.bot.ban_at', '3', false, 'Strikes at which a member is banned'),
  ('moderation.bot.strike_days', '365', false, 'Days a strike counts for (0 means for good)'),
  ('moderation.bot.photos_without_ai', '"hold"', false, 'Listings with photos while the AI check is off or has reached its limit: hold (a person looks) or publish'),
  ('moderation.ai.enabled', 'false', false, 'AI check of listings'' wording and photos'),
  ('moderation.ai.model', '"claude-opus-5-6"', false, 'Claude model used for the AI check'),
  ('moderation.ai.monthly_checks', '500', false, 'Most AI checks in a calendar month')
on conflict (key) do nothing;

-- The privacy notice and terms now cover automatic checks, strikes and reviews.
update public.site_settings set value = '"2026-12-24"' where key = 'legal.terms_version';

create table public.moderation_rules (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('sexual', 'swearing', 'weapons', 'drugs', 'animals', 'scams', 'child_safety')),
  action text not null check (action in ('block', 'hold')),
  label text not null check (char_length(trim(label)) between 2 and 120),
  -- PostgreSQL regular expressions, matched against lower-case text without accents.
  pattern text not null check (char_length(pattern) between 2 and 4000),
  -- Innocent wording that is taken out before the pattern is tried.
  unless text check (char_length(unless) <= 4000),
  -- Content the rule applies to; null for all of it.
  kinds text[] check (kinds <@ array['listing', 'event', 'review', 'name', 'business']),
  active boolean not null default true,
  built_in boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (category, label)
);
create trigger moderation_rules_touch before update on public.moderation_rules
  for each row execute function app.touch_updated_at();
create trigger moderation_rules_audit after insert or update or delete on public.moderation_rules
  for each row execute function app.write_audit();

-- ---------------------------------------------------------------------------
-- What the bot decided, and strikes
-- ---------------------------------------------------------------------------
create table public.moderation_bot_decisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete cascade,
  content_kind text not null check (content_kind in ('listing', 'event', 'review')),
  listing_id uuid references public.marketplace_listings (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  review_id uuid references public.reviews (id) on delete set null,
  target_key text not null,
  title text not null default '',
  excerpt text not null default '',
  content_hash text not null,
  source text not null check (source in ('rules', 'ai', 'staff')),
  outcome text not null check (outcome in ('passed', 'held', 'would_block', 'blocked')),
  category text,
  matched text[] not null default '{}',
  note_en text,
  note_cy text,
  -- A person has looked at exactly this wording and allowed it, so the bot leaves it alone.
  cleared boolean not null default false,
  overruled_at timestamptz,
  overruled_by uuid references auth.users (id) on delete set null,
  overruled_note text,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now()
);
create index moderation_bot_decisions_recent_idx on public.moderation_bot_decisions (created_at desc);
create index moderation_bot_decisions_hash_idx on public.moderation_bot_decisions (user_id, content_hash);
create index moderation_bot_decisions_listing_idx on public.moderation_bot_decisions (listing_id, created_at desc);
create trigger moderation_bot_decisions_origin_guard before insert or update of origin on public.moderation_bot_decisions
  for each row execute function app.guard_record_origin();

create table public.moderation_strikes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  decision_id uuid references public.moderation_bot_decisions (id) on delete set null,
  category text not null,
  target_key text not null,
  title text not null default '',
  -- Null when the bot gave it.
  given_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  removed_at timestamptz,
  removed_by uuid references auth.users (id) on delete set null,
  removed_reason text,
  appeal text check (char_length(appeal) between 3 and 2000),
  appealed_at timestamptz,
  appeal_decision text check (appeal_decision in ('kept', 'removed')),
  appeal_note text,
  appeal_decided_at timestamptz,
  appeal_decided_by uuid references auth.users (id) on delete set null,
  origin public.data_origin not null default app.default_origin()
);
create index moderation_strikes_user_idx on public.moderation_strikes (user_id, created_at desc);
create index moderation_strikes_appeals_idx on public.moderation_strikes (appealed_at) where appealed_at is not null and appeal_decision is null;
create trigger moderation_strikes_origin_guard before insert or update of origin on public.moderation_strikes
  for each row execute function app.guard_record_origin();
create trigger moderation_strikes_audit after insert or update or delete on public.moderation_strikes
  for each row execute function app.write_audit();

-- Listings waiting for the AI check, and how much it has been used.
create table public.moderation_ai_jobs (
  listing_id uuid primary key references public.marketplace_listings (id) on delete cascade,
  submitted_at timestamptz not null default now(),
  claimed_at timestamptz,
  attempts integer not null default 0
);
create table public.moderation_ai_usage (
  month date primary key,
  checks integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0
);

alter table public.moderation_rules enable row level security;
alter table public.moderation_bot_decisions enable row level security;
alter table public.moderation_strikes enable row level security;
alter table public.moderation_ai_jobs enable row level security;
alter table public.moderation_ai_usage enable row level security;
create policy moderation_rules_read on public.moderation_rules for select using (app.is_staff());
create policy moderation_bot_decisions_read on public.moderation_bot_decisions for select using (app.is_staff());
create policy moderation_strikes_read on public.moderation_strikes for select using (app.is_staff());
create policy moderation_ai_usage_read on public.moderation_ai_usage for select using (app.is_admin());
revoke all on public.moderation_rules, public.moderation_bot_decisions, public.moderation_strikes,
  public.moderation_ai_jobs, public.moderation_ai_usage from anon, authenticated;
-- Members see their own record through my_moderation(). Everything changes through the functions below.
grant select on public.moderation_rules, public.moderation_bot_decisions, public.moderation_strikes,
  public.moderation_ai_usage to authenticated;

alter table public.moderation_queue add column bot_note text;

-- Remembers a status the bot set, and the one it replaced, so that removing a strike can undo it.
-- A change by a person always wins: it clears the mark.
alter table public.user_moderation_settings
  add column set_by_bot boolean not null default false,
  add column status_before_bot public.member_status;
create or replace function app.moderation_settings_by() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('app.strike_change', true), '') <> 'on' then
    new.set_by_bot := false;
    new.status_before_bot := null;
  end if;
  return new;
end $$;
create trigger user_moderation_settings_by before update on public.user_moderation_settings
  for each row execute function app.moderation_settings_by();

-- ---------------------------------------------------------------------------
-- Reading text
-- ---------------------------------------------------------------------------
create or replace function app.bot_mode() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(app.setting('moderation.bot.mode') #>> '{}', 'off')
$$;

-- Lower case, no accents, no invisible characters, single spaces.
create or replace function app.bot_text(p text) returns text
language sql immutable as $$
  select regexp_replace(
    translate(
      regexp_replace(normalize(lower(normalize(coalesce(p, ''), nfkc)), nfd), '[\u0300-\u036f\u00ad\u200b-\u200f\u2060\ufeff]', '', 'g'),
      '’‘`´', ''''''''''),
    '\s+', ' ', 'g')
$$;

create or replace function app.bot_scan(p_text text, p_kind text)
returns table (category text, action text, label text, matched text)
language sql stable security definer set search_path = public as $$
  select r.category, r.action, r.label, trim(m.found)
    from (select app.bot_text(p_text) as body) t
    cross join moderation_rules r
    cross join lateral (
      select substring(case when r.unless is null then t.body else regexp_replace(t.body, r.unless, ' xx ', 'g') end
                       from '(' || r.pattern || ')') as found
    ) m
   where r.active and (r.kinds is null or p_kind = any (r.kinds)) and m.found is not null
   order by (r.category = 'child_safety') desc, (r.action = 'block') desc, r.category, r.label
$$;

create or replace function app.text_hash(p_title text, p_body text) returns text
language sql immutable as $$ select 't:' || md5(coalesce(p_title, '') || chr(10) || coalesce(p_body, '')) $$;

-- Wording and photos together: what the AI check, or a person, actually looked at.
create or replace function app.listing_hash(l public.marketplace_listings) returns text
language sql stable security definer set search_path = public as $$
  select 'f:' || md5(l.title || chr(10) || l.description || chr(10)
                     || coalesce((select string_agg(storage_path, ',' order by storage_path) from listing_images where listing_id = l.id), ''))
$$;

create or replace function app.bot_cleared(p_user uuid, p_hash text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from moderation_bot_decisions
                  where user_id = p_user and content_hash = p_hash
                    and (cleared or (source in ('ai', 'staff') and outcome = 'passed')))
$$;

-- ---------------------------------------------------------------------------
-- Strikes
-- ---------------------------------------------------------------------------
create or replace function app.active_strikes(p_user uuid) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from moderation_strikes
   where user_id = p_user and removed_at is null and (expires_at is null or expires_at > now())
$$;

-- Brings the member's posting status into line with their strikes. When a strike is taken away,
-- only a status the bot itself set is eased.
create or replace function app.sync_strike_status(p_user uuid, p_removed boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  s user_moderation_settings;
  current_status member_status := app.member_status(p_user);
  n integer := app.active_strikes(p_user);
  hold_at integer := app.setting_int('moderation.bot.approval_at', 2);
  ban_at integer := app.setting_int('moderation.bot.ban_at', 3);
  want member_status;
  before member_status;
  ends timestamptz;
begin
  select * into s from user_moderation_settings where user_id = p_user for update;
  if not found or (p_removed and not s.set_by_bot) then
    return;
  end if;
  before := case when s.set_by_bot then s.status_before_bot else current_status end;
  if n >= ban_at then
    want := 'banned';
  elsif n >= hold_at then
    want := 'approval_required';
    -- Eases by itself once enough strikes have run out.
    select expires_at into ends from moderation_strikes
     where user_id = p_user and removed_at is null and (expires_at is null or expires_at > now())
     order by expires_at desc nulls first offset hold_at - 1 limit 1;
  end if;

  perform set_config('app.strike_change', 'on', true);
  if want is null then
    if s.set_by_bot then
      update user_moderation_settings
         set status = coalesce(before, 'active'), expires_at = null, set_by = null, set_by_bot = false, status_before_bot = null,
             reason = case when coalesce(before, 'active') in ('active', 'trusted') then null else 'As before the bot''s strikes' end
       where user_id = p_user;
    end if;
  elsif want = 'banned' or s.set_by_bot or current_status in ('active', 'trusted') then
    if s.status <> want or s.expires_at is distinct from ends then
      update user_moderation_settings
         set status = want, expires_at = ends, set_by = null, set_by_bot = true, status_before_bot = before,
             reason = format('%s active strikes', n)
       where user_id = p_user;
    end if;
  end if;
  perform set_config('app.strike_change', '', true);
end $$;

-- Tells the member in their messages, in their own language, what happened and how to have it looked at.
create or replace function app.tell_about_strike(p_strike uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  k moderation_strikes;
  welsh boolean;
  n integer;
  hold_at integer := app.setting_int('moderation.bot.approval_at', 2);
  ban_at integer := app.setting_int('moderation.bot.ban_at', 3);
  what text;
  now_text text;
  tid uuid;
begin
  select * into k from moderation_strikes where id = p_strike;
  select preferred_locale = 'cy' into welsh from profiles where id = k.user_id;
  n := app.active_strikes(k.user_id);
  if welsh then
    what := case k.category when 'sexual' then 'cynnwys rhywiol' when 'swearing' then 'rhegi neu iaith sarhaus' when 'weapons' then 'arfau'
                            when 'drugs' then 'cyffuriau neu feddyginiaethau' when 'animals' then 'anifeiliaid byw' else 'twyll posibl' end;
    now_text := case when n >= ban_at then 'Mae eich cyfrif wedi''i wahardd, felly ni allwch bostio na gyrru negeseuon at aelodau.'
                     when n >= hold_at then 'O hyn ymlaen, bydd eich postiadau''n aros am gymeradwyaeth cyn ymddangos.'
                     else format('Rhybudd yw hwn. Ar ôl %s rhybudd bydd eich postiadau''n aros am gymeradwyaeth, ac ar ôl %s bydd eich cyfrif yn cael ei wahardd.', hold_at, ban_at) end;
  else
    what := case k.category when 'sexual' then 'sexual content' when 'swearing' then 'swearing or abusive language' when 'weapons' then 'weapons'
                            when 'drugs' then 'drugs or medicines' when 'animals' then 'live animals' else 'a possible scam' end;
    now_text := case when n >= ban_at then 'Your account is now banned, so you can''t post or message members.'
                     when n >= hold_at then 'From now on, your posts will wait for approval before they appear.'
                     else format('This is a warning. At %s strikes your posts wait for approval, and at %s your account is banned.', hold_at, ban_at) end;
  end if;
  insert into support_threads (member_id, subject, status, started_by_staff, origin)
  values (k.user_id, case when welsh then format('Rhybudd %s o %s ar eich cyfrif', n, ban_at) else format('Strike %s of %s on your account', n, ban_at) end,
          'closed', true, k.origin) returning id into tid;
  insert into support_messages (thread_id, sender_id, from_staff, body, origin)
  values (tid, null, true,
    case when welsh then
      format('Ni chafodd "%s" ei gyhoeddi oherwydd: %s.', k.title, what)
      || case when k.given_by is null then ' Penderfyniad awtomatig oedd hwn.' else ' Person wnaeth y penderfyniad hwn.' end
      || E'\n\n' || now_text || E'\n\n'
      || 'Os ydych yn meddwl bod hyn yn anghywir, ewch i''ch cyfrif a dewis "Gofyn am adolygiad". Bydd person yn edrych arno ac yn ateb o fewn mis.'
    else
      format('"%s" wasn''t published because of: %s.', k.title, what)
      || case when k.given_by is null then ' This was an automatic decision.' else ' A person made this decision.' end
      || E'\n\n' || now_text || E'\n\n'
      || 'If you think this is wrong, go to your account and choose "Ask for a review". A person will look at it and answer within a month.'
    end, k.origin);
end $$;

-- Gives a strike unless it would be unfair to: staff, a post that already had one today, or
-- something sent before the member was told about their last one. Returns whether it was given.
create or replace function app.give_strike(
  p_user uuid, p_category text, p_decision uuid, p_target_key text, p_title text, p_submitted timestamptz,
  p_origin public.data_origin, p_by uuid default null
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  days integer := app.setting_int('moderation.bot.strike_days', 365);
  sid uuid;
begin
  if p_user is null or app.holds_staff_role(p_user) then
    return false;
  end if;
  perform 1 from user_moderation_settings where user_id = p_user for update;
  if exists (select 1 from moderation_strikes
              where user_id = p_user and removed_at is null
                and ((target_key = p_target_key and created_at > now() - interval '24 hours') or created_at > p_submitted)) then
    return false;
  end if;
  insert into moderation_strikes (user_id, decision_id, category, target_key, title, given_by, expires_at, origin)
  values (p_user, p_decision, p_category, p_target_key, p_title, p_by,
          case when days > 0 then now() + make_interval(days => days) end, p_origin) returning id into sid;
  perform app.sync_strike_status(p_user);
  perform app.tell_about_strike(sid);
  return true;
end $$;

-- ---------------------------------------------------------------------------
-- The check itself
-- ---------------------------------------------------------------------------
create type app.bot_verdict as (outcome text, category text, holds text[], note text, decision uuid);

create or replace function app.bot_review(
  p_kind text, p_target_key text, p_user uuid, p_title text, p_body text, p_origin public.data_origin,
  p_listing uuid default null
) returns app.bot_verdict
language plpgsql security definer set search_path = public as $$
declare
  mode text := app.bot_mode();
  hash text := app.text_hash(p_title, p_body);
  v app.bot_verdict;
  hits record;
  found_words text[];
begin
  v.outcome := 'passed';
  v.holds := '{}';
  -- Checks that found nothing are kept for 90 days, as the privacy notice says.
  delete from moderation_bot_decisions where outcome = 'passed' and not cleared and created_at < now() - interval '90 days';
  if mode = 'off' or app.bot_cleared(p_user, hash) then
    return v;
  end if;
  -- Title and body are read apart, so that words can't join up across the gap.
  select array_agg(distinct x.category) filter (where x.action = 'hold') as holds,
         (array_agg(x.category order by x.rn) filter (where x.action = 'block'))[1] as blocked,
         bool_or(x.category = 'child_safety') as child,
         array_agg(distinct x.matched) as words
    into hits
    from (select s.*, row_number() over () rn
            from (select * from app.bot_scan(coalesce(p_title, '') || E'\n.\n' || coalesce(p_body, ''), p_kind)) s) x;
  found_words := coalesce(hits.words, '{}');
  if hits.child then
    -- Never decided by the bot, and never a strike: it goes to a person, unseen by anyone else.
    v.outcome := 'held'; v.category := 'child_safety'; v.holds := array['bot:child_safety'];
  elsif hits.blocked is not null then
    v.category := hits.blocked;
    v.outcome := case when mode = 'on' then 'blocked' else 'would_block' end;
    if mode <> 'on' then v.holds := array['bot_suggests:' || hits.blocked]; end if;
  elsif hits.holds is not null then
    v.outcome := 'held'; v.category := hits.holds[1];
    v.holds := array(select 'bot:' || h from unnest(hits.holds) h);
  end if;
  v.note := nullif(array_to_string(found_words, ', '), '');
  insert into moderation_bot_decisions (user_id, content_kind, listing_id, target_key, title, excerpt, content_hash, source, outcome, category, matched, origin)
  values (p_user, p_kind, p_listing, p_target_key, left(coalesce(nullif(trim(p_title), ''), p_body, ''), 120), left(coalesce(p_body, ''), 500), hash, 'rules',
          v.outcome, v.category, found_words, p_origin)
  returning id into v.decision;
  if v.outcome = 'blocked' then
    perform app.give_strike(p_user, v.category, v.decision, p_target_key, left(coalesce(nullif(trim(p_title), ''), p_body, ''), 120), now(), p_origin);
  end if;
  return v;
end $$;

-- A post with bad language can be put right and sent again. The rest can't.
create or replace function app.blocked_status(p_category text) returns public.listing_status
language sql immutable as $$ select case when p_category = 'swearing' then 'draft' else 'rejected' end::public.listing_status $$;

-- For short text that is refused on the spot: names, photo captions, business pages, review replies.
create or replace function app.refuse_wording(p_text text, p_kind text) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  word text;
begin
  if app.bot_mode() <> 'on' or app.holds_staff_role(auth.uid()) then
    return;
  end if;
  select matched into word from app.bot_scan(p_text, p_kind) where category in ('swearing', 'sexual') and action = 'block' limit 1;
  if word is not null then
    raise exception 'Please take out the wording we don''t allow: %', word using errcode = 'check_violation';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Listings
-- ---------------------------------------------------------------------------
create or replace function app.ai_on() returns boolean
language sql stable security definer set search_path = public as $$
  select app.bot_mode() <> 'off' and coalesce((app.setting('moderation.ai.enabled'))::text, 'false') = 'true'
$$;

create or replace function app.photos_need_person(l public.marketplace_listings) returns boolean
language sql stable security definer set search_path = public as $$
  select app.bot_mode() <> 'off'
     and coalesce(app.setting('moderation.bot.photos_without_ai') #>> '{}', 'hold') = 'hold'
     and app.member_status(l.seller_id) <> 'trusted' and not app.holds_staff_role(l.seller_id)
     and exists (select 1 from listing_images where listing_id = l.id)
$$;

-- A new account using a banned member's name is worth a look before its first listing appears.
-- Two people can share a name, so it is only ever a flag.
create or replace function app.shares_banned_name(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.bot_mode() <> 'off'
     and not exists (select 1 from marketplace_listings where seller_id = p_user and published_at is not null)
     and exists (select 1 from profiles me join profiles p on p.id <> me.id and app.bot_text(p.display_name) = app.bot_text(me.display_name)
                  join user_moderation_settings s on s.user_id = p.id and s.status = 'banned'
                 where me.id = p_user and app.bot_text(me.display_name) not in ('member', 'aelod'))
$$;

create or replace function app.listing_publish(p_listing uuid) returns void
language sql security definer set search_path = public as $$
  delete from moderation_ai_jobs where listing_id = p_listing;
  update marketplace_listings
     set status = 'published', published_at = coalesce(published_at, now()), moderation_reasons = '{}', moderation_note = null,
         expires_at = now() + make_interval(days => app.setting_int('marketplace.default_expiry_days', 30))
   where id = p_listing
$$;

create or replace function app.listing_hold(p_listing uuid, p_reasons text[], p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from moderation_ai_jobs where listing_id = p_listing;
  delete from moderation_queue where listing_id = p_listing and status = 'pending';
  update marketplace_listings set status = 'awaiting_approval', moderation_reasons = p_reasons where id = p_listing;
  -- A listing that was live is queued by app.sync_listing_queue as its status changes.
  if exists (select 1 from moderation_queue where listing_id = p_listing and status = 'pending') then
    update moderation_queue set bot_note = p_note where listing_id = p_listing and status = 'pending';
  else
    insert into moderation_queue (content_kind, listing_id, submitted_by, reasons, bot_note, origin)
    select 'listing', id, seller_id, p_reasons, p_note, origin from marketplace_listings where id = p_listing;
  end if;
end $$;

create or replace function app.listing_block(p_listing uuid, p_category text) returns public.listing_status
language plpgsql security definer set search_path = public as $$
begin
  delete from moderation_ai_jobs where listing_id = p_listing;
  delete from moderation_queue where listing_id = p_listing and status = 'pending';
  update marketplace_listings set status = app.blocked_status(p_category), moderation_reasons = array['bot:' || p_category], moderation_note = null
   where id = p_listing;
  return app.blocked_status(p_category);
end $$;

-- 'checking' listings wait for the AI check, not for a person, so they stay out of the queue.
create or replace function app.sync_listing_queue() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'awaiting_approval' and old.status in ('published', 'reserved') and not ('bot:checking' = any (new.moderation_reasons)) then
    insert into moderation_queue (content_kind, listing_id, submitted_by, reasons, bot_note, origin)
    values ('listing', new.id, new.seller_id, array_append(new.moderation_reasons, 'edited_after_publication'),
            (select nullif(array_to_string(matched, ', '), '') from moderation_bot_decisions
              where listing_id = new.id and outcome in ('held', 'would_block') and created_at >= now() order by created_at desc limit 1), new.origin);
  elsif old.status = 'awaiting_approval' and new.status = 'withdrawn' then
    delete from moderation_queue where listing_id = new.id and status = 'pending';
    delete from moderation_ai_jobs where listing_id = new.id;
  end if;
  return null;
end $$;

create or replace function app.publish_or_queue(p_listing uuid) returns public.listing_status
language plpgsql security definer set search_path = public as $$
declare
  l marketplace_listings;
  reasons text[];
  v app.bot_verdict;
begin
  select * into l from marketplace_listings where id = p_listing for update;
  reasons := app.listing_review_reasons(l);
  v := app.bot_review('listing', 'listing:' || l.id, l.seller_id, l.title, l.description, l.origin, l.id);
  if v.outcome = 'blocked' then
    return app.listing_block(p_listing, v.category);
  end if;
  reasons := reasons || v.holds;
  if app.shares_banned_name(l.seller_id) then reasons := array_append(reasons, 'flag:banned_name'); end if;
  if cardinality(reasons) = 0 and not app.bot_cleared(l.seller_id, app.listing_hash(l)) then
    if app.ai_on() then
      update marketplace_listings set status = 'awaiting_approval', moderation_reasons = '{bot:checking}' where id = p_listing;
      insert into moderation_ai_jobs (listing_id) values (p_listing)
      on conflict (listing_id) do update set submitted_at = now(), claimed_at = null, attempts = 0;
      return 'awaiting_approval';
    elsif app.photos_need_person(l) then
      reasons := array['bot:photos'];
    end if;
  end if;
  if cardinality(reasons) > 0 then
    perform app.listing_hold(p_listing, reasons, v.note);
    return 'awaiting_approval';
  end if;
  perform app.listing_publish(p_listing);
  return 'published';
end $$;

-- A member rewording a listing that is live or waiting. Runs after listings_guard (by name).
create or replace function app.bot_check_edit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v app.bot_verdict;
begin
  if auth.uid() is distinct from new.seller_id or new.status not in ('awaiting_approval', 'published', 'reserved') then
    return new;
  end if;
  v := app.bot_review('listing', 'listing:' || new.id, new.seller_id, new.title, new.description, new.origin, new.id);
  if v.outcome = 'blocked' then
    delete from moderation_ai_jobs where listing_id = new.id;
    delete from moderation_queue where listing_id = new.id and status = 'pending';
    new.status := app.blocked_status(v.category);
    new.moderation_reasons := array['bot:' || v.category];
    new.moderation_note := null;
  elsif cardinality(v.holds) > 0 then
    if old.status = 'awaiting_approval' then
      delete from moderation_ai_jobs where listing_id = new.id;
      new.moderation_reasons := array(select distinct r from unnest(new.moderation_reasons || v.holds) r where r <> 'bot:checking');
      delete from moderation_queue where listing_id = new.id and status = 'pending';
      insert into moderation_queue (content_kind, listing_id, submitted_by, reasons, bot_note, origin)
      values ('listing', new.id, new.seller_id, new.moderation_reasons, v.note, new.origin);
    else
      new.moderation_reasons := case when new.status = 'awaiting_approval' then new.moderation_reasons else '{}' end || v.holds;
      new.status := 'awaiting_approval';
    end if;
  elsif new.status in ('published', 'reserved') and app.ai_on() and not app.bot_cleared(new.seller_id, app.listing_hash(new)) then
    new.status := 'awaiting_approval';
    new.moderation_reasons := '{bot:checking}';
    insert into moderation_ai_jobs (listing_id) values (new.id)
    on conflict (listing_id) do update set submitted_at = now(), claimed_at = null, attempts = 0;
  end if;
  return new;
end $$;
create trigger listings_guard_bot before update on public.marketplace_listings
  for each row when (old.status in ('awaiting_approval', 'published', 'reserved')
                     and (new.title is distinct from old.title or new.description is distinct from old.description))
  execute function app.bot_check_edit();

-- Photos added to a live listing are looked at too.
create or replace function app.bot_check_photo() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  l marketplace_listings;
begin
  select * into l from marketplace_listings where id = new.listing_id for update;
  if auth.uid() is distinct from l.seller_id or l.status not in ('published', 'reserved') then
    return null;
  end if;
  if app.ai_on() then
    update marketplace_listings set status = 'awaiting_approval', moderation_reasons = '{bot:checking}' where id = l.id;
    insert into moderation_ai_jobs (listing_id) values (l.id)
    on conflict (listing_id) do update set submitted_at = now(), claimed_at = null, attempts = 0;
  elsif app.photos_need_person(l) then
    perform app.listing_hold(l.id, array['bot:photos']);
  end if;
  return null;
end $$;
create trigger listing_images_bot after insert on public.listing_images
  for each row execute function app.bot_check_photo();

create or replace function app.bot_check_caption() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.alt_text is not null then perform app.refuse_wording(new.alt_text, 'listing'); end if;
  return new;
end $$;
create trigger listing_images_caption before insert or update of alt_text on public.listing_images
  for each row execute function app.bot_check_caption();

-- A photo's file can't be swapped once a listing uses it.
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    execute 'drop policy if exists listing_images_upload on storage.objects';
    execute $p$create policy listing_images_upload on storage.objects for insert to authenticated
      with check (bucket_id = 'listing-images' and (storage.foldername(name))[1] = auth.uid()::text
                  and not exists (select 1 from public.listing_images i where i.storage_path = name))$p$;
  end if;
end $$;

-- Banned members' listings and events are hidden, and come back if the ban is lifted.
drop policy listings_read on public.marketplace_listings;
create policy listings_read on public.marketplace_listings for select using (
  (status in ('published', 'reserved') and (expires_at is null or expires_at > now()) and app.member_status(seller_id) <> 'banned')
  or seller_id = auth.uid()
  or app.is_staff()
  or app.has_conversation_about(id)
);
drop policy events_read on public.events;
create policy events_read on public.events for select
  using ((moderation = 'published' and (submitted_by is null or app.member_status(submitted_by) <> 'banned'))
         or (submitted_by = auth.uid() and moderation <> 'removed') or app.is_staff());

-- A person approving something clears that exact wording (and those photos) with the bot.
create or replace function app.bot_note_approval() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  l marketplace_listings;
begin
  update moderation_bot_decisions set cleared = true
   where outcome <> 'passed'
     and ((new.listing_id is not null and listing_id = new.listing_id
           and content_hash = (select app.text_hash(title, description) from marketplace_listings where id = new.listing_id))
          or (new.event_id is not null and event_id = new.event_id)
          or (new.review_id is not null and review_id = new.review_id));
  if new.listing_id is not null then
    select * into l from marketplace_listings where id = new.listing_id;
    insert into moderation_bot_decisions (user_id, content_kind, listing_id, target_key, title, excerpt, content_hash, source, outcome, cleared, origin)
    values (l.seller_id, 'listing', l.id, 'listing:' || l.id, left(l.title, 120), left(l.description, 500), app.listing_hash(l), 'staff', 'passed', true, l.origin);
  end if;
  return null;
end $$;
create trigger moderation_queue_approved after update on public.moderation_queue
  for each row when (new.status = 'approved' and old.status = 'pending') execute function app.bot_note_approval();

-- ---------------------------------------------------------------------------
-- Events and reviews: the checked functions move behind a wrapper that asks the bot first.
-- What the bot holds is passed along in app.bot_hold for the length of the call.
-- ---------------------------------------------------------------------------
create or replace function app.bot_holds() returns text[]
language sql stable as $$ select coalesce(string_to_array(nullif(current_setting('app.bot_hold', true), ''), ','), '{}') $$;

alter function app.event_review_reasons(public.events) rename to event_policy_reasons;
create or replace function app.event_review_reasons(e public.events) returns text[]
language sql stable security definer set search_path = public as $$ select app.event_policy_reasons(e) || app.bot_holds() $$;

alter function public.event_save(uuid, jsonb) set schema app;
revoke execute on function app.event_save(uuid, jsonb) from public, anon, authenticated;
create or replace function public.event_save(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v app.bot_verdict;
  title text := coalesce(nullif(trim(p ->> 'title_en'), ''), trim(p ->> 'title_cy'));
  body text := concat_ws(E'\n', p ->> 'title_cy', p ->> 'summary_en', p ->> 'summary_cy', p ->> 'description', p ->> 'venue_name',
                         p ->> 'organiser_name', p ->> 'price_text', p ->> 'accessibility_notes', p ->> 'status_note');
  result jsonb;
begin
  perform app.require_member();
  perform app.require((select enabled from feature_flags where key = 'module.events'), 'What''s On is not open yet');
  perform app.require(p_id is null or exists (select 1 from events where id = p_id and submitted_by = auth.uid()), 'Event not found');
  v := app.bot_review('event', 'event:' || coalesce(p_id::text, md5(lower(coalesce(title, '')))), auth.uid(), title, body, app.default_origin());
  if v.outcome = 'blocked' then
    return jsonb_build_object('id', p_id, 'moderation', 'blocked', 'category', v.category, 'matched', v.note);
  end if;
  perform set_config('app.bot_hold', array_to_string(v.holds, ','), true);
  result := app.event_save(p_id, p);
  perform set_config('app.bot_hold', '', true);
  update moderation_bot_decisions set event_id = (result ->> 'id')::uuid where id = v.decision;
  update moderation_queue set bot_note = v.note where event_id = (result ->> 'id')::uuid and status = 'pending';
  return result;
end $$;
revoke execute on function public.event_save(uuid, jsonb) from public, anon;
grant execute on function public.event_save(uuid, jsonb) to authenticated;

create or replace function app.bot_hold_review() returns trigger
language plpgsql as $$
begin
  if cardinality(app.bot_holds()) > 0 then
    new.status := 'held';
    new.flags := new.flags || app.bot_holds();
  end if;
  return new;
end $$;
create trigger reviews_bot_hold before insert or update on public.reviews
  for each row execute function app.bot_hold_review();

alter function public.review_submit(public.review_target, uuid, integer, jsonb, text, text, date, text) set schema app;
revoke execute on function app.review_submit(public.review_target, uuid, integer, jsonb, text, text, date, text) from public, anon, authenticated;
create or replace function public.review_submit(
  p_target public.review_target, p_target_id uuid, p_rating integer, p_scores jsonb default '{}',
  p_title text default null, p_body text default null, p_experience_date date default null, p_route text default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v app.bot_verdict;
  result jsonb;
begin
  if auth.uid() is null or app.member_status(auth.uid()) in ('suspended', 'banned') or coalesce(trim(p_title), '') || coalesce(trim(p_body), '') = '' then
    return app.review_submit(p_target, p_target_id, p_rating, p_scores, p_title, p_body, p_experience_date, p_route);
  end if;
  v := app.bot_review('review', 'review:' || p_target || ':' || p_target_id, auth.uid(), p_title, p_body, app.default_origin());
  if v.outcome = 'blocked' then
    return jsonb_build_object('id', null, 'status', 'blocked', 'visible_at', null, 'category', v.category, 'matched', v.note);
  end if;
  perform set_config('app.bot_hold', array_to_string(v.holds, ','), true);
  result := app.review_submit(p_target, p_target_id, p_rating, p_scores, p_title, p_body, p_experience_date, p_route);
  perform set_config('app.bot_hold', '', true);
  update moderation_bot_decisions set review_id = (result ->> 'id')::uuid where id = v.decision;
  update moderation_queue set reasons = array(select distinct r from unnest(reasons || v.holds) r), bot_note = v.note
   where review_id = (result ->> 'id')::uuid and status = 'pending' and cardinality(v.holds) > 0;
  return result;
end $$;
revoke execute on function public.review_submit(public.review_target, uuid, integer, jsonb, text, text, date, text) from public, anon;
grant execute on function public.review_submit(public.review_target, uuid, integer, jsonb, text, text, date, text) to authenticated;

create or replace function app.bot_check_response() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform app.refuse_wording(new.body, 'review');
  return new;
end $$;
create trigger review_responses_bot before insert or update of body on public.review_responses
  for each row execute function app.bot_check_response();

-- Display names: a bad one at sign-up becomes "Member", so joining never fails because of it.
create or replace function app.bot_check_name() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.display_name is distinct from old.display_name then perform app.refuse_wording(new.display_name, 'name'); end if;
  elsif app.bot_mode() = 'on' and exists (select 1 from app.bot_scan(new.display_name, 'name')
                                           where category in ('swearing', 'sexual') and action = 'block') then
    new.display_name := 'Member';
  end if;
  return new;
end $$;
create trigger profiles_bot_name before insert or update of display_name on public.profiles
  for each row execute function app.bot_check_name();

create or replace function app.bot_check_business() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    perform app.refuse_wording(concat_ws(E'\n.\n', new.name, new.summary, new.description), 'business');
  end if;
  return new;
end $$;
create trigger organisations_bot before insert or update of name, summary, description on public.organisations
  for each row execute function app.bot_check_business();

-- ---------------------------------------------------------------------------
-- The AI check: what the moderate-content Edge Function reads and writes (service role only)
-- ---------------------------------------------------------------------------
create table app.moderation_schedule (
  id boolean primary key default true check (id),
  function_url text
);
alter table app.moderation_schedule enable row level security;
revoke all on app.moderation_schedule from public;
insert into app.moderation_schedule (id) values (true);

-- The AI check can't be used for this listing: a person looks if there are photos to see.
create or replace function app.without_ai(p_listing uuid, p_failed boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  l marketplace_listings;
begin
  select * into l from marketplace_listings where id = p_listing;
  if p_failed then
    perform app.listing_hold(p_listing, array['bot:unchecked']);
  elsif app.member_status(l.seller_id) = 'approval_required' then
    perform app.listing_hold(p_listing, array['member_approval_required']);
  elsif app.photos_need_person(l) then
    perform app.listing_hold(p_listing, array['bot:photos']);
  else
    perform app.listing_publish(p_listing);
  end if;
end $$;

-- Nothing waits for the AI check for long: after three tries, or half an hour, a person looks.
create or replace function app.sweep_ai_jobs() returns void
language plpgsql security definer set search_path = public as $$
declare
  j moderation_ai_jobs;
begin
  for j in select q.* from moderation_ai_jobs q join marketplace_listings l on l.id = q.listing_id for update of q skip locked loop
    if not exists (select 1 from marketplace_listings where id = j.listing_id and status = 'awaiting_approval' and 'bot:checking' = any (moderation_reasons)) then
      delete from moderation_ai_jobs where listing_id = j.listing_id;
    elsif app.member_status((select seller_id from marketplace_listings where id = j.listing_id)) in ('suspended', 'banned') then
      delete from moderation_ai_jobs where listing_id = j.listing_id;
      update marketplace_listings set status = 'draft', moderation_reasons = '{}' where id = j.listing_id;
    elsif not app.ai_on() then
      perform app.without_ai(j.listing_id, false);
    elsif (j.attempts >= 3 and j.claimed_at < now() - interval '3 minutes') or j.submitted_at < now() - interval '30 minutes' then
      perform app.without_ai(j.listing_id, true);
    end if;
  end loop;
end $$;

create or replace function public.moderation_ai_claim(p_limit integer default 5) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  j moderation_ai_jobs;
  out_rows jsonb := '[]';
  this_month date := date_trunc('month', now() at time zone 'Europe/London')::date;
  used integer;
  most integer := app.setting_int('moderation.ai.monthly_checks', 500);
begin
  perform app.sweep_ai_jobs();
  insert into moderation_ai_usage (month) values (this_month) on conflict do nothing;
  for j in select * from moderation_ai_jobs
            where attempts < 3 and (claimed_at is null or claimed_at < now() - interval '3 minutes')
            order by submitted_at limit least(greatest(p_limit, 1), 10) for update skip locked loop
    select checks into used from moderation_ai_usage where month = this_month for update;
    if used >= most then
      perform app.without_ai(j.listing_id, false);
      continue;
    end if;
    update moderation_ai_usage set checks = checks + 1 where month = this_month;
    update moderation_ai_jobs set claimed_at = now(), attempts = attempts + 1 where listing_id = j.listing_id;
    select out_rows || jsonb_build_object(
             'id', l.id, 'hash', app.listing_hash(l), 'kind', l.kind, 'title', l.title, 'description', l.description,
             'condition', l.condition, 'price_pence', l.price_pence, 'category', c.name_en,
             'photos', coalesce((select jsonb_agg(jsonb_build_object('path', i.storage_path, 'caption', i.alt_text) order by i.position)
                                   from listing_images i where i.listing_id = l.id), '[]'))
      into out_rows from marketplace_listings l join categories c on c.id = l.category_id where l.id = j.listing_id;
  end loop;
  return jsonb_build_object('model', app.setting('moderation.ai.model') #>> '{}', 'listings', out_rows);
end $$;

create or replace function public.moderation_ai_save(p_listing uuid, p_hash text, p_verdict jsonb, p_input integer, p_output integer) returns text
language plpgsql security definer set search_path = public as $$
declare
  j moderation_ai_jobs;
  l marketplace_listings;
  st member_status;
  decision text := p_verdict ->> 'decision';
  cat text := p_verdict ->> 'category';
  v_outcome text;
  did uuid;
begin
  update moderation_ai_usage set input_tokens = input_tokens + greatest(coalesce(p_input, 0), 0), output_tokens = output_tokens + greatest(coalesce(p_output, 0), 0)
   where month = date_trunc('month', now() at time zone 'Europe/London')::date;
  select * into l from marketplace_listings where id = p_listing for update;
  select * into j from moderation_ai_jobs where listing_id = p_listing for update;
  if j.listing_id is null or l.status <> 'awaiting_approval' or not ('bot:checking' = any (l.moderation_reasons)) then
    delete from moderation_ai_jobs where listing_id = p_listing;
    return 'gone';
  end if;
  -- Changed while it was being read: read it again.
  if app.listing_hash(l) <> p_hash then
    update moderation_ai_jobs set claimed_at = null where listing_id = p_listing;
    return 'stale';
  end if;
  st := app.member_status(l.seller_id);
  if st in ('suspended', 'banned') then
    delete from moderation_ai_jobs where listing_id = p_listing;
    update marketplace_listings set status = 'draft', moderation_reasons = '{}' where id = p_listing;
    return 'member_restricted';
  end if;

  if cat = 'child_safety' and decision <> 'allow' then decision := 'unsure'; end if;
  v_outcome := case when decision = 'allow' then 'passed'
                    when decision = 'block' and cat in ('sexual', 'swearing', 'weapons', 'drugs', 'animals', 'scams')
                      then case when app.bot_mode() = 'on' then 'blocked' else 'would_block' end
                    else 'held' end;
  insert into moderation_bot_decisions (user_id, content_kind, listing_id, target_key, title, excerpt, content_hash, source, outcome, category, note_en, note_cy, origin)
  values (l.seller_id, 'listing', l.id, 'listing:' || l.id, left(l.title, 120), left(l.description, 500), p_hash, 'ai', v_outcome,
          case when v_outcome <> 'passed' then nullif(cat, 'none') end,
          left(p_verdict ->> 'reason_en', 300), left(p_verdict ->> 'reason_cy', 300), l.origin)
  returning id into did;

  if v_outcome = 'blocked' then
    perform app.listing_block(p_listing, cat);
    perform app.give_strike(l.seller_id, cat, did, 'listing:' || l.id, left(l.title, 120), j.submitted_at, l.origin);
  elsif v_outcome <> 'passed' then
    perform app.listing_hold(p_listing,
      array[case when v_outcome = 'would_block' then 'bot_suggests:' || cat when cat is null or cat = 'none' then 'bot:unsure' else 'bot:' || cat end],
      left(p_verdict ->> 'reason_en', 300));
  elsif st = 'approval_required' then
    perform app.listing_hold(p_listing, array['member_approval_required']);
  else
    perform app.listing_publish(p_listing);
  end if;
  return v_outcome;
end $$;

-- Asks the Edge Function to start straight away; the five-minute run picks up anything missed.
create or replace function app.call_ai_check() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  url text := (select function_url from app.moderation_schedule);
begin
  if url is null or not app.ai_on() or not app.scheduling_available() then return; end if;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := ''{"Content-Type": "application/json"}''::jsonb, timeout_milliseconds := 120000)' using url;
exception when others then
  raise warning 'AI check not started: %', sqlerrm;
end $$;
create or replace function app.ai_job_added() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform app.call_ai_check();
  return null;
end $$;
create trigger moderation_ai_jobs_start after insert or update of submitted_at on public.moderation_ai_jobs
  for each row execute function app.ai_job_added();
create or replace function app.run_ai_checks() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.sweep_ai_jobs();
  if exists (select 1 from moderation_ai_jobs where claimed_at is null or claimed_at < now() - interval '3 minutes') then
    perform app.call_ai_check();
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- The member's side
-- ---------------------------------------------------------------------------
create or replace function public.my_moderation(p_listing uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'status', app.member_status(auth.uid()),
    'active', app.active_strikes(auth.uid()),
    'approval_at', app.setting_int('moderation.bot.approval_at', 2),
    'ban_at', app.setting_int('moderation.bot.ban_at', 3),
    'strikes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', k.id, 'category', k.category, 'title', k.title, 'created_at', k.created_at, 'expires_at', k.expires_at,
        'automatic', k.given_by is null, 'removed', k.removed_at is not null,
        'matched', coalesce(to_jsonb(d.matched), '[]'), 'reason_en', d.note_en, 'reason_cy', d.note_cy,
        'appealed_at', k.appealed_at, 'appeal_decision', k.appeal_decision, 'appeal_note', k.appeal_note) order by k.created_at desc)
      from moderation_strikes k left join moderation_bot_decisions d on d.id = k.decision_id
      where k.user_id = auth.uid() and (k.expires_at is null or k.expires_at > now())), '[]'),
    'listing', (select jsonb_build_object('status', l.status, 'reasons', l.moderation_reasons,
                  'matched', coalesce((select to_jsonb(d.matched) from moderation_bot_decisions d where d.listing_id = l.id order by d.created_at desc, d.id limit 1), '[]'),
                  'reason_en', (select d.note_en from moderation_bot_decisions d where d.listing_id = l.id order by d.created_at desc, d.id limit 1),
                  'reason_cy', (select d.note_cy from moderation_bot_decisions d where d.listing_id = l.id order by d.created_at desc, d.id limit 1))
                from marketplace_listings l where l.id = p_listing and l.seller_id = auth.uid()))
  where auth.uid() is not null
$$;

create or replace function public.appeal_strike(p_strike uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
begin
  -- Open to banned members: this is how they ask for a person to look.
  perform app.require(auth.uid() is not null, 'Sign in to continue');
  perform app.require(char_length(trim(coalesce(p_text, ''))) between 3 and 2000, 'Tell us why in up to 2,000 characters');
  update moderation_strikes set appeal = trim(p_text), appealed_at = now()
   where id = p_strike and user_id = auth.uid() and removed_at is null and appealed_at is null;
  perform app.require(found, 'This strike has already been reviewed, or a review is waiting');
end $$;

-- ---------------------------------------------------------------------------
-- The administrator's side
-- ---------------------------------------------------------------------------
create or replace function app.remove_strike(p_strike uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid;
begin
  update moderation_strikes set removed_at = now(), removed_by = auth.uid(), removed_reason = p_reason
   where id = p_strike and removed_at is null returning user_id into uid;
  if uid is not null then perform app.sync_strike_status(uid, true); end if;
end $$;

create or replace function public.admin_remove_strike(p_strike uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  perform app.require(exists (select 1 from moderation_strikes where id = p_strike and removed_at is null and user_id <> auth.uid()), 'Strike not found');
  perform app.remove_strike(p_strike, p_reason);
end $$;

-- The bot was wrong: takes back the strike and publishes the listing if it hasn't changed since.
create or replace function public.admin_overrule_bot(p_decision uuid, p_note text) returns text
language plpgsql security definer set search_path = public as $$
declare
  d moderation_bot_decisions;
  l marketplace_listings;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_note);
  select * into d from moderation_bot_decisions where id = p_decision for update;
  perform app.require(found and d.outcome = 'blocked' and d.overruled_at is null, 'This decision has already been changed');
  update moderation_bot_decisions set overruled_at = now(), overruled_by = auth.uid(), overruled_note = p_note, cleared = true where id = d.id;
  perform app.remove_strike(k.id, p_note) from moderation_strikes k where k.decision_id = d.id and k.removed_at is null;
  select * into l from marketplace_listings where id = d.listing_id for update;
  if l.id is null or l.status not in ('draft', 'rejected') or app.member_status(l.seller_id) in ('suspended', 'banned')
     or not (('bot:' || d.category) = any (l.moderation_reasons))
     or d.content_hash not in (app.text_hash(l.title, l.description), app.listing_hash(l)) then
    return 'strike_removed';
  end if;
  perform app.listing_publish(l.id);
  perform app.notify(l.seller_id, 'listing_decision', jsonb_build_object('listing_id', l.id, 'decision', 'approved', 'note', p_note), 'listing_decision:' || l.id);
  return 'published';
end $$;

create or replace function public.admin_decide_appeal(p_strike uuid, p_keep boolean, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  k moderation_strikes;
  welsh boolean;
  tid uuid;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_note);
  select * into k from moderation_strikes where id = p_strike for update;
  perform app.require(found and k.appealed_at is not null and k.appeal_decision is null, 'This review has already been decided');
  perform app.require(k.user_id <> auth.uid(), 'You cannot decide your own review');
  update moderation_strikes set appeal_decision = case when p_keep then 'kept' else 'removed' end, appeal_note = p_note,
         appeal_decided_at = now(), appeal_decided_by = auth.uid() where id = k.id;
  if not p_keep then
    if exists (select 1 from moderation_bot_decisions where id = k.decision_id and outcome = 'blocked' and overruled_at is null) then
      perform public.admin_overrule_bot(k.decision_id, p_note);
    end if;
    perform app.remove_strike(k.id, p_note);
  end if;
  select preferred_locale = 'cy' into welsh from profiles where id = k.user_id;
  insert into support_threads (member_id, subject, status, started_by_staff, origin)
  values (k.user_id, case when welsh then 'Ateb i''ch cais am adolygiad' else 'Your review request: our answer' end, 'closed', true, k.origin) returning id into tid;
  insert into support_messages (thread_id, sender_id, from_staff, body, origin)
  values (tid, auth.uid(), true,
    case when welsh then
      format('Rydym wedi edrych eto ar "%s". ', k.title) || case when p_keep then 'Mae''r penderfyniad yn sefyll.' else 'Rydym wedi dileu''r rhybudd.' end
    else
      format('We''ve looked again at "%s". ', k.title) || case when p_keep then 'The decision stands.' else 'We''ve removed the strike.' end
    end || E'\n\n' || p_note, k.origin);
end $$;

-- A person rejects something from the queue and counts it as a breach.
create or replace function public.admin_reject_with_strike(p_item uuid, p_category text, p_note text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  q moderation_queue;
  d moderation_bot_decisions;
  key text;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(p_category in ('sexual', 'swearing', 'weapons', 'drugs', 'animals', 'scams'), 'Choose what rule was broken');
  select * into q from moderation_queue where id = p_item;
  perform app.require(q.submitted_by is not null and num_nonnulls(q.listing_id, q.event_id, q.review_id) = 1, 'Strikes are for members'' posts');
  perform public.moderation_decide(p_item, 'rejected', p_note);
  key := case when q.listing_id is not null then 'listing:' || q.listing_id when q.event_id is not null then 'event:' || q.event_id else 'review:' || q.review_id end;
  insert into moderation_bot_decisions (user_id, content_kind, listing_id, event_id, review_id, target_key, title, excerpt, content_hash, source, outcome, category, note_en, note_cy, origin)
  select q.submitted_by, q.content_kind, q.listing_id, q.event_id, q.review_id, key, left(x.title, 120), left(x.body, 500),
         app.text_hash(x.title, x.body), 'staff', 'blocked', p_category, left(p_note, 300), left(p_note, 300), q.origin
    from (select title, description as body from marketplace_listings where id = q.listing_id
          union all select coalesce(title_en, title_cy), coalesce(description, '') from events where id = q.event_id
          union all select coalesce(title, left(body, 60), ''), coalesce(body, '') from reviews where id = q.review_id) x
  returning * into d;
  if q.listing_id is not null then
    update marketplace_listings set moderation_reasons = array['bot:' || p_category] where id = q.listing_id;
  end if;
  return app.give_strike(q.submitted_by, p_category, d.id, key, d.title, q.created_at, q.origin, auth.uid());
end $$;

create or replace function public.admin_moderation_bot() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.sweep_ai_jobs();
  return jsonb_build_object(
    'mode', app.bot_mode(),
    'approval_at', app.setting_int('moderation.bot.approval_at', 2),
    'ban_at', app.setting_int('moderation.bot.ban_at', 3),
    'strike_days', app.setting_int('moderation.bot.strike_days', 365),
    'photos_without_ai', coalesce(app.setting('moderation.bot.photos_without_ai') #>> '{}', 'hold'),
    'ai_enabled', app.ai_on(),
    'ai_model', app.setting('moderation.ai.model') #>> '{}',
    'ai_monthly_checks', app.setting_int('moderation.ai.monthly_checks', 500),
    'scheduling_available', app.scheduling_available(),
    'usage', (select to_jsonb(u) from moderation_ai_usage u where month = date_trunc('month', now() at time zone 'Europe/London')::date),
    'counts', (select jsonb_build_object('passed', count(*) filter (where outcome = 'passed'),
                 'held', count(*) filter (where outcome in ('held', 'would_block')), 'blocked', count(*) filter (where outcome = 'blocked'),
                 'overruled', count(*) filter (where overruled_at is not null))
                 from moderation_bot_decisions where source <> 'staff' and created_at > now() - interval '30 days'),
    'appeals', coalesce((select jsonb_agg(jsonb_build_object(
        'id', k.id, 'member', p.display_name, 'member_status', app.member_status(k.user_id), 'strikes', app.active_strikes(k.user_id),
        'category', k.category, 'title', k.title, 'excerpt', d.excerpt, 'matched', d.matched, 'reason_en', d.note_en, 'reason_cy', d.note_cy,
        'source', d.source, 'listing_id', d.listing_id, 'created_at', k.created_at, 'appeal', k.appeal, 'appealed_at', k.appealed_at) order by k.appealed_at)
      from moderation_strikes k join profiles p on p.id = k.user_id left join moderation_bot_decisions d on d.id = k.decision_id
      where k.appealed_at is not null and k.appeal_decision is null and k.removed_at is null), '[]'));
end $$;

create or replace function public.admin_bot_decisions(p_filter text default 'blocked', p_limit integer default 25) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return coalesce((select jsonb_agg(row order by at desc) from (
    select d.created_at as at, jsonb_build_object(
      'id', d.id, 'member', p.display_name, 'kind', d.content_kind, 'title', d.title, 'excerpt', d.excerpt, 'source', d.source,
      'outcome', d.outcome, 'category', d.category, 'matched', d.matched, 'reason_en', d.note_en, 'reason_cy', d.note_cy,
      'listing_id', d.listing_id, 'overruled_at', d.overruled_at, 'overruled_note', d.overruled_note, 'created_at', d.created_at,
      'strike', exists (select 1 from moderation_strikes k where k.decision_id = d.id and k.removed_at is null)) as row
    from moderation_bot_decisions d left join profiles p on p.id = d.user_id
    where case p_filter when 'all' then true when 'held' then d.outcome in ('held', 'would_block') else d.outcome = p_filter end
    order by d.created_at desc limit least(greatest(p_limit, 1), 200)) x), '[]');
end $$;

create or replace function public.admin_member_strikes(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'category', category, 'title', title, 'created_at', created_at, 'expires_at', expires_at,
      'automatic', given_by is null, 'removed_at', removed_at, 'removed_reason', removed_reason,
      'active', removed_at is null and (expires_at is null or expires_at > now())) order by created_at desc)
    from moderation_strikes where user_id = p_user), '[]');
end $$;

create or replace function public.admin_set_moderation_bot(
  p_mode text, p_approval_at integer, p_ban_at integer, p_strike_days integer, p_photos_without_ai text, p_ai_model text, p_ai_monthly integer
) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  if p_mode not in ('off', 'suggest', 'on') or p_photos_without_ai not in ('hold', 'publish')
     or p_ai_model not in ('claude-opus-5-6', 'claude-haiku-5-5')
     or p_approval_at is null or p_ban_at is null or p_strike_days is null or p_ai_monthly is null
     or p_approval_at not between 1 and 9 or p_ban_at not between p_approval_at + 1 and 10
     or p_strike_days not between 0 and 3650 or p_ai_monthly not between 0 and 100000 then
    raise exception 'Check the numbers: a ban must take more strikes than approval' using errcode = 'check_violation';
  end if;
  update site_settings s set value = v.value, updated_by = auth.uid()
    from (values ('moderation.bot.mode', to_jsonb(p_mode)), ('moderation.bot.approval_at', to_jsonb(p_approval_at)),
                 ('moderation.bot.ban_at', to_jsonb(p_ban_at)), ('moderation.bot.strike_days', to_jsonb(p_strike_days)),
                 ('moderation.bot.photos_without_ai', to_jsonb(p_photos_without_ai)), ('moderation.ai.model', to_jsonb(p_ai_model)),
                 ('moderation.ai.monthly_checks', to_jsonb(p_ai_monthly))) v(key, value)
   where s.key = v.key and s.value is distinct from v.value;
  perform app.sweep_ai_jobs();
end $$;

create or replace function public.admin_set_moderation_ai(p_enabled boolean, p_function_url text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  if p_enabled then
    perform app.require(app.scheduling_available(), 'The AI check needs the pg_cron and pg_net extensions on this database');
    perform app.require(coalesce(p_function_url, '') ~ '^https://[a-z0-9.-]+/functions/v1/moderate-content$', 'That is not the moderate-content function address');
    update app.moderation_schedule set function_url = p_function_url where id;
    execute $cron$select cron.schedule('mon-connect-moderation', '*/5 * * * *', 'select app.run_ai_checks()')$cron$;
  elsif app.scheduling_available() then
    execute $cron$select cron.unschedule(jobid) from cron.job where jobname = 'mon-connect-moderation'$cron$;
  end if;
  update site_settings set value = to_jsonb(p_enabled), updated_by = auth.uid() where key = 'moderation.ai.enabled';
  perform app.sweep_ai_jobs();
end $$;

-- Adds or changes a word or phrase. Whole words only, with an optional s; the pattern is built here.
create or replace function public.admin_save_moderation_word(p_phrase text, p_category text, p_action text, p_except text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  phrase text := trim(app.bot_text(p_phrase));
  exceptions text;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  if char_length(phrase) not between 2 and 100 or phrase !~ '[a-z0-9]' then
    raise exception 'Enter a word or phrase of 2 to 100 characters' using errcode = 'check_violation';
  end if;
  select string_agg('\m' || regexp_replace(trim(e), '([^a-z0-9 ])', '\\\1', 'g') || '\M', '|') into exceptions
    from unnest(string_to_array(app.bot_text(p_except), ',')) e where trim(e) <> '';
  insert into moderation_rules (category, action, label, pattern, unless)
  values (p_category, p_action, phrase, '(?<![a-z0-9])' || regexp_replace(phrase, '([^a-z0-9 ])', '\\\1', 'g') || 's?(?![a-z0-9])', exceptions)
  on conflict (category, label) do update set action = excluded.action, pattern = excluded.pattern, unless = excluded.unless, active = true
  where not moderation_rules.built_in;
  perform app.require(found, 'That word already has a built-in rule. Switch it on or off in the list.');
end $$;

create or replace function public.admin_set_moderation_rule(p_rule uuid, p_active boolean, p_action text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  update moderation_rules set active = p_active, action = p_action where id = p_rule;
  perform app.require(found, 'Rule not found');
end $$;

create or replace function public.admin_delete_moderation_rule(p_rule uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  delete from moderation_rules where id = p_rule and not built_in;
  perform app.require(found, 'Built-in rules can be switched off but not deleted');
end $$;

create or replace function public.admin_try_moderation(p_text text, p_kind text default 'listing') returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return coalesce((select jsonb_agg(to_jsonb(s)) from app.bot_scan(left(p_text, 5000), p_kind) s), '[]');
end $$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.my_moderation(uuid)', 'public.appeal_strike(uuid, text)', 'public.admin_remove_strike(uuid, text)',
    'public.admin_overrule_bot(uuid, text)', 'public.admin_decide_appeal(uuid, boolean, text)',
    'public.admin_reject_with_strike(uuid, text, text)', 'public.admin_moderation_bot()', 'public.admin_bot_decisions(text, integer)',
    'public.admin_member_strikes(uuid)', 'public.admin_set_moderation_bot(text, integer, integer, integer, text, text, integer)',
    'public.admin_set_moderation_ai(boolean, text)', 'public.admin_save_moderation_word(text, text, text, text)',
    'public.admin_set_moderation_rule(uuid, boolean, text)', 'public.admin_delete_moderation_rule(uuid)', 'public.admin_try_moderation(text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
  foreach fn in array array['public.moderation_ai_claim(integer)', 'public.moderation_ai_save(uuid, text, jsonb, integer, integer)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
  -- Only ever called from the functions and triggers above.
  foreach fn in array array[
    'app.sync_strike_status(uuid, boolean)', 'app.tell_about_strike(uuid)',
    'app.give_strike(uuid, text, uuid, text, text, timestamptz, public.data_origin, uuid)',
    'app.bot_review(text, text, uuid, text, text, public.data_origin, uuid)', 'app.listing_publish(uuid)',
    'app.listing_hold(uuid, text[], text)', 'app.listing_block(uuid, text)', 'app.publish_or_queue(uuid)', 'app.without_ai(uuid, boolean)',
    'app.sweep_ai_jobs()', 'app.call_ai_check()', 'app.run_ai_checks()', 'app.remove_strike(uuid, text)', 'app.bot_scan(text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
  end loop;
end $$;

-- The dashboard also counts reviews members have asked for.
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
                            where app.member_status(user_id) in ('approval_required', 'suspended', 'banned')),
    'organisations_total', (select count(*) from organisations where deleted_at is null),
    'businesses_published', (select count(*) from organisations where deleted_at is null and directory_status = 'published'),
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
    'booking_links_waiting', case when admin then (select count(*) from place_bookings where status = 'review') end
  ) into result
  from launch_state ls where ls.id = 1;
  return result;
end $$;
