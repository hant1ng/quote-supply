import { parseCustomValues } from "./columns";
import { nextDocNo } from "./counters";
import { num, round2, sql, sqlOne, withTransaction } from "./db";
import { todayISO } from "./format";
import type { OrderItem, PurchaseOrder, SalesOrder } from "./types";

function lineAmount(quantity: number, price: number): number {
  return round2(quantity * price);
}

export type OrderInput = {
  customer_id: number;
  order_no?: string;
  buyer_name?: string;
  project_name?: string;
  order_date?: string | null;
  required_date?: string | null;
  tax_included: boolean;
  tax_rate: number;
  notes?: string;
  items?: OrderItem[];
};

function mapItem(row: Record<string, unknown>): OrderItem {
  return {
    id: num(row.id),
    line_no: String(row.line_no ?? ""),
    product_name: String(row.product_name),
    brand: String(row.brand ?? ""),
    spec: String(row.spec ?? ""),
    unit: String(row.unit ?? "件"),
    quantity: num(row.quantity),
    item_notes: String(row.item_notes ?? ""),
    customer_price: num(row.customer_price),
    selected_supplier_id: row.selected_supplier_id ? num(row.selected_supplier_id) : null,
    selected_supplier_name: row.supplier_name ? String(row.supplier_name) : undefined,
    purchase_price: num(row.purchase_price),
    custom_values: parseCustomValues(row.custom_values),
  };
}

export async function ensureOrderModel(): Promise<void> {
  const ready = await sqlOne<{ value: string }>("select value from app_settings where key = $1", ["order_model_ready"]);
  if (ready?.value === "1") return;
  await sql(
    `update sales_orders so
     set project_name = q.project_name,
         required_date = coalesce(so.required_date, q.deadline),
         notes = case when so.notes = '' then coalesce(q.notes, '') else so.notes end,
         order_date = coalesce(so.order_date, so.created_at::date)
     from quotes q
     where so.quote_id = q.id and so.project_name = ''`,
  );
  await sql(
    `insert into order_items (
        sales_order_id, legacy_quote_item_id, line_no, product_name, brand, spec, unit, quantity, item_notes,
        customer_price, selected_supplier_id, purchase_price, custom_values, sort_order
     )
     select so.id, qi.id, coalesce(nullif(qi.line_no, ''), qi.sort_order::text), qi.product_name, coalesce(qi.brand, ''),
            qi.spec, qi.unit, qi.quantity, coalesce(qi.item_notes, ''), qi.customer_price, qi.selected_supplier_id,
            qi.purchase_price, coalesce(qi.custom_values, '{}'::jsonb), qi.sort_order
     from sales_orders so
     join quote_items qi on qi.quote_id = so.quote_id
     where so.quote_id is not null
       and not exists (select 1 from order_items oi where oi.sales_order_id = so.id)
       and not exists (select 1 from order_items oi where oi.legacy_quote_item_id = qi.id)`,
  );
  await sql(
    `update purchase_order_items poi set order_item_id = oi.id
     from order_items oi
     where poi.order_item_id is null and poi.quote_item_id is not null and oi.legacy_quote_item_id = poi.quote_item_id`,
  );
  await sql(
    `update delivery_note_items dni set order_item_id = oi.id
     from order_items oi
     where dni.order_item_id is null and dni.quote_item_id is not null and oi.legacy_quote_item_id = dni.quote_item_id`,
  );
  await refreshAllOrderStatuses();
  await sql(
    `insert into app_settings (key, value) values ('order_model_ready', '1')
     on conflict (key) do update set value = '1'`,
  );
}

