-- Listings of businesses that haven't joined now invite them to. Joining takes the listing's place, so an
-- administrator or moderator approves it every time, even for trusted members and even if approval for business
-- pages is switched off in the publication settings. Otherwise as before.
create or replace function public.business_submit(p_org uuid) returns public.directory_status
language plpgsql security definer set search_path = public as $$
declare
  o organisations;
  policy jsonb := coalesce(app.setting('moderation.policy'), '{}'::jsonb);
  reasons text[] := '{}';
  st public.member_status;
begin
  perform app.require_member();
  perform app.require(app.org_manager(p_org), 'Only the owner or a manager can submit this business');
  select * into o from organisations where id = p_org for update;
  perform app.require(o.directory_status = 'draft', 'Only draft businesses can be submitted');
  perform app.require(o.category_id is not null and o.locality_id is not null and o.summary is not null,
                      'Add a category, area and short summary first');
  st := app.member_status(auth.uid());
  if st = 'approval_required' then reasons := array_append(reasons, 'member_approval_required'); end if;
  if coalesce((policy ->> 'global_approval')::boolean, false) then reasons := array_append(reasons, 'global_approval'); end if;
  if coalesce((policy -> 'module_approval' ->> 'business')::boolean, false) then
    reasons := array_append(reasons, 'module_approval:business');
  end if;
  if coalesce(o.website, '') ~* 'bit\.ly|tinyurl|t\.co/' then reasons := array_append(reasons, 'flag:short_link'); end if;
  if st = 'trusted' then
    reasons := array(select r from unnest(reasons) r where r not in ('global_approval', 'module_approval:business'));
  end if;

  -- It would take down the entry we made for a business that hasn't joined, so a person always checks whose it is.
  if exists (select 1 from organisations l
              where l.unclaimed and l.deleted_at is null and l.locality_id = o.locality_id and app.name_key(l.name) = app.name_key(o.name)) then
    reasons := array_append(reasons, 'replaces_listing');
  end if;

  if cardinality(reasons) = 0 then
    update organisations set directory_status = 'published', published_at = coalesce(published_at, now()) where id = p_org;
    return 'published';
  end if;
  update organisations set directory_status = 'pending' where id = p_org;
  insert into moderation_queue (content_kind, organisation_id, submitted_by, reasons, origin)
  values ('business', p_org, auth.uid(), reasons, o.origin);
  return 'pending';
end $$;
