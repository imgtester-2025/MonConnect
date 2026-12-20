-- Môn Connect — Phase 1 foundation schema
-- Identity, roles, organisations, moderation settings, consents, reference data,
-- configuration, launch state, audit trail, interest registry and demo registry.
-- Written for Supabase (auth schema provided by the platform) but kept to portable
-- PostgreSQL so it can run on a self-managed database if hosting changes.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists postgis with schema extensions;

create schema if not exists app;
grant usage on schema app to anon, authenticated, service_role;
grant usage on schema extensions to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('member', 'business', 'moderator', 'admin');
create type public.member_status as enum ('active', 'trusted', 'approval_required', 'suspended', 'banned');
create type public.launch_stage as enum ('demo', 'private_beta', 'soft_launch', 'public_live');
create type public.app_environment as enum ('demo', 'live');
create type public.data_origin as enum ('genuine', 'demo');
create type public.locale_code as enum ('en', 'cy');
create type public.org_member_role as enum ('owner', 'manager', 'editor');

-- ---------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------
create or replace function app.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Launch state (singleton). The environment column records which isolated
-- deployment this database belongs to; it is set once at provisioning.
-- ---------------------------------------------------------------------------
create table public.launch_state (
  id smallint primary key default 1 check (id = 1),
  environment public.app_environment not null,
  stage public.launch_stage not null default 'demo',
  maintenance_mode boolean not null default false,
  changed_by uuid references auth.users (id) on delete set null,
  changed_at timestamptz not null default now(),
  constraint live_env_not_demo_stage check (not (environment = 'live' and stage = 'demo')),
  constraint demo_env_only_demo_stage check (not (environment = 'demo' and stage <> 'demo'))
);

create or replace function app.current_environment() returns public.app_environment
language sql stable security definer set search_path = public as $$
  select coalesce((select environment from public.launch_state where id = 1), 'demo'::public.app_environment)
$$;

-- Origin guard: a live database never accepts demonstration records.
create or replace function app.guard_record_origin() returns trigger
language plpgsql as $$
begin
  if new.origin = 'demo' and app.current_environment() = 'live' then
    raise exception 'Demonstration records cannot be stored in the live environment'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

create or replace function app.default_origin() returns public.data_origin
language sql stable as $$
  select case when app.current_environment() = 'live' then 'genuine'::public.data_origin
              else 'demo'::public.data_origin end
$$;

-- ---------------------------------------------------------------------------
-- Reference data: locations and categories
-- ---------------------------------------------------------------------------
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name_en text not null,
  name_cy text not null,
  aliases text[] not null default '{}',
  kind text not null check (kind in ('island', 'town', 'village', 'area', 'mainland_town')),
  parent_id uuid references public.locations (id) on delete set null,
  point extensions.geography(point, 4326),
  on_anglesey boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index locations_point_idx on public.locations using gist (point);
-- Search across English and Welsh names and aliases (e.g. "Llanfair PG").
create or replace function app.place_search_text(name_en text, name_cy text, aliases text[]) returns text
language sql immutable parallel safe as $$
  select lower(name_en || ' ' || name_cy || ' ' || array_to_string(aliases, ' '))
$$;
create index locations_names_trgm_idx on public.locations
  using gin (app.place_search_text(name_en, name_cy, aliases) extensions.gin_trgm_ops);
create trigger locations_touch before update on public.locations
  for each row execute function app.touch_updated_at();

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  module text not null check (module in ('eat_drink', 'places', 'events', 'freebay', 'for_sale', 'businesses', 'updates')),
  slug text not null check (slug ~ '^[a-z0-9-]+$'),
  name_en text not null,
  name_cy text not null,
  parent_id uuid references public.categories (id) on delete set null,
  sort_order integer not null default 0,
  requires_approval boolean not null default false,
  prohibited boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (module, slug)
);
create trigger categories_touch before update on public.categories
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 60),
  locality_id uuid references public.locations (id) on delete set null,
  preferred_locale public.locale_code not null default 'en',
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index profiles_locality_idx on public.profiles (locality_id);
create trigger profiles_touch before update on public.profiles
  for each row execute function app.touch_updated_at();
create trigger profiles_origin_guard before insert or update of origin on public.profiles
  for each row execute function app.guard_record_origin();

create table public.roles (
  code public.app_role primary key,
  description text not null
);
insert into public.roles (code, description) values
  ('member', 'Create listings, messages, favourites, saved routes, event submissions and eligible reviews'),
  ('business', 'Member functions plus create or claim business listings, manage profiles and buy advertising'),
  ('moderator', 'Review reports, approve or reject submissions and apply authorised restrictions'),
  ('admin', 'Manage all modules, billing settings, roles, feeds, configuration and launch state');