export async function refreshAllOrderStatuses(): Promise<void> {
  await sql(
    `with allocated as (
       select dni.order_item_id,
              coalesce(sum(dni.quantity),0) as allocated
       from delivery_note_items dni
       join delivery_notes dn on dn.id = dni.delivery_note_id
       where dn.status <> '已取消' and dni.order_item_id is not null
       group by dni.order_item_id
     ),
     stats as (
       select i.sales_order_id,
              count(*) as total_items,
              bool_and(coalesce(d.allocated,0) + 0.0001 >= i.quantity) as delivered_all,
              bool_or(coalesce(d.allocated,0) > 0) as any_delivered
       from order_items i
       left join allocated d on d.order_item_id = i.id
       group by i.sales_order_id
     )
     update sales_orders so
     set status = case
       when so.status = '已取消' then so.status
       when stats.total_items > 0 and stats.delivered_all then '已送完'
       when stats.any_delivered then '部分送货'
       else '待送货'
     end,
     updated_at = now()
     from stats
     where stats.sales_order_id = so.id`,
  );
  await sql(
    `update sales_orders so
     set status = '待送货', updated_at = now()
     where so.status <> '已取消'
       and not exists (select 1 from order_items i where i.sales_order_id = so.id)
       and so.status is distinct from '待送货'`,
  );
}

export async function refreshOrderStatus(orderId: number): Promise<string> {
  const order = await sqlOne<{ status: string }>("select status from sales_orders where id=$1", [orderId]);
  if (!order) return "待送货";
  if (order.status === "已取消") return "已取消";
  const items = await sql<{ id: number }>("select id from order_items where sales_order_id=$1", [orderId]);
  const { getOrderProgress } = await import("./delivery");
  const progress = items.length ? await getOrderProgress(orderId) : null;
  const deliveredAll = Boolean(progress && progress.lines.length > 0 && progress.lines.every((line) => line.allocated + 0.0001 >= line.ordered));
  const anyDelivered = Boolean(progress && progress.lines.some((line) => line.allocated > 0));
  let status = "待送货";
  if (deliveredAll) status = "已送完";
  else if (anyDelivered) status = "部分送货";
  await sql("update sales_orders set status=$2, updated_at=now() where id=$1", [orderId, status]);
  return status;
}

async function fillBlankLineDates(orderId: number, requiredDate?: string | null): Promise<void> {
  const date = requiredDate?.trim() ?? "";
  if (!date) return;
  const eta = await sqlOne<{ id: number }>("select id from quote_columns where key='custom_eta'");
  if (!eta) return;
  const items = await sql<{ id: number; custom_values: unknown }>(
    "select id, custom_values from order_items where sales_order_id=$1",
    [orderId],
  );
  for (const item of items) {
    const values = parseCustomValues(item.custom_values);
    if (String(values[String(eta.id)] ?? "").trim()) continue;
    values[String(eta.id)] = date;
    await sql("update order_items set custom_values=$2::jsonb where id=$1", [item.id, JSON.stringify(values)]);
  }
}

async function allocatedQty(orderItemId: number): Promise<number> {
  const row = await sqlOne<{ n: string }>(
    `select coalesce(sum(dni.quantity),0)::text as n
     from delivery_note_items dni
     join delivery_notes dn on dn.id = dni.delivery_note_id
     where dni.order_item_id=$1 and dn.status <> '已取消'`,
    [orderItemId],
  );
  return num(row?.n);
}

function itemHasContent(item: OrderItem, etaId?: number): boolean {
  return Boolean(
    item.product_name?.trim() ||
      item.brand?.trim() ||
      item.spec?.trim() ||
      item.item_notes?.trim() ||
      item.selected_supplier_id ||
      num(item.customer_price) > 0 ||
      num(item.purchase_price) > 0 ||
      (num(item.quantity) > 0 && num(item.quantity) !== 1) ||
      Object.entries(item.custom_values ?? {}).some(([key, value]) => key !== String(etaId ?? "") && String(value ?? "").trim()),
  );
}

function assertItemNumbers(item: OrderItem): void {
  if (!item.product_name?.trim()) throw new Error("明细缺少品名");
  if (!(num(item.quantity) > 0)) throw new Error(`${item.product_name} 的订货数量需大于 0`);
  if (num(item.customer_price) < 0) throw new Error(`${item.product_name || "明细"} 的客户成交单价不能为负数`);
  if (num(item.purchase_price) < 0) throw new Error(`${item.product_name || "明细"} 的采购单价不能为负数`);
}

