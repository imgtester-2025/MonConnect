-- Business tiers and prices, advert prices, and the founding business offer.
--
--   * Prices and what each plan includes stay in tables; administrators change prices with an audited reason.
--   * Free plans given by the team (source = 'manual') now get reminders before they end, and are closed
--     when they do. The business then has the free Basic listing. Nothing is ever charged automatically.
--   * The founding offer gives the first N businesses a plan free for M months, without Stripe.
--   * None of this touches reviews, ratings, search order or moderation.

-- ---------------------------------------------------------------------------
-- Plan prices. Only the untouched starting prices are replaced.
-- ---------------------------------------------------------------------------
update public.plan_prices p set amount_pence = v.new_pence
  from (values ('enhanced', 499, 600), ('premium', 999, 1200), ('island_advertiser', 1999, 2500)) v(plan_code, old_pence, new_pence)
 where p.plan_code = v.plan_code and p.billing_interval = 'month' and p.amount_pence = v.old_pence;
insert into public.plan_prices (plan_code, billing_interval, amount_pence) values
  ('enhanced', 'year', 6000), ('premium', 'year', 12000), ('island_advertiser', 'year', 25000)
on conflict (plan_code, billing_interval) do nothing;

-- What each step up adds. Enhanced gains a small gallery. Island Advertiser includes one banner at a time in
-- the standard spaces; the header, homepage and category spaces are booked separately, at their own price.
insert into public.plan_entitlements (plan_code, feature, limit_value) values
  ('enhanced', 'gallery', 3), ('advertiser_only', 'homepage_exposure', null)
on conflict (plan_code, feature) do nothing;
update public.plan_entitlements set limit_value = 1
 where plan_code = 'island_advertiser' and feature = 'banner_placements' and limit_value is null;
delete from public.plan_entitlements where plan_code = 'island_advertiser' and feature = 'homepage_exposure';

update public.subscription_plans set
  description_en = 'Your business in the directory: name, category, areas served, contact details and website link.',
  description_cy = 'Eich busnes yn y cyfeiriadur: enw, categori, ardaloedd a wasanaethir, manylion cyswllt a dolen i''ch gwefan.'
 where code = 'basic';
update public.subscription_plans set
  description_en = 'Everything in Basic, plus your logo, cover image, full description, social links and 3 photos.',
  description_cy = 'Popeth yn Sylfaenol, a''ch logo, delwedd clawr, disgrifiad llawn, dolenni cymdeithasol a 3 llun.'
 where code = 'enhanced';
update public.subscription_plans set
  description_en = 'Everything in Enhanced, plus a full business page with your services or menu, prices, offers, 12 photos and enquiries from members.',
  description_cy = 'Popeth yn Gwell, a thudalen fusnes lawn gyda''ch gwasanaethau neu''ch bwydlen, prisiau, cynigion, 12 llun ac ymholiadau gan aelodau.'
 where code = 'premium';
update public.subscription_plans set
  description_en = 'Everything in Premium, plus a banner advert in a standard space while your plan runs, and statistics showing views and clicks.',
  description_cy = 'Popeth yn Premiwm, a hysbyseb baner mewn lle safonol tra bydd eich cynllun yn rhedeg, ac ystadegau edrychiadau a chliciau.'
 where code = 'island_advertiser';
update public.subscription_plans set
  description_en = 'Banner adverts without a paid plan, booked by the month in the space you choose.',
  description_cy = 'Hysbysebion baner heb gynllun taledig, wedi''u harchebu fesul mis yn y lle a ddewiswch.'
 where code = 'advertiser_only';

-- ---------------------------------------------------------------------------
-- Advert spaces: a monthly price each, and which ones a plan doesn't include
-- ---------------------------------------------------------------------------
alter table public.placements
  add column monthly_pence integer check (monthly_pence is null or monthly_pence between 100 and 100000),
  add column premium boolean not null default false;
update public.placements set
  premium = code in ('header', 'homepage', 'category'),
  monthly_pence = case when code in ('header', 'homepage') then 4000 when code = 'category' then 3000 else 2000 end
 where true;

create or replace function app.banner_allowed(p_org uuid, p_placement text) returns boolean
language sql stable security definer set search_path = public as $$
  select app.org_has(p_org, 'banner_placements')
     and (app.org_has(p_org, 'homepage_exposure')
          or not exists (select 1 from placements where code = p_placement and premium))
$$;

