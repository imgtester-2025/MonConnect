-- Phase 4: Freebay and For Sale marketplaces, private messaging, blocking,
-- reporting, exchange confirmation and the member dashboard (spec §5, §8.1, §9.1).
--
-- Member references point at profiles (which cascade from auth.users) so the API can
-- embed display names; deleting an account leaves a "former member" placeholder.
--
-- Principles enforced here rather than in the browser:
--   * Freebay listings never carry a price; For Sale prices are whole pence in GBP.
--   * The platform takes no payment: there is no checkout, escrow or protection.
--   * Listing status changes go through checked transitions; publication runs the
--     configurable policy (member status, category, quotas, flags, approval settings).
--   * An item can only have one live exchange, so a sold or collected listing
--     cannot be claimed twice. Mutual confirmation is labelled as exactly that.
--   * Private messages are readable by the two parties only. Staff see a message
--     only when it has been reported to them.
--   * Collection is described by locality, never by home address.

-- ---------------------------------------------------------------------------
-- Configuration helpers
-- ---------------------------------------------------------------------------
create or replace function app.setting(p_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value from public.site_settings where key = p_key
$$;

create or replace function app.setting_int(p_key text, p_default integer) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select case when jsonb_typeof(value) = 'number' then (value #>> '{}')::integer end
       from public.site_settings where key = p_key),
    p_default)
$$;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.listing_kind as enum ('freebay', 'for_sale');
create type public.listing_status as enum (
  'draft', 'awaiting_approval', 'published', 'reserved', 'collected', 'sold',
  'withdrawn', 'expired', 'rejected', 'removed'
);
create type public.listing_condition as enum ('new', 'like_new', 'good', 'fair', 'for_parts');
create type public.price_type as enum ('fixed', 'offers');
create type public.exchange_status as enum ('pending', 'confirmed', 'disputed', 'cancelled');

-- ---------------------------------------------------------------------------
-- Listings
-- ---------------------------------------------------------------------------
create table public.marketplace_listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind public.listing_kind not null,
  category_id uuid not null references public.categories (id),
  title text not null check (char_length(trim(title)) between 3 and 100),
  description text not null check (char_length(trim(description)) between 10 and 4000),
  condition public.listing_condition not null,
  price_pence integer,
  price_type public.price_type,
  locality_id uuid not null references public.locations (id),
  collection_available boolean not null default true,
  delivery_available boolean not null default false,
  status public.listing_status not null default 'draft',
  moderation_reasons text[] not null default '{}',
  moderation_note text,
  published_at timestamptz,
  expires_at timestamptz,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search_text tsvector generated always as (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(description, ''))
  ) stored,
  constraint freebay_is_free check (kind <> 'freebay' or (price_pence is null and price_type is null)),
  constraint for_sale_has_price check (
    kind <> 'for_sale' or (price_pence is not null and price_pence between 1 and 100000000 and price_type is not null)
  ),
  constraint offers_some_way check (collection_available or delivery_available)
);
create index listings_public_idx on public.marketplace_listings (kind, status, published_at desc);
create index listings_seller_idx on public.marketplace_listings (seller_id, status);
create index listings_category_idx on public.marketplace_listings (category_id);
create index listings_locality_idx on public.marketplace_listings (locality_id);
create index listings_price_idx on public.marketplace_listings (price_pence) where kind = 'for_sale';
create index listings_search_idx on public.marketplace_listings using gin (search_text);
create trigger listings_touch before update on public.marketplace_listings
  for each row execute function app.touch_updated_at();
create trigger listings_origin_guard before insert or update of origin on public.marketplace_listings
  for each row execute function app.guard_record_origin();

-- Category must belong to the listing's marketplace and accept listings.
create or replace function app.check_listing_category() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cat public.categories;
begin
  select * into cat from public.categories where id = new.category_id;
  if not found or cat.module <> new.kind::text then
    raise exception 'Choose a category from this marketplace' using errcode = 'check_violation';
  end if;
  if (tg_op = 'INSERT' or new.category_id is distinct from old.category_id)
     and (cat.prohibited or not cat.active) then
    raise exception 'This category is not accepting listings' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger listings_category_check before insert or update of category_id, kind on public.marketplace_listings
  for each row execute function app.check_listing_category();

-- Reasons a listing must be seen by a moderator before publication. Raises when the
-- listing must not be published at all (spec §9.1). Mirrors decidePublication() in
-- src/lib/moderation/publication-policy.ts.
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

