-- A review of the access rules before sign-ups open.
-- The site's pages behave as before. These rules apply to anyone calling the database directly.

-- ---------------------------------------------------------------------------
-- 1. What an administrator approved is what runs
-- ---------------------------------------------------------------------------
-- app.check_advertisement() runs as its owner, so it can't tell a member from the system.
-- This check runs as the caller.
create or replace function app.guard_advert_write()
returns trigger
language plpgsql
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return coalesce(new, old);
  end if;
  if (tg_op <> 'INSERT' and not exists (select 1 from public.advertising_campaigns where id = old.campaign_id and status in ('draft', 'rejected')))
     or (tg_op <> 'DELETE' and not exists (select 1 from public.advertising_campaigns where id = new.campaign_id and status in ('draft', 'rejected'))) then
    raise exception 'Only draft or rejected campaigns can be changed' using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end $$;
create trigger advertisements_guard before insert or update or delete on public.advertisements
  for each row execute function app.guard_advert_write();

-- Is this file part of an advert that is waiting, running or finished?
create or replace function app.advert_file_locked(p_path text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from advertisements a join advertising_campaigns c on c.id = a.campaign_id
                  where a.image_path = p_path and c.status not in ('draft', 'rejected'))
$$;
grant execute on function app.advert_file_locked(text) to authenticated;

-- A photo stays with the listing it was checked for. Only its caption and order can change.
revoke update on public.listing_images from anon, authenticated;
grant update (alt_text, position) on public.listing_images to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Restricted accounts
-- ---------------------------------------------------------------------------
-- Suspended and banned members can't change business pages, offers or adverts either.
create or replace function app.guard_active_member()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('authenticated', 'anon') and app.member_status(auth.uid()) in ('suspended', 'banned') then
    raise exception 'Your account cannot do this at the moment' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger organisations_active_member before update on public.organisations
  for each row execute function app.guard_active_member();
create trigger advertising_campaigns_active_member before update on public.advertising_campaigns
  for each row execute function app.guard_active_member();
do $$
declare
  t text;
begin
  foreach t in array array['organisation_members', 'business_services', 'business_offers', 'business_images', 'pass_offers', 'advertisements'] loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function app.guard_active_member()', t || '_active_member', t);
  end loop;
end $$;

