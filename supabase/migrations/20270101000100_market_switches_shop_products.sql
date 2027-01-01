-- Freebay and For Sale can each be switched off, and shops' products appear on the front page.
--
--   * module.freebay and module.for_sale existed but did nothing. Both stay as they are (on).
--   * While a section is off, its listings are hidden from everyone except the seller, staff and members
--     already talking about one, and nobody can start, publish or renew a listing or open a new conversation.
--     Nothing is deleted, and arrangements already under way can be finished.
--   * shop_products() gives the newest products from businesses whose page is a shop page. It follows the
--     business's page, not these switches.

insert into public.feature_flags (key, enabled, description) values
  ('module.freebay', true, 'Freebay marketplace'),
  ('module.for_sale', true, 'For Sale marketplace')
on conflict (key) do nothing;

create or replace function app.market_open(p_kind public.listing_kind) returns boolean
language sql stable security definer set search_path = public as $$
  select app.flag_on('module.' || p_kind::text, true)
$$;
revoke execute on function app.market_open(public.listing_kind) from public;
grant execute on function app.market_open(public.listing_kind) to anon, authenticated;

drop policy listings_read on public.marketplace_listings;
create policy listings_read on public.marketplace_listings for select using (
  (status in ('published', 'reserved') and (expires_at is null or expires_at > now()) and app.member_status(seller_id) <> 'banned'
    -- Sub-selects, so each switch is read once for a query and not once for every listing.
    and case kind when 'freebay' then (select app.market_open('freebay')) else (select app.market_open('for_sale')) end)
  or seller_id = auth.uid()
  or app.is_staff()
  or app.has_conversation_about(id)
);

create or replace function app.check_market_open() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k listing_kind;
begin
  if tg_table_name = 'conversations' then
    select kind into k from marketplace_listings where id = new.listing_id;
  else
    k := new.kind;
  end if;
  if not app.market_open(k) then
    raise exception '% is closed at the moment', case k when 'freebay' then 'Freebay' else 'For Sale' end using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger listings_market_open before insert on public.marketplace_listings
  for each row execute function app.check_market_open();
-- Publishing a draft, or renewing a listing that has run out (which may still be marked published).
create trigger listings_market_open_publish before update on public.marketplace_listings
  for each row when (
    (old.status in ('draft', 'expired') and new.status in ('published', 'awaiting_approval'))
    or (old.status in ('published', 'reserved') and new.status = old.status and new.expires_at > old.expires_at)
  ) execute function app.check_market_open();
create trigger conversations_market_open before insert on public.conversations
  for each row execute function app.check_market_open();

-- Only what the business's own page already shows to everyone. Shops take turns, newest product first, so one
-- large shop can't fill the list. On a page with a single list, every item counts as a product.
create or replace function public.shop_products(p_limit integer default 6) returns jsonb
language sql stable security definer set search_path = public as $$
  with shops as materialized (
    select o.id, o.slug, o.name, o.origin, o.locality_id, app.org_limit(o.id, 'services') as most, app.org_has(o.id, 'tailored_page') as tailored
      from organisations o
     where o.directory_status = 'published' and o.deleted_at is null
       and exists (select 1 from business_services s where s.organisation_id = o.id)
       and app.org_layout(o.id) = 'retail'
  ), items as (
    select s.*, h.slug as shop_slug, h.name as shop_name, h.origin, h.locality_id, h.most, h.tailored,
           row_number() over (partition by s.organisation_id order by s.position, s.created_at, s.id) as place
      from shops h join business_services s on s.organisation_id = h.id
  ), turns as (
    select i.*, row_number() over (partition by i.organisation_id order by i.created_at desc, i.position, i.id) as turn
      from items i
     where i.place <= i.most and (i.list = 'products' or not i.tailored) and i.availability is distinct from 'out_of_stock'
  ), chosen as (
    select * from turns order by turn, created_at desc, id limit least(greatest(coalesce(p_limit, 6), 1), 24)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'name', c.name, 'price_text', c.price_text, 'image_path', c.image_path, 'origin', c.origin,
           'shop', jsonb_build_object('slug', c.shop_slug, 'name', c.shop_name),
           'locality', case when l.id is not null then jsonb_build_object('name_en', l.name_en, 'name_cy', l.name_cy) end)
           order by c.turn, c.created_at desc, c.id), '[]')
    from chosen c left join locations l on l.id = c.locality_id
$$;
revoke execute on function public.shop_products(integer) from public;
grant execute on function public.shop_products(integer) to anon, authenticated;
