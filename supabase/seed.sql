-- Role Hub seed: profile and default search settings.
-- The invite list is NOT seeded here, so no email lives in the repo. After the first
-- deploy, run once in the Supabase SQL editor:
--   insert into public.allowed_users (email) values ('<your google email, lowercase>');

insert into public.profile (id, full_name, headline, base_location, base_region, summary, experience, education, skills, industries)
values (
  1,
  'Jordan Arrigo',
  'Business Lead',
  'Malta (EU)',
  'EU',
  'Co-founder and business lead in crypto trading and gaming. Scaled a mobile perpetuals app to $8B volume and $1.6M+ fees, owning growth end to end.',
  $json$[
    {
      "company": "Miracle",
      "company_blurb": "Mobile perpetuals trading app",
      "title": "Co-Founder & Business Lead",
      "start": "2025-04",
      "end": null,
      "bullets": [
        "Scaled the app to $8B in trading volume and generated $1.6M+ in fees.",
        "Built and managed a team of 10.",
        "Owned growth end to end: acquisition, activation and retention.",
        "Built KPI dashboards to run the business on.",
        "Grew a community of active traders."
      ]
    },
    {
      "company": "Shuffle",
      "company_blurb": "Crypto gaming and casino",
      "title": "User Manager",
      "start": "2025-01",
      "end": "2025-04",
      "bullets": [
        "Managed high-value and VIP users.",
        "Reduced churn with personalised retention.",
        "Ran re-engagement campaigns.",
        "Improved onboarding and 30-day retention."
      ]
    },
    {
      "company": "Swift Trading",
      "company_blurb": "Telegram trading bot",
      "title": "Growth & Business Development",
      "start": "2024-01",
      "end": "2024-11",
      "bullets": [
        "Grew the Telegram trading bot's user base.",
        "Built BD relationships with communities, influencers and projects.",
        "Ran go-to-market initiatives.",
        "Optimised CPA and conversion."
      ]
    },
    {
      "company": "BC.Game",
      "company_blurb": "Crypto casino and gaming",
      "title": "BD Associate",
      "start": "2021-10",
      "end": "2023-12",
      "bullets": [
        "Onboarded and managed partners and affiliates.",
        "Ran market and competitor research."
      ]
    }
  ]$json$::jsonb,
  $json$[
    {"school": "MLI", "degree": "Masters in Business Management", "start": "2020", "end": "2022"}
  ]$json$::jsonb,
  array['growth strategy','user acquisition and retention','business development','community building',
        'KPI and metrics analysis','partnerships and affiliate management','go-to-market','entrepreneurship'],
  array['DeFi','perpetuals trading','crypto gaming','Web3','digital assets']
)
on conflict (id) do nothing;

insert into public.settings (id, accepted_locations, show_restricted, min_seniority, target_functions, target_sectors, comp_floor)
values (
  1,
  array['remote_worldwide','remote_eu'],
  false,
  'manager',
  array['growth','bd_partnerships','retention_vip','community','gtm'],
  array['exchange','perp_dex','wallet','crypto_gaming','igaming','fintech','trading_platform'],
  null
)
on conflict (id) do nothing;
