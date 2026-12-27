create table if not exists inventory_items (
  id serial primary key,
  name text not null,
  model text not null default '',
  unit text not null default '件',
  quantity numeric(14,3) not null default 0,
  avg_cost numeric(14,4) not null default 0,
  min_stock numeric(14,3) not null default 0,
  location text not null default '',
  supplier_id integer references suppliers(id),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_inventory_items_name_model
  on inventory_items (lower(name), lower(model));

create table if not exists inventory_movements (
  id serial primary key,
  inventory_item_id integer not null references inventory_items(id) on delete cascade,
  type text not null,
  quantity_delta numeric(14,3) not null,
  balance_after numeric(14,3) not null,
  unit_cost numeric(14,4) not null default 0,
  ref_type text not null default 'manual',
  ref_id integer,
  ref_no text not null default '',
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_inventory_movements_item
  on inventory_movements (inventory_item_id, id desc);

alter table order_items add column if not exists customer_reconciled boolean not null default false;
alter table order_items add column if not exists customer_reconciled_at timestamptz;
alter table order_items add column if not exists supplier_reconciled boolean not null default false;
alter table order_items add column if not exists supplier_reconciled_at timestamptz;

alter table delivery_notes add column if not exists stock_deducted boolean not null default false;