async function replaceOrderItems(orderId: number, items: OrderItem[]): Promise<void> {
  const eta = await sqlOne<{ id: number }>("select id from quote_columns where key='custom_eta'");
  const etaColumnId = eta?.id;
  const existing = await sql<{ id: number }>("select id from order_items where sales_order_id=$1", [orderId]);
  const keep = new Set(items.map((item) => item.id).filter((id): id is number => Boolean(id)));
  for (const row of existing) {
    if (keep.has(row.id)) continue;
    const used = await sqlOne<{ n: string }>(
      "select count(*)::text as n from delivery_note_items where order_item_id=$1",
      [row.id],
    );
    if (Number(used?.n ?? 0) > 0) throw new Error("已安排送货的明细不能删除");
    await sql("delete from purchase_order_items where order_item_id=$1", [row.id]);
    await sql("delete from order_items where id=$1", [row.id]);
  }
  for (const [index, item] of items.entries()) {
    if (!item.product_name?.trim() && !itemHasContent(item, etaColumnId)) continue;
    assertItemNumbers(item);
    if (item.id) {
      const allocated = await allocatedQty(item.id);
      if (num(item.quantity) + 0.0001 < allocated) {
        throw new Error(`${item.product_name} 的订货数量不能低于已安排送货数量 ${allocated}`);
      }
    }
    const values = [
      item.line_no || String(index + 1),
      item.product_name.trim(),
      item.brand ?? "",
      item.spec ?? "",
      item.unit || "件",
      num(item.quantity),
      item.item_notes ?? "",
      num(item.customer_price),
      item.selected_supplier_id || null,
      num(item.purchase_price),
      JSON.stringify(item.custom_values ?? {}),
      index + 1,
    ];
    if (item.id) {
      await sql(
        `update order_items set line_no=$2, product_name=$3, brand=$4, spec=$5, unit=$6, quantity=$7, item_notes=$8,
            customer_price=$9, selected_supplier_id=$10, purchase_price=$11, custom_values=$12::jsonb, sort_order=$13
         where id=$1 and sales_order_id=$14`,
        [item.id, ...values, orderId],
      );
    } else {
      await sql(
        `insert into order_items (
            sales_order_id, line_no, product_name, brand, spec, unit, quantity, item_notes,
            customer_price, selected_supplier_id, purchase_price, custom_values, sort_order
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)`,
        [orderId, ...values],
      );
    }
  }
  const amountRow = await sqlOne<{ amount: string }>(
    "select coalesce(sum(quantity * customer_price),0)::text as amount from order_items where sales_order_id=$1",
    [orderId],
  );
  await sql("update sales_orders set amount=$2, updated_at=now() where id=$1", [orderId, round2(num(amountRow?.amount))]);
}

export type OrderListFilter = {
  q?: string;
  customerId?: number;
  status?: string;
  deliverableOnly?: boolean;
  limit?: number;
  offset?: number;
};

export async function listOrders(query?: string | OrderListFilter): Promise<SalesOrder[]> {
  const filter: OrderListFilter = typeof query === "string" ? { q: query } : (query ?? {});
  const { listSalesOrders } = await import("./repo");
  const postFilter = Boolean(filter.q?.trim() || filter.deliverableOnly);
  let reasons: Map<number, string[]> | undefined;
  let matchIds: number[] | undefined;
  if (filter.q?.trim()) {
    const { searchOrderMatches } = await import("./order-search");
    reasons = await searchOrderMatches(filter.q);
    matchIds = [...reasons.keys()].sort((a, b) => b - a);
    if (matchIds.length === 0) return [];
    if (!filter.deliverableOnly && filter.limit && filter.limit > 0 && !filter.customerId && !filter.status) {
      const offset = filter.offset && filter.offset > 0 ? filter.offset : 0;
      matchIds = matchIds.slice(offset, offset + filter.limit);
    }
  }
  let orders = await listSalesOrders({
    ids: matchIds,
    customerId: filter.customerId,
    status: filter.status,
    openOnly: Boolean(filter.deliverableOnly && !filter.q?.trim()),
    limit: postFilter ? undefined : filter.limit,
    offset: postFilter ? undefined : filter.offset,
  });
  if (reasons) {
    orders = orders
      .filter((order) => reasons.has(order.id))
      .map((order) => ({ ...order, match_reasons: (reasons.get(order.id) ?? []).slice(0, 4) }));
  }
  if (filter.deliverableOnly) orders = orders.filter((order) => (order.remaining_items ?? 0) > 0 || (order.remaining_qty ?? 0) > 0);
  if (filter.deliverableOnly) {
    orders = [...orders].sort((a, b) => {
      const aOpen = (a.remaining_items ?? 0) > 0 ? 0 : 1;
      const bOpen = (b.remaining_items ?? 0) > 0 ? 0 : 1;
      return aOpen - bOpen || b.id - a.id;
    });
  }
  if (filter.deliverableOnly && filter.offset && filter.offset > 0) orders = orders.slice(filter.offset);
  if (filter.deliverableOnly && filter.limit && filter.limit > 0) orders = orders.slice(0, filter.limit);
  if (filter.q?.trim() && (filter.customerId || filter.status)) {
    if (filter.offset && filter.offset > 0) orders = orders.slice(filter.offset);
    if (filter.limit && filter.limit > 0) orders = orders.slice(0, filter.limit);
  }
  return orders;
}

