-- Promo Results: our own copy of every creative image and video cover. Meta / LinkedIn links expire
-- after a few days and disappear with the ad account.
create table if not exists promo_creative_images (
  platform text not null,
  image_key text not null, -- creative id (immutable at Meta), or the ad id when there is none
  content_type text not null,
  data bytea not null,
  full_size boolean not null default false, -- false: only the platform's thumbnail was available
  created_at timestamptz not null default now(),
  primary key (platform, image_key)
);
