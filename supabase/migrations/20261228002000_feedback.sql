-- "Tell us what you think": a feedback page open to everyone, and a "You said, we did" list.
--
-- * feedback holds what people send. It arrives only through the feedback Edge Function, which checks
--   with Cloudflare Turnstile that a person sent it. Only administrators can read it.
-- * feedback_outcomes is the public list. An administrator writes each entry in their own words, so
--   nothing a visitor typed is ever shown on the site.
-- * New feedback joins the email alerts: at most one email an hour, after anything reported or held.
-- * Feedback is deleted after 12 months, and the scrambled internet address after two days.

insert into public.site_settings (key, value, is_public, description) values
  ('feedback.max_per_hour', '5', false, 'Most feedback messages an hour from one internet address'),
  ('feedback.max_per_day', '200', false, 'Most feedback messages a day from everyone together')
on conflict (key) do nothing;

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('idea', 'problem', 'other')),
  message text not null check (char_length(trim(message)) between 5 and 3000),
  -- Both optional: only for people who would like a reply.
  name text check (char_length(name) between 1 and 80),
  email text check (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  locale public.locale_code not null default 'en',
  status text not null default 'new' check (status in ('new', 'done')),
  ip_hash text,
  created_at timestamptz not null default now()
);
create index feedback_status_idx on public.feedback (status, created_at desc);
create index feedback_created_idx on public.feedback (created_at);

alter table public.feedback enable row level security;
create policy feedback_admin_read on public.feedback for select to authenticated using (app.is_admin());
create policy feedback_admin_update on public.feedback for update to authenticated using (app.is_admin()) with check (app.is_admin());
create policy feedback_admin_delete on public.feedback for delete to authenticated using (app.is_admin());
-- No audit trigger: the audit log would keep a copy of messages after they are deleted.
revoke all on public.feedback from anon, authenticated;
grant select (id, kind, message, name, email, locale, status, created_at) on public.feedback to authenticated;
grant update (status) on public.feedback to authenticated;
grant delete on public.feedback to authenticated;

create table public.feedback_outcomes (
  id uuid primary key default gen_random_uuid(),
  said_en text not null check (char_length(trim(said_en)) between 3 and 300),
  did_en text not null check (char_length(trim(did_en)) between 3 and 600),
  -- Without Welsh, the English is shown on the Welsh page too.
  said_cy text check (char_length(trim(said_cy)) between 3 and 300),
  did_cy text check (char_length(trim(did_cy)) between 3 and 600),
  done_on date not null default current_date,
  published boolean not null default false,
  updated_at timestamptz not null default now(),
  check ((said_cy is null) = (did_cy is null))
);
create index feedback_outcomes_list_idx on public.feedback_outcomes (done_on desc) where published;
create trigger feedback_outcomes_touch before update on public.feedback_outcomes for each row execute function app.touch_updated_at();
create trigger feedback_outcomes_audit after insert or update or delete on public.feedback_outcomes for each row execute function app.write_audit();
alter table public.feedback_outcomes enable row level security;
create policy feedback_outcomes_read on public.feedback_outcomes for select using (published or app.is_admin());
create policy feedback_outcomes_admin on public.feedback_outcomes for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.feedback_outcomes from anon, authenticated;
grant select on public.feedback_outcomes to anon, authenticated;
grant insert, update, delete on public.feedback_outcomes to authenticated;

create or replace function app.clear_feedback() returns void
language sql security definer set search_path = public as $$
  update feedback set ip_hash = null where ip_hash is not null and created_at < now() - interval '2 days';
  delete from feedback where created_at < now() - interval '12 months';
$$;

