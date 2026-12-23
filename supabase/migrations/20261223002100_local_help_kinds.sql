-- Local help, part 1 of 2: new kinds of community service. A new enum value can't
-- be used in the transaction that adds it, so everything else is in part 2.
alter type public.community_service_kind add value if not exists 'defibrillator';
alter type public.community_service_kind add value if not exists 'food_bank';
alter type public.community_service_kind add value if not exists 'advice';
