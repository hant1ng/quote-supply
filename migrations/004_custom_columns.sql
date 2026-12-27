create table if not exists quote_columns (
  id serial primary key,
  key text not null unique,
  name text not null,
  kind text not null default 'text',
  options text not null default '[]',
  builtin boolean not null default false,
  visible boolean not null default true,
  customer_visible boolean not null default false,
  locked boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

alter table quote_items add column if not exists custom_values jsonb not null default '{}'::jsonb;
alter table delivery_note_items add column if not exists custom_values jsonb not null default '{}'::jsonb;

create index if not exists idx_quote_columns_sort on quote_columns (sort_order, id);
