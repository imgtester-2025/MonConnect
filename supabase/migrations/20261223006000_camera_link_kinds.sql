-- Webcams and traffic cameras, part 1 of 2: new kinds of link. A new enum value can't
-- be used in the transaction that adds it, so the links themselves are in part 2.
alter type public.travel_link_category add value if not exists 'traffic_camera';
alter type public.travel_link_category add value if not exists 'webcam';
