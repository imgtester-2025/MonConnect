-- The business directory fills itself from the open-data business list.
--
--   * business_prospects already holds Anglesey businesses from OpenStreetMap and the Food Standards
--     Agency. Each now has a place in the queue for the directory (`listing`). An administrator approves
--     every one before it shows; nothing is published by an import.
--   * Businesses that look like one person's, or that seem to be run from a home, are held back
--     (`listing_hold`): their details can be personal data, so the owner has to be told first.
--   * An approved one becomes an ordinary directory entry marked `unclaimed`, with only its name, type,
--     address and website. The mark goes when somebody from the business joins it.
--   * Anyone can ask for an unclaimed entry to come down, without an account and without giving a name.
--     One that was taken down stays in the list, without its contact details, so that no later import
--     brings it back, from either source.
--   * The import repeats by itself: pg_cron calls the import-prospects Edge Function with a secret.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.organisations add column unclaimed boolean not null default false;
create index organisations_unclaimed_idx on public.organisations (unclaimed) where unclaimed;
grant select (unclaimed) on public.organisations to anon, authenticated;

alter table public.business_prospects
  add column listing text not null default 'held'
    check (listing in ('ready', 'held', 'duplicate', 'listed', 'left_out', 'removed')),
  -- Why it isn't offered for the directory: 'unchecked' until an import has looked at it. The importer sets import_hold; app.sort_prospects works out the rest.
  add column import_hold text check (import_hold in ('person', 'home', 'not_business', 'off_island')),
  add column listing_hold text default 'unchecked'
    check (listing_hold in ('person', 'home', 'not_business', 'off_island', 'category', 'no_place', 'gone', 'by_hand', 'handled', 'unchecked')),
  -- New details from the source that an administrator decided not to use.
  add column listing_kept jsonb,
  -- An administrator said it is still open although the source no longer lists it.
  add column listing_still_open boolean not null default false,
  add column name_key text not null default '',
  add constraint listing_hold_only_when_held check ((listing = 'held') = (listing_hold is not null));
create index business_prospects_listing_idx on public.business_prospects (listing);

-- A name without accents, punctuation, "The" or "Ltd", for spotting the same business twice.
create or replace function app.name_key(p_name text) returns text
language sql stable set search_path = public as $$
  select coalesce(nullif(regexp_replace(regexp_replace(regexp_replace(
           replace(lower(extensions.unaccent(p_name)), '&', ' and '),
           '^\s*(the|y|yr)\s+', ''), '\m(ltd|limited|cyf|plc|llp)\M', '', 'g'), '[^a-z0-9]+', '', 'g'), ''), lower(trim(p_name)))
$$;
create or replace function app.set_prospect_name_key() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.name_key := app.name_key(new.name);
  return new;
end $$;
create trigger business_prospects_name_key before insert or update of name on public.business_prospects
  for each row execute function app.set_prospect_name_key();
update public.business_prospects set name = name where true;

insert into public.site_settings (key, value, is_public, description) values
  ('directory.import_categories', '["retail", "takeaways", "cafes-restaurants", "pubs-bars", "hair-beauty", "attractions", "food-producers", "garages", "accommodation", "wellbeing", "professional", "it-web", "pets", "agriculture"]', false,
   'Kinds of business offered for the directory from open data. Trades and taxis are left out because most are one person'),
  ('directory.import_days', '7', false, 'Days between automatic checks for new local businesses'),
  ('directory.removals_per_day', '10', false, 'Unclaimed listings that visitors can take down at once in a day. After that, requests wait for an administrator')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- The schedule
-- ---------------------------------------------------------------------------
create table app.prospect_feed (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  function_url text,
  secret text,
  changed_by uuid,
  changed_at timestamptz,
  asked_at timestamptz,
  tried_at timestamptz,
  -- When the last complete read of each source began. Anything not seen since has gone from it.
  openstreetmap_read_at timestamptz,
  fsa_read_at timestamptz,
  problems text
);
alter table app.prospect_feed enable row level security;
revoke all on app.prospect_feed from public;
insert into app.prospect_feed (id) values (true);

create or replace function app.prospect_feed_allowed(p_secret text) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_admin() or coalesce((select enabled and secret is not null and secret = p_secret from app.prospect_feed), false)
$$;

create or replace function app.run_prospect_feed() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  s app.prospect_feed;
begin
  select * into s from app.prospect_feed;
  if not s.enabled or s.function_url is null
     or s.asked_at > now() - make_interval(days => app.setting_int('directory.import_days', 7)) + interval '1 hour' then
    return;
  end if;
  update app.prospect_feed set asked_at = now() where id;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 150000)'
    using s.function_url, jsonb_build_object('Content-Type', 'application/json', 'x-prospects-secret', s.secret);
end $$;

