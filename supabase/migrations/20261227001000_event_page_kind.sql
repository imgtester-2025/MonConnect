-- What's On from organisers' own web pages, part 1 of 2: a third kind of feed. A new
-- enum value can't be used in the transaction that adds it, so the rest is in part 2.
alter type public.feed_kind add value if not exists 'page';
