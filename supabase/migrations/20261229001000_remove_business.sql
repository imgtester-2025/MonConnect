-- A business can be removed for good: by its owner from their account, or by an administrator from
-- Admin → Businesses and adverts. It is immediate. As with deleting a member, uploaded files can only be removed
-- through Supabase Storage, so the page removes those first, using the list from business_removal_start, and
-- business_remove refuses while any are left.

-- The business, and any duplicates merged into it.
create or replace function app.business_and_merged(p_org uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  with recursive family as (
    select id from organisations where id = p_org
    union
    select o.id from organisations o join family f on o.merged_into = f.id
  )
  select coalesce(array_agg(id), '{}') from family
$$;

create or replace function app.business_files(p_org uuid) returns table (bucket text, name text)
language sql stable security definer set search_path = public as $$
  select o.bucket_id, o.name from storage.objects o
   where o.bucket_id in ('business-images', 'ad-creatives')
     and split_part(o.name, '/', 1) = any (app.business_and_merged(p_org)::text[])
$$;

-- Only an owner or an administrator. Managers and editors help to run a business, but it isn't theirs to remove.
create or replace function app.require_business_remover(p_org uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.is_admin() then
    perform app.require_member();
    perform app.require(coalesce(app.org_role(p_org) = 'owner', false), 'Only the owner or an administrator can remove this business');
  end if;
  perform app.require(exists (select 1 from organisations where id = p_org and deleted_at is null), 'Business not found');
end $$;

-- Why a business can't be removed at the moment. Empty when it can.
create or replace function app.business_removal_blocks(p_org uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select array_remove(array[
    -- An entry we made has its own way down, which stops it being imported again.
    case when exists (select 1 from organisations where id = p_org and unclaimed) then 'unclaimed' end,
    -- Stripe would carry on charging.
    case when exists (select 1 from subscriptions where organisation_id = any (app.business_and_merged(p_org)) and source = 'stripe'
                       and status not in ('cancelled', 'incomplete')) then 'subscription' end,
    case when exists (select 1 from reports r left join reviews v on v.id = r.target_review_id
                       where r.status in ('open', 'in_review')
                         and (r.target_organisation_id = any (app.business_and_merged(p_org))
                              or v.organisation_id = any (app.business_and_merged(p_org)))) then 'open_reports' end,
    -- An owner can't clear away a suspension by starting again.
    case when not app.is_admin() and exists (select 1 from organisations where id = p_org and directory_status = 'suspended') then 'suspended' end
  ], null)
$$;

-- Set as an owner confirms. Pictures of adverts sent for approval are normally locked, and a merged duplicate's
-- belong to a business the owner may never have run, so for the next hour this lets the owner remove both.
create table app.business_removals (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  started_by uuid not null references auth.users (id) on delete cascade,
  started_at timestamptz not null default now()
);
alter table app.business_removals enable row level security;
revoke all on app.business_removals from public, anon, authenticated;

create or replace function app.business_file_going(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app.business_removals r
                  where r.started_by = auth.uid() and r.started_at > now() - interval '1 hour' and app.org_role(r.organisation_id) = 'owner'
                    and split_part(p_name, '/', 1) = any (app.business_and_merged(r.organisation_id)::text[]))
$$;

-- What the page shows before asking for confirmation.
create or replace function public.business_removal(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require_business_remover(p_org);
  return jsonb_build_object(
    'blocks', to_jsonb(app.business_removal_blocks(p_org)),
    'files', coalesce((select jsonb_agg(jsonb_build_object('bucket', bucket, 'name', name)) from app.business_files(p_org)), '[]'));
end $$;

-- The owner or administrator has confirmed: checks again, and gives the pictures to remove.
create or replace function public.business_removal_start(p_org uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  answer jsonb := public.business_removal(p_org);
begin
  if answer -> 'blocks' = '[]' then
    insert into app.business_removals (organisation_id, started_by) values (p_org, auth.uid())
    on conflict (organisation_id) do update set started_by = excluded.started_by, started_at = now();
  end if;
  return answer;
end $$;

create or replace function public.business_remove(p_org uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  family uuid[];
  was public.directory_status;
begin
  perform app.require_business_remover(p_org);
  -- An owner doesn't have to say why.
  if app.org_role(p_org) is distinct from 'owner' then perform app.require_reason(p_reason); end if;
  select directory_status into was from organisations where id = p_org for update;
  perform app.require(app.business_removal_blocks(p_org) = '{}', 'This business can''t be removed at the moment. Open it again to see why.');
  perform app.require(not exists (select 1 from app.business_files(p_org)), 'Some of its pictures are still here, so nothing else was removed. Please try again.');

  -- No name, because this log is kept for six years and a business can be one person.
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, reason)
  values (auth.uid(), 'business_removed', 'organisations', p_org::text, jsonb_build_object('directory_status', was),
          coalesce(nullif(trim(p_reason), ''), 'Removed by its owner'));

  family := app.business_and_merged(p_org);
  -- A listing that came from open data goes back to the administrator's list to decide on again.
  update business_prospects set listing = case when listing = 'listed' then 'ready' else listing end, listing_hold = null,
         status = case when status in ('claimed', 'page_created') then 'new' else status end
   where organisation_id = any (family) and (listing = 'listed' or status in ('claimed', 'page_created'));
  -- Notifications about it only point to it by id, so they don't go with it by themselves.
  delete from notifications
   where payload ->> 'organisation_id' = any (family::text[])
      or payload ->> 'campaign_id' in (select id::text from advertising_campaigns where organisation_id = any (family))
      or payload ->> 'enquiry_id' in (select id::text from business_enquiries where organisation_id = any (family))
      or payload ->> 'review_id' in (select id::text from reviews where organisation_id = any (family));
  delete from organisations where id = any (family);
  -- So does one whose place this business took.
  perform app.sort_prospects();
end $$;

do $$ begin
  if exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'objects') then
    execute $p$create policy business_files_going_read on storage.objects for select to authenticated
      using (bucket_id in ('business-images', 'ad-creatives') and app.business_file_going(name))$p$;
    execute $p$create policy business_files_going_remove on storage.objects for delete to authenticated
      using (bucket_id in ('business-images', 'ad-creatives') and app.business_file_going(name))$p$;
  end if;
end $$;

do $$
declare
  fn text;
begin
  foreach fn in array array['app.business_and_merged(uuid)', 'app.business_files(uuid)', 'app.require_business_remover(uuid)',
                            'app.business_removal_blocks(uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn);
  end loop;
  revoke execute on function app.business_file_going(text) from public, anon;
  grant execute on function app.business_file_going(text) to authenticated;
  foreach fn in array array['public.business_removal(uuid)', 'public.business_removal_start(uuid)', 'public.business_remove(uuid, text)'] loop
    execute format('revoke execute on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;