-- ---------------------------------------------------------------------------
-- Import
-- ---------------------------------------------------------------------------
-- For a business with no position: the first line of its address that is one of our towns or villages.
create or replace function app.locality_in_address(p_address text) returns uuid
language sql stable security definer set search_path = public as $$
  select l.id from string_to_table(p_address, ',') with ordinality a (line, n)
    join locations l on lower(trim(a.line)) in (lower(l.name_en), lower(l.name_cy)) and l.on_anglesey and l.active and l.kind in ('town', 'village')
   order by a.n limit 1
$$;

create or replace function app.import_prospects(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  r jsonb;
  pt extensions.geography;
  cat uuid;
  added integer := 0;
  updated integer := 0;
  skipped integer := 0;
  was_insert boolean;
begin
  perform app.require(jsonb_typeof(p_rows) = 'array' and jsonb_array_length(p_rows) <= 5000,
                      'Send up to 5,000 businesses at a time');
  for r in select * from jsonb_array_elements(p_rows) loop
    if coalesce(char_length(trim(r ->> 'name')), 0) < 2
       or coalesce(r ->> 'source', '') not in ('openstreetmap', 'fsa')
       or coalesce(r ->> 'source_ref', '') = '' then
      skipped := skipped + 1;
      continue;
    end if;
    -- One that was taken down keeps only what it takes to recognise it.
    update business_prospects set imported_at = now()
     where source = r ->> 'source' and source_ref = left(r ->> 'source_ref', 120) and listing = 'removed';
    if found then
      updated := updated + 1;
      continue;
    end if;
    pt := case when (r ->> 'lat') is not null and (r ->> 'lon') is not null
               then st_setsrid(st_makepoint((r ->> 'lon')::float8, (r ->> 'lat')::float8), 4326)::geography end;
    cat := (select id from categories where module = 'businesses' and slug = r ->> 'category' and active);
    insert into business_prospects as bp (name, category_id, locality_id, address_text, postcode, telephone, website, email,
                                          source, source_ref, source_licence, point, import_hold, listing_hold)
    values (left(trim(r ->> 'name'), 120), cat, coalesce(app.nearest_locality(pt), app.locality_in_address(r ->> 'address')),
            left(nullif(trim(r ->> 'address'), ''), 300), left(nullif(upper(trim(r ->> 'postcode')), ''), 10),
            left(nullif(trim(r ->> 'telephone'), ''), 40),
            case when r ->> 'website' ~* '^https?://[^\s]+$' then left(r ->> 'website', 500) end,
            case when r ->> 'email' ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then (r ->> 'email')::citext end,
            r ->> 'source', left(r ->> 'source_ref', 120),
            case r ->> 'source' when 'openstreetmap' then '© OpenStreetMap contributors, ODbL'
                                else 'Food Standards Agency, Open Government Licence' end,
            pt, nullif(r ->> 'hold', ''), 'handled')
    on conflict (source, source_ref) do update set
      name = excluded.name,
      category_id = coalesce(excluded.category_id, bp.category_id),
      locality_id = coalesce(excluded.locality_id, bp.locality_id),
      address_text = coalesce(excluded.address_text, bp.address_text),
      postcode = coalesce(excluded.postcode, bp.postcode),
      telephone = coalesce(excluded.telephone, bp.telephone),
      website = coalesce(excluded.website, bp.website),
      email = coalesce(excluded.email, bp.email),
      point = coalesce(excluded.point, bp.point),
      import_hold = excluded.import_hold,
      listing_hold = case when bp.listing_hold = 'unchecked' then 'handled' else bp.listing_hold end,
      imported_at = now()
    returning (xmax = 0) into was_insert;
    if was_insert then added := added + 1; else updated := updated + 1; end if;
  end loop;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'prospects_import', 'business_prospects', null,
          jsonb_build_object('added', added, 'updated', updated, 'skipped', skipped), 'Open data import');
  return jsonb_build_object('added', added, 'updated', updated, 'skipped', skipped);
end $$;

