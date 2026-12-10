-- Promo Results: followers of follower campaigns, entered by hand. Meta's Marketing API does not
-- report Instagram follows ("Читачі в Instagram" in Ads Manager), so the team types them in.

create table if not exists promo_campaign_follows (
  id uuid primary key default gen_random_uuid(),
  month date not null,
  campaign_key text not null,
  campaign_title text not null default '',
  follows integer not null check (follows >= 0),
  source text not null default 'manual',
  updated_by uuid references app_users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint promo_campaign_follows_unique unique (month, campaign_key)
);
