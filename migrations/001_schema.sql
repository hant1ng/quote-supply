create table if not exists app_settings (
  key text primary key,
  value text not null
);

create table if not exists customers (
  id serial primary key,
  name text not null,
  contact text not null default '',
  phone text not null default '',
  billing_info text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists suppliers (
  id serial primary key,
  name text not null,
  categories text not null default '',
  contact text not null default '',
  phone text not null default '',
  payment_terms text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists quotes (
  id serial primary key,
  quote_no text not null unique,
  customer_id integer not null references customers(id),
  project_name text not null,
  deadline date,
  tax_included boolean not null default true,
  tax_rate numeric(6,4) not null default 0.13,
  notes text not null default '',
  status text not null default '待报价',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists quote_items (
  id serial primary key,
  quote_id integer not null references quotes(id) on delete cascade,
  product_name text not null,
  spec text not null default '',
  unit text not null default '件',
  quantity numeric(14,3) not null default 0,
  selected_supplier_id integer references suppliers(id),
  purchase_price numeric(14,4) not null default 0,
  markup_rate numeric(8,4),
  customer_price numeric(14,4) not null default 0,
  sort_order integer not null default 0
);

create table if not exists quote_item_bids (
  id serial primary key,
  quote_item_id integer not null references quote_items(id) on delete cascade,
  supplier_id integer not null references suppliers(id),
  unit_price numeric(14,4) not null default 0,
  notes text not null default ''
);

create table if not exists sales_orders (
  id serial primary key,
  order_no text not null unique,
  quote_id integer not null unique references quotes(id),
  customer_id integer not null references customers(id),
  amount numeric(14,2) not null default 0,
  tax_included boolean not null default true,
  tax_rate numeric(6,4) not null default 0.13,
  received_amount numeric(14,2) not null default 0,
  invoice_status text not null default '未开票',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists purchase_orders (
  id serial primary key,
  po_no text not null unique,
  sales_order_id integer not null references sales_orders(id),
  quote_id integer not null references quotes(id),
  supplier_id integer not null references suppliers(id),
  status text not null default '待下单',
  delivery_mode text not null default '供应商直发',
  tracking_no text not null default '',
  delivery_date date,
  acceptance_notes text not null default '',
  freight_cost numeric(14,2) not null default 0,
  misc_cost numeric(14,2) not null default 0,
  paid_amount numeric(14,2) not null default 0,
  invoice_status text not null default '未收票',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists purchase_order_items (
  id serial primary key,
  po_id integer not null references purchase_orders(id) on delete cascade,
  quote_item_id integer references quote_items(id),
  product_name text not null,
  spec text not null default '',
  unit text not null default '件',
  quantity numeric(14,3) not null default 0,
  unit_price numeric(14,4) not null default 0,
  amount numeric(14,2) not null default 0
);

create table if not exists receipts (
  id serial primary key,
  sales_order_id integer not null references sales_orders(id) on delete cascade,
  amount numeric(14,2) not null,
  paid_at date not null default current_date,
  method text not null default '转账',
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists payments (
  id serial primary key,
  purchase_order_id integer not null references purchase_orders(id) on delete cascade,
  amount numeric(14,2) not null,
  paid_at date not null default current_date,
  method text not null default '转账',
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists price_history (
  id serial primary key,
  product_name text not null,
  spec text not null default '',
  unit text not null default '',
  supplier_id integer references suppliers(id),
  supplier_name text not null default '',
  purchase_price numeric(14,4),
  customer_price numeric(14,4),
  source_type text not null,
  source_id integer not null,
  source_no text not null default '',
  recorded_at timestamptz not null default now()
);

create index if not exists idx_price_history_product on price_history (product_name, spec);
create index if not exists idx_quotes_status on quotes (status);
create index if not exists idx_quotes_customer on quotes (customer_id);
create index if not exists idx_po_status on purchase_orders (status);
create index if not exists idx_po_sales on purchase_orders (sales_order_id);
create index if not exists idx_quote_items_quote on quote_items (quote_id);
create index if not exists idx_bids_item on quote_item_bids (quote_item_id);