-- Called by the Edge Function once Cloudflare has confirmed a person sent it.
create or replace function public.feedback_submit_internal(
  p_kind text, p_message text, p_name text, p_email text, p_locale public.locale_code, p_ip_hash text
) returns text
language plpgsql security definer set search_path = public as $$
begin
  -- One at a time, so that several at once can't slip past the limits.
  perform pg_advisory_xact_lock(hashtext('feedback_submit'));
  perform app.clear_feedback();
  if (select count(*) from feedback where created_at > now() - interval '1 day') >= app.setting_int('feedback.max_per_day', 200)
     or (p_ip_hash is not null
         and (select count(*) from feedback where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= app.setting_int('feedback.max_per_hour', 5)) then
    return 'rate_limited';
  end if;
  insert into feedback (kind, message, name, email, locale, ip_hash)
  values (p_kind, trim(p_message), nullif(trim(p_name), ''), nullif(lower(trim(p_email)), ''), p_locale, p_ip_hash);
  return 'ok';
end $$;

-- ---------------------------------------------------------------------------
-- Email alerts
-- ---------------------------------------------------------------------------
alter table public.moderation_alerts add column feedback_id uuid references public.feedback (id) on delete cascade;
alter table public.moderation_alerts drop constraint moderation_alerts_kind_check;
alter table public.moderation_alerts add constraint moderation_alerts_kind_check check (kind in ('report', 'held', 'test', 'feedback'));
alter table public.moderation_alerts add constraint moderation_alerts_feedback_check check ((kind = 'feedback') = (feedback_id is not null));
create index moderation_alerts_feedback_idx on public.moderation_alerts (feedback_id);

create or replace function app.alert_feedback() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into moderation_alerts (kind, feedback_id, target_key) values ('feedback', new.id, 'feedback:' || new.id);
  return null;
exception when others then
  raise warning 'Feedback alert not saved: %', sqlerrm;
  return null;
end $$;
create trigger feedback_alert after insert on public.feedback for each row execute function app.alert_feedback();

create or replace function app.run_alerts() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.clear_feedback();
  delete from moderation_alerts where sent_at < now() - interval '90 days';
  if exists (select 1 from moderation_alerts where sent_at is null) then perform app.call_alerts(); end if;
end $$;

-- As before, with feedback: it waits an hour after the last feedback email, and goes after everything else.
create or replace function public.moderation_alerts_claim() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s app.alert_state;
  sent_lately integer;
  any_urgent boolean;
  ids uuid[];
  recipient text;
begin
  -- One at a time, so that two calls can't send the same alert.
  select * into s from app.alert_state for update;
  recipient := app.alert_email();
  if not s.enabled or recipient is null then return null; end if;

  -- Dealt with before an email went.
  delete from moderation_alerts a
   where a.sent_at is null and a.kind <> 'test'
     and not exists (select 1 from reports r where r.id = a.report_id and r.status in ('open', 'in_review'))
     and not exists (select 1 from moderation_queue q where q.id = a.queue_id and q.status = 'pending')
     and not exists (select 1 from feedback f where f.id = a.feedback_id and f.status = 'new');

  -- After a failure the wait grows from five minutes to an hour.
  select array_agg(id order by urgent desc, kind = 'feedback', created_at), bool_or(urgent) into ids, any_urgent
    from moderation_alerts
   where sent_at is null and (claimed_at is null or claimed_at < now() - least(attempts, 12) * interval '5 minutes')
     and (kind <> 'feedback'
          or not exists (select 1 from moderation_alerts e where e.kind = 'feedback' and e.sent_at > now() - interval '1 hour'));
  if ids is null then return null; end if;
  select count(distinct sent_at) into sent_lately from moderation_alerts where sent_at > now() - interval '1 hour';
  if sent_lately >= (case when any_urgent then app.setting_int('alerts.max_urgent_emails_per_hour', 30)
                         else app.setting_int('alerts.max_emails_per_hour', 10) end) then
    return null;
  end if;
  ids := ids[1:25];
  update moderation_alerts set claimed_at = now(), attempts = attempts + 1 where id = any (ids);

  return jsonb_build_object(
    'to', recipient,
    'locale', coalesce((select p.preferred_locale::text from auth.users u join profiles p on p.id = u.id where lower(u.email::text) = lower(recipient)), 'en'),
    'alerts', (
      select jsonb_agg(jsonb_build_object(
          'id', a.id, 'kind', a.kind, 'urgent', a.urgent, 'at', coalesce(r.created_at, q.created_at, a.created_at),
          'about', case when a.kind = 'feedback' then f.kind
                        when r.id is null then q.content_kind
                        when r.target_listing_id is not null then 'listing' when r.target_message_id is not null then 'message'
                        when r.target_review_id is not null then 'review' when r.target_job_id is not null then 'job'
                        when r.target_organisation_id is not null then 'business' else 'member' end,
          'reasons', case when r.id is null then to_jsonb(q.reasons) else jsonb_build_array(r.reason) end,
          -- Left out where the words themselves may be harmful or private.
          'title', case when 'bot:child_safety' = any (q.reasons) then null else left(coalesce(l.title, j.title, e.title_en, e.title_cy, o.name), 120) end
        ) order by a.urgent desc, a.kind = 'feedback', a.created_at)
        from moderation_alerts a
        left join reports r on r.id = a.report_id
        left join moderation_queue q on q.id = a.queue_id
        left join feedback f on f.id = a.feedback_id
        left join marketplace_listings l on l.id = coalesce(r.target_listing_id, q.listing_id)
        left join jobs j on j.id = coalesce(r.target_job_id, q.job_id)
        left join events e on e.id = q.event_id
        left join organisations o on o.id = coalesce(r.target_organisation_id, q.organisation_id)
       where a.id = any (ids)));
end $$;

-- As before, with the feedback nobody has dealt with yet.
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
    'feedback_new', case when admin then (select count(*) from feedback where status = 'new') end
  ) into result
  from launch_state ls where ls.id = 1;
  return result;
end $$;

revoke execute on function app.clear_feedback(), app.alert_feedback() from public, anon, authenticated;
revoke execute on function public.feedback_submit_internal(text, text, text, text, public.locale_code, text) from public, anon, authenticated;
grant execute on function public.feedback_submit_internal(text, text, text, text, public.locale_code, text) to service_role;