create or replace function public.admin_import_prospects(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return app.import_prospects(p_rows);
end $$;

-- Works out which businesses are ready to be offered for the directory. Decisions already made
-- (listed, left out, taken down) are never changed here.
create or replace function app.sort_prospects() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  kinds jsonb := coalesce(app.setting('directory.import_categories'), '[]');
  feed app.prospect_feed;
begin
  select * into feed from app.prospect_feed;
  -- The entry was merged into another one, or deleted.
  update business_prospects p set listing = 'duplicate', listing_hold = null
   where p.listing = 'listed' and not exists (select 1 from organisations o where o.id = p.organisation_id and o.deleted_at is null);

  with named as materialized (
    select a.id as id, b.id as other
      from business_prospects a join business_prospects b
        on a.id <> b.id and (a.name_key = b.name_key
           or (length(a.name_key) >= 4 and starts_with(b.name_key, a.name_key))
           or (length(b.name_key) >= 4 and starts_with(a.name_key, b.name_key)))
     where a.listing in ('ready', 'held', 'duplicate')),
  same as materialized (
    select n.id, b.id as other, b.listing, b.import_hold, b.source,
           (b.source = 'fsa', b.id) < (a.source = 'fsa', a.id) as comes_first
      from named n join business_prospects a on a.id = n.id join business_prospects b on b.id = n.other
     where a.postcode = b.postcode or st_dwithin(a.point, b.point, 250)
        or (a.locality_id = b.locality_id and (b.listing = 'removed' or a.point is null or b.point is null))),
  held as materialized (
    select p.id, case
        when p.origin = 'demo' or p.organisation_id is not null or p.status in ('claimed', 'page_created', 'not_interested', 'do_not_contact') then 'handled'
        when p.source = 'manual' then 'by_hand'
        when p.listing_hold = 'unchecked' then 'unchecked'
        when p.imported_at < (case p.source when 'fsa' then feed.fsa_read_at else feed.openstreetmap_read_at end) then 'gone'
        when p.import_hold is not null then p.import_hold
        when not exists (select 1 from categories c where c.id = p.category_id and kinds ? c.slug) then 'category'
        -- The other source may know that it is somebody's home or a one-person business.
        when exists (select 1 from same s where s.id = p.id and s.import_hold in ('person', 'home'))
          then (select min(s.import_hold) from same s where s.id = p.id and s.import_hold in ('person', 'home'))
        when p.locality_id is null and p.address_text is null then 'no_place' end as why
      from business_prospects p where p.listing in ('ready', 'held', 'duplicate')),
  sorted as (
    select p.id, h.why, h.why is null and (
             exists (select 1 from same s left join held sh on sh.id = s.other
                      where s.id = p.id and (s.listing in ('listed', 'left_out', 'removed') or (s.comes_first and sh.why is null)))
             or exists (select 1 from organisations o where o.locality_id = p.locality_id and o.deleted_at is null and not o.unclaimed
                          and o.directory_status in ('pending', 'published') and app.name_key(o.name) = p.name_key)) as twice
      from business_prospects p join held h on h.id = p.id)
  update business_prospects p
     set listing = case when s.why is not null then 'held' when s.twice then 'duplicate' else 'ready' end, listing_hold = s.why
    from sorted s
   where s.id = p.id
     and (p.listing, p.listing_hold) is distinct from (case when s.why is not null then 'held' when s.twice then 'duplicate' else 'ready' end, s.why);
end $$;

-- The Edge Function asks if it may import, sends the businesses in parts, then says which sources it read in full.
create or replace function public.prospects_feed_start(p_secret text default null) returns timestamptz
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.prospect_feed_allowed(p_secret), 'Administrator access with two-factor sign-in is required');
  return clock_timestamp();
end $$;
create or replace function public.prospects_feed_save(p_rows jsonb, p_secret text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.prospect_feed_allowed(p_secret), 'Administrator access with two-factor sign-in is required');
  return app.import_prospects(p_rows);
end $$;
create or replace function public.prospects_feed_done(
  p_started timestamptz, p_complete text[], p_problems text default null, p_secret text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  began timestamptz := least(p_started, now());
begin
  perform app.require(app.prospect_feed_allowed(p_secret), 'Administrator access with two-factor sign-in is required');
  update app.prospect_feed set tried_at = now(), problems = left(nullif(trim(coalesce(p_problems, '')), ''), 500),
         openstreetmap_read_at = case when 'openstreetmap' = any (p_complete) then began else openstreetmap_read_at end,
         fsa_read_at = case when 'fsa' = any (p_complete) then began else fsa_read_at end
   where id;
  perform app.sort_prospects();
  return jsonb_build_object('ready', (select count(*) from business_prospects where listing = 'ready'));
end $$;

create or replace function public.admin_set_prospect_feed(p_enabled boolean, p_function_url text default null) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  if p_enabled then
    perform app.require(app.scheduling_available(), 'Automatic updates need the pg_cron and pg_net extensions on this database');
    perform app.require(coalesce(p_function_url, '') ~ '^https://[a-z0-9.-]+/functions/v1/import-prospects$', 'That is not the import-prospects function address');
    update app.prospect_feed set enabled = true, function_url = p_function_url, secret = encode(gen_random_bytes(32), 'hex'),
           asked_at = null, changed_by = auth.uid(), changed_at = now() where id;
  else
    update app.prospect_feed set enabled = false, secret = null, changed_by = auth.uid(), changed_at = now() where id;
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'prospect_feed', 'prospect_feed', 'directory', jsonb_build_object('enabled', p_enabled), 'Automatic check for local businesses');
end $$;

-- ---------------------------------------------------------------------------
-- Unclaimed entries
-- ---------------------------------------------------------------------------
-- Members can't set or clear the mark, and an entry in the directory has no private sample page.
create or replace function app.guard_unclaimed() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if current_user in ('authenticated', 'anon') then new.unclaimed := false; end if;
    return new;
  end if;
  if current_user in ('authenticated', 'anon') and new.unclaimed <> old.unclaimed then
    raise exception 'That field cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  if new.unclaimed and new.preview_token_hash is not null then
    raise exception 'This business is already in the directory, so it can be shown its page there' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger organisations_unclaimed_guard before insert or update on public.organisations
  for each row execute function app.guard_unclaimed();

