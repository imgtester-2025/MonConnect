-- "Good to know" facts that suit each business category (an electrician's landlord certificates, a garage's MOT
-- tests). Which category offers which is in src/lib/business/layouts.ts; this is the full list a page may hold.
alter table public.organisations drop constraint organisations_page_facts_check;
alter table public.organisations add constraint organisations_page_facts_check check (
  array_position(page_facts, null) is null and page_facts <@ array[
    'free_quotes', 'free_consultation', 'emergency', 'evenings_weekends', 'home_visits', 'remote_help',
    'walk_ins', 'card_payments', 'monthly_payments', 'click_collect', 'local_delivery', 'gift_vouchers',
    'takeaway', 'dogs_welcome', 'family_friendly', 'parking', 'step_free', 'wifi',
    'insured', 'planning_help', 'references', 'landlord_certificates', 'ev_chargers', 'drop_off',
    'no_fix_no_fee', 'bilingual_websites', 'aftercare', 'mot', 'courtesy_car', 'car_collection',
    'breakdown', 'dbs_checked', 'own_supplies', 'holiday_lets', 'waste_removed', 'regular_visits',
    'tree_work', 'breakfast', 'ev_charging', 'book_ahead', 'airport_ferry', 'wheelchair_vehicle',
    'large_groups', 'takes_bookings', 'phone_orders', 'outdoor_seating', 'indoor_seating', 'live_music',
    'shows_sport', 'cakes_to_order', 'dairy_free', 'online_sessions', 'weddings', 'farm_gate',
    'trade_orders', 'posts_orders', 'visitors_welcome', 'pet_collection', 'overnight_stays',
    'commissions', 'by_appointment'
  ]);