create or replace function app.campaign_serving(c public.advertising_campaigns) returns boolean
language sql stable security definer set search_path = public as $$
  select c.status = 'approved' and now() between c.starts_at and c.ends_at
     and (c.booked_by_admin or app.banner_allowed(c.organisation_id, c.placement_code))
     and exists (select 1 from organisations o where o.id = c.organisation_id and o.deleted_at is null
                   and o.directory_status <> 'suspended')
     and exists (select 1 from placements p where p.code = c.placement_code and p.active)
$$;

-- Campaigns that come with a plan keep to its spaces and its number at a time. Separate bookings don't.
create or replace function app.check_campaign_allowance() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  lim integer;
begin
  if new.booked_by_admin or new.status not in ('pending_review', 'approved') or new.status = old.status then
    return new;
  end if;
  lim := app.org_limit(new.organisation_id, 'banner_placements');
  if lim is null then return new; end if; -- campaign_submit has already refused businesses with no banners.
  perform app.require(app.banner_allowed(new.organisation_id, new.placement_code),
                      'This space is booked separately. Choose another, or ask the Môn Connect team to book it.');
  -- One check at a time for each business, so two adverts can't both take the last one.
  perform pg_advisory_xact_lock(hashtextextended('campaign_allowance:' || new.organisation_id, 0));
  perform app.require((select count(*) from advertising_campaigns o
                        where o.organisation_id = new.organisation_id and o.id <> new.id and not o.booked_by_admin
                          and o.status in ('pending_review', 'approved')
                          and o.starts_at < new.ends_at and o.ends_at > new.starts_at) < lim,
                      format('Your plan includes %s banner advert at a time, and those dates overlap another one', lim));
  return new;
end $$;
create trigger campaigns_allowance before update of status on public.advertising_campaigns
  for each row execute function app.check_campaign_allowance();

-- Only as many gallery photos as the plan includes are public. The rest are kept for a later upgrade.
create or replace function app.image_within_limit(p_image uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from (select id, row_number() over (order by position, created_at, id) n
                                  from business_images where organisation_id = p_org) x
                  where x.id = p_image and x.n <= app.org_limit(p_org, 'gallery'))
$$;
drop policy business_images_read on public.business_images;
create policy business_images_read on public.business_images for select
  using (app.org_editor(organisation_id) or app.is_staff()
         or (app.image_within_limit(id, organisation_id) and exists (select 1 from organisations o where o.id = organisation_id)));

-- The message names the plan that includes the section, read from the plan tables.
create or replace function app.check_business_content() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  needed text := case tg_table_name
    when 'business_images' then 'gallery'
    when 'business_services' then 'services'
    when 'business_offers' then 'offers'
  end;
  lim integer := app.org_limit(new.organisation_id, needed);
  used integer;