create table public.user_roles (
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.app_role not null references public.roles (code),
  granted_by uuid references auth.users (id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);
create index user_roles_role_idx on public.user_roles (role);

create table public.user_moderation_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  status public.member_status not null default 'active',
  reason text,
  expires_at timestamptz,
  set_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint restriction_needs_reason check (status in ('active', 'trusted') or reason is not null)
);
create trigger user_moderation_settings_touch before update on public.user_moderation_settings
  for each row execute function app.touch_updated_at();

create table public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  consent_type text not null check (consent_type in ('terms', 'privacy', 'marketing', 'cookies_analytics')),
  document_version text not null,
  granted boolean not null,
  recorded_at timestamptz not null default now()
);
create index consents_user_idx on public.consents (user_id, consent_type, recorded_at desc);

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  contact_name text,
  email extensions.citext,
  telephone text,
  website text check (website is null or website ~* '^https://'),
  origin public.data_origin not null default app.default_origin(),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create trigger organisations_touch before update on public.organisations
  for each row execute function app.touch_updated_at();
create trigger organisations_origin_guard before insert or update of origin on public.organisations
  for each row execute function app.guard_record_origin();

create table public.organisation_members (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  member_role public.org_member_role not null default 'editor',
  added_by uuid references auth.users (id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (organisation_id, user_id)
);
create index organisation_members_user_idx on public.organisation_members (user_id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}',
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notifications_user_unread_idx on public.notifications (user_id, created_at desc) where read_at is null;

-- ---------------------------------------------------------------------------
-- Authorisation helpers (security definer so policies can call them without
-- recursive RLS evaluation).
-- ---------------------------------------------------------------------------
create or replace function app.has_role(check_role public.app_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = check_role
  )
$$;

create or replace function app.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select app.has_role('admin')
$$;

create or replace function app.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select app.has_role('admin') or app.has_role('moderator')
$$;

create or replace function app.org_role(org uuid) returns public.org_member_role
language sql stable security definer set search_path = public as $$
  select member_role from public.organisation_members
  where organisation_id = org and user_id = auth.uid()
$$;

-- Effective posting status, honouring expiry of temporary restrictions.
create or replace function app.member_status(uid uuid) returns public.member_status
language sql stable security definer set search_path = public as $$
  select case
    when s.status in ('approval_required', 'suspended') and s.expires_at is not null and s.expires_at <= now()
      then 'active'::public.member_status
    else coalesce(s.status, 'active'::public.member_status)
  end
  from (select 1) one
  left join public.user_moderation_settings s on s.user_id = uid
$$;

-- ---------------------------------------------------------------------------
-- Configuration
-- ---------------------------------------------------------------------------
create table public.site_settings (
  key text primary key check (key ~ '^[a-z0-9_.]+$'),
  value jsonb not null,
  is_public boolean not null default false,
  description text,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger site_settings_touch before update on public.site_settings
  for each row execute function app.touch_updated_at();

create table public.feature_flags (
  key text primary key check (key ~ '^[a-z0-9_.]+$'),
  enabled boolean not null default false,
  description text not null,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger feature_flags_touch before update on public.feature_flags
  for each row execute function app.touch_updated_at();

create table public.translations (
  key text not null,
  locale public.locale_code not null,
  value text not null,
  reviewed_by_fluent_speaker boolean not null default false,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (key, locale)
);
create trigger translations_touch before update on public.translations
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Audit trail (append-only)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity_type text not null,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  reason text,
  created_at timestamptz not null default now()
);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id, created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);

create or replace function app.audit_logs_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_logs is append-only' using errcode = 'insufficient_privilege';
end $$;
create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function app.audit_logs_immutable();
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function app.audit_logs_immutable();

create or replace function app.write_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rec jsonb := to_jsonb(coalesce(new, old));
  entity text;
begin
  entity := case tg_table_name
    when 'user_roles' then (rec ->> 'user_id') || ':' || (rec ->> 'role')
    when 'user_moderation_settings' then rec ->> 'user_id'
    when 'launch_state' then 'singleton'
    when 'site_settings' then rec ->> 'key'
    when 'feature_flags' then rec ->> 'key'
    when 'organisation_members' then (rec ->> 'organisation_id') || ':' || (rec ->> 'user_id')
    else rec ->> 'id'
  end;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  values (
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    entity,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

create trigger user_roles_audit after insert or update or delete on public.user_roles
  for each row execute function app.write_audit();
create trigger user_moderation_settings_audit after update or delete on public.user_moderation_settings
  for each row execute function app.write_audit();
create trigger launch_state_audit after insert or update on public.launch_state
  for each row execute function app.write_audit();
create trigger site_settings_audit after insert or update or delete on public.site_settings
  for each row execute function app.write_audit();
create trigger feature_flags_audit after insert or update or delete on public.feature_flags
  for each row execute function app.write_audit();
create trigger organisation_members_audit after insert or update or delete on public.organisation_members
  for each row execute function app.write_audit();

-- ---------------------------------------------------------------------------
-- Launch programme: interest registry, beta invitations, demo registry
-- ---------------------------------------------------------------------------
create table public.interest_registrations (
  id uuid primary key default gen_random_uuid(),
  email extensions.citext not null unique,
  verification_token_hash text,
  verified_at timestamptz,
  locality_id uuid references public.locations (id) on delete set null,
  topics text[] not null default '{}',
  interest_type text not null check (interest_type in ('resident', 'business', 'both', 'organisation')),
  preferred_locale public.locale_code not null default 'en',
  wants_early_access boolean not null default false,
  marketing_consent boolean not null default false,
  consent_text_version text not null,
  unsubscribed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger interest_registrations_touch before update on public.interest_registrations
  for each row execute function app.touch_updated_at();

create table public.beta_invitations (
  id uuid primary key default gen_random_uuid(),
  email extensions.citext not null,
  interest_registration_id uuid references public.interest_registrations (id) on delete set null,
  token_hash text not null unique,
  invited_by uuid references auth.users (id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.demo_data_registry (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id text not null,
  seeded_at timestamptz not null default now(),
  unique (table_name, record_id)
);

create table public.migration_runs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('genuine_registration_import', 'approved_content_import', 'demo_reset', 'demo_removal')),
  started_by uuid references auth.users (id) on delete set null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed', 'rolled_back')),
  summary jsonb not null default '{}'
);

-- ---------------------------------------------------------------------------
-- New account bootstrap: profile, member role, moderation settings.
-- Display name and locality come from sign-up metadata; roles never do.
-- ---------------------------------------------------------------------------
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  loc uuid;
  name text;
begin
  select id into loc from public.locations where slug = meta ->> 'locality' and active;
  name := left(coalesce(nullif(trim(meta ->> 'display_name'), ''), 'Member'), 60);
  if char_length(name) < 2 then name := 'Member'; end if;

  insert into public.profiles (id, display_name, locality_id, preferred_locale)
  values (new.id, name, loc,
          case when meta ->> 'locale' = 'cy' then 'cy'::public.locale_code else 'en'::public.locale_code end);
  insert into public.user_roles (user_id, role) values (new.id, 'member');
  insert into public.user_moderation_settings (user_id) values (new.id);
  if (meta ->> 'terms_version') is not null then
    insert into public.consents (user_id, consent_type, document_version, granted)
    values (new.id, 'terms', meta ->> 'terms_version', true),
           (new.id, 'privacy', meta ->> 'terms_version', true);
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.launch_state enable row level security;
alter table public.locations enable row level security;
alter table public.categories enable row level security;
alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.user_roles enable row level security;
alter table public.user_moderation_settings enable row level security;
alter table public.consents enable row level security;
alter table public.organisations enable row level security;
alter table public.organisation_members enable row level security;
alter table public.notifications enable row level security;
alter table public.site_settings enable row level security;
alter table public.feature_flags enable row level security;
alter table public.translations enable row level security;
alter table public.audit_logs enable row level security;
alter table public.interest_registrations enable row level security;
alter table public.beta_invitations enable row level security;
alter table public.demo_data_registry enable row level security;
alter table public.migration_runs enable row level security;

-- Public reference and configuration reads
create policy launch_state_read on public.launch_state for select using (true);
create policy launch_state_admin_update on public.launch_state for update using (app.is_admin()) with check (app.is_admin());

create policy locations_read on public.locations for select using (active or app.is_admin());
create policy locations_admin_write on public.locations for all using (app.is_admin()) with check (app.is_admin());

create policy categories_read on public.categories for select using (active or app.is_admin());
create policy categories_admin_write on public.categories for all using (app.is_admin()) with check (app.is_admin());

create policy roles_read on public.roles for select using (true);

create policy feature_flags_read on public.feature_flags for select using (true);
create policy feature_flags_admin_write on public.feature_flags for all using (app.is_admin()) with check (app.is_admin());

create policy translations_read on public.translations for select using (true);
create policy translations_admin_write on public.translations for all using (app.is_admin()) with check (app.is_admin());

create policy site_settings_read on public.site_settings for select using (is_public or app.is_admin());
create policy site_settings_admin_write on public.site_settings for all using (app.is_admin()) with check (app.is_admin());

-- Profiles: public display name and locality; owners edit their own; staff read all.
create policy profiles_read on public.profiles for select using (deleted_at is null or id = auth.uid() or app.is_staff());
create policy profiles_update_own on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid() and origin = app.default_origin());
create policy profiles_admin_update on public.profiles for update using (app.is_admin()) with check (app.is_admin());

-- Roles are granted only by administrators.
create policy user_roles_read on public.user_roles for select using (user_id = auth.uid() or app.is_staff());
create policy user_roles_admin_write on public.user_roles for all using (app.is_admin()) with check (app.is_admin());

-- Moderation status: members can see their own; only staff change it.
create policy user_moderation_read on public.user_moderation_settings for select using (user_id = auth.uid() or app.is_staff());
create policy user_moderation_staff_write on public.user_moderation_settings for update using (app.is_staff()) with check (app.is_staff());

create policy consents_read on public.consents for select using (user_id = auth.uid() or app.is_admin());
create policy consents_insert_own on public.consents for insert with check (user_id = auth.uid());

-- Organisations: readable by all; any signed-in member can create one (and becomes owner via API);
-- owners/managers and admins can update.
create policy organisations_read on public.organisations for select using (deleted_at is null or app.is_staff());
create policy organisations_insert on public.organisations for insert to authenticated
  with check (created_by = auth.uid() and app.member_status(auth.uid()) not in ('suspended', 'banned'));
create policy organisations_update on public.organisations for update
  using (app.org_role(id) in ('owner', 'manager') or app.is_admin())
  with check (app.org_role(id) in ('owner', 'manager') or app.is_admin());

create policy org_members_read on public.organisation_members for select
  using (user_id = auth.uid() or app.org_role(organisation_id) is not null or app.is_staff());
create policy org_members_owner_write on public.organisation_members for all
  using (app.org_role(organisation_id) = 'owner' or app.is_admin())
  with check (app.org_role(organisation_id) = 'owner' or app.is_admin());

create policy notifications_own on public.notifications for select using (user_id = auth.uid());
create policy notifications_mark_read on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy audit_logs_admin_read on public.audit_logs for select using (app.is_admin());

-- Interest registry and launch tables: written by the server with the service role,
-- read only by administrators.
create policy interest_admin_read on public.interest_registrations for select using (app.is_admin());
create policy beta_invitations_admin on public.beta_invitations for all using (app.is_admin()) with check (app.is_admin());
create policy demo_registry_admin_read on public.demo_data_registry for select using (app.is_admin());
create policy migration_runs_admin_read on public.migration_runs for select using (app.is_admin());

-- ---------------------------------------------------------------------------
-- Grants (Supabase grants table privileges broadly; RLS does the filtering.
-- These explicit grants make the intent clear on self-managed PostgreSQL too.)
-- ---------------------------------------------------------------------------
grant select on all tables in schema public to anon, authenticated;
grant insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on public.audit_logs from authenticated;
revoke all on public.interest_registrations from anon;
grant execute on all functions in schema app to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Place-name search across English, Welsh and alias spellings (spec §1.2).
-- ---------------------------------------------------------------------------
create or replace function public.search_locations(q text, max_results integer default 10)
returns table (slug text, name_en text, name_cy text, kind text, on_anglesey boolean, score real)
language sql stable security invoker set search_path = public, extensions as $$
  select l.slug, l.name_en, l.name_cy, l.kind, l.on_anglesey,
         extensions.word_similarity(lower(trim(q)), app.place_search_text(l.name_en, l.name_cy, l.aliases)) as score
    from public.locations l
   where l.active
     and char_length(trim(q)) >= 2
     and (app.place_search_text(l.name_en, l.name_cy, l.aliases) like '%' || lower(trim(q)) || '%'
          or extensions.word_similarity(lower(trim(q)), app.place_search_text(l.name_en, l.name_cy, l.aliases)) > 0.4)
   order by score desc, l.name_en
   limit least(greatest(max_results, 1), 25)
$$;
grant execute on function public.search_locations(text, integer) to anon, authenticated;
