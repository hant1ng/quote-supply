alter table sales_orders add column if not exists project_name text not null default '';
alter table sales_orders add column if not exists order_date date;
alter table sales_orders add column if not exists required_date date;
alter table sales_orders add column if not exists notes text not null default '';
alter table sales_orders add column if not exists status text not null default '待采购';

update sales_orders so
set project_name = coalesce(nullif(so.project_name, ''), q.project_name, ''),
    order_date = coalesce(so.order_date, so.created_at::date),
    required_date = coalesce(so.required_date, q.deadline),
    notes = case when so.notes = '' then coalesce(q.notes, '') else so.notes end
from quotes q
where so.quote_id = q.id;

alter table sales_orders alter column quote_id drop not null;
alter table purchase_orders alter column quote_id drop not null;

create table if not exists order_items (
  id serial primary key,
  sales_order_id integer not null references sales_orders(id) on delete cascade,
  legacy_quote_item_id integer,
  line_no text not null default '',
  product_name text not null,
  brand text not null default '',
  spec text not null default '',
  unit text not null default '件',
  quantity numeric(14,3) not null default 0,
  item_notes text not null default '',
  customer_price numeric(14,4) not null default 0,
  selected_supplier_id integer references suppliers(id),
  purchase_price numeric(14,4) not null default 0,
  custom_values jsonb not null default '{}'::jsonb,
  sort_order integer not null default 0
);

create index if not exists idx_order_items_order on order_items (sales_order_id, sort_order, id);
create unique index if not exists idx_order_items_legacy on order_items (legacy_quote_item_id) where legacy_quote_item_id is not null;

insert into order_items (
  sales_order_id, legacy_quote_item_id, line_no, product_name, brand, spec, unit, quantity, item_notes,
  customer_price, selected_supplier_id, purchase_price, custom_values, sort_order
)
select
  so.id,
  qi.id,
  coalesce(nullif(qi.line_no, ''), qi.sort_order::text),
  qi.product_name,
  coalesce(qi.brand, ''),
  qi.spec,
  qi.unit,
  qi.quantity,
  coalesce(qi.item_notes, ''),
  qi.customer_price,
  qi.selected_supplier_id,
  qi.purchase_price,
  coalesce(qi.custom_values, '{}'::jsonb),
  qi.sort_order
from sales_orders so
join quote_items qi on qi.quote_id = so.quote_id
where not exists (
  select 1 from order_items oi where oi.legacy_quote_item_id = qi.id
);

alter table purchase_order_items add column if not exists order_item_id integer references order_items(id);
alter table delivery_note_items add column if not exists order_item_id integer references order_items(id);

update purchase_order_items poi
set order_item_id = oi.id
from order_items oi
where poi.order_item_id is null
  and poi.quote_item_id is not null
  and oi.legacy_quote_item_id = poi.quote_item_id;

update delivery_note_items dni
set order_item_id = oi.id
from order_items oi
where dni.order_item_id is null
  and dni.quote_item_id is not null
  and oi.legacy_quote_item_id = dni.quote_item_id;

update purchase_orders set status = '部分送货' where status = '送货中';
update purchase_orders set status = '已完成' where status = '已签收';
