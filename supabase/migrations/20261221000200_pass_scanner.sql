-- Puffin Pass scanner for businesses, and visit counting.
-- Each business gets a secret scanner link for the shop's phone or tablet (no staff logins).
-- Scanning a card through it shows that business's own offer for the card and lets staff record
-- "discount given". Visits are counted per business and offer; a card can be used once a day per
-- business by default (site setting). The link only checks cards and records visits for its own
-- business: it can't see members' details beyond what the public check page shows.

create table public.pass_scanners (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  token text not null unique check (token ~ '^[a-f0-9]{32}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.pass_visits (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  pass_id uuid not null references public.passes (id) on delete cascade,
  offer_id uuid references public.pass_offers (id) on delete set null,
  offer_title text not null,
  visit_day date not null default current_date,
  recorded_at timestamptz not null default now(),
  origin public.data_origin not null default app.default_origin()
);
create index pass_visits_org_idx on public.pass_visits (organisation_id, recorded_at desc);
create index pass_visits_pass_day_idx on public.pass_visits (pass_id, organisation_id, visit_day);
create trigger pass_visits_origin_guard before insert or update of origin on public.pass_visits
  for each row execute function app.guard_record_origin();

alter table public.pass_scanners enable row level security;
alter table public.pass_visits enable row level security;
-- Scanner links are read and changed through the functions below only.
create policy pass_visits_read on public.pass_visits for select to authenticated
  using (app.org_editor(organisation_id) or app.is_admin());
revoke all on public.pass_scanners, public.pass_visits from anon, authenticated;
grant select on public.pass_visits to authenticated;

insert into public.site_settings (key, value, is_public, description) values
  ('pass.visits_per_day_per_business', '1', false, 'How many times a day a Puffin Pass can be used at the same business (0 = no limit)')
on conflict (key) do nothing;

create or replace function app.org_manager_or_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_admin() or exists (select 1 from organisation_members where organisation_id = p_org and user_id = auth.uid()
                                   and member_role in ('owner', 'manager'))
$$;
revoke execute on function app.org_manager_or_admin(uuid) from public, anon;

-- The business's scanner link token, made on first use. Owners and managers only.
create or replace function public.business_pass_scanner(p_org uuid, p_reset boolean default false) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  tok text;
begin
  perform app.require(app.org_manager_or_admin(p_org), 'Only the business owner or a manager can manage the scanner link');
  if p_reset then
    delete from pass_scanners where organisation_id = p_org;
    insert into audit_logs (actor_id, action, entity_type, entity_id, reason)
    values (auth.uid(), 'pass_scanner_reset', 'organisations', p_org::text, 'New scanner link');
  end if;
  select token into tok from pass_scanners where organisation_id = p_org;
  if tok is null then
    insert into pass_scanners (organisation_id, token, created_by)
    values (p_org, encode(extensions.gen_random_bytes(16), 'hex'), auth.uid()) returning token into tok;
  end if;
  return tok;
end $$;

create or replace function app.scanner_org(p_scanner text) returns uuid
language sql stable security definer set search_path = public as $$
  select s.organisation_id from pass_scanners s join organisations o on o.id = s.organisation_id
  where s.token = lower(coalesce(p_scanner, '')) and o.deleted_at is null and o.directory_status = 'published'
$$;
revoke execute on function app.scanner_org(text) from public, anon, authenticated;

-- What the business sees after scanning a card: valid or not, and its own offers for this card.
create or replace function public.pass_scan(p_scanner text, p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  org uuid := app.scanner_org(p_scanner);
  p passes;
  per_day integer := app.setting_int('pass.visits_per_day_per_business', 1);
  used integer;
begin
  if org is null then return jsonb_build_object('scanner', false); end if;
  select * into p from passes where verify_token = lower(coalesce(p_token, ''));
  if p.id is null then
    return jsonb_build_object('scanner', true, 'business', (select name from organisations where id = org), 'found', false);
  end if;
  select count(*) into used from pass_visits where pass_id = p.id and organisation_id = org and visit_day = current_date;
  return jsonb_build_object(
    'scanner', true,
    'business', (select name from organisations where id = org),
    'found', true,
    'valid', p.status = 'active' and current_date between p.valid_from and p.valid_until,
    'status', p.status,
    'name', split_part(p.name_on_card, ' ', 1)
            || coalesce(' ' || nullif(left(split_part(p.name_on_card, ' ', 2), 1), '') || '.', ''),
    'card_end', right(p.card_number, 4),
    'valid_until', p.valid_until,
    'categories', p.categories,
    'design', p.design_code,
    'demo', p.origin = 'demo',
    'used_today', used,
    'limit_reached', per_day > 0 and used >= per_day,
    'offers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'category', o.category_code, 'title', o.title,
                                                            'details', o.details, 'covered', o.category_code = any (p.categories))
                                         order by (o.category_code = any (p.categories)) desc, o.created_at)
                        from pass_offers o where o.organisation_id = org and o.active), '[]'));
