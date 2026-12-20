-- Môn Connect – business prospects, niche page layouts and private sample pages.
--
--   * business_prospects: an administrator-only list of Anglesey businesses built from open data
--     (OpenStreetMap, ODbL; Food Standards Agency ratings, OGL) or added by hand. It holds the
--     outreach state, including do-not-contact, which blocks every outreach action.
--   * categories.page_layout picks how a business page is laid out (menus for food, services
--     for trades, products for shops, rooms for accommodation, treatments for wellbeing).
--   * An administrator can turn a prospect into a private sample page: a draft organisation that
--     only staff and holders of its preview link can see. The business claims it from that link;
--     an administrator still approves the claim, and the business then chooses and pays for a plan.
--   * Page items (business_services) gain a section heading and an optional photo, so take-aways
--     can group a menu and shops can showcase products. Nothing is sold through the site.
--
-- Prospects are real businesses, so they are always stored as genuine records, never as demo data,
-- and sample pages stay in draft: they never appear in the public directory.

-- ---------------------------------------------------------------------------
-- Page layouts per niche
-- ---------------------------------------------------------------------------
alter table public.categories
  add column page_layout text not null default 'general'
    check (page_layout in ('general', 'trades', 'food', 'accommodation', 'retail', 'wellbeing', 'attraction', 'services'));

insert into public.categories (module, slug, name_en, name_cy, sort_order) values
  ('businesses', 'takeaways', 'Take-aways', 'Tecawê', 132),
  ('businesses', 'cafes-restaurants', 'Cafés and restaurants', 'Caffis a bwytai', 134),
  ('businesses', 'pubs-bars', 'Pubs and bars', 'Tafarndai a bariau', 136),
  ('businesses', 'hair-beauty', 'Hair and beauty', 'Gwallt a harddwch', 142),
  ('businesses', 'attractions', 'Attractions and activities', 'Atyniadau a gweithgareddau', 170),
  ('businesses', 'food-producers', 'Food and drink producers', 'Cynhyrchwyr bwyd a diod', 155)
on conflict (module, slug) do nothing;

update public.categories set page_layout = case slug
    when 'trades' then 'trades' when 'builders' then 'trades' when 'plumbers' then 'trades'
    when 'electricians' then 'trades' when 'garages' then 'trades' when 'cleaning' then 'trades'
    when 'gardening' then 'trades'
    when 'takeaways' then 'food' when 'cafes-restaurants' then 'food' when 'pubs-bars' then 'food'
    when 'hospitality' then 'food'
    when 'accommodation' then 'accommodation'
    when 'retail' then 'retail' when 'food-producers' then 'retail' when 'agriculture' then 'retail'
    when 'wellbeing' then 'wellbeing' when 'hair-beauty' then 'wellbeing'
    when 'attractions' then 'attraction'
    when 'professional' then 'services' when 'it-web' then 'services' when 'taxis' then 'services'
    when 'pets' then 'services'
    else 'general' end
 where module = 'businesses';

-- ---------------------------------------------------------------------------
-- Page items: menu sections, product photos
-- ---------------------------------------------------------------------------
alter table public.business_services
  add column section text check (section is null or char_length(trim(section)) between 1 and 60),
  add column image_path text,
  add constraint service_image_in_folder check (image_path is null or split_part(image_path, '/', 1) = organisation_id::text);

-- Photos on items use the gallery entitlement, like the gallery itself.
create or replace function app.check_business_item_image() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.image_path is not null and app.org_limit(new.organisation_id, 'gallery') is null then
    raise exception 'Photos need the Premium plan or above' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger business_services_image before insert or update of image_path on public.business_services
  for each row execute function app.check_business_item_image();

-- ---------------------------------------------------------------------------
-- Prospects (administrators only)
-- ---------------------------------------------------------------------------
create type public.prospect_status as enum
  ('new', 'contacted', 'page_created', 'claimed', 'not_interested', 'do_not_contact');

create table public.business_prospects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  category_id uuid references public.categories (id),
  locality_id uuid references public.locations (id),
  address_text text check (address_text is null or char_length(address_text) <= 300),
  postcode text check (postcode is null or char_length(postcode) <= 10),
  telephone text check (telephone is null or char_length(telephone) <= 40),
  website text check (website is null or website ~* '^https?://'),
  email extensions.citext,
  source text not null check (source in ('openstreetmap', 'fsa', 'manual')),
  source_ref text not null check (char_length(source_ref) between 1 and 120),
  source_licence text,
  point extensions.geography(point, 4326),
  status public.prospect_status not null default 'new',
  contact_notes text check (contact_notes is null or char_length(contact_notes) <= 2000),
  last_contacted_at timestamptz,
  organisation_id uuid references public.organisations (id) on delete set null,
  imported_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, source_ref)
);
create index business_prospects_filter_idx on public.business_prospects (status, category_id, locality_id);
create index business_prospects_name_trgm_idx on public.business_prospects using gin (lower(name) extensions.gin_trgm_ops);
create index business_prospects_org_idx on public.business_prospects (organisation_id);
create trigger business_prospects_touch before update on public.business_prospects
  for each row execute function app.touch_updated_at();