begin
  if lim is null then
    raise exception 'This needs the % plan or above', (
      select p.name_en from subscription_plans p join plan_entitlements e on e.plan_code = p.code
       where e.feature = needed and p.kind = 'directory' and p.active order by p.rank limit 1)
      using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then
    execute format('select count(*) from public.%I where organisation_id = $1', tg_table_name) into used using new.organisation_id;
    if used >= lim then
      raise exception 'Your plan''s limit for this section has been reached' using errcode = 'check_violation';
    end if;
  end if;
  if tg_table_name = 'business_services' then
    if to_jsonb(new) ->> 'price_text' is not null and not app.org_has(new.organisation_id, 'prices') then
      raise exception 'Prices need the Premium plan or above' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Administrators set prices
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_plan_price(p_plan text, p_interval text, p_pence integer, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  before_pence integer;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  perform app.require(exists (select 1 from subscription_plans where code = p_plan and kind = 'directory' and code <> 'basic'), 'Choose a paid plan');
  perform app.require(p_interval in ('month', 'year'), 'Choose monthly or yearly');
  perform app.require(p_pence is null or p_pence between 100 and 100000, 'The price must be between £1 and £1,000');
  select amount_pence into before_pence from plan_prices where plan_code = p_plan and billing_interval = p_interval for update;
  -- Businesses already paying keep the price they signed up at (see ensureStripePrice).
  insert into plan_prices (plan_code, billing_interval, amount_pence) values (p_plan, p_interval, p_pence)
  on conflict (plan_code, billing_interval) do update set amount_pence = excluded.amount_pence;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
  values (auth.uid(), 'plan_price_changed', 'plan_prices', p_plan || ':' || p_interval,
          jsonb_build_object('amount_pence', before_pence), jsonb_build_object('amount_pence', p_pence), p_reason);
end $$;

create or replace function public.admin_set_placement_price(p_placement text, p_pence integer, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  before_pence integer;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  perform app.require(p_pence is null or p_pence between 100 and 100000, 'The price must be between £1 and £1,000');
  select monthly_pence into before_pence from placements where code = p_placement for update;
  perform app.require(found, 'Advert space not found');
  update placements set monthly_pence = p_pence where code = p_placement;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, reason)
  values (auth.uid(), 'placement_price_changed', 'placements', p_placement,
          jsonb_build_object('monthly_pence', before_pence), jsonb_build_object('monthly_pence', p_pence), p_reason);
end $$;

-- ---------------------------------------------------------------------------
-- The founding business offer
-- ---------------------------------------------------------------------------
insert into public.feature_flags (key, enabled, description) values
  ('founding.open', true, 'Founding business offer: businesses can take a free place')
on conflict (key) do nothing;
insert into public.site_settings (key, value, is_public, description) values
  ('founding.places', '50', true, 'Founding offer: number of places'),
  ('founding.months', '6', true, 'Founding offer: free months for each business'),
  ('founding.plan', '"premium"', true, 'Founding offer: the plan given free'),
  ('plans.reminder_days', '[30, 7]', false, 'Days before a free plan ends when the business is reminded')
on conflict (key) do nothing;

create table public.founding_members (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  joined_by uuid references auth.users (id) on delete set null,
  joined_at timestamptz not null default now(),
  plan_code text not null references public.subscription_plans (code),
  months integer not null check (months between 1 and 24),
  -- Null until the business is first published, when its free months start in full.
  started_at timestamptz,
  -- The free plan itself; its current_period_end is the date the offer ends.
  subscription_id uuid references public.subscriptions (id) on delete set null,
  origin public.data_origin not null default app.default_origin()
);
create trigger founding_members_origin_guard before insert or update of origin on public.founding_members
  for each row execute function app.guard_record_origin();
alter table public.founding_members enable row level security;
create policy founding_members_read on public.founding_members for select
  using (app.org_editor(organisation_id) or app.is_admin());
revoke all on public.founding_members from anon, authenticated;
grant select on public.founding_members to authenticated;

-- The badge, readable wherever the business is. Kept after the free months end.
alter table public.organisations add column founding_business boolean not null default false;
create or replace function app.guard_founding_badge() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.founding_business := false;
    elsif new.founding_business <> old.founding_business then
      raise exception 'That field cannot be changed' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
create trigger organisations_founding_guard before insert or update on public.organisations
  for each row execute function app.guard_founding_badge();

create or replace function app.founding_plan() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select code from subscription_plans
                    where code = app.setting('founding.plan') #>> '{}' and kind = 'directory' and active and code <> 'basic'), 'premium')
$$;

-- What the public sees. "taken" counts real places given out, never a made-up number.
create or replace function public.founding_offer() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'open', x.enabled and x.taken < x.places, 'enabled', x.enabled, 'places', x.places, 'taken', x.taken,
    'left', greatest(x.places - x.taken, 0), 'months', x.months, 'plan', p.code, 'name_en', p.name_en, 'name_cy', p.name_cy)
  from (select coalesce((select enabled from feature_flags where key = 'founding.open'), false) enabled,
               least(greatest(app.setting_int('founding.places', 50), 0), 1000) places,
               least(greatest(app.setting_int('founding.months', 6), 1), 24) months,
               (select count(*) from founding_members)::int taken) x
  join subscription_plans p on p.code = app.founding_plan()
$$;

create or replace function public.founding_join(p_org uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  o organisations;
  offer jsonb;
  ends timestamptz;
  sid uuid;
begin
  perform app.require_member();
  perform app.require(app.org_manager(p_org), 'Only the owner or a manager can take a founding place');
  -- One at a time, so the last place can't be given out twice.
  perform pg_advisory_xact_lock(hashtextextended('founding_offer', 0));
  select * into o from organisations where id = p_org and deleted_at is null for update;
  perform app.require(found, 'Business not found');
  perform app.require(not exists (select 1 from founding_members where organisation_id = p_org), 'This business already has a founding place');
  offer := public.founding_offer();
  perform app.require((offer ->> 'enabled')::boolean, 'The founding offer is not open at the moment');
  perform app.require((offer ->> 'left')::int > 0, 'All the founding places have been taken');
  perform app.require(o.directory_status in ('pending', 'published'), 'Submit your business to the directory first');
  ends := now() + make_interval(months => (offer ->> 'months')::int);
  insert into subscriptions (organisation_id, plan_code, status, source, current_period_end, note, origin)
  values (p_org, offer ->> 'plan', 'complimentary', 'manual', ends, 'Founding business offer', o.origin) returning id into sid;
  insert into founding_members (organisation_id, joined_by, plan_code, months, started_at, subscription_id, origin)
  values (p_org, auth.uid(), offer ->> 'plan', (offer ->> 'months')::int,
          case when o.directory_status = 'published' then now() end, sid, o.origin);
  update organisations set founding_business = true where id = p_org;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'founding_joined', 'founding_members', p_org::text,
          jsonb_build_object('plan', offer ->> 'plan', 'until', ends));
  return ends;
