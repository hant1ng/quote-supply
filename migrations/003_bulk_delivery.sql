alter table quote_items add column if not exists brand text not null default '';
alter table quote_items add column if not exists line_no text not null default '';
alter table quote_items add column if not exists item_notes text not null default '';

alter table purchase_order_items add column if not exists brand text not null default '';
alter table purchase_order_items add column if not exists line_no text not null default '';

alter table price_history add column if not exists brand text not null default '';

create table if not exists delivery_notes (
  id serial primary key,
  dn_no text not null unique,
  sales_order_id integer not null references sales_orders(id),
  supplier_id integer references suppliers(id),
  status text not null default '待发货',
  delivery_mode text not null default '供应商直发',
  tracking_no text not null default '',
  delivery_date date,
  driver_contact text not null default '',
  receiver text not null default '',
  sign_date date,
  sign_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists delivery_note_items (
  id serial primary key,
  delivery_note_id integer not null references delivery_notes(id) on delete cascade,
  quote_item_id integer references quote_items(id),
  purchase_order_item_id integer references purchase_order_items(id),
  line_no text not null default '',
  product_name text not null,
  brand text not null default '',
  spec text not null default '',
  unit text not null default '件',
  quantity numeric(14,3) not null default 0,
  customer_price numeric(14,4) not null default 0
);

create index if not exists idx_dn_sales on delivery_notes (sales_order_id);
create index if not exists idx_dn_items_note on delivery_note_items (delivery_note_id);
create index if not exists idx_dn_items_quote_item on delivery_note_items (quote_item_id);

update quote_items set line_no = sort_order::text where line_no = '';
