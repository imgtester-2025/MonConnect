-- Sellers say on a For Sale listing when they are selling as a business, and buyers see it.
-- The seller's own statement, not checked. The existing listing policies cover the column.
alter table public.marketplace_listings
  add column business_seller boolean not null default false,
  add constraint business_sells check (kind = 'for_sale' or not business_seller);
comment on column public.marketplace_listings.business_seller is 'The seller says they are selling as a business';