-- Somebody from the business now runs it.
create or replace function app.on_business_joined() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update organisations set unclaimed = false where id = new.organisation_id and unclaimed;
  if found then
    update business_prospects set status = 'claimed' where organisation_id = new.organisation_id;
  end if;
  return null;
end $$;
create trigger organisation_members_joined after insert on public.organisation_members
  for each row execute function app.on_business_joined();

-- A business that signs up by itself takes the place of its unclaimed entry.
create or replace function app.replace_unclaimed() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  old_id uuid;
begin
  for old_id in
    select o.id from organisations o
     where o.unclaimed and o.id <> new.id and o.locality_id = new.locality_id and app.name_key(o.name) = app.name_key(new.name)
       and not exists (select 1 from business_claims c where c.organisation_id = o.id and c.status = 'pending')
  loop
    update business_prospects set listing = 'duplicate', listing_hold = null, organisation_id = null where organisation_id = old_id;
    delete from organisations where id = old_id;
  end loop;
  return null;
end $$;
create trigger organisations_replace_unclaimed after update of directory_status on public.organisations
  for each row when (new.directory_status = 'published' and old.directory_status <> 'published' and not new.unclaimed)
  execute function app.replace_unclaimed();

-- Reviews wait until the business is here to see and answer them.
create or replace function app.no_reviews_unclaimed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from organisations where id = new.organisation_id and unclaimed) then
    raise exception 'This business hasn''t joined yet, so it can''t be reviewed here' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger reviews_not_unclaimed before insert on public.reviews
  for each row when (new.organisation_id is not null) execute function app.no_reviews_unclaimed();

-- The details shown for a business from open data. The directory only takes secure web addresses.
create or replace function app.listing_details(p public.business_prospects) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('name', p.name, 'category_id', p.category_id,
    'website', case when p.website ~* '^https://' then p.website end,
    'address', nullif(concat_ws(', ', p.address_text, p.postcode), ''))
$$;