-- Members may change their own listings within limits. Security-definer operations
-- (running as the table owner) are not restricted by this guard.
create or replace function app.guard_listing_write() returns trigger
language plpgsql as $$
declare
  allowed boolean;
  reasons text[];
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'New listings start as drafts' using errcode = 'check_violation';
    end if;
    if app.member_status(auth.uid()) in ('suspended', 'banned') then
      raise exception 'Your account cannot create listings at the moment' using errcode = 'insufficient_privilege';
    end if;
    if (select count(*) from public.marketplace_listings
         where seller_id = auth.uid() and created_at > now() - interval '1 day')
       >= app.setting_int('marketplace.max_new_listings_per_day', 10) then
      raise exception 'You have created the maximum number of listings for today' using errcode = 'check_violation';
    end if;
    new.moderation_reasons := '{}';
    new.moderation_note := null;
    new.published_at := null;
    new.expires_at := null;
    return new;
  end if;

  if new.seller_id <> old.seller_id or new.kind <> old.kind or new.origin <> old.origin
     or new.published_at is distinct from old.published_at or new.expires_at is distinct from old.expires_at
     or new.moderation_reasons <> old.moderation_reasons or new.moderation_note is distinct from old.moderation_note
     or new.created_at <> old.created_at then
    raise exception 'That field cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  if old.status not in ('draft', 'awaiting_approval', 'published', 'reserved', 'expired') then
    raise exception 'This listing can no longer be changed' using errcode = 'check_violation';
  end if;

  if new.status <> old.status then
    allowed := (old.status = 'published' and new.status = 'reserved')
            or (old.status = 'reserved' and new.status = 'published')
            or (new.status = 'withdrawn');
    if not allowed then
      raise exception 'Use the listing actions to change its status' using errcode = 'check_violation';
    end if;
  end if;

  -- Edits to the wording or category of a live listing go back through the policy.
  if old.status in ('published', 'reserved') and new.status in ('published', 'reserved')
     and (new.title <> old.title or new.description <> old.description or new.category_id <> old.category_id) then
    reasons := app.listing_review_reasons(new);
    if cardinality(reasons) > 0 then
      new.status := 'awaiting_approval';
      new.moderation_reasons := reasons;
    end if;
  end if;
  return new;
end $$;
create trigger listings_guard before insert or update on public.marketplace_listings
  for each row execute function app.guard_listing_write();

-- Keeps the moderation queue in step with member-initiated changes.
create or replace function app.sync_listing_queue() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'awaiting_approval' and old.status in ('published', 'reserved') then
    insert into moderation_queue (content_kind, listing_id, submitted_by, reasons, origin)
    values ('listing', new.id, new.seller_id, array_append(new.moderation_reasons, 'edited_after_publication'), new.origin);
  elsif old.status = 'awaiting_approval' and new.status = 'withdrawn' then
    delete from moderation_queue where listing_id = new.id and status = 'pending';
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- Photos (files in the listing-images storage bucket, under the owner's folder)
-- ---------------------------------------------------------------------------
create table public.listing_images (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.marketplace_listings (id) on delete cascade,
  storage_path text not null unique check (storage_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'),
  position smallint not null default 0 check (position between 0 and 19),
  alt_text text check (alt_text is null or char_length(alt_text) <= 200),
  created_at timestamptz not null default now(),
  unique (listing_id, position)
);

create or replace function app.check_listing_image() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  owner uuid;
  st public.listing_status;
begin
  select seller_id, status into owner, st from marketplace_listings where id = new.listing_id;
  if split_part(new.storage_path, '/', 1) <> owner::text then
    raise exception 'Photos must be stored in the seller''s folder' using errcode = 'check_violation';
  end if;
  if st not in ('draft', 'awaiting_approval', 'published', 'reserved', 'expired') then
    raise exception 'Photos cannot be added to this listing' using errcode = 'check_violation';
  end if;
  if (select count(*) from listing_images where listing_id = new.listing_id)
     >= app.setting_int('marketplace.max_images', 5) then
    raise exception 'This listing already has the maximum number of photos' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger listing_images_check before insert on public.listing_images
  for each row execute function app.check_listing_image();

-- ---------------------------------------------------------------------------
-- Favourites, saved searches and blocks
-- ---------------------------------------------------------------------------
create table public.favourites (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  listing_id uuid not null references public.marketplace_listings (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);
create index favourites_listing_idx on public.favourites (listing_id);

create table public.saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind public.listing_kind not null,
  name text not null check (char_length(trim(name)) between 1 and 80),
  query jsonb not null default '{}' check (jsonb_typeof(query) = 'object' and pg_column_size(query) < 2000),
  created_at timestamptz not null default now()
);
create index saved_searches_user_idx on public.saved_searches (user_id, created_at desc);

create or replace function app.check_saved_search_quota() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from saved_searches where user_id = new.user_id)
     >= app.setting_int('marketplace.max_saved_searches', 20) then
    raise exception 'You have saved the maximum number of searches' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger saved_searches_quota before insert on public.saved_searches
  for each row execute function app.check_saved_search_quota();

create table public.user_blocks (
  blocker_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint no_self_block check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks (blocked_id);

create or replace function app.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_blocks
                  where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a))
$$;

