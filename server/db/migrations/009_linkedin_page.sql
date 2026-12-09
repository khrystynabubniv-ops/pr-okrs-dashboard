-- SMM: LinkedIn company page (organic). Synced from the LinkedIn API once a day per live month.

create table if not exists linkedin_page_months (
  month text primary key,
  total_followers integer,
  new_followers integer,
  page_views integer,
  unique_visitors integer,
  impressions integer,
  posts_count integer,
  unavailable jsonb not null default '{}'::jsonb,
  synced_at timestamptz not null default now()
);

create table if not exists linkedin_page_posts (
  urn text primary key,
  month text not null,
  published_at timestamptz not null,
  text text not null default '',
  url text not null default '',
  media_urn text not null default '',
  impressions integer,
  clicks integer,
  likes integer,
  comments integer,
  reposts integer,
  synced_at timestamptz not null default now()
);

create index if not exists linkedin_page_posts_month_idx on linkedin_page_posts (month, published_at desc);

-- LinkedIn image URLs are temporary: keep our own copy of each post picture.
create table if not exists linkedin_page_images (
  media_urn text primary key,
  content_type text not null default 'image/jpeg',
  data bytea not null,
  fetched_at timestamptz not null default now()
);

-- Optional manual note for the month ("Коментар").
create table if not exists linkedin_page_comments (
  month text primary key,
  text text not null default '',
  updated_by uuid references app_users(id) on delete set null,
  updated_at timestamptz not null default now()
);