create or replace function app.list_prospect(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  p business_prospects;
  org uuid;
  base text;
  new_slug text;
  n integer := 1;
begin
  select * into p from business_prospects where id = p_id for update;
  base := left(coalesce(nullif(app.slugify(p.name), ''), 'business'), 50);
  if char_length(base) < 3 then base := base || '-biz'; end if;
  new_slug := base;
  if exists (select 1 from organisations where slug = new_slug) then
    base := left(concat_ws('-', base, (select slug from locations where id = p.locality_id)), 75);
    new_slug := base;
  end if;
  while exists (select 1 from organisations where slug = new_slug) loop
    n := n + 1;
    new_slug := base || '-' || n;
  end loop;
  insert into organisations (name, website, slug, category_id, locality_id, address_text, directory_status, published_at,
                             imported_source, origin, created_by, unclaimed, serves_whole_island)
  select p.name, d ->> 'website', new_slug, p.category_id, p.locality_id, d ->> 'address', 'published', now(),
         case p.source when 'openstreetmap' then 'OpenStreetMap' when 'fsa' then 'Food Standards Agency' end, 'genuine', null, true, false
    from app.listing_details(p) d
  returning id into org;
  update business_prospects set listing = 'listed', listing_hold = null, listing_kept = null, listing_still_open = false, organisation_id = org
   where id = p_id;
  return org;
end $$;

-- ---------------------------------------------------------------------------
-- Asking for an entry to come down
-- ---------------------------------------------------------------------------
create table public.listing_requests (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.business_prospects (id) on delete cascade,
  -- owner: it's my business and I don't want it listed. No name or contact details are asked for.
  reason text not null check (reason in ('owner', 'closed', 'wrong')),
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  hidden_at timestamptz,
  decided_at timestamptz,
  decision text check (decision in ('taken_down', 'kept')),
  constraint listing_request_decided check ((decided_at is null) = (decision is null))
);
create unique index listing_requests_one_open on public.listing_requests (prospect_id) where decided_at is null;
create index listing_requests_hidden_idx on public.listing_requests (hidden_at) where hidden_at is not null;
alter table public.listing_requests enable row level security;
create policy listing_requests_admin_read on public.listing_requests for select using (app.is_admin());
revoke all on public.listing_requests from anon, authenticated;
grant select on public.listing_requests to authenticated;

-- Open to everyone. An owner's request hides the entry at once, unless many have come in today, somebody has
-- claimed it, or an administrator has already put it back. Returns 'hidden' or 'waiting'.
create or replace function public.business_listing_request(p_slug text, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare
  o organisations;
  p business_prospects;
  req listing_requests;
  hide boolean;
begin
  perform app.require(coalesce(p_reason, '') in ('owner', 'closed', 'wrong'), 'Choose a reason');
  -- One at a time, so the daily limit can't be passed by sending many together.
  perform pg_advisory_xact_lock(hashtext('listing_request'));
  select * into o from organisations where slug = p_slug and unclaimed and directory_status = 'published' and deleted_at is null;
  perform app.require(found, 'Business not found');
  select * into p from business_prospects where organisation_id = o.id and listing = 'listed' for update;
  perform app.require(found, 'Business not found');
  select * into req from listing_requests where prospect_id = p.id and decided_at is null;
  if found and (req.reason = 'owner' or p_reason <> 'owner') then return 'waiting'; end if;
  perform app.require(req.id is not null or (select count(*) from listing_requests where decided_at is null) < 300,
                      'We have a lot of requests at the moment. Please try again later.');
  hide := p_reason = 'owner'
    and (select count(*) from listing_requests where hidden_at > now() - interval '1 day') < app.setting_int('directory.removals_per_day', 10)
    and not exists (select 1 from business_claims where organisation_id = o.id and status = 'pending')
    and not exists (select 1 from listing_requests where prospect_id = p.id and decision = 'kept');
  if req.id is not null then
    update listing_requests set reason = p_reason, hidden = hide, hidden_at = case when hide then now() end where id = req.id;
  else
    insert into listing_requests (prospect_id, reason, hidden, hidden_at) values (p.id, p_reason, hide, case when hide then now() end);
  end if;
  if hide then
    update organisations set directory_status = 'draft' where id = o.id;
    update business_prospects set listing = 'removed' where id = p.id;
  end if;
  return case when hide then 'hidden' else 'waiting' end;
end $$;

-- Takes an entry down for good. The business stays on the list so that it isn't offered again.
create or replace function app.take_down_listing(p_prospect uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  p business_prospects;
begin
  select * into p from business_prospects where id = p_prospect for update;
  perform app.require(not exists (select 1 from organisation_members where organisation_id = p.organisation_id),
                      'Somebody from this business runs its page now, so it can''t be removed here');
  perform app.require(not exists (select 1 from business_claims where organisation_id = p.organisation_id and status = 'pending'),
                      'Somebody has claimed this business. Decide the claim first');
  update business_prospects set listing = 'removed', listing_hold = null, listing_kept = null, telephone = null, email = null, website = null
   where id = p_prospect;
  if p_reason = 'owner' then
    update business_prospects set status = 'not_interested' where id = p_prospect;
  end if;
  update listing_requests set decided_at = now(), decision = 'taken_down' where prospect_id = p_prospect and decided_at is null;
  delete from organisations where id = p.organisation_id and unclaimed;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'listing_taken_down', 'business_prospects', p_prospect::text, jsonb_build_object('name', p.name), p_reason);
end $$;

-- ---------------------------------------------------------------------------
-- Administrators
-- ---------------------------------------------------------------------------
create view app.prospect_listings as
  select p.*, o.slug, o.name as listed_name, o.website as listed_website, o.address_text as listed_address, o.category_id as listed_category,
         p.listing = 'listed' and o.unclaimed and app.listing_details(p) is distinct from p.listing_kept
           and app.listing_details(p) <> jsonb_build_object('name', o.name, 'category_id', o.category_id, 'website', o.website, 'address', o.address_text) as changed,
         p.listing = 'listed' and o.unclaimed and not p.listing_still_open
           and p.imported_at < (select case p.source when 'fsa' then f.fsa_read_at else f.openstreetmap_read_at end from app.prospect_feed f)
           -- Mapped again under another number, or still in the other source.
           and not exists (select 1 from public.business_prospects d, app.prospect_feed f
                            where d.id <> p.id and d.name_key = p.name_key and d.locality_id = p.locality_id
                              and d.imported_at >= case d.source when 'fsa' then f.fsa_read_at else f.openstreetmap_read_at end) as gone
    from public.business_prospects p
    left join public.organisations o on o.id = p.organisation_id and o.deleted_at is null;
revoke all on app.prospect_listings from public, anon, authenticated;

create or replace function app.listings_to_check() returns bigint
language sql stable security definer set search_path = public as $$
  select (select count(*) from business_prospects where listing = 'ready')
       + (select count(*) from app.prospect_listings where listing = 'listed' and (changed or gone))
       + (select count(*) from listing_requests where decided_at is null)
$$;

create or replace function public.admin_listings(
  p_view text default 'ready', p_category uuid default null, p_limit integer default 25, p_offset integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(p_view in ('ready', 'changed', 'gone', 'held', 'listed', 'left_out', 'removed'), 'Unknown list');
  return (
    with all_rows as materialized (select * from app.prospect_listings l
        where l.listing <> 'removed' or not exists (select 1 from listing_requests q where q.prospect_id = l.id and q.decided_at is null)),
    hits as (
      select * from all_rows where (p_category is null or category_id = p_category)
         and case p_view when 'changed' then changed when 'gone' then gone when 'listed' then listing = 'listed' and status <> 'claimed'
                         when 'held' then listing = 'held' and listing_hold not in ('handled', 'unchecked') else listing = p_view end)
    select jsonb_build_object(
      'counts', (select jsonb_build_object(
          'ready', count(*) filter (where listing = 'ready'), 'changed', count(*) filter (where changed), 'gone', count(*) filter (where gone),
          'held', count(*) filter (where listing = 'held' and listing_hold not in ('handled', 'unchecked')),
          'listed', count(*) filter (where listing = 'listed' and status <> 'claimed'),
          'left_out', count(*) filter (where listing = 'left_out'), 'removed', count(*) filter (where listing = 'removed')) from all_rows),
      'schedule', (select jsonb_build_object('available', app.scheduling_available(), 'enabled', f.enabled,
          'days', app.setting_int('directory.import_days', 7), 'last_check', f.tried_at, 'problems', f.problems) from app.prospect_feed f),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'reason', q.reason, 'hidden', q.hidden, 'created_at', q.created_at,
            'name', p.name, 'slug', (select slug from organisations where id = p.organisation_id)) order by q.created_at), '[]')
          from listing_requests q join business_prospects p on p.id = q.prospect_id where q.decided_at is null),
      'total', (select count(*) from hits),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', h.id, 'name', h.name, 'category_id', h.category_id, 'source', h.source, 'hold', h.listing_hold, 'slug', h.slug,
            'website', app.listing_details(h.b) ->> 'website', 'address', app.listing_details(h.b) ->> 'address',
            'locality', (select jsonb_build_object('name_en', name_en, 'name_cy', name_cy) from locations where id = h.locality_id),
            'now', case when h.changed then jsonb_build_object('name', h.listed_name, 'website', h.listed_website,
                     'address', h.listed_address, 'category_id', h.listed_category) end) order by h.name, h.id), '[]')
          from (select x.*, (select b from business_prospects b where b.id = x.id) as b from hits x
                 order by x.name, x.id limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)) h)));
