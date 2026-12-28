-- Administrators can delete a member's account from Admin → Members. It is immediate and can't be undone.
-- Uploaded files can only be removed through Supabase Storage, so the page removes those first, using the list
-- from admin_member_deletion, and admin_delete_member refuses while any are left.

-- The businesses that go with a member: ones where nobody else is on the team, and duplicates merged into them.
create or replace function app.sole_businesses(p_user uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  with mine as (
    select m.organisation_id id from organisation_members m
     where m.user_id = p_user
       and not exists (select 1 from organisation_members o where o.organisation_id = m.organisation_id and o.user_id <> p_user)
  )
  select coalesce(array_agg(o.id), '{}') from organisations o
   where o.id in (select id from mine) or o.merged_into in (select id from mine)
$$;

-- Every file in the member's own folders, and in those of the businesses that go with them.
create or replace function app.member_files(p_user uuid) returns table (bucket text, name text)
language sql stable security definer set search_path = public as $$
  select o.bucket_id, o.name from storage.objects o
   where (o.bucket_id in ('listing-images', 'radio') and split_part(o.name, '/', 1) = p_user::text)
      or (o.bucket_id in ('business-images', 'ad-creatives')
          and split_part(o.name, '/', 1) = any (app.sole_businesses(p_user)::text[]))
$$;

-- Why an account can't be deleted at the moment. Empty when it can.
create or replace function app.member_deletion_blocks(p_user uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select array_remove(array[
    case when p_user = auth.uid() then 'self' end,
    case when exists (select 1 from app.main_admin where user_id = p_user) then 'main_admin' end,
    case when app.holds_staff_role(p_user) and p_user <> auth.uid()
              and not exists (select 1 from app.main_admin where user_id = p_user) then 'staff' end,
    -- A shared business would be left with nobody in charge of it.
    case when exists (select 1 from organisation_members m join organisations o on o.id = m.organisation_id
                       where m.user_id = p_user and m.member_role = 'owner' and o.deleted_at is null
                         and exists (select 1 from organisation_members x where x.organisation_id = o.id and x.user_id <> p_user)
                         and not exists (select 1 from organisation_members x where x.organisation_id = o.id
                                          and x.user_id <> p_user and x.member_role = 'owner')) then 'only_owner' end,
    -- Stripe would carry on charging.
    case when exists (select 1 from subscriptions where organisation_id = any (app.sole_businesses(p_user)) and source = 'stripe'
                       and status not in ('cancelled', 'incomplete')) then 'subscription' end,
    -- The order is the payment record, which has to be kept for six years.
    case when exists (select 1 from pass_orders where user_id = p_user and paid_at is not null and amount_pence > 0) then 'paid_card' end,
    -- Reports go with the account or the post they are about, so they are dealt with first.
    case when exists (
      select 1 from reports r
        left join marketplace_listings l on l.id = r.target_listing_id
        left join messages m on m.id = r.target_message_id
        left join conversations c on c.id = m.conversation_id
        left join reviews v on v.id = r.target_review_id
        left join jobs j on j.id = r.target_job_id
       where r.status in ('open', 'in_review')
         and (p_user in (r.reporter_id, r.target_profile_id, l.seller_id, m.sender_id, c.seller_id, v.author_id, v.subject_id, j.submitted_by)
              or r.target_organisation_id = any (app.sole_businesses(p_user)))) then 'open_reports' end
  ], null)
$$;

-- What the administrator is shown before confirming.
create or replace function public.admin_member_deletion(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require(exists (select 1 from auth.users where id = p_user), 'Member not found');
  return jsonb_build_object(
    'blocks', to_jsonb(app.member_deletion_blocks(p_user)),
    'businesses', coalesce((select jsonb_agg(name order by name) from organisations
                             where id = any (app.sole_businesses(p_user)) and merged_into is null), '[]'),
    'posts', (select count(*) from marketplace_listings where seller_id = p_user)
           + (select count(*) from events where submitted_by = p_user)
           + (select count(*) from jobs where submitted_by = p_user),
    'reviews', (select count(*) from reviews where author_id = p_user),
    'messages', (select count(*) from messages where sender_id = p_user)
              + (select count(*) from support_messages where sender_id = p_user)
              + (select count(*) from business_enquiries where sender_id = p_user),
    'files', coalesce((select jsonb_agg(jsonb_build_object('bucket', bucket, 'name', name)) from app.member_files(p_user)), '[]'));
end $$;

create or replace function public.admin_delete_member(p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  businesses uuid[];
  joined timestamptz;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  select created_at into joined from auth.users where id = p_user for update;
  perform app.require(found, 'Member not found');
  perform app.require(app.member_deletion_blocks(p_user) = '{}', 'This account can''t be deleted at the moment. Open it again to see why.');
  perform app.require(not exists (select 1 from app.member_files(p_user)), 'Some of their files are still here, so nothing else was deleted. Please try again.');

  -- No name or email address, because this log is kept for six years.
  businesses := app.sole_businesses(p_user);
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, reason)
  values (auth.uid(), 'member_deleted', 'profiles', p_user::text,
          jsonb_build_object('joined', joined, 'businesses', cardinality(businesses)), trim(p_reason));

  -- These only lose their link to the member when the account goes, so they are removed by hand.
  delete from events where submitted_by = p_user;
  delete from reviews where author_id = p_user;
  delete from business_enquiries where sender_id = p_user;
  delete from messages where sender_id = p_user;
  -- Someone else's conversation keeps their own messages. One with nothing left in it goes.
  delete from conversations c where p_user in (c.buyer_id, c.seller_id) and not exists (select 1 from messages where conversation_id = c.id);

  -- A listing that came from open data goes back to the administrator's list to decide on again.
  update business_prospects set listing = 'ready', listing_hold = null, status = 'new'
   where organisation_id = any (businesses) and listing = 'listed';
  delete from organisations where id = any (businesses);

  -- Before the account, or anything still waiting for approval stops the account from going.
  delete from jobs where submitted_by = p_user;
  delete from marketplace_listings where seller_id = p_user;
  -- Everything else that belongs to the account goes with it: profile, notifications, strikes,
  -- approval and welcome records, cards that weren't paid for, and conversations with the team.
  delete from auth.users where id = p_user;
end $$;

-- Supabase Storage removes a file only for someone who can also read its record. Radio already allows administrators.
do $$ begin
  if exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'objects') then
    execute $p$create policy member_files_admin_read on storage.objects for select to authenticated
      using (bucket_id in ('listing-images', 'business-images', 'ad-creatives') and app.is_admin())$p$;
    execute $p$create policy member_files_admin_remove on storage.objects for delete to authenticated
      using (bucket_id in ('listing-images', 'business-images', 'ad-creatives') and app.is_admin())$p$;
  end if;
end $$;

do $$
declare
  fn text;
begin
  foreach fn in array array['app.sole_businesses(uuid)', 'app.member_files(uuid)', 'app.member_deletion_blocks(uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
  end loop;
  foreach fn in array array['public.admin_member_deletion(uuid)', 'public.admin_delete_member(uuid, text)'] loop
    execute format('revoke execute on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;