export async function getOrder(id: number): Promise<SalesOrder | null> {
  const { getSalesOrder } = await import("./repo");
  const order = await getSalesOrder(id);
  if (!order) return null;
  const [items, stockRows] = await Promise.all([
    sql<Record<string, unknown>>(
      `select i.*, s.name as supplier_name
       from order_items i
       left join suppliers s on s.id = i.selected_supplier_id
       where i.sales_order_id=$1
       order by i.sort_order, i.id`,
      [id],
    ),
    import("./inventory").then((mod) => mod.listInventoryLookup()),
  ]);
  const progress = (order as SalesOrder & { progress?: { lines: Array<{ order_item_id: number; delivered: number; remaining: number }> } }).progress
    ?? await (await import("./delivery")).getOrderProgress(id);
  const byId = new Map(progress.lines.map((line) => [line.order_item_id, line]));
  const stock = new Map(stockRows.map((row) => [`${row.name.trim().toLowerCase()}||${row.model.trim().toLowerCase()}`, row.quantity]));
  order.items = items.map((row) => {
    const item = mapItem(row);
    const line = item.id ? byId.get(item.id) : undefined;
    const key = `${item.product_name.trim().toLowerCase()}||${item.spec.trim().toLowerCase()}`;
    return {
      ...item,
      delivered_qty: line?.delivered ?? 0,
      remaining_qty: line?.remaining ?? item.quantity,
      stock_qty: stock.has(key) ? stock.get(key) ?? 0 : null,
    };
  });
  order.pending_purchase_lines = order.items.filter((item) => !item.selected_supplier_id || item.purchase_price <= 0).length;
  return order;
}

async function assertOrderNoFree(orderNo: string, exceptId?: number): Promise<void> {
  const row = await sqlOne<{ id: number }>("select id from sales_orders where order_no=$1", [orderNo]);
  if (row && row.id !== exceptId) throw new Error("订单号已存在");
}

async function recordOrderPrices(order: SalesOrder): Promise<void> {
  for (const item of order.items ?? []) {
    if (!item.product_name || item.purchase_price <= 0) continue;
    const logged = await sqlOne<{ id: number }>(
      "select id from price_history where source_type='订单' and source_id=$1 and product_name=$2 and spec=$3",
      [order.id, item.product_name, item.spec],
    );
    if (logged) {
      await sql(
        "update price_history set brand=$2, unit=$3, supplier_id=$4, supplier_name=$5, purchase_price=$6, customer_price=$7, recorded_at=now() where id=$1",
        [logged.id, item.brand, item.unit, item.selected_supplier_id, item.selected_supplier_name ?? "", item.purchase_price, item.customer_price],
      );
      continue;
    }
    await sql(
      `insert into price_history (product_name, brand, spec, unit, supplier_id, supplier_name, purchase_price, customer_price, source_type, source_id, source_no)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'订单',$9,$10)`,
      [item.product_name, item.brand, item.spec, item.unit, item.selected_supplier_id, item.selected_supplier_name ?? "", item.purchase_price, item.customer_price, order.id, order.order_no],
    );
  }
}

