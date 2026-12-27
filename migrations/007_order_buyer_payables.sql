alter table sales_orders add column if not exists buyer_name text not null default '';

alter table payments add column if not exists sales_order_id integer references sales_orders(id) on delete cascade;
alter table payments add column if not exists supplier_id integer references suppliers(id);
alter table payments add column if not exists direction text not null default 'payable';

update payments p
set sales_order_id = po.sales_order_id,
    supplier_id = po.supplier_id,
    direction = 'payable'
from purchase_orders po
where p.purchase_order_id = po.id
  and (p.sales_order_id is null or p.supplier_id is null);

alter table payments alter column purchase_order_id drop not null;

create table if not exists supplier_accounts (
  sales_order_id integer not null references sales_orders(id) on delete cascade,
  supplier_id integer not null references suppliers(id),
  invoice_status text not null default '未收票',
  primary key (sales_order_id, supplier_id)
);

insert into supplier_accounts (sales_order_id, supplier_id, invoice_status)
select po.sales_order_id, po.supplier_id, po.invoice_status
from purchase_orders po
on conflict (sales_order_id, supplier_id) do nothing;

create index if not exists idx_payments_order_supplier on payments (sales_order_id, supplier_id);
create index if not exists idx_sales_orders_buyer on sales_orders (buyer_name);