-- ---------------------------------------------------------------------------
-- Conversations and messages
-- ---------------------------------------------------------------------------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.marketplace_listings (id) on delete cascade,
  buyer_id uuid references public.profiles (id) on delete set null,
  seller_id uuid references public.profiles (id) on delete set null,
  last_message_at timestamptz not null default now(),
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  unique (listing_id, buyer_id),
  constraint buyer_not_seller check (buyer_id is distinct from seller_id)
);
create index conversations_buyer_idx on public.conversations (buyer_id, last_message_at desc);
create index conversations_seller_idx on public.conversations (seller_id, last_message_at desc);
create trigger conversations_origin_guard before insert or update of origin on public.conversations
  for each row execute function app.guard_record_origin();

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  read_at timestamptz,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now()
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);
create index messages_sender_idx on public.messages (sender_id, created_at desc);
create trigger messages_origin_guard before insert or update of origin on public.messages
  for each row execute function app.guard_record_origin();

create or replace function app.is_conversation_party(conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversations
                  where id = conv and auth.uid() is not null and auth.uid() in (buyer_id, seller_id))
$$;

-- ---------------------------------------------------------------------------
-- Exchanges: the seller names who received the item; the receiver confirms or
-- disputes. Confirmation means both members said so, not that payment was verified.
-- ---------------------------------------------------------------------------
create table public.marketplace_exchanges (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.marketplace_listings (id) on delete cascade,
  seller_id uuid references public.profiles (id) on delete set null,
  receiver_id uuid references public.profiles (id) on delete set null,
  status public.exchange_status not null default 'pending',
  seller_confirmed_at timestamptz not null default now(),
  receiver_confirmed_at timestamptz,
  dispute_note text,
  cancel_reason text,
  origin public.data_origin not null default app.default_origin(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint receiver_not_seller check (receiver_id is distinct from seller_id),
  constraint confirmed_has_both check (status <> 'confirmed' or receiver_confirmed_at is not null)
);
-- One live exchange per item: a sold or collected listing cannot be claimed twice.
create unique index exchanges_one_per_listing on public.marketplace_exchanges (listing_id) where status <> 'cancelled';
create index exchanges_receiver_idx on public.marketplace_exchanges (receiver_id);
create trigger exchanges_touch before update on public.marketplace_exchanges
  for each row execute function app.touch_updated_at();
create trigger exchanges_origin_guard before insert or update of origin on public.marketplace_exchanges
  for each row execute function app.guard_record_origin();

-- ---------------------------------------------------------------------------
-- Reports and moderation queue gain listing and message targets
-- ---------------------------------------------------------------------------
alter table public.reports
  add column target_listing_id uuid references public.marketplace_listings (id) on delete cascade,
  add column target_message_id uuid references public.messages (id) on delete cascade;
alter table public.reports drop constraint report_has_one_target;
alter table public.reports add constraint report_has_one_target
  check (num_nonnulls(target_profile_id, target_organisation_id, target_listing_id, target_message_id) = 1);
create unique index reports_one_open_per_listing on public.reports (reporter_id, target_listing_id)
  where status in ('open', 'in_review') and target_listing_id is not null;
create unique index reports_one_open_per_message on public.reports (reporter_id, target_message_id)
  where status in ('open', 'in_review') and target_message_id is not null;

-- A member can report a listing that isn't theirs, or a message sent to them.
create or replace function app.can_report(p_listing uuid, p_message uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_listing is not null then
      exists (select 1 from marketplace_listings where id = p_listing and seller_id <> auth.uid())
    when p_message is not null then
      exists (select 1 from messages m join conversations c on c.id = m.conversation_id
               where m.id = p_message and m.sender_id is distinct from auth.uid()
                 and auth.uid() in (c.buyer_id, c.seller_id))
    else true
  end
$$;
drop policy reports_insert_own on public.reports;
create policy reports_insert_own on public.reports for insert to authenticated
  with check (reporter_id = auth.uid() and app.member_status(auth.uid()) <> 'banned'
              and app.can_report(target_listing_id, target_message_id));

alter table public.moderation_queue
  add column listing_id uuid references public.marketplace_listings (id) on delete cascade;
alter table public.moderation_queue drop constraint queue_has_one_target;
alter table public.moderation_queue add constraint queue_has_one_target
  check (num_nonnulls(organisation_id, listing_id) = 1);
create unique index moderation_queue_one_pending_listing on public.moderation_queue (listing_id)
  where status = 'pending' and listing_id is not null;

-- No column list: the status may be changed by the guard trigger rather than the statement.
create trigger listings_sync_queue after update on public.marketplace_listings
  for each row when (old.status is distinct from new.status) execute function app.sync_listing_queue();

alter table public.moderation_actions drop constraint moderation_actions_action_check;
alter table public.moderation_actions add constraint moderation_actions_action_check check (action in (
  'set_member_status', 'resolve_report', 'claim_report', 'decide_queue_item', 'grant_role', 'revoke_role',
  'remove_listing'
));
alter table public.moderation_actions add column listing_id uuid references public.marketplace_listings (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.marketplace_listings enable row level security;
alter table public.listing_images enable row level security;
alter table public.favourites enable row level security;
alter table public.saved_searches enable row level security;
alter table public.user_blocks enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.marketplace_exchanges enable row level security;

create or replace function app.has_conversation_about(p_listing uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from conversations where listing_id = p_listing and buyer_id = auth.uid())
$$;

-- Public: live listings. Sellers see their own; buyers keep sight of listings they
-- discussed; staff see everything.
create policy listings_read on public.marketplace_listings for select using (
  (status in ('published', 'reserved') and (expires_at is null or expires_at > now()))
  or seller_id = auth.uid()
  or app.is_staff()
  or app.has_conversation_about(id)
);
create policy listings_insert_own on public.marketplace_listings for insert to authenticated
  with check (seller_id = auth.uid());
create policy listings_update_own on public.marketplace_listings for update to authenticated
  using (seller_id = auth.uid()) with check (seller_id = auth.uid());
create policy listings_delete_draft on public.marketplace_listings for delete to authenticated
  using (seller_id = auth.uid() and status = 'draft');

create policy listing_images_read on public.listing_images for select
  using (exists (select 1 from public.marketplace_listings l where l.id = listing_id));
create policy listing_images_write_own on public.listing_images for insert to authenticated
  with check (exists (select 1 from public.marketplace_listings l where l.id = listing_id and l.seller_id = auth.uid()));
create policy listing_images_update_own on public.listing_images for update to authenticated
  using (exists (select 1 from public.marketplace_listings l where l.id = listing_id and l.seller_id = auth.uid()));
create policy listing_images_delete_own on public.listing_images for delete to authenticated
  using (exists (select 1 from public.marketplace_listings l where l.id = listing_id and l.seller_id = auth.uid()));

create policy favourites_own on public.favourites for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy saved_searches_own on public.saved_searches for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy user_blocks_own on public.user_blocks for all to authenticated
  using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());

create policy conversations_parties on public.conversations for select
  using (auth.uid() is not null and auth.uid() in (buyer_id, seller_id));
create policy messages_parties on public.messages for select using (
  app.is_conversation_party(conversation_id)
  or (app.is_staff() and exists (select 1 from public.reports r where r.target_message_id = messages.id))
);
create policy exchanges_parties on public.marketplace_exchanges for select
  using (auth.uid() in (seller_id, receiver_id) or app.is_staff());

revoke all on public.marketplace_listings, public.listing_images, public.favourites, public.saved_searches,
  public.user_blocks, public.conversations, public.messages, public.marketplace_exchanges from anon, authenticated;
grant select on public.marketplace_listings, public.listing_images to anon;
grant select, insert, update, delete on public.marketplace_listings, public.listing_images,
  public.favourites, public.saved_searches, public.user_blocks to authenticated;
-- Conversations, messages and exchanges change only through the checked operations below.
grant select on public.conversations, public.messages, public.marketplace_exchanges to authenticated;

-- ---------------------------------------------------------------------------
-- Operations
-- ---------------------------------------------------------------------------
create or replace function app.require_member() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(auth.uid() is not null, 'Sign in to continue');
  perform app.require(app.member_status(auth.uid()) not in ('suspended', 'banned'),
                      'Your account cannot do this at the moment');
end $$;

create or replace function app.notify(p_user uuid, p_kind text, p_payload jsonb, p_dedupe text) returns void
language sql security definer set search_path = public as $$
  -- In-app notifications only. Email and push stay off until the owner enables them.
  insert into notifications (user_id, kind, payload, dedupe_key)
  select p_user, p_kind, p_payload, p_dedupe where p_user is not null
  on conflict (user_id, dedupe_key) do update set payload = excluded.payload, read_at = null, created_at = now()
$$;

create or replace function app.publish_or_queue(p_listing uuid) returns public.listing_status
language plpgsql security definer set search_path = public as $$
declare
  l marketplace_listings;
  reasons text[];
begin
  select * into l from marketplace_listings where id = p_listing for update;
  reasons := app.listing_review_reasons(l);
  if cardinality(reasons) = 0 then
    update marketplace_listings
       set status = 'published', published_at = coalesce(published_at, now()), moderation_reasons = '{}',
           moderation_note = null,
           expires_at = now() + make_interval(days => app.setting_int('marketplace.default_expiry_days', 30))
     where id = p_listing;
    return 'published';
  end if;
  update marketplace_listings set status = 'awaiting_approval', moderation_reasons = reasons where id = p_listing;
  insert into moderation_queue (content_kind, listing_id, submitted_by, reasons, origin)
  values ('listing', p_listing, l.seller_id, reasons, l.origin);
  return 'awaiting_approval';
end $$;

-- Draft → published, or → awaiting approval when the policy says a person must look.
create or replace function public.marketplace_submit_listing(p_listing uuid) returns public.listing_status
language plpgsql security definer set search_path = public as $$
declare
  l marketplace_listings;
begin
  perform app.require_member();
  select * into l from marketplace_listings where id = p_listing for update;
  perform app.require(found and l.seller_id = auth.uid(), 'Listing not found');
  perform app.require(l.status = 'draft', 'Only drafts can be submitted');
  return app.publish_or_queue(p_listing);
end $$;

-- Extends a live listing, or brings an expired one back through the policy.
create or replace function public.marketplace_renew_listing(p_listing uuid) returns public.listing_status
language plpgsql security definer set search_path = public as $$
declare
  l marketplace_listings;
begin
  perform app.require_member();
  select * into l from marketplace_listings where id = p_listing for update;
  perform app.require(found and l.seller_id = auth.uid(), 'Listing not found');
  if l.status = 'expired' or (l.status in ('published', 'reserved') and l.expires_at <= now()) then
    update marketplace_listings set status = 'draft' where id = p_listing;
    return app.publish_or_queue(p_listing);
  end if;
  perform app.require(l.status in ('published', 'reserved'), 'Only live or expired listings can be renewed');
  update marketplace_listings
     set expires_at = now() + make_interval(days => app.setting_int('marketplace.default_expiry_days', 30))
   where id = p_listing;
  return l.status;
end $$;

create or replace function app.send_message(p_conversation uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c conversations;
  other uuid;
  msg_id uuid;
  v_body text := trim(p_body);
begin
  select * into c from conversations where id = p_conversation;
  perform app.require(found and auth.uid() in (c.buyer_id, c.seller_id), 'Conversation not found');
  other := case when auth.uid() = c.buyer_id then c.seller_id else c.buyer_id end;
  perform app.require(other is not null, 'This member has left Môn Connect');
  perform app.require(not app.is_blocked_between(auth.uid(), other), 'You can''t message this member');
  if char_length(v_body) not between 1 and 2000 then
    raise exception 'Messages must be between 1 and 2,000 characters' using errcode = 'check_violation';
  end if;
  if (select count(*) from messages where sender_id = auth.uid() and created_at > now() - interval '1 hour')
     >= app.setting_int('marketplace.max_messages_per_hour', 60) then
    raise exception 'You are sending messages too quickly. Please wait a while.' using errcode = 'check_violation';
  end if;
  -- The same text sent into many conversations is treated as mass messaging.
  if (select count(distinct conversation_id) from messages
       where sender_id = auth.uid() and created_at > now() - interval '1 hour'
         and lower(messages.body) = lower(v_body) and conversation_id <> p_conversation)
     >= app.setting_int('marketplace.max_identical_messages', 3) then
    raise exception 'This looks like the same message sent to many people' using errcode = 'check_violation';
  end if;

  insert into messages (conversation_id, sender_id, body, origin)
  values (p_conversation, auth.uid(), v_body, c.origin) returning id into msg_id;
  update conversations set last_message_at = now() where id = p_conversation;
  perform app.notify(other, 'message', jsonb_build_object('conversation_id', p_conversation, 'listing_id', c.listing_id),
                     'conversation:' || p_conversation);
  return msg_id;
end $$;

-- Opens (or reuses) the buyer's conversation about a listing and sends the first message.
create or replace function public.marketplace_contact_seller(p_listing uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  l marketplace_listings;
  conv uuid;
begin
  perform app.require_member();
  select * into l from marketplace_listings where id = p_listing;
  perform app.require(found and l.status in ('published', 'reserved') and l.expires_at > now(),
                      'This listing is not available');
  perform app.require(l.seller_id <> auth.uid(), 'This is your own listing');
  perform app.require(not app.is_blocked_between(auth.uid(), l.seller_id), 'You can''t message this member');

  select id into conv from conversations where listing_id = p_listing and buyer_id = auth.uid();
  if conv is null then
    if (select count(*) from conversations where buyer_id = auth.uid() and created_at > now() - interval '1 day')
       >= app.setting_int('marketplace.max_new_conversations_per_day', 20) then
      raise exception 'You have contacted the maximum number of sellers for today' using errcode = 'check_violation';
    end if;
    insert into conversations (listing_id, buyer_id, seller_id, origin)
    values (p_listing, auth.uid(), l.seller_id, l.origin) returning id into conv;
  end if;
  perform app.send_message(conv, p_body);
  return conv;
end $$;

create or replace function public.marketplace_send_message(p_conversation uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  perform app.require_member();
  return app.send_message(p_conversation, p_body);
end $$;

create or replace function public.marketplace_mark_read(p_conversation uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  perform app.require(app.is_conversation_party(p_conversation), 'Conversation not found');
  update messages set read_at = now()
   where conversation_id = p_conversation and sender_id is distinct from auth.uid() and read_at is null;
  get diagnostics n = row_count;
  update notifications set read_at = now()
   where user_id = auth.uid() and dedupe_key = 'conversation:' || p_conversation and read_at is null;
  return n;
end $$;

-- Seller records who received the item. Freebay items become collected, For Sale items sold.
create or replace function public.marketplace_record_exchange(p_listing uuid, p_receiver uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  l marketplace_listings;
  ex uuid;
begin
  perform app.require_member();
  select * into l from marketplace_listings where id = p_listing for update;
  perform app.require(found and l.seller_id = auth.uid(), 'Listing not found');
  perform app.require(l.status in ('published', 'reserved'), 'This item has already been handed over or is not live');
  perform app.require(exists (select 1 from conversations where listing_id = p_listing and buyer_id = p_receiver),
                      'Choose a member who messaged you about this item');
  begin
    insert into marketplace_exchanges (listing_id, seller_id, receiver_id, origin)
    values (p_listing, auth.uid(), p_receiver, l.origin) returning id into ex;
  exception when unique_violation then
    raise exception 'This item has already been claimed' using errcode = 'check_violation';
  end;
  update marketplace_listings
     set status = case when l.kind = 'freebay' then 'collected'::listing_status else 'sold'::listing_status end
   where id = p_listing;
  perform app.notify(p_receiver, 'exchange', jsonb_build_object('exchange_id', ex, 'listing_id', p_listing),
                     'exchange:' || ex);
  return ex;
end $$;

-- Receiver confirms the hand-over, or says it did not happen as described.
create or replace function public.marketplace_respond_exchange(p_exchange uuid, p_confirm boolean, p_note text default null)
returns public.exchange_status
language plpgsql security definer set search_path = public as $$
declare
  e marketplace_exchanges;
begin
  perform app.require(auth.uid() is not null, 'Sign in to continue');
  select * into e from marketplace_exchanges where id = p_exchange for update;
  perform app.require(found and e.receiver_id = auth.uid(), 'Exchange not found');
  perform app.require(e.status = 'pending', 'You have already responded to this exchange');
  if p_confirm then
    update marketplace_exchanges set status = 'confirmed', receiver_confirmed_at = now() where id = p_exchange;
    perform app.notify(e.seller_id, 'exchange_confirmed', jsonb_build_object('exchange_id', p_exchange), 'exchange:' || p_exchange);
    return 'confirmed';
  end if;
  perform app.require_reason(p_note);
  update marketplace_exchanges set status = 'disputed', dispute_note = left(trim(p_note), 1000) where id = p_exchange;
  perform app.notify(e.seller_id, 'exchange_disputed', jsonb_build_object('exchange_id', p_exchange), 'exchange:' || p_exchange);
  return 'disputed';
end $$;

-- Seller withdraws a hand-over the receiver hasn't answered (e.g. they didn't turn up).
create or replace function public.marketplace_cancel_exchange(p_exchange uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  e marketplace_exchanges;
begin
  perform app.require(auth.uid() is not null, 'Sign in to continue');
  perform app.require_reason(p_reason);
  select * into e from marketplace_exchanges where id = p_exchange for update;
  perform app.require(found and e.seller_id = auth.uid(), 'Exchange not found');
  perform app.require(e.status = 'pending', 'Only an unanswered exchange can be cancelled');
  update marketplace_exchanges set status = 'cancelled', cancel_reason = left(trim(p_reason), 500) where id = p_exchange;
  update marketplace_listings
     set status = case when expires_at > now() then 'published'::listing_status else 'expired'::listing_status end
   where id = e.listing_id and status in ('sold', 'collected');
end $$;

create or replace function public.marketplace_set_block(p_user uuid, p_block boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(auth.uid() is not null, 'Sign in to continue');
  perform app.require(p_user <> auth.uid(), 'You cannot block yourself');
  if p_block then
    insert into user_blocks (blocker_id, blocked_id) values (auth.uid(), p_user) on conflict do nothing;
  else
    delete from user_blocks where blocker_id = auth.uid() and blocked_id = p_user;
  end if;
end $$;

-- Public seller summary: genuine facts only (spec §8.1). Reviews arrive in Phase 8.
create or replace function public.marketplace_member_profile(p_user uuid)
returns table (
  display_name text, locality_en text, locality_cy text, member_since timestamptz,
  confirmed_exchanges integer, live_listings integer, origin public.data_origin
)
language sql stable security definer set search_path = public as $$
  select p.display_name, l.name_en, l.name_cy, p.created_at,
         (select count(*)::int from marketplace_exchanges e
           where e.status = 'confirmed' and p.id in (e.seller_id, e.receiver_id)),
         (select count(*)::int from marketplace_listings m
           where m.seller_id = p.id and m.status in ('published', 'reserved') and m.expires_at > now()),
         p.origin
    from profiles p left join locations l on l.id = p.locality_id
   where p.id = p_user and p.deleted_at is null
$$;

-- Marks lapsed listings expired. Visibility already honours expires_at, so this is housekeeping.
create or replace function app.expire_listings() returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  update marketplace_listings set status = 'expired'
   where status in ('published', 'reserved') and expires_at <= now();
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Moderation of listings
-- ---------------------------------------------------------------------------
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
  end if;

  insert into moderation_actions (actor_id, action, queue_item_id, listing_id, detail, reason)
  values (auth.uid(), 'decide_queue_item', p_item, item.listing_id, jsonb_build_object('decision', p_decision),
          coalesce(nullif(trim(p_note), ''), 'Approved'));
end $$;

create or replace function public.moderation_remove_listing(p_listing uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  l marketplace_listings;
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  select * into l from marketplace_listings where id = p_listing for update;
  perform app.require(found, 'Listing not found');
  perform app.require(l.status <> 'removed', 'This listing has already been removed');
  update marketplace_listings set status = 'removed', moderation_note = p_reason where id = p_listing;
  update moderation_queue set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = p_reason
   where listing_id = p_listing and status = 'pending';
  insert into moderation_actions (actor_id, action, target_user_id, listing_id, detail, reason)
  values (auth.uid(), 'remove_listing', l.seller_id, p_listing, jsonb_build_object('from', l.status), p_reason);
  perform app.notify(l.seller_id, 'listing_removed', jsonb_build_object('listing_id', p_listing, 'note', p_reason),
                     'listing_decision:' || p_listing);
end $$;

-- Dashboard gains real listing counts.
create or replace function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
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
    'listings_live', (select count(*) from marketplace_listings
                       where status in ('published', 'reserved') and expires_at > now()),
    'listings_awaiting', (select count(*) from marketplace_listings where status = 'awaiting_approval'),
    'exchanges_confirmed', (select count(*) from marketplace_exchanges where status = 'confirmed'),
    'reports_open', (select count(*) from reports where status in ('open', 'in_review')),
    'queue_pending', (select count(*) from moderation_queue where status = 'pending'),
    'interest_total', case when app.is_admin() then (select count(*) from interest_registrations where unsubscribed_at is null) end,
    'interest_verified', case when app.is_admin() then (select count(*) from interest_registrations where verified_at is not null and unsubscribed_at is null) end
  ) into result
  from launch_state ls where ls.id = 1;
  return result;
end $$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.marketplace_submit_listing(uuid)', 'public.marketplace_renew_listing(uuid)',
    'public.marketplace_contact_seller(uuid, text)', 'public.marketplace_send_message(uuid, text)',
    'public.marketplace_mark_read(uuid)', 'public.marketplace_record_exchange(uuid, uuid)',
    'public.marketplace_respond_exchange(uuid, boolean, text)', 'public.marketplace_cancel_exchange(uuid, text)',
    'public.marketplace_set_block(uuid, boolean)', 'public.moderation_remove_listing(uuid, text)',
    'public.moderation_decide(uuid, public.queue_status, text)', 'public.admin_dashboard()'
  ] loop
    execute format('revoke execute on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;
grant execute on function public.marketplace_member_profile(uuid) to anon, authenticated;
revoke execute on function app.send_message(uuid, text), app.publish_or_queue(uuid), app.expire_listings(),
  app.notify(uuid, text, jsonb, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Demonstration listings: fictional, marked Demo, without photographs.
-- ---------------------------------------------------------------------------
alter function app.seed_demo_data() rename to seed_demo_core;
revoke execute on function app.seed_demo_core() from public, anon, authenticated;

create or replace function app.seed_demo_data() returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer;
  m uuid[];
  samples constant text[][] := array[
    -- seller index, kind, category, title, description, condition, price (pence), price type, locality, status
    ['1', 'freebay', 'furniture', 'Demo: Pine bookcase', 'Demo listing (fictional). Five-shelf pine bookcase, a few marks on the side. Collection only.', 'good', '', '', 'llangefni', 'published'],
    ['2', 'freebay', 'garden', 'Demo: Terracotta plant pots', 'Demo listing (fictional). Eight terracotta pots in mixed sizes, free to a good home.', 'good', '', '', 'holyhead', 'published'],
    ['3', 'freebay', 'books', 'Demo: Box of children''s books', 'Demo listing (fictional). Around 30 picture books in English and Welsh.', 'like_new', '', '', 'beaumaris', 'reserved'],
    ['4', 'freebay', 'appliances', 'Demo: Working microwave', 'Demo listing (fictional). 800W microwave, works fine, replaced with a combi oven.', 'fair', '', '', 'amlwch', 'collected'],
    ['5', 'for_sale', 'electronics', 'Demo: Bluetooth speaker', 'Demo listing (fictional). Portable speaker with charging cable. Barely used.', 'like_new', '2500', 'fixed', 'menai-bridge', 'published'],
    ['1', 'for_sale', 'furniture', 'Demo: Oak dining table and four chairs', 'Demo listing (fictional). Solid oak, seats four. Can help load. Offers considered.', 'good', '12000', 'offers', 'llangefni', 'published'],
    ['2', 'for_sale', 'diy', 'Demo: Cordless drill set', 'Demo listing (fictional). 18V drill with two batteries and a bit set.', 'good', '4000', 'fixed', 'holyhead', 'published'],
    ['3', 'for_sale', 'clothing', 'Demo: Waterproof walking jacket (M)', 'Demo listing (fictional). Ideal for the coast path. Worn twice.', 'like_new', '3500', 'offers', 'beaumaris', 'sold'],
    ['6', 'for_sale', 'toys', 'Demo: Wooden train set', 'Demo listing (fictional). Track, bridge and six carriages. Sent for approval because this demo member has an approval restriction.', 'good', '1800', 'fixed', 'rhosneigr', 'awaiting_approval']
  ];
  s text[];
  lid uuid;
  ids uuid[] := '{}';
  conv uuid;
  qid uuid;
  ex uuid;
  i integer;
begin
  n := app.seed_demo_core();
  m := array(select p.id from unnest(array['Gwen', 'Huw', 'Ffion', 'Rhys', 'Sioned', 'Dafydd']) with ordinality as x(name, ord)
              join profiles p on p.display_name = 'Demo – ' || x.name order by x.ord);

  for i in 1 .. array_length(samples, 1) loop
    s := array(select unnest(samples[i:i]));
    insert into marketplace_listings (
      seller_id, kind, category_id, title, description, condition, price_pence, price_type, locality_id,
      status, published_at, expires_at, moderation_reasons, origin
    ) values (
      m[s[1]::int], s[2]::listing_kind,
      (select id from categories where module = s[2] and slug = s[3]),
      s[4], s[5], s[6]::listing_condition, nullif(s[7], '')::int, nullif(s[8], '')::price_type,
      (select id from locations where slug = s[9]),
      s[10]::listing_status,
      case when s[10] = 'awaiting_approval' then null else now() - make_interval(days => i) end,
      case when s[10] = 'awaiting_approval' then null else now() + make_interval(days => 30 - i) end,
      case when s[10] = 'awaiting_approval' then '{member_approval_required}'::text[] else '{}'::text[] end,
      'demo'
    ) returning id into lid;
    perform app.register_demo('marketplace_listings', lid::text);
    ids := ids || lid;
    n := n + 1;
  end loop;

  insert into moderation_queue (content_kind, listing_id, submitted_by, reasons, origin)
  values ('listing', ids[9], m[6], '{member_approval_required}', 'demo') returning id into qid;
  perform app.register_demo('moderation_queue', qid::text);

  -- A sample conversation and two sample hand-overs (one confirmed, one awaiting the receiver).
  insert into conversations (listing_id, buyer_id, seller_id, origin) values (ids[1], m[2], m[1], 'demo') returning id into conv;
  insert into messages (conversation_id, sender_id, body, origin, created_at) values
    (conv, m[2], 'Demo message (fictional): Is the bookcase still available? I could collect on Saturday.', 'demo', now() - interval '2 hours'),
    (conv, m[1], 'Demo message (fictional): Yes, Saturday morning works. Let''s meet at the car park in town.', 'demo', now() - interval '1 hour');

  insert into conversations (listing_id, buyer_id, seller_id, origin) values (ids[4], m[5], m[4], 'demo') returning id into conv;
  insert into messages (conversation_id, sender_id, body, origin) values
    (conv, m[5], 'Demo message (fictional): I''d love the microwave if it''s still going.', 'demo');
  insert into marketplace_exchanges (listing_id, seller_id, receiver_id, status, receiver_confirmed_at, origin)
  values (ids[4], m[4], m[5], 'confirmed', now(), 'demo') returning id into ex;
  perform app.register_demo('marketplace_exchanges', ex::text);

  insert into conversations (listing_id, buyer_id, seller_id, origin) values (ids[8], m[1], m[3], 'demo') returning id into conv;
  insert into messages (conversation_id, sender_id, body, origin) values
    (conv, m[1], 'Demo message (fictional): Would you take £30 for the jacket?', 'demo');
  insert into marketplace_exchanges (listing_id, seller_id, receiver_id, origin)
  values (ids[8], m[3], m[1], 'demo') returning id into ex;
  perform app.register_demo('marketplace_exchanges', ex::text);

  insert into reports (reporter_id, target_listing_id, reason, details, origin)
  values (m[5], ids[7], 'misleading', 'Demo report (fictional): the photos in the description do not match the item.', 'demo')
  returning id into qid;
  perform app.register_demo('reports', qid::text);

  return n + 3;
end $$;
revoke execute on function app.seed_demo_data() from public, anon, authenticated;

create or replace function app.reset_demo_data(p_actor uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  run_id uuid;
  removed integer;
  seeded integer;
begin
  if app.current_environment() <> 'demo' then
    raise exception 'Demonstration data can only be reset in the demo environment' using errcode = 'insufficient_privilege';
  end if;
  insert into migration_runs (kind, started_by) values ('demo_reset', p_actor) returning id into run_id;

  delete from reports where origin = 'demo';
  delete from moderation_queue where origin = 'demo';
  delete from marketplace_listings where origin = 'demo';
  delete from organisations where origin = 'demo';
  -- Only seeded sample accounts are removed; staff accounts on the demo site are kept.
  delete from auth.users u
   where u.id::text in (select record_id from demo_data_registry where table_name = 'auth.users');
  get diagnostics removed = row_count;
  delete from demo_data_registry;

  seeded := app.seed_demo_data();
  update migration_runs set finished_at = now(), status = 'succeeded',
         summary = jsonb_build_object('accounts_removed', removed, 'records_seeded', seeded)
   where id = run_id;
  return run_id;
end $$;
revoke execute on function app.reset_demo_data(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Platform pieces that exist only on Supabase: photo storage and hourly expiry.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage')
     and exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('listing-images', 'listing-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
    execute $p$create policy listing_images_upload on storage.objects for insert to authenticated
      with check (bucket_id = 'listing-images' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy listing_images_remove on storage.objects for delete to authenticated
      using (bucket_id = 'listing-images' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('expire-listings', '15 * * * *', $cron$ select app.expire_listings() $cron$);
  end if;
end $$;