export async function createOrder(input: OrderInput): Promise<SalesOrder> {
  if (!input.customer_id) throw new Error("请选择客户");
  if (!input.order_no?.trim()) throw new Error("请填写订单号");
  return withTransaction(async () => {
    const orderNo = input.order_no!.trim();
    await assertOrderNoFree(orderNo);
    const row = await sqlOne<{ id: number }>(
      `insert into sales_orders (order_no, quote_id, customer_id, amount, tax_included, tax_rate, project_name, buyer_name, order_date, required_date, notes, status)
       values ($1,null,$2,0,$3,$4,$5,$6,$7,$8,$9,'待送货') returning id`,
      [
        orderNo,
        input.customer_id,
        input.tax_included,
        num(input.tax_rate) || 0.13,
        orderNo,
        input.buyer_name?.trim() ?? "",
        input.order_date || todayISO(),
        input.required_date || null,
        input.notes ?? "",
      ],
    );
    if (!row) throw new Error("创建订单失败");
    await replaceOrderItems(row.id, input.items ?? []);
    await fillBlankLineDates(row.id, input.required_date);
    await refreshOrderStatus(row.id);
    const order = await getOrder(row.id);
    if (!order) throw new Error("创建订单失败");
    await recordOrderPrices(order);
    return order;
  });
}

export async function updateOrder(id: number, input: OrderInput): Promise<SalesOrder> {
  return withTransaction(async () => {
    const locked = await sqlOne<{ id: number }>("select id from sales_orders where id=$1 for update", [id]);
    if (!locked) throw new Error("订单不存在");
    const current = await getOrder(id);
    if (!current) throw new Error("订单不存在");
    if (!input.customer_id) throw new Error("请选择客户");
    if (!input.order_no?.trim()) throw new Error("请填写订单号");
    const orderNo = input.order_no.trim();
    await assertOrderNoFree(orderNo, id);
    await sql(
      `update sales_orders set customer_id=$2, order_no=$3, buyer_name=$4, order_date=$5, required_date=$6, tax_included=$7, tax_rate=$8, notes=$9, updated_at=now()
       where id=$1`,
      [
        id,
        input.customer_id,
        orderNo,
        input.buyer_name?.trim() ?? "",
        input.order_date || current.order_date || todayISO(),
        input.required_date || null,
        input.tax_included,
        num(input.tax_rate) || 0.13,
        input.notes ?? "",
      ],
    );
    await replaceOrderItems(id, input.items ?? []);
    await fillBlankLineDates(id, input.required_date);
    await refreshOrderStatus(id);
    const order = await getOrder(id);
    if (!order) throw new Error("订单不存在");
    await recordOrderPrices(order);
    return order;
  });
}

export async function orderDeletePreview(id: number): Promise<{ order_no: string; deliveries: number; items: number }> {
  const order = await sqlOne<{ order_no: string }>("select order_no from sales_orders where id=$1", [id]);
  if (!order) throw new Error("订单不存在");
  const deliveries = await sqlOne<{ n: string }>("select count(*)::text as n from delivery_notes where sales_order_id=$1", [id]);
  const items = await sqlOne<{ n: string }>("select count(*)::text as n from order_items where sales_order_id=$1", [id]);
  return {
    order_no: order.order_no,
    deliveries: Number(deliveries?.n ?? 0),
    items: Number(items?.n ?? 0),
  };
}

export async function deleteOrder(id: number): Promise<{ ok: true; order_no: string }> {
  return withTransaction(async () => {
    const locked = await sqlOne<{ id: number; order_no: string }>("select id, order_no from sales_orders where id=$1 for update", [id]);
    if (!locked) throw new Error("订单不存在");
    const { restoreOrderDeliveryStock } = await import("./inventory");
    await restoreOrderDeliveryStock(id);
    await sql("delete from delivery_notes where sales_order_id=$1", [id]);
    await sql(
      `delete from payments
       where sales_order_id=$1
          or purchase_order_id in (select id from purchase_orders where sales_order_id=$1)`,
      [id],
    );
    await sql("delete from receipts where sales_order_id=$1", [id]);
    await sql("delete from supplier_accounts where sales_order_id=$1", [id]);
    await sql("delete from purchase_orders where sales_order_id=$1", [id]);
    await sql("delete from order_items where sales_order_id=$1", [id]);
    await sql("delete from sales_orders where id=$1", [id]);
    return { ok: true as const, order_no: locked.order_no };
  });
}