end $$;

-- Ticked ones go in the directory and the others are left out. Any whose state has changed since the list loaded are passed over.
create or replace function public.admin_decide_listings(p_add uuid[], p_leave uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pid uuid;
  added integer := 0;
  left_out integer := 0;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(coalesce(cardinality(p_add), 0) + coalesce(cardinality(p_leave), 0) between 1 and 200, 'Choose up to 200 businesses at a time');
  for pid in select id from business_prospects where id = any (p_add) and listing = 'ready' order by name for update loop
    perform app.list_prospect(pid);
    added := added + 1;
  end loop;
  update business_prospects set listing = 'left_out' where id = any (p_leave) and listing = 'ready';
  get diagnostics left_out = row_count;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'listings_decided', 'business_prospects', null,
          jsonb_build_object('added', added, 'left_out', left_out, 'ids', to_jsonb(p_add)), 'Directory listings from open data');
  return jsonb_build_object('added', added, 'left_out', left_out);
end $$;

-- One that was held back. The reason says how the administrator knows it can be shown.
create or replace function public.admin_list_held(p_prospect uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  p business_prospects;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  select * into p from business_prospects where id = p_prospect for update;
  perform app.require(found and p.listing = 'held' and p.listing_hold not in ('handled', 'unchecked'), 'This business can''t be listed from here');
  perform app.require(p.category_id is not null, 'Choose a category first');
  perform app.list_prospect(p_prospect);
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'held_listing_added', 'business_prospects', p_prospect::text, jsonb_build_object('name', p.name, 'hold', p.listing_hold), p_reason);
end $$;

-- The source has new details: use them, or keep what is shown.
create or replace function public.admin_listing_change(p_prospect uuid, p_apply boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  p business_prospects;
  d jsonb;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select * into p from business_prospects where id = p_prospect and listing = 'listed' for update;
  perform app.require(found, 'Business not found');
  d := app.listing_details(p);
  if p_apply then
    update organisations set name = d ->> 'name', website = d ->> 'website', address_text = d ->> 'address',
           category_id = p.category_id, locality_id = p.locality_id
     where id = p.organisation_id and unclaimed;
    perform app.require(found, 'Somebody from this business runs its page now');
  end if;
  update business_prospects set listing_kept = case when p_apply then null else d end where id = p_prospect;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'listing_change', 'business_prospects', p_prospect::text, d, case when p_apply then 'New details used' else 'Kept as shown' end);
end $$;

