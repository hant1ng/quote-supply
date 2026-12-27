-- Map legacy purchasing statuses onto the delivery workflow.
-- Idempotent: later refreshes recompute from delivery progress.
alter table sales_orders alter column status set default '待送货';

update sales_orders
set status = '待送货', updated_at = now()
where status in ('待采购', '采购中', 'purchasing', 'draft', 'confirmed', 'pending_delivery', 'pending')
   or lower(status) in ('purchasing', 'draft', 'confirmed', 'pending_delivery', 'pending');

update sales_orders
set status = '部分送货', updated_at = now()
where status in ('partial_delivery')
   or lower(status) = 'partial_delivery';

update sales_orders
set status = '已送完', updated_at = now()
where status in ('已送齐', '已完成', 'completed')
   or lower(status) = 'completed';

update sales_orders
set status = '已取消', updated_at = now()
where status in ('cancelled', 'canceled')
   or lower(status) in ('cancelled', 'canceled');