end $$;

-- Time spent waiting for a moderator doesn't use up the free months.
create or replace function app.founding_published() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  f founding_members;
begin
  update founding_members set started_at = now()
   where organisation_id = new.id and started_at is null returning * into f;
  if found then
    update subscriptions set current_period_end = now() + make_interval(months => f.months), reminders_sent = '{}'
     where id = f.subscription_id and status = 'complimentary';
  end if;
  return null;
end $$;
create trigger organisations_founding_published after update of directory_status on public.organisations
  for each row when (new.directory_status = 'published' and old.directory_status <> 'published')
  execute function app.founding_published();

create or replace function public.admin_set_founding_offer(
  p_open boolean, p_places integer, p_months integer, p_plan text, p_reminder_days integer[], p_reason text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  perform app.require(p_open is not null, 'Choose open or closed');
  perform app.require(p_places between 1 and 1000, 'Places must be between 1 and 1,000');
  perform app.require(p_months between 1 and 24, 'Free months must be between 1 and 24');
  perform app.require(exists (select 1 from subscription_plans where code = p_plan and kind = 'directory' and active and code <> 'basic'), 'Choose a paid plan');
  perform app.require(cardinality(p_reminder_days) between 1 and 5
                      and not exists (select 1 from unnest(p_reminder_days) d where d is null or d not between 1 and 90),
                      'Reminders must be 1 to 5 numbers of days, each between 1 and 90');
  -- Settings and flags carry their own audit trigger; this entry adds the reason.
  update feature_flags set enabled = p_open where key = 'founding.open';
  update site_settings s set value = v.value
    from (values ('founding.places', to_jsonb(p_places)), ('founding.months', to_jsonb(p_months)),
                 ('founding.plan', to_jsonb(p_plan)), ('plans.reminder_days', to_jsonb(p_reminder_days))) v(key, value)
   where s.key = v.key;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'founding_offer_changed', 'site_settings', 'founding',
          jsonb_build_object('open', p_open, 'places', p_places, 'months', p_months, 'plan', p_plan, 'reminder_days', p_reminder_days), p_reason);
end $$;

create or replace function public.admin_founding_members() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id, 'name', o.name, 'slug', o.slug, 'status', o.directory_status, 'joined_at', f.joined_at,
      'started', f.started_at is not null, 'plan', f.plan_code, 'ends_at', s.current_period_end,
      'free_now', coalesce(s.status = 'complimentary' and s.current_period_end > now(), false),
      'paying', app.org_pays(o.id), 'reminders_sent', coalesce(cardinality(s.reminders_sent), 0),
      'email', coalesce(o.email, (select u.email from organisation_members m join auth.users u on u.id = m.user_id
                                   where m.organisation_id = o.id and m.member_role = 'owner' order by m.user_id limit 1))
    ) order by f.joined_at)
    from founding_members f join organisations o on o.id = f.organisation_id
    left join subscriptions s on s.id = f.subscription_id), '[]');
end $$;

create or replace function public.admin_founding_remove(p_org uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  f founding_members;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  delete from founding_members where organisation_id = p_org returning * into f;
  perform app.require(f.organisation_id is not null, 'Founding business not found');
  update subscriptions set status = 'cancelled', current_period_end = now(), note = p_reason
   where id = f.subscription_id and status = 'complimentary';
  update organisations set founding_business = false where id = p_org;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, reason)
  values (auth.uid(), 'founding_removed', 'founding_members', p_org::text,
          jsonb_build_object('plan', f.plan_code, 'joined_at', f.joined_at), p_reason);
end $$;

-- ---------------------------------------------------------------------------
-- When a free plan ends: reminders first, then the free Basic listing
-- ---------------------------------------------------------------------------
alter table public.subscriptions add column reminders_sent integer[] not null default '{}';

