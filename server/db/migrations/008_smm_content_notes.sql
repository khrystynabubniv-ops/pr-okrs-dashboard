-- SMM: ручний блок «Що було в контенті» (колаби, івенти, рубрики, свої категорії) по місяцях.
-- Один рядок = одна категорія місяця; items — список пунктів (один рядок у редакторі = один пункт).

create table if not exists smm_content_notes (
  id uuid primary key default gen_random_uuid(),
  month text not null,
  category text not null,
  position integer not null default 0,
  items jsonb not null default '[]'::jsonb,
  updated_by uuid references app_users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint smm_content_notes_unique unique (month, category)
);

create index if not exists smm_content_notes_month_idx on smm_content_notes (month, position);

-- SMM: висновки місяця — фінальна (відредагована) версія списку AI-пунктів.
-- items = [{ kind: 'insight'|'risk'|'recommendation', text, source: 'ai'|'edited'|'manual' }]

create table if not exists smm_notes_data (
  month text primary key,
  conclusions jsonb not null default '[]'::jsonb,
  updated_by uuid references app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table smm_notes_data add column if not exists items jsonb;
alter table smm_notes_data add column if not exists ai_generated_at timestamptz;
