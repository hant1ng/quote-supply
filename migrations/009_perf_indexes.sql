create index if not exists idx_sales_orders_customer_created
  on sales_orders (customer_id, created_at desc);

create index if not exists idx_sales_orders_order_no
  on sales_orders (order_no);

create index if not exists idx_sales_orders_status_id
  on sales_orders (status, id desc);

create index if not exists idx_order_items_sales_order
  on order_items (sales_order_id);

create index if not exists idx_order_items_supplier
  on order_items (selected_supplier_id);

create index if not exists idx_order_items_customer_reconciled
  on order_items (customer_reconciled);

create index if not exists idx_order_items_supplier_reconciled
  on order_items (supplier_reconciled);

create index if not exists idx_delivery_notes_order_created
  on delivery_notes (sales_order_id, created_at desc);

create index if not exists idx_delivery_notes_status
  on delivery_notes (status);

create index if not exists idx_delivery_note_items_note
  on delivery_note_items (delivery_note_id);

create index if not exists idx_delivery_note_items_order_item
  on delivery_note_items (order_item_id);

create index if not exists idx_inventory_items_name_model_plain
  on inventory_items (name, model);

create index if not exists idx_inventory_movements_item_created
  on inventory_movements (inventory_item_id, created_at desc);