export async function generatePurchaseOrders(orderId: number): Promise<PurchaseOrder[]> {
  return withTransaction(async () => {
  const locked = await sqlOne<{ id: number }>("select id from sales_orders where id=$1 for update", [orderId]);
  if (!locked) throw new Error("订单不存在");
  const order = await getOrder(orderId);
  if (!order) throw new Error("订单不存在");
  const items = (order.items ?? []).filter((item) => item.product_name);
  if (items.length === 0) throw new Error("订单没有明细");
  if (items.some((item) => !item.selected_supplier_id)) throw new Error("请为每一行选定供应商后再生成采购单");
  if (items.some((item) => item.purchase_price <= 0)) throw new Error("请先填写全部明细的采购单价");
  const groups = new Map<number, OrderItem[]>();
  for (const item of items) {
    const sid = item.selected_supplier_id as number;
    groups.set(sid, [...(groups.get(sid) ?? []), item]);
  }
  const existing = await sql<{ id: number; supplier_id: number; po_no: string }>(
    "select id, supplier_id, po_no from purchase_orders where sales_order_id=$1",
    [orderId],
  );
  for (const [supplierId, group] of groups) {
    let po = existing.find((row) => row.supplier_id === supplierId);
    if (!po) {
      const poNo = await nextDocNo("po");
      const created = await sqlOne<{ id: number; supplier_id: number; po_no: string }>(
        `insert into purchase_orders (po_no, sales_order_id, quote_id, supplier_id, status)
         values ($1,$2,$3,$4,'待下单') returning id, supplier_id, po_no`,
        [poNo, orderId, order.quote_id, supplierId],
      );
      if (!created) throw new Error("生成采购单失败");
      po = created;
      existing.push(created);
    }
    for (const item of group) {
      const amount = lineAmount(item.quantity, item.purchase_price);
      const current = await sqlOne<{ id: number }>(
        "select id from purchase_order_items where po_id=$1 and order_item_id=$2",
        [po.id, item.id],
      );
      if (current) {
        await sql(
          `update purchase_order_items set line_no=$2, product_name=$3, brand=$4, spec=$5, unit=$6, quantity=$7, unit_price=$8, amount=$9 where id=$1`,
          [current.id, item.line_no, item.product_name, item.brand, item.spec, item.unit, item.quantity, item.purchase_price, amount],
        );
      } else {
        await sql(
          `insert into purchase_order_items (po_id, order_item_id, quote_item_id, line_no, product_name, brand, spec, unit, quantity, unit_price, amount)
           values ($1,$2,null,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [po.id, item.id, item.line_no, item.product_name, item.brand, item.spec, item.unit, item.quantity, item.purchase_price, amount],
        );
      }
      const logged = await sqlOne<{ id: number }>(
        "select id from price_history where source_type='采购' and source_id=$1 and product_name=$2 and spec=$3",
        [po.id, item.product_name, item.spec],
      );
      if (!logged) {
        await sql(
          `insert into price_history (product_name, brand, spec, unit, supplier_id, supplier_name, purchase_price, customer_price, source_type, source_id, source_no)
           values ($1,$2,$3,$4,$5,$6,$7,$8,'采购',$9,$10)`,
          [item.product_name, item.brand, item.spec, item.unit, supplierId, item.selected_supplier_name ?? "", item.purchase_price, item.customer_price, po.id, po.po_no],
        );
      }
    }
    const keepIds = group.map((item) => item.id).filter((id): id is number => Boolean(id));
    if (keepIds.length > 0) {
      await sql(
        `delete from purchase_order_items
         where po_id=$1 and order_item_id is not null
           and not (order_item_id = any($2::int[]))
           and not exists (
             select 1 from delivery_note_items dni
             join delivery_notes dn on dn.id = dni.delivery_note_id
             where dni.purchase_order_item_id = purchase_order_items.id and dn.status <> '已取消'
           )`,
        [po.id, keepIds],
      );
    }
  }
  await reconcileSupplierLines(orderId, items);
  await refreshOrderStatus(orderId);
  const { listPurchaseOrders } = await import("./repo");
  return listPurchaseOrders({ salesOrderId: orderId });
  });
}

async function reconcileSupplierLines(orderId: number, items: OrderItem[]): Promise<void> {
  const byItem = new Map(items.filter((item) => item.id).map((item) => [item.id as number, item]));
  const lines = await sql<{ id: number; po_id: number; order_item_id: number | null; supplier_id: number; product_name: string }>(
    `select poi.id, poi.po_id, poi.order_item_id, po.supplier_id, poi.product_name
     from purchase_order_items poi
     join purchase_orders po on po.id = poi.po_id
     where po.sales_order_id=$1`,
    [orderId],
  );
  for (const line of lines) {
    const item = line.order_item_id ? byItem.get(line.order_item_id) : undefined;
    if (item && item.selected_supplier_id === line.supplier_id) continue;
    const used = await sqlOne<{ n: string }>(
      `select count(*)::text as n
       from delivery_note_items dni
       join delivery_notes dn on dn.id = dni.delivery_note_id
       where dn.status <> '已取消'
         and (dni.purchase_order_item_id=$1 or ($2::int is not null and dni.order_item_id=$2))`,
      [line.id, line.order_item_id],
    );
    if (Number(used?.n ?? 0) > 0) {
      throw new Error(`${line.product_name} 已有送货单，不能改换供应商。请先取消相关送货单`);
    }
    await sql("delete from purchase_order_items where id=$1", [line.id]);
  }
  const empty = await sql<{ id: number }>(
    `select po.id
     from purchase_orders po
     where po.sales_order_id=$1
       and not exists (select 1 from purchase_order_items poi where poi.po_id=po.id)
       and not exists (select 1 from payments p where p.purchase_order_id=po.id)
       and not exists (
         select 1 from delivery_notes dn
         where dn.sales_order_id=po.sales_order_id and dn.supplier_id=po.supplier_id and dn.status <> '已取消'
       )`,
    [orderId],
  );
  for (const po of empty) await sql("delete from purchase_orders where id=$1", [po.id]);
}

export async function createPurchaseOrder(input: { sales_order_id: number; supplier_id: number }): Promise<PurchaseOrder> {
  return withTransaction(() => createPurchaseOrderInTx(input));
}

async function createPurchaseOrderInTx(input: { sales_order_id: number; supplier_id: number }): Promise<PurchaseOrder> {
  if (!input.sales_order_id || !input.supplier_id) throw new Error("请选择订单和供应商");
  const order = await getOrder(input.sales_order_id);
  if (!order) throw new Error("订单不存在");
  const existing = await sqlOne<{ id: number }>(
    "select id from purchase_orders where sales_order_id=$1 and supplier_id=$2",
    [input.sales_order_id, input.supplier_id],
  );
  if (existing) {
    const { getPurchaseOrder } = await import("./repo");
    const po = await getPurchaseOrder(existing.id);
    if (!po) throw new Error("采购单不存在");
    return po;
  }
  const poNo = await nextDocNo("po");
  const created = await sqlOne<{ id: number }>(
    `insert into purchase_orders (po_no, sales_order_id, quote_id, supplier_id, status)
     values ($1,$2,$3,$4,'待下单') returning id`,
    [poNo, input.sales_order_id, order.quote_id, input.supplier_id],
  );
  if (!created) throw new Error("创建采购单失败");
  const lines = (order.items ?? []).filter((item) => item.selected_supplier_id === input.supplier_id);
  for (const item of lines) {
    await sql(
      `insert into purchase_order_items (po_id, order_item_id, line_no, product_name, brand, spec, unit, quantity, unit_price, amount)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [created.id, item.id, item.line_no, item.product_name, item.brand, item.spec, item.unit, item.quantity, item.purchase_price, lineAmount(item.quantity, item.purchase_price)],
    );
  }
  await refreshOrderStatus(input.sales_order_id);
  const { getPurchaseOrder } = await import("./repo");
  const po = await getPurchaseOrder(created.id);
  if (!po) throw new Error("创建采购单失败");
  return po;
}
