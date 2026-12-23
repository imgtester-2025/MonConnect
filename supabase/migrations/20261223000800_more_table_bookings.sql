-- More Eat & Drink websites, each opened and matched to its listing by hand on 23 December 2026.
-- "live" ones take table bookings online; "none" ones don't yet, and are rechecked weekly.
-- "unchecked" ones show nothing until the check has read them.
insert into public.place_bookings (place_id, status, website, booking_url, matched)
select p.id, s.status, s.website, s.booking_url, 'hand'
  from (values
  ('315811', 'live', 'https://www.sandymounthouse.co.uk/', 'https://booking.resdiary.com/widget/Standard/SandyMountHouse/8362'), -- Sandymount House
  ('1864796', 'live', 'https://www.ymarram.com/', 'https://www.ymarram.com/book'), -- Y Marram
  ('349635', 'live', 'https://www.annspantry.co.uk/', 'https://www.annspantry.co.uk/book-a-table-at-anns-pantry/'), -- Ann's Pantry
  ('1176665', 'live', 'https://benllechtandoori.com/', 'https://benllechtandoori.com/reservations/'), -- Benllech Tandoori
  ('482064', 'live', 'https://www.sarisaindiankitchen.co.uk/', 'https://www.sarisaindiankitchen.co.uk/'), -- Sarisa: the form is on its home page
  ('836789', 'live', 'https://www.langdons.restaurant/', 'https://www.langdons.restaurant/'), -- Langdons: the booking system is on its home page
  ('132722', 'live', 'https://rozisrestaurant.co.uk/', 'https://rozisrestaurant.co.uk/reservation.php'), -- Rozis Tandoori
  ('130031', 'live', 'https://www.mojosrhosneigr.co.uk/', 'https://www.mojosrhosneigr.co.uk/book-a-table'), -- Mojo's
  ('1051101', 'unchecked', 'https://spiceislandmenaibridge.co.uk/', null), -- Spice Island: has a reservation page, but its form couldn't be seen
  ('114050', 'none', 'https://nantyrodynhotel.wixsite.com/nantyrodyn', null), -- Nant yr Odyn: rooms only
  ('1406224', 'none', 'https://www.plus39cafe.co.uk/', null), -- Plus 39: telephone only
  ('208898', 'none', 'https://www.robinsonsbrewery.com/pubs/four-crosses-menai-bridge/', null), -- Four Crosses
  ('64959', 'none', 'https://www.robinsonsbrewery.com/pubs/the-benllech-benllech/', null), -- The Benllech
  ('101557', 'none', 'https://www.robinsonsbrewery.com/tafarnyrhos', null), -- Tafarn y Rhos: telephone only
  ('102720', 'none', 'https://www.wavecrestcafe.co.uk/', null), -- Wavecrest Cafe
  ('78314', 'unchecked', 'https://www.jwlees.co.uk/venue/holland-inn', null), -- Holland Hotel: "Book with us", but no address behind it was seen
  ('95346', 'none', 'https://www.iorwertharms.wales/', null), -- Iorwerth Arms
  ('79702', 'none', 'https://www.georgehotelholyhead.co.uk/', null), -- George Hotel
  ('554616', 'none', 'https://www.angleseyoutdoors.com/paddlers-return/', null), -- Paddlers Return: no reservations
  ('114036', 'none', 'https://bulmerleisure.co.uk/silver-bay/', null), -- Silver Bay
  ('1619271', 'none', 'https://www.orielmon.org/en/cafe', null), -- Caffi Bach y Bocs: email only
  ('430444', 'none', 'https://www.holyheadsailingclub.co.uk/', null), -- Holyhead Sailing Club
  ('761210', 'none', 'https://www.holyheadsailingclub.co.uk/', null), -- Spinnakers, at the sailing club
  ('528815', 'none', 'https://holyheadgolfclub.co.uk/restaurant-information', null), -- Holyhead Golf Club: telephone only
  ('118256', 'none', 'https://beaustearooms.com/', null), -- Beau's Tea Rooms
  ('528817', 'none', 'https://www.kingsheadhotelamlwch.co.uk/', null), -- Kings Head
  ('73721', 'none', 'https://adelphivaults.co.uk/', null), -- Adelphi Vaults: telephone only
  ('691348', 'none', 'https://www.blueberriescoffee.co.uk/', null), -- Blueberries
  ('208924', 'none', 'http://www.menaideli.co.uk/', null), -- Menai Deli
  ('516776', 'none', 'https://www.thebeachmotel.co.uk/', null) -- Beach Motel: telephone or email only
  ) as s (fsa_ref, status, website, booking_url)
  join public.places p on p.fsa_ref = s.fsa_ref and p.kind = 'eat_drink'
on conflict (place_id) do nothing;

-- Sage Kitchen turned out to have its own website, which links to its ResDiary page.
-- Only where no administrator has already chosen.
update public.place_bookings b
   set status = 'live', website = 'https://www.sagemenaibridge.com/', booking_url = 'https://www.resdiary.com/restaurant/sagekitchen',
       matched = 'hand', candidates = '[]'
  from public.places p
 where p.id = b.place_id and p.fsa_ref = '691346' and b.mode = 'auto' and b.booking_url is null;