-- Outreach changes are audited; bulk imports write one summary row instead.
create trigger business_prospects_audit after update of status, contact_notes, organisation_id or delete on public.business_prospects
  for each row execute function app.write_audit();

alter table public.business_prospects enable row level security;
create policy prospects_admin_read on public.business_prospects for select using (app.is_admin());
grant select on public.business_prospects to authenticated;
-- Changes go through the functions below so do-not-contact and page rules always apply.

-- ---------------------------------------------------------------------------
-- Private sample pages
-- ---------------------------------------------------------------------------
alter table public.organisations
  add column preview_token_hash text,
  add column preview_expires_at timestamptz;

-- Nearest Anglesey town or village to a point, for filing imported businesses.
create or replace function app.nearest_locality(p_point extensions.geography) returns uuid
language sql stable security definer set search_path = public, extensions as $$
  select id from locations
   where p_point is not null and point is not null and on_anglesey and active and kind in ('town', 'village')
     and extensions.st_dwithin(point, p_point, 8000)
   order by extensions.st_distance(point, p_point)
   limit 1
$$;

-- Upsert imported rows. Outreach state (status, notes, page) is never overwritten by an import.
create or replace function public.admin_import_prospects(p_rows jsonb) returns jsonb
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
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(jsonb_typeof(p_rows) = 'array' and jsonb_array_length(p_rows) <= 5000,
                      'Send up to 5,000 businesses at a time');
  for r in select * from jsonb_array_elements(p_rows) loop
    if coalesce(char_length(trim(r ->> 'name')), 0) < 2
       or r ->> 'source' not in ('openstreetmap', 'fsa')
       or coalesce(r ->> 'source_ref', '') = '' then
      skipped := skipped + 1;
      continue;
    end if;
    pt := case when (r ->> 'lat') is not null and (r ->> 'lon') is not null
               then extensions.st_setsrid(extensions.st_makepoint((r ->> 'lon')::float8, (r ->> 'lat')::float8), 4326)::extensions.geography end;
    cat := (select id from categories where module = 'businesses' and slug = r ->> 'category' and active);
    insert into business_prospects as bp (name, category_id, locality_id, address_text, postcode, telephone, website, email,
                                          source, source_ref, source_licence, point)
    values (left(trim(r ->> 'name'), 120), cat, app.nearest_locality(pt),
            left(nullif(trim(r ->> 'address'), ''), 300), left(nullif(upper(trim(r ->> 'postcode')), ''), 10),
            left(nullif(trim(r ->> 'telephone'), ''), 40),
            case when r ->> 'website' ~* '^https?://[^\s]+$' then left(r ->> 'website', 500) end,
            case when r ->> 'email' ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then (r ->> 'email')::extensions.citext end,
            r ->> 'source', left(r ->> 'source_ref', 120),
            case r ->> 'source' when 'openstreetmap' then '© OpenStreetMap contributors, ODbL'
                                else 'Food Standards Agency, Open Government Licence' end,
            pt)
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
      imported_at = now()
    returning (xmax = 0) into was_insert;
    if was_insert then added := added + 1; else updated := updated + 1; end if;
  end loop;
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
  values (auth.uid(), 'prospects_import', 'business_prospects', null,
          jsonb_build_object('added', added, 'updated', updated, 'skipped', skipped), 'Open data import');
  return jsonb_build_object('added', added, 'updated', updated, 'skipped', skipped);
end $$;

