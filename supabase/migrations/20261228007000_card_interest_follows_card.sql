-- While the Puffin Card section is switched off (Admin → Settings), businesses aren't invited to register
-- interest in it. Marked as coming soon still counts as on. Businesses that have already registered can
-- still change their offer idea or withdraw.
update public.feature_flags
   set description = 'Invite businesses to register interest in the Puffin Card (only while the card section is on)'
 where key = 'pass.business_interest';

create or replace function public.pass_interest_set(p_org uuid, p_interested boolean, p_idea text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require_member();
  perform app.require(app.org_manager(p_org), 'Only the business owner or a manager can do this');
  if not coalesce(p_interested, false) then
    delete from pass_business_interest where organisation_id = p_org;
    return;
  end if;
  perform app.require(exists (select 1 from organisations where id = p_org and deleted_at is null), 'Business not found');
  perform app.require((app.flag_on('module.puffin_card', true) and app.flag_on('pass.business_interest', false))
                      or exists (select 1 from pass_business_interest where organisation_id = p_org),
                      'Registering interest in the Puffin Card is closed at the moment');
  insert into pass_business_interest (organisation_id, offer_idea, registered_by)
  values (p_org, nullif(trim(p_idea), ''), auth.uid())
  on conflict (organisation_id) do update set offer_idea = excluded.offer_idea;
end $$;
