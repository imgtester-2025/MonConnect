-- Administrators can delete a discount code. The Edge Functions then switch off its copy in Stripe
-- (supabase/functions/_shared/promos.ts). A discount someone already has stays with their plan.
create or replace function public.admin_delete_promo_code(p_code text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  gone promo_codes;
begin
  perform app.require(app.is_admin(), 'Administrator access with two-factor sign-in is required');
  perform app.require_reason(p_reason);
  delete from promo_codes where code = p_code returning * into gone;
  perform app.require(gone.code is not null, 'Code not found');
  delete from notifications where kind = 'discount_code' and payload ->> 'code' = p_code;
  insert into audit_logs (actor_id, action, entity_type, entity_id, before_data, reason)
  values (auth.uid(), 'promo_code_deleted', 'promo_codes', p_code,
          jsonb_build_object('organisation_id', gone.organisation_id, 'percent_off', gone.percent_off, 'applies_to', gone.applies_to,
                             'duration', gone.duration, 'max_redemptions', gone.max_redemptions, 'times_redeemed', gone.times_redeemed,
                             'expires_at', gone.expires_at, 'active', gone.active), p_reason);
end $$;
revoke execute on function public.admin_delete_promo_code(text, text) from public, anon;
grant execute on function public.admin_delete_promo_code(text, text) to authenticated;