create or replace function public.admin_add_prospect(
  p_name text, p_category uuid, p_locality uuid, p_telephone text default null, p_website text default null,
  p_email text default null, p_address text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  insert into business_prospects (name, category_id, locality_id, telephone, website, email, address_text, source, source_ref, source_licence)
  values (trim(p_name), p_category, p_locality, nullif(trim(coalesce(p_telephone, '')), ''),
          nullif(trim(coalesce(p_website, '')), ''), nullif(trim(coalesce(p_email, '')), '')::extensions.citext,
          nullif(trim(coalesce(p_address, '')), ''), 'manual', gen_random_uuid()::text, 'Added by an administrator')
  returning id into new_id;
  return new_id;
end $$;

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
    status = case when p_status = 'new' and p.organisation_id is not null then 'page_created' else p_status end,
    contact_notes = coalesce(nullif(trim(coalesce(p_notes, '')), ''), contact_notes),
    category_id = coalesce(p_category, category_id),
    last_contacted_at = case when p_status = 'contacted' then now() else last_contacted_at end
   where id = p_prospect;
end $$;

-- Creates (or renews the link of) a private sample page. Returns the slug and a link token,
-- shown once: only its hash is stored.
create or replace function public.admin_create_prospect_page(p_prospect uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  p business_prospects;
  org uuid;
  org_slug text;
  token text := encode(extensions.gen_random_bytes(18), 'hex');
  days integer := app.setting_int('prospects.preview_days', 60);
  base text;
  n integer := 1;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select * into p from business_prospects where id = p_prospect for update;
  perform app.require(found, 'Prospect not found');
  perform app.require(p.status not in ('do_not_contact', 'not_interested'),
                      'This business asked not to be contacted, so no page can be made for it');
  perform app.require(p.category_id is not null, 'Choose a category first: it decides the page layout');

  if p.organisation_id is not null and exists (select 1 from organisations where id = p.organisation_id and deleted_at is null) then
    org := p.organisation_id;
    perform app.require(not exists (select 1 from organisation_members where organisation_id = org),
                        'This page has been claimed by the business');
    select slug into org_slug from organisations where id = org;
  else
    base := left(coalesce(nullif(app.slugify(p.name), ''), 'business'), 70);
    if char_length(base) < 3 then base := base || '-biz'; end if;
    org_slug := base;
    while exists (select 1 from organisations where slug = org_slug) loop
      n := n + 1;
      org_slug := base || '-' || n;
    end loop;
    insert into organisations (name, telephone, website, email, slug, category_id, locality_id, address_text,
                               directory_status, imported_source, origin, created_by)
    values (left(p.name, 120), p.telephone,
            case when p.website ~* '^https://' then p.website end,
            p.email, org_slug, p.category_id, p.locality_id,
            concat_ws(', ', p.address_text, p.postcode), 'draft',
            case p.source when 'openstreetmap' then 'OpenStreetMap' when 'fsa' then 'Food Standards Agency' end,
            'genuine', null)
    returning id into org;
    -- No creator, so the administrator does not become the owner; the audit log records who made it.
    insert into audit_logs (actor_id, action, entity_type, entity_id, after_data, reason)
    values (auth.uid(), 'sample_page_created', 'organisations', org::text,
            jsonb_build_object('prospect_id', p_prospect, 'slug', org_slug), 'Sample page for outreach');
  end if;

  update organisations set preview_token_hash = encode(extensions.digest(token, 'sha256'), 'hex'),
         preview_expires_at = now() + make_interval(days => days)
   where id = org;
  update business_prospects set organisation_id = org, status = 'page_created' where id = p_prospect;
  return jsonb_build_object('organisation_id', org, 'slug', org_slug, 'token', token,
                            'expires_at', now() + make_interval(days => days));
end $$;

-- Removes an unclaimed sample page (the toggle switched off).
create or replace function public.admin_remove_prospect_page(p_prospect uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  p business_prospects;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  select * into p from business_prospects where id = p_prospect for update;
  perform app.require(found and p.organisation_id is not null, 'This business has no sample page');
  perform app.require(not exists (select 1 from organisation_members where organisation_id = p.organisation_id),
                      'This page has been claimed by the business, so it cannot be removed here');
  perform app.require(exists (select 1 from organisations where id = p.organisation_id and directory_status = 'draft'),
                      'Only unpublished sample pages can be removed');
  delete from business_claims where organisation_id = p.organisation_id and status = 'pending';
  delete from organisations where id = p.organisation_id;
  update business_prospects set organisation_id = null,
         status = case when last_contacted_at is not null then 'contacted'::prospect_status else 'new'::prospect_status end
   where id = p_prospect;
end $$;

create or replace function app.preview_ok(o public.organisations, p_token text) returns boolean
language sql stable set search_path = public, extensions as $$
  select o.preview_token_hash is not null and coalesce(o.preview_expires_at > now(), false)
     and p_token is not null and char_length(p_token) between 20 and 80
     and o.preview_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
$$;

-- The business page, now also showing a draft sample page to holders of its preview link.
create or replace function public.business_page(p_slug text, p_preview text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  o organisations;
  preview boolean;
  result jsonb;
begin
  select * into o from organisations where slug = p_slug and deleted_at is null;
  if not found then return null; end if;
  preview := o.directory_status = 'draft' and app.preview_ok(o, p_preview)
             and not exists (select 1 from organisation_members where organisation_id = o.id);
  if not (o.directory_status = 'published' or app.org_editor(o.id) or app.is_staff() or preview) then
    return null;
  end if;
  select jsonb_build_object(
    'id', o.id, 'slug', o.slug, 'name', o.name, 'summary', o.summary, 'origin', o.origin,
    'status', o.directory_status, 'telephone', o.telephone, 'email', o.email, 'website', o.website,
    'address', o.address_text, 'is_mainland', o.is_mainland, 'serves_whole_island', o.serves_whole_island,
    'opening_hours', o.opening_hours, 'last_verified_at', o.last_verified_at, 'published_at', o.published_at,
    'claimed', exists (select 1 from organisation_members where organisation_id = o.id),
    'imported_source', o.imported_source,
    'sample', o.preview_token_hash is not null and not exists (select 1 from organisation_members where organisation_id = o.id),
    'preview', preview,
    'category', (select jsonb_build_object('slug', slug, 'name_en', name_en, 'name_cy', name_cy, 'layout', page_layout)
                   from categories where id = o.category_id),
    'locality', (select jsonb_build_object('slug', slug, 'name_en', name_en, 'name_cy', name_cy) from locations where id = o.locality_id),
    'service_localities', (select coalesce(jsonb_agg(jsonb_build_object('name_en', name_en, 'name_cy', name_cy) order by name_en), '[]')
                             from locations where id = any (o.service_locality_ids)),
    'logo_path', case when app.org_has(o.id, 'logo') then o.logo_path end,
    'cover_path', case when app.org_has(o.id, 'cover') then o.cover_path end,
    'description', case when app.org_has(o.id, 'enhanced_description') then o.description end,
    'social_links', case when app.org_has(o.id, 'social_links') then o.social_links else '{}'::jsonb end,
    'takes_enquiries', app.org_has(o.id, 'enquiries'),
    'full_page', app.org_has(o.id, 'full_page')
  ) into result;
  return result;
end $$;
drop function public.business_page(text);
grant execute on function public.business_page(text, text) to anon, authenticated;

-- A business claims its sample page from the preview link. An administrator still decides.
create or replace function public.business_claim_preview(p_slug text, p_token text, p_evidence text, p_phone text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  o organisations;
  claim_id uuid;
begin
  perform app.require_member();
  select * into o from organisations where slug = p_slug and deleted_at is null and directory_status = 'draft';
  perform app.require(found and app.preview_ok(o, p_token), 'This link has expired. Ask us for a new one.');
  perform app.require(not exists (select 1 from organisation_members where organisation_id = o.id),
                      'This page has already been claimed');
  perform app.require((select count(*) from business_claims where claimant_id = auth.uid() and status = 'pending') < 5,
                      'You have too many claims waiting for review');
  begin
    insert into business_claims (organisation_id, claimant_id, evidence, contact_phone, origin)
    values (o.id, auth.uid(), trim(p_evidence), nullif(trim(coalesce(p_phone, '')), ''), o.origin)
    returning id into claim_id;
  exception when unique_violation then
    raise exception 'You already have a claim waiting for review' using errcode = 'check_violation';
  end;
  return claim_id;
end $$;

-- When a claim is approved, the prospect is marked claimed and the preview link stops working.
create or replace function app.on_claim_decided() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    update business_prospects set status = 'claimed' where organisation_id = new.organisation_id;
    update organisations set preview_token_hash = null, preview_expires_at = null where id = new.organisation_id;
  end if;
  return new;
end $$;
create trigger business_claims_prospect after update of status on public.business_claims
  for each row execute function app.on_claim_decided();

-- Prospect counts for the admin page.
create or replace function public.admin_prospect_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return (select jsonb_build_object(
    'total', count(*),
    'by_status', coalesce((select jsonb_object_agg(status, c) from (select status, count(*) c from business_prospects group by status) s), '{}'),
    'uncategorised', count(*) filter (where category_id is null),
    'last_import', max(imported_at) filter (where source <> 'manual')
  ) from business_prospects);
end $$;

revoke execute on function public.admin_import_prospects(jsonb), public.admin_add_prospect(text, uuid, uuid, text, text, text, text),
  public.admin_update_prospect(uuid, public.prospect_status, text, uuid), public.admin_create_prospect_page(uuid),
  public.admin_remove_prospect_page(uuid), public.business_claim_preview(text, text, text, text),
  public.admin_prospect_summary() from public, anon;
grant execute on function public.admin_import_prospects(jsonb), public.admin_add_prospect(text, uuid, uuid, text, text, text, text),
  public.admin_update_prospect(uuid, public.prospect_status, text, uuid), public.admin_create_prospect_page(uuid),
  public.admin_remove_prospect_page(uuid), public.business_claim_preview(text, text, text, text),
  public.admin_prospect_summary() to authenticated;
revoke execute on function app.nearest_locality(extensions.geography), app.preview_ok(public.organisations, text)
  from public, anon, authenticated;

insert into public.site_settings (key, value, is_public, description) values
  ('prospects.preview_days', '60', false, 'Days a sample-page preview link stays valid')
on conflict (key) do nothing;
