-- Fintech feeds: Himalayas searches for fintech, payments, trading, forex/CFD and brokerage roles visible from Malta.
insert into public.feeds (name, url, kind) values
  ('Himalayas: fintech', 'https://himalayas.app/jobs/api/search?q=fintech&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: payments', 'https://himalayas.app/jobs/api/search?q=payments&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: trading', 'https://himalayas.app/jobs/api/search?q=trading&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: forex / CFD', 'https://himalayas.app/jobs/api/search?q=forex&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: brokerage', 'https://himalayas.app/jobs/api/search?q=broker&country=MT&sort=recent', 'himalayas')
on conflict (url) do nothing;
