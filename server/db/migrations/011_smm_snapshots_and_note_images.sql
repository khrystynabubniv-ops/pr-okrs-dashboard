-- Instagram SMM: what Meta returned for a month, frozen on the 1st of the next month,
-- so later promotion of a post does not change the month's numbers.
create table if not exists smm_month_snapshots (
  month text primary key,
  inputs jsonb not null,
  frozen_at timestamptz not null default now()
);

-- Screenshots with stats attached to "Що було в контенті" blocks (collabs, events, ...).
create table if not exists smm_content_note_images (
  id uuid primary key default gen_random_uuid(),
  month text not null,
  category text not null,
  content_type text not null,
  data bytea not null,
  created_by uuid references app_users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists smm_content_note_images_month_idx
  on smm_content_note_images (month, category, created_at);