create or replace function public.admin_listing_still_open(p_prospect uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  update business_prospects set listing_still_open = true where id = p_prospect and listing = 'listed';
  perform app.require(found, 'Business not found');
end $$;

create or replace function public.admin_take_down_listing(p_prospect uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(coalesce(p_reason, '') in ('owner', 'closed', 'other'), 'Choose a reason');
  perform app.require(exists (select 1 from business_prospects where id = p_prospect and listing = 'listed'), 'Business not found');
  perform app.take_down_listing(p_prospect, p_reason);
end $$;

create or replace function public.admin_decide_listing_request(p_request uuid, p_take_down boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  q listing_requests;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select * into q from listing_requests where id = p_request and decided_at is null for update;
  perform app.require(found, 'This request has already been dealt with');
  if p_take_down then
    perform app.take_down_listing(q.prospect_id, q.reason);
    return;
  end if;
  update listing_requests set decided_at = now(), decision = 'kept' where id = q.id;
  if q.hidden then
    update organisations o set directory_status = 'published' from business_prospects p where p.id = q.prospect_id and o.id = p.organisation_id and o.unclaimed;
    perform app.require(found, 'This listing no longer exists');
    update business_prospects set listing = 'listed' where id = q.prospect_id;
  end if;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'listing_kept', 'business_prospects', q.prospect_id::text, jsonb_build_object('asked', q.reason), 'Kept after a request');
end $$;

-- Left out or taken down by mistake: offered again after the next sort, which runs here too.
create or replace function public.admin_reconsider_listing(p_prospect uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  p business_prospects;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select * into p from business_prospects where id = p_prospect and listing in ('left_out', 'removed') for update;
  perform app.require(found and not exists (select 1 from listing_requests where prospect_id = p_prospect and decided_at is null), 'Business not found');
  update business_prospects set listing = 'ready' where id = p_prospect;
  if p.listing = 'removed' and p.status = 'not_interested' then
    update business_prospects set status = 'new' where id = p_prospect;
  end if;
  perform app.sort_prospects();
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'listing_reconsidered', 'business_prospects', p_prospect::text, jsonb_build_object('name', p.name), 'Offered for the directory again');
end $$;

-- As before, except that a business in the directory isn't marked as having a sample page.
create or replace function public.admin_update_prospect(
  p_prospect uuid, p_status public.prospect_status, p_notes text default null, p_category uuid default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  p business_prospects;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select * into p from business_prospects where id = p_prospect for update;
  perform app.require(found, 'Prospect not found');
  perform app.require(p_status not in ('page_created', 'claimed') or p_status = p.status, 'That status is set automatically');
  perform app.require(p.status <> 'claimed' or p_status = 'claimed', 'This business has claimed its page');
  update business_prospects set
    status = case when p_status = 'new' and p.organisation_id is not null and p.listing <> 'listed' then 'page_created' else p_status end,
    contact_notes = coalesce(nullif(trim(coalesce(p_notes, '')), ''), contact_notes),
    category_id = coalesce(p_category, category_id),
    last_contacted_at = case when p_status = 'contacted' then now() else last_contacted_at end
   where id = p_prospect;
end $$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.admin_listings(text, uuid, integer, integer)', 'public.admin_decide_listings(uuid[], uuid[])', 'public.admin_list_held(uuid, text)',
    'public.admin_listing_change(uuid, boolean)', 'public.admin_listing_still_open(uuid)', 'public.admin_take_down_listing(uuid, text)',
    'public.admin_decide_listing_request(uuid, boolean)', 'public.admin_reconsider_listing(uuid)', 'public.admin_set_prospect_feed(boolean, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
  -- Open to everyone. The feed functions check the secret, or for an administrator, themselves.
  foreach fn in array array[
    'public.business_listing_request(text, text)', 'public.prospects_feed_start(text)', 'public.prospects_feed_save(jsonb, text)',
    'public.prospects_feed_done(timestamptz, text[], text, text)'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    execute format('grant execute on function %s to anon, authenticated', fn);
  end loop;
  foreach fn in array array[
    'app.name_key(text)', 'app.locality_in_address(text)', 'app.set_prospect_name_key()', 'app.prospect_feed_allowed(text)', 'app.run_prospect_feed()', 'app.import_prospects(jsonb)',
    'app.sort_prospects()', 'app.on_business_joined()', 'app.replace_unclaimed()', 'app.no_reviews_unclaimed()',
    'app.listing_details(public.business_prospects)', 'app.list_prospect(uuid)', 'app.take_down_listing(uuid, text)', 'app.listings_to_check()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
  end loop;
end $$;

-- Where the news bots already run on a schedule, this starts by itself, the first night after it is installed.
do $$
declare
  feed app.feed_schedule;
begin
  if not app.scheduling_available() then return; end if;
  perform cron.schedule('hello-anglesey-prospects', '20 3 * * *', 'select app.run_prospect_feed()');
  select * into feed from app.feed_schedule;
  if feed.enabled and feed.function_url like '%/fetch-feeds' then
    update app.prospect_feed set enabled = true, function_url = replace(feed.function_url, '/fetch-feeds', '/import-prospects'),
           secret = encode(extensions.gen_random_bytes(32), 'hex'), changed_at = now() where id;
  end if;
end $$;

-- As before, with businesses that have joined first and the others marked.
create or replace function public.community_page(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  c communities;
  radius integer := app.setting_int('communities.nearby_km', 15) * 1000;
begin
  select * into c from communities where slug = p_slug and active;
  if not found then return null; end if;
  return jsonb_build_object(
    'community', jsonb_build_object(
      'slug', c.slug, 'name_en', c.name_en, 'name_cy', c.name_cy, 'ons_code', c.ons_code,
      'council_name_en', c.council_name_en, 'council_name_cy', c.council_name_cy,
      'council_website', c.council_website, 'council_email', c.council_email,
      'council_telephone', c.council_telephone, 'council_checked_at', c.council_checked_at,
      'lat', st_y(c.centre::geometry), 'lon', st_x(c.centre::geometry)),
    'places', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'name_en', name_en, 'name_cy', name_cy) order by name_en), '[]')
                 from locations where community_id = c.id and active),
    'wards', (select coalesce(jsonb_agg(jsonb_build_object(
                'slug', w.slug, 'name_en', w.name_en, 'name_cy', w.name_cy, 'seats', w.seats,
                'part_en', cw.part_en, 'part_cy', cw.part_cy,
                'councillors', (select coalesce(jsonb_agg(jsonb_build_object(
                                  'name', k.name, 'party', k.party, 'email', k.email, 'telephone', k.telephone,
                                  'profile_url', k.profile_url, 'checked_at', k.checked_at) order by k.name), '[]')
                                  from councillors k where k.ward_id = w.id and k.active)
              ) order by w.name_en), '[]')
              from community_wards cw join county_wards w on w.id = cw.ward_id where cw.community_id = c.id),
    'nearby', (select coalesce(jsonb_agg(x order by x ->> 'kind', (x ->> 'distance_m')::numeric), '[]') from (
                 select jsonb_build_object(
                   'kind', s.kind, 'name', s.name, 'name_cy', s.name_cy, 'address', s.address, 'postcode', s.postcode,
                   'telephone', s.telephone, 'website', s.website, 'email', s.email, 'details', s.details,
                   'source', s.source, 'source_url', s.source_url, 'licence', s.licence, 'checked_at', s.checked_at,
                   'lat', st_y(s.point::geometry), 'lon', st_x(s.point::geometry),
                   'inside', st_covers(c.boundary, s.point),
                   'distance_m', round(st_distance(c.centre, s.point))) x,
                   row_number() over (partition by s.kind order by st_covers(c.boundary, s.point) desc, st_distance(c.centre, s.point)) n
                   from community_services s
                  where s.active and s.point is not null and s.kind in ('gp_surgery', 'pharmacy', 'dentist', 'library', 'post_office', 'hospital', 'other', 'defibrillator', 'food_bank', 'advice')
                    and (st_dwithin(c.centre, s.point, radius) or s.kind in ('hospital', 'food_bank', 'advice'))
               ) ranked where n <= case (x ->> 'kind') when 'other' then 10 when 'defibrillator' then 5 when 'hospital' then 2 else 3 end),
    'police', (select coalesce(jsonb_agg(jsonb_build_object(
                 'name', s.name, 'name_cy', s.name_cy, 'telephone', s.telephone, 'email', s.email, 'details', s.details,
                 'source', s.source, 'source_url', s.source_url, 'licence', s.licence, 'checked_at', s.checked_at) order by s.name), '[]')
                 from community_services s
                where s.active and s.kind = 'police_team'
                  -- Boundaries from different bodies don't line up exactly, so a team counts when
                  -- at least a fifth of the smaller of the two areas overlaps.
                  and ((st_intersects(s.area, c.boundary)
                        and st_area(st_intersection(s.area::geometry, c.boundary::geometry)::geography)
                            / nullif(least(st_area(s.area), st_area(c.boundary)), 0) > 0.2)
                       or (s.area is null and st_covers(c.boundary, s.point)))),
    'buses', (select coalesce(jsonb_agg(jsonb_build_object(
                'name', s.name, 'details', s.details, 'source', s.source, 'source_url', s.source_url,
                'licence', s.licence, 'checked_at', s.checked_at)
                order by coalesce(nullif(regexp_replace(s.details ->> 'ref', '\D', '', 'g'), ''), '9999')::int, s.details ->> 'ref', s.name), '[]')
                from community_services s
               where s.active and s.kind = 'bus_route' and st_intersects(s.area, c.boundary)),
    'businesses', (select jsonb_build_object(
                     'count', count(*),
                     'sample', coalesce(jsonb_agg(jsonb_build_object('slug', o.slug, 'name', o.name, 'origin', o.origin, 'unclaimed', o.unclaimed,
                                 'category', jsonb_build_object('name_en', cat.name_en, 'name_cy', cat.name_cy)) order by o.rn)
                                 filter (where o.rn <= 8), '[]'))
                     from (select o.*, row_number() over (order by o.unclaimed, o.name) rn from organisations o
                             join locations l on l.id = o.locality_id
                            where l.community_id = c.id and o.directory_status = 'published' and o.deleted_at is null) o
                     left join categories cat on cat.id = o.category_id),
    'stale_days', app.setting_int('communities.stale_days', 120)
  );
end $$;

-- The dashboard counts listings to check, and unclaimed ones aren't businesses that have joined.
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
    'booking_links_waiting', case when admin then (select count(*) from place_bookings where status = 'review') end,
    'jobs_failing', case when admin then (select count(*) from app.job_feed where enabled and last_status = 'error') end,
    'listings_to_check', case when admin then app.listings_to_check() end
  ) into result
  from launch_state ls where ls.id = 1;
  return result;
end $$;
