-- Founding businesses get a banner advert too: the free plan becomes Island Advertiser (Premium plus one banner
-- in a standard space), and the five standard spaces share enough places for all fifty.

-- Only the starting values are replaced, so anything an administrator has already changed stays.
update public.site_settings set value = '"island_advertiser"' where key = 'founding.plan' and value = '"premium"';
-- 5 spaces x 10 places. Adverts in a space take turns, chosen at random for each visit.
update public.placements set max_active = 10
 where code in ('sidebar', 'in_content', 'footer', 'directory_card', 'marketplace') and max_active in (3, 4);

-- Anyone who joined before this change gets the same offer.
update public.subscriptions s set plan_code = 'island_advertiser'
  from public.founding_members f
 where f.subscription_id = s.id and s.status = 'complimentary' and s.plan_code = 'premium' and f.plan_code = 'premium';
update public.founding_members set plan_code = 'island_advertiser' where plan_code = 'premium';

-- With more adverts sharing a space, picking images one by one could leave a phone with only wide ones.
-- Adverts are now picked first, so all of an advert's sizes arrive together.
create or replace function public.ads_for_placement(
  p_placement text, p_category uuid default null, p_locality uuid default null, p_limit integer default 1
) returns table (advertisement_id uuid, image_path text, width integer, height integer, alt_text text,
                 destination_url text, organisation_name text, origin public.data_origin)
language sql volatile security definer set search_path = public as $$
  with picked as materialized (
    select c.id, c.any_space, c.priority, o.name, p as space, -ln(greatest(random(), 1e-9)) / c.weight as turn
      from advertising_campaigns c
      join placements p on p.code = c.placement_code
      join organisations o on o.id = c.organisation_id
     where c.placement_code = p_placement and app.campaign_serving(c)
       and (c.target_category_id is null or c.target_category_id = p_category)
       and (c.target_locality_id is null or c.target_locality_id = p_locality)
  )
  select a.id, a.image_path, a.width, a.height, a.alt_text, a.destination_url, x.name, a.origin
    from picked x join advertisements a on a.campaign_id = x.id
   where not x.any_space or app.size_fits(x.space, a.width, a.height)
   order by x.priority desc, x.turn, x.id, a.width desc
   limit least(greatest(p_limit, 1), 4)
$$;
