-- Phase 8: ratings, reviews and reputation (spec §8).
--
-- One review framework for four kinds of target:
--   * place        Eat & Drink and Places to Visit (places.id)
--   * organisation business directory pages
--   * operator     buses, trains, ferries and taxis (transport_operators)
--   * member       Freebay / For Sale members, one review per party per confirmed exchange
-- Criteria are configurable per criteria set (review_criteria). Overall rating 1-5, optional
-- criterion scores, text, experience date, moderation status and a public response.
-- Rules the database enforces:
--   * verified email, not suspended, no reviewing your own business or yourself, daily limit;
--   * duplicate text, bursts on one target and flagged words hold a review for a moderator;
--   * member reviews stay hidden until both parties submit or the window closes;
--   * summaries never show zero stars for "no reviews": the average is null;
--   * nothing here reads plans, subscriptions or adverts, so paying never changes reviews.

create type public.review_target as enum ('place', 'organisation', 'operator', 'member');
create type public.review_status as enum ('awaiting_other', 'held', 'published', 'removed');
create type public.operator_mode as enum ('bus', 'rail', 'ferry', 'taxi', 'coach');

create table public.transport_operators (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(trim(name)) between 2 and 120),
  name_cy text check (name_cy is null or char_length(name_cy) <= 120),
  mode public.operator_mode not null,
  website text check (website is null or website ~* '^https://[^\s<>"]+$'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.transport_operators enable row level security;
create policy transport_operators_read on public.transport_operators for select using (active or app.is_admin());
create policy transport_operators_admin on public.transport_operators for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.transport_operators from anon, authenticated;
grant select on public.transport_operators to anon, authenticated;
grant insert, update, delete on public.transport_operators to authenticated;
create trigger transport_operators_audit after insert or update or delete on public.transport_operators
  for each row execute function app.write_audit();
-- Operators that run scheduled services to or on Anglesey. Administrators add local bus and taxi firms.
insert into public.transport_operators (name, name_cy, mode, website) values
  ('Transport for Wales', 'Trafnidiaeth Cymru', 'rail', 'https://tfw.wales/'),
  ('Avanti West Coast', null, 'rail', 'https://www.avantiwestcoast.co.uk/'),
  ('Arriva Buses Wales', 'Bysiau Arriva Cymru', 'bus', 'https://www.arrivabus.co.uk/wales'),
  ('Stena Line', null, 'ferry', 'https://www.stenaline.co.uk/'),
  ('Irish Ferries', null, 'ferry', 'https://www.irishferries.com/');

create table public.review_criteria (
  criteria_set text not null check (criteria_set ~ '^[a-z_]{2,30}$'),
  key text not null check (key ~ '^[a-z_]{2,30}$'),
  label_en text not null check (char_length(label_en) between 2 and 60),
  label_cy text check (label_cy is null or char_length(label_cy) <= 60),
  sort integer not null default 0,
  active boolean not null default true,
  primary key (criteria_set, key)
);
alter table public.review_criteria enable row level security;
create policy review_criteria_read on public.review_criteria for select using (true);
create policy review_criteria_admin on public.review_criteria for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.review_criteria from anon, authenticated;
grant select on public.review_criteria to anon, authenticated;
grant insert, update, delete on public.review_criteria to authenticated;
create trigger review_criteria_audit after insert or update or delete on public.review_criteria
  for each row execute function app.write_audit();
-- The specification's suggested criteria (§8). Administrators can change them.
insert into public.review_criteria (criteria_set, key, label_en, label_cy, sort) values
  ('member', 'communication', 'Communication', 'Cyfathrebu', 1),
  ('member', 'reliability', 'Reliability', 'Dibynadwyedd', 2),
  ('member', 'accuracy', 'Item as described', 'Eitem fel y disgrifiwyd', 3),
  ('trade', 'workmanship', 'Workmanship', 'Crefftwaith', 1),
  ('trade', 'reliability', 'Reliability', 'Dibynadwyedd', 2),
  ('trade', 'value', 'Value', 'Gwerth', 3),
  ('trade', 'communication', 'Communication', 'Cyfathrebu', 4),
  ('business', 'quality', 'Quality', 'Ansawdd', 1),
  ('business', 'service', 'Service', 'Gwasanaeth', 2),
  ('business', 'value', 'Value', 'Gwerth', 3),
  ('restaurant', 'food', 'Food', 'Bwyd', 1),
  ('restaurant', 'service', 'Service', 'Gwasanaeth', 2),
  ('restaurant', 'atmosphere', 'Atmosphere', 'Awyrgylch', 3),
  ('restaurant', 'value', 'Value', 'Gwerth', 4),
  ('pub', 'drinks', 'Drinks', 'Diodydd', 1),
  ('pub', 'service', 'Service', 'Gwasanaeth', 2),
  ('pub', 'atmosphere', 'Atmosphere', 'Awyrgylch', 3),
  ('pub', 'value', 'Value', 'Gwerth', 4),
  ('transport', 'punctuality', 'Punctuality', 'Prydlondeb', 1),
  ('transport', 'cleanliness', 'Cleanliness', 'Glendid', 2),
  ('transport', 'comfort', 'Comfort', 'Cysur', 3),
  ('transport', 'service', 'Service', 'Gwasanaeth', 4),
  ('taxi', 'reliability', 'Reliability', 'Dibynadwyedd', 1),
  ('taxi', 'cleanliness', 'Cleanliness', 'Glendid', 2),
  ('taxi', 'service', 'Service', 'Gwasanaeth', 3),
  ('taxi', 'value', 'Value', 'Gwerth', 4),
  ('attraction', 'experience', 'Experience', 'Profiad', 1),
  ('attraction', 'facilities', 'Facilities', 'Cyfleusterau', 2),
  ('attraction', 'accessibility', 'Accessibility', 'Hygyrchedd', 3),
  ('attraction', 'value', 'Value', 'Gwerth', 4);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references public.profiles (id) on delete set null,
  target public.review_target not null,
  place_id uuid references public.places (id) on delete cascade,
  organisation_id uuid references public.organisations (id) on delete cascade,
  operator_id uuid references public.transport_operators (id) on delete cascade,
  exchange_id uuid references public.marketplace_exchanges (id) on delete cascade,
  subject_id uuid references public.profiles (id) on delete cascade,
  criteria_set text not null,
  rating smallint not null check (rating between 1 and 5),
  scores jsonb not null default '{}' check (jsonb_typeof(scores) = 'object'),
  title text check (title is null or char_length(title) <= 120),
  body text check (body is null or char_length(body) <= 3000),
  experience_date date,
  route text check (route is null or char_length(route) <= 120),
  status public.review_status not null,
  flags text[] not null default '{}',
  visible_at timestamptz,
  moderation_note text,
  edited_at timestamptz,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint review_one_target check (num_nonnulls(place_id, organisation_id, operator_id, exchange_id) = 1),
  constraint review_target_matches check (
    (target = 'place' and place_id is not null) or (target = 'organisation' and organisation_id is not null)
    or (target = 'operator' and operator_id is not null) or (target = 'member' and exchange_id is not null and subject_id is not null)),
  constraint review_not_self check (subject_id is distinct from author_id)
);
create unique index reviews_one_per_place on public.reviews (author_id, place_id) where place_id is not null;
create unique index reviews_one_per_org on public.reviews (author_id, organisation_id) where organisation_id is not null;
create unique index reviews_one_per_operator on public.reviews (author_id, operator_id) where operator_id is not null;
create unique index reviews_one_per_exchange on public.reviews (author_id, exchange_id) where exchange_id is not null;
create index reviews_place_idx on public.reviews (place_id) where place_id is not null;
create index reviews_org_idx on public.reviews (organisation_id) where organisation_id is not null;
create index reviews_operator_idx on public.reviews (operator_id) where operator_id is not null;
create index reviews_subject_idx on public.reviews (subject_id) where subject_id is not null;
create trigger reviews_touch before update on public.reviews for each row execute function app.touch_updated_at();
create trigger reviews_origin_guard before insert or update of origin on public.reviews
  for each row execute function app.guard_record_origin();

