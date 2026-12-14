-- More web2 growth / user-acquisition feeds (Himalayas searches visible from Malta, RemoteOK marketing tag).
insert into public.feeds (name, url, kind) values
  ('Himalayas: growth marketing', 'https://himalayas.app/jobs/api/search?q=growth%20marketing&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: user acquisition', 'https://himalayas.app/jobs/api/search?q=user%20acquisition&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: performance marketing', 'https://himalayas.app/jobs/api/search?q=performance%20marketing&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: lifecycle / CRM', 'https://himalayas.app/jobs/api/search?q=lifecycle&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: CRM', 'https://himalayas.app/jobs/api/search?q=crm%20manager&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: retention', 'https://himalayas.app/jobs/api/search?q=retention&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: head of growth', 'https://himalayas.app/jobs/api/search?q=head%20of%20growth&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: head of marketing', 'https://himalayas.app/jobs/api/search?q=head%20of%20marketing&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: marketing manager', 'https://himalayas.app/jobs/api/search?q=marketing%20manager&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: product marketing', 'https://himalayas.app/jobs/api/search?q=product%20marketing&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: demand generation', 'https://himalayas.app/jobs/api/search?q=demand%20generation&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: affiliate', 'https://himalayas.app/jobs/api/search?q=affiliate&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: monetization', 'https://himalayas.app/jobs/api/search?q=monetization&country=MT&sort=recent', 'himalayas'),
  ('Himalayas: product growth', 'https://himalayas.app/jobs/api/search?q=growth%20product%20manager&country=MT&sort=recent', 'himalayas'),
  ('RemoteOK: marketing', 'https://remoteok.com/api?tag=marketing', 'remoteok')
on conflict (url) do nothing;
