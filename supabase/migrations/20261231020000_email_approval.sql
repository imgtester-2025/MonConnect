-- New members can approve themselves by proving their email address, instead of waiting for staff. The owner asked
-- for it on 31 Dec 2026. It starts off: Admin → Settings turns it on, and off again to go back to approving everyone.
-- The proof is the code that Supabase Auth emails at sign-up. Entering it (or opening the link, if the email has
-- one) is what sets email_confirmed_at, which members can't set themselves.
insert into public.feature_flags (key, enabled, description) values
  ('signups.email_approval', false, 'New accounts are approved when they confirm their email address')
on conflict (key) do nothing;
insert into public.site_settings (key, value, is_public, description) values
  ('signups.first_listings_checked', '1', false,
   'For members who approved themselves by email: how many of their first For Sale or Freebay listings staff check')
on conflict (key) do nothing;

-- Members can't read this column; they have select on the first three only.
alter table public.signup_approvals add column by_email boolean not null default false;

-- Only accounts still waiting, never one that staff turned down. confirmation_sent_at is empty when an address was
-- marked as confirmed without an email going out, which proves nothing, so those still wait for staff.
create or replace function app.approve_by_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not app.flag_on('signups.email_approval', false) or new.confirmation_sent_at is null then return null; end if;
  update signup_approvals set state = 'approved', by_email = true, decided_at = now()
   where user_id = new.id and state = 'waiting';
  if found then
    insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
    values (null, 'signup_approved_by_email', 'signup_approvals', new.id::text,
            jsonb_build_object('state', 'waiting'), jsonb_build_object('state', 'approved'));
  end if;
  return null;
exception when others then
  -- Confirming the address must still work; the account just waits for staff.
  raise warning 'Account not approved by email: %', sqlerrm;
  return null;
end $$;
-- Named to run before welcome_member_confirmed, so the welcome message goes to an account that is already in.
create trigger approve_by_email after update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null) execute function app.approve_by_email();
revoke execute on function app.approve_by_email() from public, anon, authenticated;

-- As before, plus the check on a self-approved member's first listings.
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

  -- Nobody has looked at a member who approved themselves, so a person looks at what they list first. A listing
  -- of theirs can only have been published after that, so published ones are the ones already looked at.
  if st <> 'trusted' and exists (select 1 from signup_approvals where user_id = l.seller_id and by_email)
     and (select count(*) from marketplace_listings where seller_id = l.seller_id and published_at is not null)
         < app.setting_int('signups.first_listings_checked', 1) then
    reasons := array_append(reasons, 'flag:first_listing');
  end if;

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
