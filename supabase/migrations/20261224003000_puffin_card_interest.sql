-- Businesses can say they're interested in the Puffin Card, when they sign up or later from their
-- dashboard. It commits them to nothing, and works while the Puffin Card section is switched off.
create table public.pass_business_interest (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  offer_idea text check (char_length(offer_idea) between 1 and 200),
  registered_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Set by an administrator once somebody has been in touch.
  contacted_at timestamptz
);
create trigger pass_business_interest_touch before update on public.pass_business_interest
  for each row execute function app.touch_updated_at();
alter table public.pass_business_interest enable row level security;
create policy pass_business_interest_read on public.pass_business_interest for select to authenticated
  using (app.org_editor(organisation_id) or app.is_admin());
revoke all on public.pass_business_interest from anon, authenticated;
grant select on public.pass_business_interest to authenticated;

insert into public.feature_flags (key, enabled, description) values
  ('pass.business_interest', true, 'Invite businesses to register interest in the Puffin Card (works while the card section is off)')
on conflict (key) do nothing;

-- Registers interest, changes the offer idea, or withdraws. Owners and managers only.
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
  perform app.require(coalesce((select enabled from feature_flags where key = 'pass.business_interest'), false)
                      or exists (select 1 from pass_business_interest where organisation_id = p_org),
                      'Registering interest in the Puffin Card is closed at the moment');
  insert into pass_business_interest (organisation_id, offer_idea, registered_by)
  values (p_org, nullif(trim(p_idea), ''), auth.uid())
  on conflict (organisation_id) do update set offer_idea = excluded.offer_idea;
end $$;

create or replace function public.admin_pass_interest() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id, 'name', o.name, 'slug', o.slug, 'status', o.directory_status, 'idea', i.offer_idea,
      'registered_at', i.created_at, 'contacted_at', i.contacted_at, 'telephone', o.telephone,
      'has_offer', exists (select 1 from pass_offers p where p.organisation_id = o.id and p.active),
      'email', coalesce(o.email, (select u.email from organisation_members m join auth.users u on u.id = m.user_id
                                   where m.organisation_id = o.id and m.member_role = 'owner' order by m.user_id limit 1))
    ) order by i.contacted_at is not null, i.created_at)
    from pass_business_interest i join organisations o on o.id = i.organisation_id
    where o.deleted_at is null), '[]');
end $$;

create or replace function public.admin_pass_interest_contacted(p_org uuid, p_contacted boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  update pass_business_interest set contacted_at = case when p_contacted then now() end where organisation_id = p_org;
  perform app.require(found, 'This business has withdrawn its interest');
  insert into audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'update', 'pass_business_interest', p_org::text, jsonb_build_object('contacted', p_contacted));
end $$;

revoke execute on function public.pass_interest_set(uuid, boolean, text), public.admin_pass_interest(),
  public.admin_pass_interest_contacted(uuid, boolean) from public, anon;
grant execute on function public.pass_interest_set(uuid, boolean, text), public.admin_pass_interest(),
  public.admin_pass_interest_contacted(uuid, boolean) to authenticated;

-- The dashboard also counts interested businesses nobody has contacted yet.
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
    'organisations_total', (select count(*) from organisations where deleted_at is null),
    'businesses_published', (select count(*) from organisations where deleted_at is null and directory_status = 'published'),
    'listings_live', (select count(*) from marketplace_listings
                       where status in ('published', 'reserved') and expires_at > now()),
    'listings_awaiting', (select count(*) from marketplace_listings where status = 'awaiting_approval'),
    'exchanges_confirmed', (select count(*) from marketplace_exchanges where status = 'confirmed'),
    'reports_open', (select count(*) from reports where status in ('open', 'in_review')),
    'queue_pending', (select count(*) from moderation_queue where status = 'pending'),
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
    'booking_links_waiting', case when admin then (select count(*) from place_bookings where status = 'review') end
  ) into result
  from launch_state ls where ls.id = 1;
  return result;
end $$;