end $$;

create or replace function public.pass_record_visit(p_scanner text, p_token text, p_offer uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  org uuid := app.scanner_org(p_scanner);
  p passes;
  o pass_offers;
  per_day integer := app.setting_int('pass.visits_per_day_per_business', 1);
begin
  perform app.require(org is not null, 'This scanner link is no longer active. Ask the business owner for the new one.');
  select * into p from passes where verify_token = lower(coalesce(p_token, ''));
  perform app.require(p.id is not null and p.status = 'active' and current_date between p.valid_from and p.valid_until,
                      'This card is not valid');
  select * into o from pass_offers where id = p_offer and organisation_id = org and active;
  perform app.require(o.id is not null, 'That offer is not available');
  perform app.require(o.category_code = any (p.categories), 'This card does not cover that offer');
  perform pg_advisory_xact_lock(hashtext(p.id::text || org::text));
  perform app.require(per_day = 0 or (select count(*) from pass_visits where pass_id = p.id and organisation_id = org
                                      and visit_day = current_date) < per_day,
                      'This card has already been used here today');
  insert into pass_visits (organisation_id, pass_id, offer_id, offer_title, origin)
  values (org, p.id, o.id, o.title, case when p.origin = 'demo' or o.origin = 'demo' then 'demo'::data_origin else app.default_origin() end);
  return jsonb_build_object('recorded', true,
    'this_month', (select count(*) from pass_visits where organisation_id = org and recorded_at >= date_trunc('month', now())));
end $$;

-- Visit counts for a business's own dashboard.
create or replace function public.business_pass_stats(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.org_editor(p_org) or app.is_admin(), 'Not allowed');
  return jsonb_build_object(
    'this_month', (select count(*) from pass_visits where organisation_id = p_org and recorded_at >= date_trunc('month', now())),
    'last_month', (select count(*) from pass_visits where organisation_id = p_org
                    and recorded_at >= date_trunc('month', now()) - interval '1 month' and recorded_at < date_trunc('month', now())),
    'total', (select count(*) from pass_visits where organisation_id = p_org),
    'by_offer', coalesce((select jsonb_agg(jsonb_build_object('title', t, 'count', n) order by n desc)
                          from (select offer_title t, count(*) n from pass_visits where organisation_id = p_org group by offer_title) x), '[]'));
end $$;

-- Totals for administrators: the last 30 days by business, and all time.
create or replace function public.admin_pass_visit_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return jsonb_build_object(
    'last_30_days', (select count(*) from pass_visits where recorded_at >= now() - interval '30 days'),
    'total', (select count(*) from pass_visits),
    'businesses', coalesce((select jsonb_agg(jsonb_build_object('business', name, 'visits', n) order by n desc)
                            from (select o.name, count(*) n from pass_visits v join organisations o on o.id = v.organisation_id
                                  where v.recorded_at >= now() - interval '30 days' group by o.name limit 50) x), '[]'));
end $$;

revoke execute on function public.business_pass_scanner(uuid, boolean), public.business_pass_stats(uuid),
  public.admin_pass_visit_stats() from public, anon;
grant execute on function public.business_pass_scanner(uuid, boolean), public.business_pass_stats(uuid),
  public.admin_pass_visit_stats() to authenticated;
revoke execute on function public.pass_scan(text, text), public.pass_record_visit(text, text, uuid) from public;
grant execute on function public.pass_scan(text, text), public.pass_record_visit(text, text, uuid) to anon, authenticated;

-- Demonstration: a scanner link and a few recorded visits for the fictional shop.
create or replace function app.seed_demo_scanner() returns integer
language plpgsql security definer set search_path = public as $$
declare
  shop uuid;
  offer pass_offers;
  pid uuid;
begin
  select id into shop from organisations where origin = 'demo' and name like 'Demo: Siop Enghraifft%' limit 1;
  select * into offer from pass_offers where organisation_id = shop and origin = 'demo' limit 1;
  select id into pid from passes where origin = 'demo' limit 1;
  if shop is null or offer.id is null or pid is null then return 0; end if;
  insert into pass_visits (organisation_id, pass_id, offer_id, offer_title, visit_day, recorded_at, origin)
  select shop, pid, offer.id, offer.title, (now() - make_interval(days => d))::date, now() - make_interval(days => d), 'demo'
  from unnest(array[2, 5, 9, 16]) d;
  return 4;
end $$;
revoke execute on function app.seed_demo_scanner() from public, anon, authenticated;

alter function app.seed_demo_data() rename to seed_demo_before_scanner;
revoke execute on function app.seed_demo_before_scanner() from public, anon, authenticated;
create or replace function app.seed_demo_data() returns integer
language plpgsql security definer set search_path = public as $$
begin
  return app.seed_demo_before_scanner() + app.seed_demo_scanner();
end $$;
revoke execute on function app.seed_demo_data() from public, anon, authenticated;
