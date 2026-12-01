-- Promo Results: authors can edit their own comments; edited_at marks an edited comment.

alter table promo_creative_comments add column if not exists edited_at timestamptz;