do $$ begin
  if exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'objects') then
    execute 'drop policy if exists listing_images_upload on storage.objects';
    execute $p$create policy listing_images_upload on storage.objects for insert to authenticated
      with check (bucket_id = 'listing-images' and (storage.foldername(name))[1] = auth.uid()::text
                  and app.member_status(auth.uid()) not in ('suspended', 'banned')
                  and not exists (select 1 from public.listing_images i where i.storage_path = name))$p$;
    execute 'drop policy if exists business_images_upload on storage.objects';
    execute $p$create policy business_images_upload on storage.objects for insert to authenticated
      with check (bucket_id in ('business-images', 'ad-creatives')
                  and app.org_editor(((storage.foldername(name))[1])::uuid)
                  and app.member_status(auth.uid()) not in ('suspended', 'banned')
                  and not (bucket_id = 'ad-creatives' and app.advert_file_locked(name)))$p$;
    execute 'drop policy if exists business_images_remove on storage.objects';
    execute $p$create policy business_images_remove on storage.objects for delete to authenticated
      using (bucket_id in ('business-images', 'ad-creatives')
             and app.org_editor(((storage.foldername(name))[1])::uuid)
             and not (bucket_id = 'ad-creatives' and app.advert_file_locked(name)))$p$;
    -- Storage removes a file only if the person can also see its record. Without these two,
    -- a photo taken off a listing or business page stayed at its public address.
    execute $p$create policy listing_images_own_files on storage.objects for select to authenticated
      using (bucket_id = 'listing-images' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy business_images_own_files on storage.objects for select to authenticated
      using (bucket_id in ('business-images', 'ad-creatives') and app.org_editor(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;

-- Trusted and banned are for administrators, both setting and lifting, whichever way it is done.
drop policy user_moderation_staff_write on public.user_moderation_settings;
create policy user_moderation_staff_write on public.user_moderation_settings for update
  using (user_id <> auth.uid() and (app.is_admin()
         or (app.is_staff() and not app.holds_staff_role(user_id) and status not in ('trusted', 'banned'))))
  with check (user_id <> auth.uid() and (app.is_admin()
         or (app.is_staff() and not app.holds_staff_role(user_id) and status not in ('trusted', 'banned'))));

create or replace function public.moderation_set_member_status(p_user uuid, p_status member_status, p_reason text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  before_status public.member_status;
begin
  perform app.require(app.is_staff(), 'Staff access with two-factor sign-in is required');
  perform app.require(p_user <> auth.uid(), 'You cannot change your own status');
  perform app.require(not app.holds_staff_role(p_user) or app.is_admin(), 'Only administrators can restrict staff accounts');
  perform app.require(p_status not in ('trusted', 'banned') or app.is_admin(), 'Only administrators can set trusted or banned status');
  perform app.require_reason(p_reason);
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'Expiry must be in the future' using errcode = 'check_violation';
  end if;

  select status into before_status from public.user_moderation_settings where user_id = p_user for update;
  if not found then
    raise exception 'Member not found' using errcode = 'no_data_found';
  end if;
  perform app.require(before_status not in ('trusted', 'banned') or app.is_admin(), 'Only administrators can change a trusted or banned member');

  update public.user_moderation_settings
     set status = p_status, reason = p_reason, expires_at = p_expires_at, set_by = auth.uid()
   where user_id = p_user;

  insert into public.moderation_actions (actor_id, action, target_user_id, detail, reason)
  values (auth.uid(), 'set_member_status', p_user,
          jsonb_build_object('from', before_status, 'to', p_status, 'expires_at', p_expires_at), p_reason);
end $$;
create or replace function public.moderation_set_review(p_review uuid, p_remove boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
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
create or replace function app.moderation_settings_by()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('app.strike_change', true), '') <> 'on' then
    new.set_by_bot := false;
    new.status_before_bot := null;
  end if;
  return new;
end $$;
create or replace function public.my_moderation(p_listing uuid DEFAULT NULL::uuid)
returns jsonb
language sql
 STABLE SECURITY DEFINER
set search_path = public
as $$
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

-- ---------------------------------------------------------------------------
-- 3. Members' and businesses' details
-- ---------------------------------------------------------------------------
-- Names shown on public pages come from checked functions. The profiles table itself is readable
-- only by the member, staff, and people the member has dealt with.
create or replace function app.knows_member(p_user uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and (
    exists (select 1 from conversations where (buyer_id = auth.uid() and seller_id = p_user) or (seller_id = auth.uid() and buyer_id = p_user))
    or exists (select 1 from marketplace_exchanges where (seller_id = auth.uid() and receiver_id = p_user) or (receiver_id = auth.uid() and seller_id = p_user))
    or exists (select 1 from business_enquiries e join organisation_members m on m.organisation_id = e.organisation_id
                where m.user_id = auth.uid() and e.sender_id = p_user))
$$;
grant execute on function app.knows_member(uuid) to anon, authenticated;
drop policy profiles_read on public.profiles;
create policy profiles_read on public.profiles for select
  using (id = auth.uid() or app.is_staff() or (deleted_at is null and app.knows_member(id)));
-- Joining dates and closed accounts aren't the member's to change.
revoke update on public.profiles from anon, authenticated;
grant update (display_name, locality_id, preferred_locale) on public.profiles to authenticated;

-- Left out on purpose: contact_name, created_by, preview_token_hash and merged_into.
-- A new column has to be added here before the site can read it.
revoke select on public.organisations from anon, authenticated;
grant select (id, name, email, telephone, website, origin, created_at, updated_at, deleted_at, slug, category_id, summary, description,
              locality_id, address_text, is_mainland, serves_whole_island, service_locality_ids, social_links, opening_hours,
              logo_path, cover_path, directory_status, moderation_note, published_at, last_verified_at, imported_source,
              preview_expires_at, founding_business)
  on public.organisations to anon, authenticated;

create or replace function app.guard_organisation_write()
returns trigger
language plpgsql
as $$
begin
  if current_user not in ('authenticated', 'anon') or app.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.directory_status := 'draft';
    new.published_at := null;
    new.last_verified_at := null;
    new.imported_source := null;
    new.moderation_note := null;
    new.merged_into := null;
    new.logo_path := null;
    new.cover_path := null;
    new.deleted_at := null;
    new.preview_token_hash := null;
    new.preview_expires_at := null;
    new.social_links := '{}';
    new.description := null;
    return new;
  end if;
  if new.directory_status <> old.directory_status and not (new.directory_status = 'draft' and old.directory_status = 'pending') then
    raise exception 'Use the business actions to change its status' using errcode = 'check_violation';
  end if;
  if new.slug <> old.slug or new.published_at is distinct from old.published_at
     or new.last_verified_at is distinct from old.last_verified_at or new.imported_source is distinct from old.imported_source
     or new.moderation_note is distinct from old.moderation_note or new.merged_into is distinct from old.merged_into
     or new.created_by is distinct from old.created_by or new.origin <> old.origin
     or new.deleted_at is distinct from old.deleted_at or new.preview_token_hash is distinct from old.preview_token_hash
     or new.preview_expires_at is distinct from old.preview_expires_at then
    raise exception 'That field cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  if old.directory_status = 'suspended' then
    raise exception 'This business has been suspended by moderators' using errcode = 'check_violation';
  end if;
  if new.logo_path is distinct from old.logo_path and new.logo_path is not null and not app.org_has(new.id, 'logo') then
    raise exception 'A logo needs the Enhanced plan or above' using errcode = 'insufficient_privilege';
  end if;
  if new.cover_path is distinct from old.cover_path and new.cover_path is not null and not app.org_has(new.id, 'cover') then
    raise exception 'A cover image needs the Enhanced plan or above' using errcode = 'insufficient_privilege';
  end if;
  if new.social_links <> old.social_links and new.social_links <> '{}' and not app.org_has(new.id, 'social_links') then
    raise exception 'Social links need the Enhanced plan or above' using errcode = 'insufficient_privilege';
  end if;
  if new.description is distinct from old.description and new.description is not null
     and not app.org_has(new.id, 'enhanced_description') then
    raise exception 'A full description needs the Enhanced plan or above' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create or replace function app.guard_record_origin()
returns trigger
language plpgsql
as $$
begin
  if new.origin = 'demo' and app.current_environment() = 'live' then
    raise exception 'Demonstration records cannot be stored in the live environment'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create or replace function app.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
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
create or replace function app.has_conversation_about(p_listing uuid)
returns boolean
language sql
 STABLE SECURITY DEFINER
set search_path = public
as $$
  select auth.uid() is not null
     and exists (select 1 from conversations where listing_id = p_listing and buyer_id = auth.uid())
$$;

-- ---------------------------------------------------------------------------
-- 4. Records members add but don't decide
-- ---------------------------------------------------------------------------
revoke insert on public.reports from anon, authenticated;
grant insert (reporter_id, target_profile_id, target_organisation_id, target_listing_id, target_message_id, reason, details)
  on public.reports to authenticated;
revoke insert on public.consents from anon, authenticated;
grant insert (user_id, consent_type, document_version, granted) on public.consents to authenticated;

-- Notices can be marked as read, not reworded.
revoke update on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- 5. A second lock: visitors who aren't signed in have no way to write to any table
-- ---------------------------------------------------------------------------
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
