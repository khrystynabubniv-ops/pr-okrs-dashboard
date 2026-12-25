-- Applies found in Ashby that Meta did not report. Added on top of the Meta number (months since 2026-12).
-- Kept apart from promo_vacancy_applies, whose numbers are full totals typed in for earlier months.
create table if not exists promo_vacancy_ashby_applies (
  month date not null,
  vacancy_key text not null,
  vacancy_title text not null default '',
  applies integer not null check (applies >= 0),
  updated_by uuid references app_users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (month, vacancy_key)
);