create or replace function app.org_pays(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from subscriptions where organisation_id = p_org and source = 'stripe' and status in ('active', 'trialing', 'past_due'))
$$;

-- A business that chooses a plan early keeps its free time: Stripe takes the first payment when it ends.
-- Only for the free plan's own level or below, so a free Premium can't become a free Island Advertiser.
create or replace function public.billing_free_until(p_org uuid, p_plan text) returns timestamptz
language sql stable security definer set search_path = public as $$
  select max(s.current_period_end)
    from subscriptions s join subscription_plans given on given.code = s.plan_code
    join subscription_plans chosen on chosen.code = p_plan
   where s.organisation_id = p_org and s.source = 'manual' and s.status = 'complimentary' and s.current_period_end > now()
     and given.kind = 'directory' and chosen.kind = 'directory' and chosen.rank <= given.rank and not app.org_pays(p_org)
$$;

-- A message from the Môn Connect team, shown in Messages with the header badge.
create or replace function app.team_message(p_member uuid, p_subject text, p_body text, p_origin public.data_origin) returns void
language plpgsql security definer set search_path = public as $$
declare
  tid uuid;
begin
  insert into support_threads (member_id, subject, started_by_staff, staff_read_at, origin)
  values (p_member, left(p_subject, 120), true, clock_timestamp(), p_origin) returning id into tid;
  insert into support_messages (thread_id, sender_id, from_staff, body, origin) values (tid, null, true, p_body, p_origin);
  perform app.notify(p_member, 'support_reply', jsonb_build_object('thread_id', tid), 'support:' || tid);
end $$;

create or replace function app.day_text(p_at timestamptz, p_locale public.locale_code) returns text
language sql stable as $$
  select extract(day from d)::int || ' ' ||
         case when p_locale = 'cy'
              then (array['Ionawr', 'Chwefror', 'Mawrth', 'Ebrill', 'Mai', 'Mehefin', 'Gorffennaf', 'Awst', 'Medi', 'Hydref', 'Tachwedd', 'Rhagfyr'])[extract(month from d)::int]
              else (array['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'])[extract(month from d)::int] end
         || ' ' || extract(year from d)::int
    from (select p_at at time zone 'Europe/London' d) x
$$;