create table public.review_responses (
  review_id uuid primary key references public.reviews (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(trim(body)) between 2 and 1500),
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger review_responses_touch before update on public.review_responses for each row execute function app.touch_updated_at();

-- A review is public once published, or when a member review's window has closed.
create or replace function app.review_public(r public.reviews) returns boolean
language sql stable as $$
  select r.status = 'published' or (r.status = 'awaiting_other' and r.visible_at <= now())
$$;

alter table public.reviews enable row level security;
alter table public.review_responses enable row level security;
create policy reviews_read on public.reviews for select
  using (app.review_public(reviews) or author_id = auth.uid() or app.is_staff());
create policy review_responses_read on public.review_responses for select
  using ((not hidden and exists (select 1 from reviews r where r.id = review_id and app.review_public(r))) or app.is_staff());
revoke all on public.reviews, public.review_responses from anon, authenticated;
-- Who wrote a review, its flags and moderator notes are not readable directly: pages use
-- reviews_list (display name only) and staff use admin_reviews.
grant select (id, target, place_id, organisation_id, operator_id, subject_id, criteria_set, rating, scores, title, body,
              experience_date, route, status, visible_at, edited_at, origin, created_at) on public.reviews to anon, authenticated;
grant select (review_id, body, hidden, created_at, updated_at) on public.review_responses to anon, authenticated;

-- Reports and the moderation queue gain reviews.
alter table public.reports add column target_review_id uuid references public.reviews (id) on delete cascade;
alter table public.reports drop constraint report_has_one_target;
alter table public.reports add constraint report_has_one_target
  check (num_nonnulls(target_profile_id, target_organisation_id, target_listing_id, target_message_id, target_review_id) = 1);
create unique index reports_one_open_per_review on public.reports (reporter_id, target_review_id)
  where status in ('open', 'in_review') and target_review_id is not null;

alter table public.moderation_queue add column review_id uuid references public.reviews (id) on delete cascade;
alter table public.moderation_queue drop constraint queue_has_one_target;
alter table public.moderation_queue add constraint queue_has_one_target
  check (num_nonnulls(organisation_id, listing_id, event_id, update_id, review_id) = 1);
create unique index moderation_queue_one_pending_review on public.moderation_queue (review_id)
  where status = 'pending' and review_id is not null;

alter table public.moderation_actions drop constraint moderation_actions_action_check;
alter table public.moderation_actions add constraint moderation_actions_action_check check (action in (
  'set_member_status', 'resolve_report', 'claim_report', 'decide_queue_item', 'grant_role', 'revoke_role',
  'remove_listing', 'remove_event', 'hide_update', 'remove_review', 'restore_review', 'hide_review_response'
));
alter table public.moderation_actions add column review_id uuid references public.reviews (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Writing a review
-- ---------------------------------------------------------------------------
create or replace function app.review_normalise(p text) returns text
language sql immutable as $$ select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', '', 'g') $$;

-- When the second party of an exchange submits, both reviews become public together.
create or replace function app.review_release(p_review uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r reviews;
begin
  select * into r from reviews where id = p_review;
  if r.exchange_id is null or r.status <> 'awaiting_other' then return; end if;
  if exists (select 1 from reviews o where o.exchange_id = r.exchange_id and o.id <> r.id and o.status in ('awaiting_other', 'published')) then
    update reviews set status = 'published', visible_at = now()
     where exchange_id = r.exchange_id and status = 'awaiting_other';
  end if;
end $$;

create or replace function public.review_submit(
  p_target public.review_target, p_target_id uuid, p_rating integer, p_scores jsonb default '{}',
  p_title text default null, p_body text default null, p_experience_date date default null, p_route text default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  uid uuid := auth.uid();
  st member_status;
  cset text;
  org uuid;
  subject uuid;
  ex marketplace_exchanges;
  v_flags text[] := '{}';
  existing reviews;
  result reviews;
  k text;
  v jsonb;
  term text;
  norm text := app.review_normalise(p_body);
  new_status review_status;
begin
  perform app.require(uid is not null, 'Please sign in to leave a review');
  perform app.require(exists (select 1 from auth.users where id = uid and email_confirmed_at is not null),
                      'Please confirm your email address before leaving a review');
  st := app.member_status(uid);
  perform app.require(st not in ('suspended', 'banned'), 'Your account cannot leave reviews at the moment');
  perform app.require(p_rating between 1 and 5, 'Choose a rating from 1 to 5 stars');
  perform app.require(p_experience_date is null or (p_experience_date <= current_date
                      and p_experience_date >= current_date - app.setting_int('reviews.max_age_days', 365)),
                      'The date of your visit must be within the last year and not in the future');
  perform app.require(char_length(coalesce(p_body, '')) <= 3000 and char_length(coalesce(p_title, '')) <= 120, 'Your review is too long');

  -- Target, criteria set and conflicts of interest.
  if p_target = 'place' then
    select case when kind = 'visit' then 'attraction' when type in ('pub', 'bar') then 'pub' else 'restaurant' end, organisation_id
      into cset, org from places where id = p_target_id and active and not hidden;
    perform app.require(cset is not null, 'Place not found');
  elsif p_target = 'organisation' then
    select case c.page_layout when 'trades' then 'trade' when 'food' then 'restaurant' else 'business' end, o.id
      into cset, org from organisations o left join categories c on c.id = o.category_id
     where o.id = p_target_id and o.directory_status = 'published';
    perform app.require(cset is not null, 'Business not found');
  elsif p_target = 'operator' then
    select case when mode = 'taxi' then 'taxi' else 'transport' end into cset from transport_operators where id = p_target_id and active;
    perform app.require(cset is not null, 'Operator not found');
  else
    select * into ex from marketplace_exchanges where id = p_target_id;
    perform app.require(found and ex.status = 'confirmed', 'You can review a member after a confirmed exchange');
    perform app.require(uid in (ex.seller_id, ex.receiver_id), 'You can only review exchanges you took part in');
    subject := case when uid = ex.seller_id then ex.receiver_id else ex.seller_id end;
    perform app.require(subject is not null, 'That member has left Môn Connect');
    cset := 'member';
  end if;
  perform app.require(org is null or app.org_role(org) is null, 'You cannot review a business you belong to');

  -- Criterion scores: known criteria only, 1 to 5 each.
  for k, v in select key, value from jsonb_each(coalesce(p_scores, '{}')) loop
    perform app.require(exists (select 1 from review_criteria where criteria_set = cset and key = k and active)
                        and jsonb_typeof(v) = 'number' and (v::text)::numeric in (1, 2, 3, 4, 5), 'Scores must be 1 to 5 for each listed point');
  end loop;

  select * into existing from reviews where author_id = uid and case p_target
    when 'place' then place_id = p_target_id when 'organisation' then organisation_id = p_target_id
    when 'operator' then operator_id = p_target_id else exchange_id = p_target_id end;
  perform app.require(existing.id is null or existing.status <> 'removed', 'This review was removed by a moderator and cannot be changed');
  if existing.id is null then
    perform app.require((select count(*) from reviews where author_id = uid and created_at > now() - interval '24 hours')
                        < app.setting_int('reviews.daily_limit', 5), 'You have reached today''s limit for new reviews');
  end if;

  -- Signals that send a review to a moderator first.
  if char_length(norm) >= 40 and exists (select 1 from reviews where app.review_normalise(body) = norm and id is distinct from existing.id) then
    v_flags := array_append(v_flags, 'duplicate_text');
  end if;
  if (select count(*) from reviews where created_at > now() - interval '1 hour' and author_id is distinct from uid and case p_target
        when 'place' then place_id = p_target_id when 'organisation' then organisation_id = p_target_id
        when 'operator' then operator_id = p_target_id else false end) >= app.setting_int('reviews.burst_per_hour', 5) then
    v_flags := array_append(v_flags, 'burst');
  end if;
  for term in select jsonb_array_elements_text(coalesce((select value from site_settings where key = 'reviews.flag_terms'), '[]')) loop
    if position(lower(term) in lower(coalesce(p_title, '') || ' ' || coalesce(p_body, ''))) > 0 then
      v_flags := array_append(v_flags, 'flagged_words'); exit;
    end if;
  end loop;
  if st = 'approval_required' then v_flags := array_append(v_flags, 'member_needs_approval'); end if;
  if (select value from site_settings where key = 'moderation.policy.module_approval.review') = 'true' then v_flags := array_append(v_flags, 'policy'); end if;

  new_status := case when cardinality(v_flags) > 0 then 'held'
                     when p_target = 'member' then 'awaiting_other' else 'published' end;

  if existing.id is null then
    insert into reviews (author_id, target, place_id, organisation_id, operator_id, exchange_id, subject_id, criteria_set, rating, scores,
                         title, body, experience_date, route, status, flags, visible_at)
    values (uid, p_target, case when p_target = 'place' then p_target_id end, case when p_target = 'organisation' then p_target_id end,
            case when p_target = 'operator' then p_target_id end, case when p_target = 'member' then p_target_id end, subject, cset,
            p_rating, coalesce(p_scores, '{}'), nullif(trim(p_title), ''), nullif(trim(p_body), ''), p_experience_date, nullif(trim(p_route), ''),
            new_status, v_flags,
            case when p_target = 'member' then now() + make_interval(days => app.setting_int('reviews.exchange_window_days', 14)) end)
    returning * into result;
  else
    update reviews set rating = p_rating, scores = coalesce(p_scores, '{}'), title = nullif(trim(p_title), ''), body = nullif(trim(p_body), ''),
           experience_date = p_experience_date, route = nullif(trim(p_route), ''), flags = v_flags, edited_at = now(),
           status = case when new_status = 'held' then 'held'::review_status
                         when existing.status = 'held' then (case when p_target = 'member' then 'awaiting_other' else 'published' end)::review_status
                         else existing.status end
     where id = existing.id returning * into result;
  end if;

  delete from moderation_queue where review_id = result.id and status = 'pending';
  if result.status = 'held' then
    insert into moderation_queue (content_kind, review_id, submitted_by, reasons, origin)
    values ('review', result.id, uid, v_flags, result.origin);
  else
    perform app.review_release(result.id);
  end if;
  select * into result from reviews where id = result.id;
  if result.status = 'published' and subject is not null then
    perform app.notify(subject, 'review_received', jsonb_build_object('review_id', result.id), 'review_received:' || result.id);
  end if;
  return jsonb_build_object('id', result.id, 'status', result.status, 'visible_at', result.visible_at);
end $$;
revoke execute on function public.review_submit(public.review_target, uuid, integer, jsonb, text, text, date, text) from public, anon;
grant execute on function public.review_submit(public.review_target, uuid, integer, jsonb, text, text, date, text) to authenticated;

-- The business (or the member reviewed) answers in public. One response per review, editable.
create or replace function public.review_respond(p_review uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r reviews;
  org uuid;
begin
  select * into r from reviews where id = p_review;
  perform app.require(found and app.review_public(r), 'Review not found');
  org := coalesce(r.organisation_id, (select organisation_id from places where id = r.place_id));
  perform app.require((org is not null and app.org_editor(org)) or (r.subject_id is not null and r.subject_id = auth.uid()),
                      'Only the business or member reviewed can respond');
  perform app.require(char_length(trim(coalesce(p_body, ''))) between 2 and 1500, 'Write a response of up to 1,500 characters');
  insert into review_responses (review_id, author_id, body) values (p_review, auth.uid(), trim(p_body))
  on conflict (review_id) do update set body = excluded.body, author_id = excluded.author_id
  where not review_responses.hidden;
  perform app.notify(r.author_id, 'review_response', jsonb_build_object('review_id', p_review), 'review_response:' || p_review);
end $$;
revoke execute on function public.review_respond(uuid, text) from public, anon;
grant execute on function public.review_respond(uuid, text) to authenticated;

create or replace function public.review_report(p_review uuid, p_reason public.report_reason, p_details text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(auth.uid() is not null and app.member_status(auth.uid()) <> 'banned', 'Please sign in to report a review');
  perform app.require(exists (select 1 from reviews r where r.id = p_review and app.review_public(r) and r.author_id is distinct from auth.uid()),
                      'Review not found');
  insert into reports (reporter_id, target_review_id, reason, details) values (auth.uid(), p_review, p_reason, left(p_details, 2000))
  on conflict do nothing;
end $$;
revoke execute on function public.review_report(uuid, public.report_reason, text) from public, anon;
grant execute on function public.review_report(uuid, public.report_reason, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Moderation
-- ---------------------------------------------------------------------------
create or replace function public.moderation_set_review(p_review uuid, p_remove boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r reviews;
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  select * into r from reviews where id = p_review for update;
  perform app.require(found, 'Review not found');
  if p_remove then
    perform app.require(r.status <> 'removed', 'Already removed');
    update reviews set status = 'removed', moderation_note = p_reason where id = p_review;
    update moderation_queue set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = p_reason
     where review_id = p_review and status = 'pending';
  else
    perform app.require(r.status = 'removed', 'Only removed reviews can be restored');
    update reviews set status = 'published', moderation_note = p_reason, visible_at = coalesce(visible_at, now()) where id = p_review;
  end if;
  insert into moderation_actions (actor_id, action, target_user_id, review_id, detail, reason)
  values (auth.uid(), case when p_remove then 'remove_review' else 'restore_review' end, r.author_id, p_review,
          jsonb_build_object('from', r.status), p_reason);
  perform app.notify(r.author_id, 'review_decision', jsonb_build_object('review_id', p_review, 'decision', case when p_remove then 'removed' else 'restored' end, 'note', p_reason),
                     'review_decision:' || p_review);
end $$;
revoke execute on function public.moderation_set_review(uuid, boolean, text) from public, anon;
grant execute on function public.moderation_set_review(uuid, boolean, text) to authenticated;

create or replace function public.moderation_hide_response(p_review uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  update review_responses set hidden = true where review_id = p_review and not hidden;
  perform app.require(found, 'Response not found');
  insert into moderation_actions (actor_id, action, review_id, detail, reason) values (auth.uid(), 'hide_review_response', p_review, '{}', p_reason);
end $$;
revoke execute on function public.moderation_hide_response(uuid, text) from public, anon;
grant execute on function public.moderation_hide_response(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Public reads
-- ---------------------------------------------------------------------------
create or replace function app.review_target_filter(r public.reviews, p_target public.review_target, p_id uuid) returns boolean
language sql immutable as $$
  select case p_target when 'place' then r.place_id = p_id when 'organisation' then r.organisation_id = p_id
                       when 'operator' then r.operator_id = p_id else r.subject_id = p_id end
$$;

-- Count, average and distribution. No reviews means a null average, never zero stars.
create or replace function public.review_summary(p_target public.review_target, p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with r as (select * from reviews x where app.review_target_filter(x, p_target, p_id) and app.review_public(x))
  select jsonb_build_object(
    'count', (select count(*) from r),
    'average', (select round(avg(rating), 1) from r),
    'distribution', jsonb_build_object('1', (select count(*) from r where rating = 1), '2', (select count(*) from r where rating = 2),
                                       '3', (select count(*) from r where rating = 3), '4', (select count(*) from r where rating = 4),
                                       '5', (select count(*) from r where rating = 5)),
    'criteria', coalesce((select jsonb_object_agg(k, a) from (
        select s.key k, round(avg((s.value)::text::numeric), 1) a from r, jsonb_each(r.scores) s group by s.key) c), '{}'),
    'criteria_set', case p_target when 'member' then 'member' else (select criteria_set from r limit 1) end)
$$;
grant execute on function public.review_summary(public.review_target, uuid) to anon, authenticated;

create or replace function public.reviews_list(p_target public.review_target, p_id uuid, p_limit integer default 20, p_offset integer default 0)
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(row order by created_at desc), '[]') from (
    select jsonb_build_object(
      'id', r.id, 'rating', r.rating, 'scores', r.scores, 'title', r.title, 'body', r.body, 'experience_date', r.experience_date,
      'route', r.route, 'created_at', r.created_at, 'edited_at', r.edited_at, 'origin', r.origin, 'mine', r.author_id = auth.uid(),
      'author', coalesce(p.display_name, null), 'author_since', p.created_at,
      'confirmed_exchange', r.exchange_id is not null,
      'response', (select jsonb_build_object('body', rr.body, 'created_at', rr.created_at, 'updated_at', rr.updated_at)
                     from review_responses rr where rr.review_id = r.id and not rr.hidden)) as row, r.created_at
      from reviews r left join profiles p on p.id = r.author_id and p.deleted_at is null
     where app.review_target_filter(r, p_target, p_id) and app.review_public(r)
     order by r.created_at desc limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0)) x
$$;
grant execute on function public.reviews_list(public.review_target, uuid, integer, integer) to anon, authenticated;

-- The signed-in member's own review of a target (any status), and whether they may write one.
create or replace function public.review_mine(p_target public.review_target, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r reviews;
  org uuid;
begin
  if auth.uid() is null then return jsonb_build_object('can_review', false, 'reason', 'sign_in'); end if;
  if not exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null) then
    return jsonb_build_object('can_review', false, 'reason', 'confirm_email');
  end if;
  if p_target = 'place' then org := (select organisation_id from places where id = p_id);
  elsif p_target = 'organisation' then org := p_id; end if;
  if org is not null and app.org_role(org) is not null then return jsonb_build_object('can_review', false, 'reason', 'own_business'); end if;
  select * into r from reviews where author_id = auth.uid() and case p_target
    when 'place' then place_id = p_id when 'organisation' then organisation_id = p_id when 'operator' then operator_id = p_id
    else exchange_id = p_id end;
  return jsonb_build_object('can_review', coalesce(r.status <> 'removed', true), 'reason', case when r.status = 'removed' then 'removed' end,
    'criteria_set', case p_target when 'place' then (select case when kind = 'visit' then 'attraction' when type in ('pub', 'bar') then 'pub' else 'restaurant' end from places where id = p_id)
                                  when 'organisation' then (select case c.page_layout when 'trades' then 'trade' when 'food' then 'restaurant' else 'business' end
                                                              from organisations o left join categories c on c.id = o.category_id where o.id = p_id)
                                  when 'operator' then (select case when mode = 'taxi' then 'taxi' else 'transport' end from transport_operators where id = p_id)
                                  else 'member' end,
    'review', case when r.id is null then null else jsonb_build_object('id', r.id, 'rating', r.rating, 'scores', r.scores, 'title', r.title,
      'body', r.body, 'experience_date', r.experience_date, 'route', r.route, 'status', r.status, 'visible_at', r.visible_at) end);
end $$;
grant execute on function public.review_mine(public.review_target, uuid) to authenticated;

-- Whether the viewer may answer reviews shown for this target (the business, or the member themselves).
create or replace function public.review_can_respond(p_target public.review_target, p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and case p_target
    when 'place' then coalesce(app.org_editor((select organisation_id from places where id = p_id)), false)
    when 'organisation' then coalesce(app.org_editor(p_id), false)
    when 'member' then p_id = auth.uid()
    else false end
$$;
grant execute on function public.review_can_respond(public.review_target, uuid) to anon, authenticated;

-- Confidence-aware "best rated": a Bayesian average pulls places with few reviews towards the
-- island-wide mean, and places below reviews.min_sample are not ranked at all.
create or replace function public.top_rated_places(p_kind public.place_kind, p_type public.place_type default null, p_limit integer default 6)
returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (
    select r.place_id, count(*) n, avg(r.rating) a from reviews r join places p on p.id = r.place_id
     where app.review_public(r) and p.kind = p_kind and (p_type is null or p.type = p_type) and p.active and not p.hidden
     group by r.place_id),
  m as (select coalesce(avg(r.rating), 3) mean from reviews r where r.place_id is not null and app.review_public(r)),
  k as (select app.setting_int('reviews.min_sample', 5) min_n)
  select coalesce(jsonb_agg(card order by score desc), '[]') from (
    select app.place_card(p) || jsonb_build_object('review_count', s.n, 'review_average', round(s.a, 1)) card,
           (k.min_n * m.mean + s.n * s.a) / (k.min_n + s.n) score
      from s cross join m cross join k join places p on p.id = s.place_id
     where s.n >= k.min_n
     order by score desc limit least(greatest(p_limit, 1), 50)) x
$$;
grant execute on function public.top_rated_places(public.place_kind, public.place_type, integer) to anon, authenticated;

-- Member profile now includes reviews from confirmed exchanges.
create or replace function public.marketplace_member_reviews(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select public.review_summary('member', p_user)
$$;
grant execute on function public.marketplace_member_reviews(uuid) to anon, authenticated;

-- Exchanges the member can still review.
create or replace function public.reviews_pending_exchanges() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('exchange_id', e.id, 'listing_title', l.title,
           'other', p.display_name, 'confirmed_at', e.receiver_confirmed_at) order by e.receiver_confirmed_at desc), '[]')
    from marketplace_exchanges e join marketplace_listings l on l.id = e.listing_id
    left join profiles p on p.id = case when e.seller_id = auth.uid() then e.receiver_id else e.seller_id end
   where e.status = 'confirmed' and auth.uid() in (e.seller_id, e.receiver_id)
     and e.receiver_confirmed_at > now() - make_interval(days => app.setting_int('reviews.exchange_window_days', 14))
     and not exists (select 1 from reviews r where r.exchange_id = e.id and r.author_id = auth.uid())
$$;
grant execute on function public.reviews_pending_exchanges() to authenticated;

-- Staff list for the moderation centre.
create or replace function public.admin_reviews(p_status public.review_status default null, p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  return coalesce((select jsonb_agg(row) from (
    select jsonb_build_object('id', r.id, 'target', r.target, 'rating', r.rating, 'title', r.title, 'body', r.body, 'status', r.status,
             'flags', r.flags, 'created_at', r.created_at, 'author', p.display_name, 'moderation_note', r.moderation_note,
             'target_name', coalesce(pl.name, o.name, op.name, sp.display_name),
             'reports', (select count(*) from reports rp where rp.target_review_id = r.id and rp.status in ('open', 'in_review')),
             'response', (select body from review_responses where review_id = r.id)) row
      from reviews r left join profiles p on p.id = r.author_id left join places pl on pl.id = r.place_id
      left join organisations o on o.id = r.organisation_id left join transport_operators op on op.id = r.operator_id
      left join profiles sp on sp.id = r.subject_id
     where p_status is null or r.status = p_status
     order by r.created_at desc limit least(greatest(p_limit, 1), 200)) x), '[]');
end $$;
revoke execute on function public.admin_reviews(public.review_status, integer) from public, anon;
grant execute on function public.admin_reviews(public.review_status, integer) to authenticated;

insert into public.site_settings (key, value, is_public, description) values
  ('reviews.daily_limit', '5', false, 'New reviews one member can write in 24 hours'),
  ('reviews.burst_per_hour', '5', false, 'Reviews of one target in an hour before new ones are held for a moderator'),
  ('reviews.exchange_window_days', '14', true, 'Days a member review stays hidden waiting for the other party'),
  ('reviews.max_age_days', '365', true, 'How long ago an experience can be and still be reviewed'),
  ('reviews.min_sample', '5', true, 'Reviews a place needs before it can appear in best-rated lists'),
  ('reviews.flag_terms', '[]', false, 'Words or phrases that hold a review for a moderator (JSON list)'),
  ('moderation.policy.module_approval.review', 'false', false, 'Hold every review for a moderator before it appears')
on conflict (key) do nothing;
insert into public.feature_flags (key, enabled, description) values
  ('module.reviews', true, 'Ratings and reviews')
on conflict (key) do nothing;

-- Queue decisions now cover reviews.
create or replace function public.moderation_decide(
  p_item uuid, p_decision public.queue_status, p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  item moderation_queue;
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require(p_decision <> 'pending', 'Choose approve, reject or request changes');
  if p_decision in ('rejected', 'changes_requested') then
    perform app.require_reason(p_note);
  end if;
  update moderation_queue
     set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = p_note
   where id = p_item and status = 'pending'
  returning * into item;
  if not found then
    raise exception 'Item has already been decided' using errcode = 'check_violation';
  end if;

  if item.listing_id is not null then
    if p_decision = 'approved' then
      update marketplace_listings
         set status = 'published', published_at = coalesce(published_at, now()), moderation_note = null,
             moderation_reasons = '{}',
             expires_at = now() + make_interval(days => app.setting_int('marketplace.default_expiry_days', 30))
       where id = item.listing_id and status = 'awaiting_approval';
    else
      update marketplace_listings
         set status = case when p_decision = 'rejected' then 'rejected'::listing_status else 'draft'::listing_status end,
             moderation_note = p_note
       where id = item.listing_id and status = 'awaiting_approval';
    end if;
    perform app.notify(item.submitted_by, 'listing_decision',
                       jsonb_build_object('listing_id', item.listing_id, 'decision', p_decision, 'note', p_note),
                       'listing_decision:' || item.listing_id);
  elsif item.organisation_id is not null and item.content_kind = 'business' then
    update organisations
       set directory_status = case when p_decision = 'approved' then 'published'::directory_status else 'draft'::directory_status end,
           published_at = case when p_decision = 'approved' then coalesce(published_at, now()) else published_at end,
           moderation_note = p_note
     where id = item.organisation_id and directory_status = 'pending';
    perform app.notify(item.submitted_by, 'business_decision',
                       jsonb_build_object('organisation_id', item.organisation_id, 'decision', p_decision, 'note', p_note),
                       'business_decision:' || item.organisation_id);
  elsif item.event_id is not null then
    update events
       set moderation = case p_decision when 'approved' then 'published'::event_moderation
                                        when 'rejected' then 'rejected'::event_moderation
                                        else 'draft'::event_moderation end,
           published_at = case when p_decision = 'approved' then coalesce(published_at, now()) else published_at end,
           moderation_reasons = case when p_decision = 'approved' then '{}' else moderation_reasons end,
           moderation_note = p_note
     where id = item.event_id and moderation = 'awaiting_approval';
    perform app.notify(item.submitted_by, 'event_decision',
                       jsonb_build_object('event_id', item.event_id, 'decision', p_decision, 'note', p_note),
                       'event_decision:' || item.event_id);
  elsif item.update_id is not null then
    update community_updates
       set status = case when p_decision = 'approved' then 'published'::update_status else 'rejected'::update_status end,
           published_at = case when p_decision = 'approved' then greatest(published_at, now() - interval '30 days') else published_at end,
           review_note = p_note
     where id = item.update_id and status = 'pending_review';
  elsif item.review_id is not null then
    update reviews r
       set status = case when p_decision <> 'approved' then 'removed'::review_status
                         when r.exchange_id is not null and r.visible_at > now()
                              and not exists (select 1 from reviews o where o.exchange_id = r.exchange_id and o.id <> r.id
                                              and o.status in ('awaiting_other', 'published')) then 'awaiting_other'::review_status
                         else 'published'::review_status end,
           moderation_note = p_note
     where r.id = item.review_id and r.status = 'held';
    perform app.review_release(item.review_id);
    perform app.notify(item.submitted_by, 'review_decision',
                       jsonb_build_object('review_id', item.review_id, 'decision', p_decision, 'note', p_note),
                       'review_decision:' || item.review_id);
  end if;

  insert into moderation_actions (actor_id, action, queue_item_id, listing_id, event_id, update_id, review_id, detail, reason)
  values (auth.uid(), 'decide_queue_item', p_item, item.listing_id, item.event_id, item.update_id, item.review_id,
          jsonb_build_object('decision', p_decision), coalesce(nullif(trim(p_note), ''), 'Approved'));
end $$;
