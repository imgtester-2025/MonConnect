-- Môn Connect – places for children and children's sports clubs, part 1 of 2: new types. A new enum
-- value can't be used in the transaction that adds it, so everything else is in part 2.
alter type public.place_type add value if not exists 'play_centre';
alter type public.place_type add value if not exists 'playground';
alter type public.place_type add value if not exists 'sports_club';
