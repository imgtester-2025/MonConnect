-- Môn Connect – Sport & Leisure, part 1 of 2: a third kind of place and its types. A new enum
-- value can't be used in the transaction that adds it, so everything else is in part 2.
alter type public.place_kind add value if not exists 'sport';
alter type public.place_type add value if not exists 'leisure_centre';
alter type public.place_type add value if not exists 'fitness';
alter type public.place_type add value if not exists 'golf';
alter type public.place_type add value if not exists 'bowls';
alter type public.place_type add value if not exists 'football';
alter type public.place_type add value if not exists 'rugby';
alter type public.place_type add value if not exists 'cricket';
alter type public.place_type add value if not exists 'watersports';
alter type public.place_type add value if not exists 'riding';
alter type public.place_type add value if not exists 'climbing';
alter type public.place_type add value if not exists 'motorsport';
alter type public.place_type add value if not exists 'skate_park';
alter type public.place_type add value if not exists 'cinema_arts';
alter type public.place_type add value if not exists 'hall';