-- Tells a business's owners and managers, each in their own language, that a free plan is ending or has ended.
create or replace function app.tell_plan_ending(p_subscription uuid, p_ended boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  s subscriptions;
  o organisations;
  p subscription_plans;
  m record;
  billing boolean := coalesce((select enabled from feature_flags where key = 'billing.enabled'), false);
  day text;
begin
  select * into s from subscriptions where id = p_subscription;
  select * into o from organisations where id = s.organisation_id and deleted_at is null;
  if not found then return; end if;
  select * into p from subscription_plans where code = s.plan_code;
  for m in select pr.id, pr.preferred_locale loc from organisation_members om join profiles pr on pr.id = om.user_id
            where om.organisation_id = o.id and om.member_role in ('owner', 'manager') loop
    day := app.day_text(s.current_period_end, m.loc);
    if m.loc = 'cy' then
      perform app.team_message(m.id,
        case when p_ended then 'Mae''ch cynllun am ddim wedi dod i ben' else 'Mae''ch cynllun am ddim yn dod i ben ar ' || day end,
        case when p_ended then
          format('Daeth cynllun %s am ddim %s i ben ar %s, felly mae gennych chi''r rhestriad Sylfaenol am ddim nawr. Does dim byd wedi''i godi arnoch chi.', p.name_cy, o.name, day)
        else
          format('Mae cynllun %s am ddim %s yn dod i ben ar %s.', p.name_cy, o.name, day)
        end || E'\n\n' ||
        case when not billing then 'Dydy cynlluniau taledig ddim ar werth eto, felly does dim angen i chi wneud dim.'
             when p_ended then 'I gael eich tudalen lawn yn ôl, dewiswch gynllun o dan Cynllun a thalu ar dudalen eich busnes.'
             else 'I''w gadw, dewiswch gynllun o dan Cynllun a thalu ar dudalen eich busnes. Os dewiswch chi''r un cynllun neu un llai cyn hynny, bydd y taliad cyntaf yn aros nes i''ch amser am ddim ddod i ben.' end
        || E'\n\n' ||
        case when p_ended then 'Rydyn ni wedi cadw''ch lluniau, gwasanaethau a chynigion, yn barod os byddwch chi''n uwchraddio.'
             else 'Os na wnewch chi ddim, bydd eich busnes yn symud i''r rhestriad Sylfaenol am ddim. Fyddwn ni byth yn codi tâl arnoch chi''n awtomatig, a byddwn ni''n cadw''ch lluniau, gwasanaethau a chynigion.' end,
        o.origin);
    else
      perform app.team_message(m.id,
        case when p_ended then 'Your free plan has ended' else 'Your free plan ends on ' || day end,
        case when p_ended then
          format('The free %s plan for %s ended on %s, so you now have the free Basic listing. You haven''t been charged.', p.name_en, o.name, day)
        else
          format('The free %s plan for %s ends on %s.', p.name_en, o.name, day)
        end || E'\n\n' ||
        case when not billing then 'Paid plans aren''t on sale yet, so there''s nothing you need to do.'
             when p_ended then 'To get your full page back, choose a plan under Plan and billing on your business page.'
             else 'To keep it, choose a plan under Plan and billing on your business page. If you choose the same plan or a smaller one before then, the first payment waits until your free time ends.' end
        || E'\n\n' ||
        case when p_ended then 'We''ve kept your photos, services and offers, ready if you upgrade.'
             else 'If you do nothing, your business moves to the free Basic listing. We never charge you automatically, and we''ll keep your photos, services and offers.' end,
        o.origin);
    end if;
  end loop;
end $$;

-- Runs daily. Safe to run again: each reminder goes once, and an ended plan is closed once.
create or replace function app.run_plan_endings() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  days integer[];
  due integer[];
  s record;
  reminded integer := 0;
  ended integer := 0;
begin
  select array_agg(d::int) into days
    from jsonb_array_elements_text(case when jsonb_typeof(app.setting('plans.reminder_days')) = 'array'
                                        then app.setting('plans.reminder_days') else '[30, 7]' end) d
   where d ~ '^[0-9]{1,2}$';

  for s in update subscriptions set status = 'cancelled'
            where source = 'manual' and status = 'complimentary' and current_period_end <= now()
            returning id, organisation_id loop
    ended := ended + 1;
    if not app.org_pays(s.organisation_id) then perform app.tell_plan_ending(s.id, true); end if;
  end loop;

  for s in select id, organisation_id, current_period_end, reminders_sent from subscriptions
            where source = 'manual' and status = 'complimentary' and current_period_end > now() for update loop
    -- If several are due at once (a missed run, or a short grant), they count as one reminder.
    select array_agg(d) into due from unnest(days) d
     where s.current_period_end <= now() + make_interval(days => d) and not d = any (s.reminders_sent);
    if due is null then continue; end if;
    update subscriptions set reminders_sent = reminders_sent || due where id = s.id;
    if app.org_pays(s.organisation_id) then continue; end if;
    perform app.tell_plan_ending(s.id, false);
    reminded := reminded + 1;
  end loop;
  return jsonb_build_object('reminded', reminded, 'ended', ended);
end $$;

-- For databases without pg_cron, and for administrators who don't want to wait for the morning.
create or replace function public.admin_run_plan_endings() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  result jsonb;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  result := app.run_plan_endings();
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'plan_endings_run', 'subscriptions', 'all', result);
  return result;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('mon-connect-plan-endings', '20 7 * * *', 'select app.run_plan_endings()');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function app.team_message(uuid, text, text, public.data_origin), app.tell_plan_ending(uuid, boolean),
  app.run_plan_endings() from public, anon, authenticated;
revoke execute on function public.billing_free_until(uuid, text) from public, anon, authenticated;
grant execute on function public.billing_free_until(uuid, text) to service_role;
revoke execute on function public.founding_offer() from public;
grant execute on function public.founding_offer() to anon, authenticated;
revoke execute on function public.founding_join(uuid), public.admin_set_plan_price(text, text, integer, text),
  public.admin_set_placement_price(text, integer, text), public.admin_founding_members(), public.admin_founding_remove(uuid, text),
  public.admin_set_founding_offer(boolean, integer, integer, text, integer[], text), public.admin_run_plan_endings() from public, anon;
grant execute on function public.founding_join(uuid), public.admin_set_plan_price(text, text, integer, text),
  public.admin_set_placement_price(text, integer, text), public.admin_founding_members(), public.admin_founding_remove(uuid, text),
  public.admin_set_founding_offer(boolean, integer, integer, text, integer[], text), public.admin_run_plan_endings() to authenticated;
