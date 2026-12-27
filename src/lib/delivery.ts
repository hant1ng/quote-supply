import { customerVisibleCustomColumns, parseCustomValues } from "./columns";
import { nextDocNo } from "./counters";
import { num, round2, sql, sqlOne, withTransaction } from "./db";
import { shanghaiDay } from "./format";
import { fuzzyMatch } from "./fuzzy";
import type { DeliveryNote, DeliveryNoteItem, LineProgress, SalesOrder } from "./types";

function asDate(value: unknown): string | null {
  if (!value) return null;
  return shanghaiDay(value instanceof Date ? value : String(value)) || null;
}

export async function getOrderProgress(salesOrderId: number): Promise<{
  lines: LineProgress[];
  delivered_amount: number;
  delivered_items: number;
  total_items: number;
  amount_progress: number;
  contract_amount: number;
}> {
  const order = await sqlOne<{ amount: string }>(
    "select amount from sales_orders where id=$1",
    [salesOrderId],
  );
  if (!order) throw new Error("订单不存在");
  const items = await sql<Record<string, unknown>>(
    `select i.id, i.legacy_quote_item_id, i.line_no, i.product_name, i.brand, i.spec, i.unit, i.quantity, i.customer_price,
            i.selected_supplier_id, s.name as supplier_name,
            (select min(poi.id) from purchase_order_items poi where poi.order_item_id = i.id) as purchase_order_item_id
     from order_items i
     left join suppliers s on s.id = i.selected_supplier_id
     where i.sales_order_id=$1
     order by i.sort_order, i.id`,
    [salesOrderId],
  );
  const sums = await sql<Record<string, unknown>>(
    `select dni.order_item_id,
            coalesce(sum(case when dn.status in ('送货中','已签收') then dni.quantity else 0 end),0) as delivered,
            coalesce(sum(dni.quantity),0) as allocated
     from delivery_note_items dni
     join delivery_notes dn on dn.id = dni.delivery_note_id
     where dn.sales_order_id=$1 and dn.status <> '已取消'
     group by dni.order_item_id`,
    [salesOrderId],
  );
  const byItem = new Map(sums.map((row) => [num(row.order_item_id), row]));
  const lines = items.map((item) => {
    const sum = byItem.get(num(item.id));
    const ordered = num(item.quantity);
    const delivered = num(sum?.delivered);
    const allocated = num(sum?.allocated);
    return {
      order_item_id: num(item.id),
      quote_item_id: item.legacy_quote_item_id ? num(item.legacy_quote_item_id) : 0,
      purchase_order_item_id: item.purchase_order_item_id ? num(item.purchase_order_item_id) : null,
      line_no: String(item.line_no || ""),
      product_name: String(item.product_name),
      brand: String(item.brand ?? ""),
      spec: String(item.spec ?? ""),
      unit: String(item.unit ?? ""),
      ordered,
      delivered,
      allocated,
      remaining: Math.max(0, round2(ordered - allocated)),
      customer_price: num(item.customer_price),
      supplier_id: item.selected_supplier_id ? num(item.selected_supplier_id) : null,
      supplier_name: item.supplier_name ? String(item.supplier_name) : "",
    } satisfies LineProgress;
  });
  const delivered_amount = round2(lines.reduce((sum, line) => sum + line.delivered * line.customer_price, 0));
  const delivered_items = lines.filter((line) => line.allocated + 0.0001 >= line.ordered && line.ordered > 0).length;
  const contract_amount = num(order.amount);
  return {
    lines,
    delivered_amount,
    delivered_items,
    total_items: lines.length,
    amount_progress: contract_amount === 0 ? 0 : delivered_amount / contract_amount,
    contract_amount,
  };
}

export async function attachDeliverySummary(order: SalesOrder): Promise<SalesOrder> {
  const [summarized] = await attachDeliverySummaries([order]);
  return summarized ?? order;
}

export async function attachDeliverySummaries(orders: SalesOrder[]): Promise<SalesOrder[]> {
  if (orders.length === 0) return [];
  const ids = orders.map((order) => order.id);
  const placeholders = ids.map((_, index) => `$${index + 1}`).join(",");
  const rows = await sql<Record<string, unknown>>(
    `select i.sales_order_id,
            count(*)::int as total_items,
            count(*) filter (where coalesce(d.allocated,0) + 0.0001 >= i.quantity and i.quantity > 0)::int as delivered_items,
            count(*) filter (where greatest(i.quantity - coalesce(d.allocated,0), 0) > 0)::int as remaining_items,
            coalesce(sum(greatest(i.quantity - coalesce(d.allocated,0), 0)),0) as remaining_qty,
            coalesce(sum(coalesce(d.delivered,0) * i.customer_price),0) as delivered_amount
     from order_items i
     left join (
       select dni.order_item_id,
              coalesce(sum(case when dn.status in ('送货中','已签收') then dni.quantity else 0 end),0) as delivered,
              coalesce(sum(dni.quantity),0) as allocated
       from delivery_note_items dni
       join delivery_notes dn on dn.id = dni.delivery_note_id
       where dn.status <> '已取消' and dni.order_item_id is not null
       group by dni.order_item_id
     ) d on d.order_item_id = i.id
     where i.sales_order_id in (${placeholders})
     group by i.sales_order_id`,
    ids,
  );
  const byOrder = new Map(rows.map((row) => [num(row.sales_order_id), row]));
  return orders.map((order) => {
    const row = byOrder.get(order.id);
    const delivered_amount = round2(num(row?.delivered_amount));
    const contract_amount = order.amount;
    return {
      ...order,
      delivered_amount,
      delivered_items: num(row?.delivered_items),
      remaining_items: num(row?.remaining_items),
      remaining_qty: round2(num(row?.remaining_qty)),
      total_items: num(row?.total_items),
      amount_progress: contract_amount === 0 ? 0 : delivered_amount / contract_amount,
      unpaid_receivable: Math.max(0, round2(delivered_amount - order.received_amount)),
    };
  });
}

function mapNote(row: Record<string, unknown>): DeliveryNote {
  return {
    id: num(row.id),
    dn_no: String(row.dn_no),
    sales_order_id: num(row.sales_order_id),
    order_no: row.order_no ? String(row.order_no) : undefined,
    supplier_id: row.supplier_id ? num(row.supplier_id) : null,
    supplier_name: row.supplier_name ? String(row.supplier_name) : undefined,
    customer_name: row.customer_name ? String(row.customer_name) : undefined,
    project_name: row.project_name ? String(row.project_name) : undefined,
    buyer_name: String(row.buyer_name ?? ""),
    customer_id: row.customer_id ? num(row.customer_id) : undefined,
    status: String(row.status),
    delivery_mode: String(row.delivery_mode),
    tracking_no: String(row.tracking_no ?? ""),
    delivery_date: asDate(row.delivery_date),
    driver_contact: String(row.driver_contact ?? ""),
    receiver: String(row.receiver ?? ""),
    sign_date: asDate(row.sign_date),
    sign_notes: String(row.sign_notes ?? ""),
    created_at: String(row.created_at ?? ""),
  };
}

const noteSelect = `
  select dn.*, so.order_no, so.customer_id, s.name as supplier_name, c.name as customer_name, so.project_name, so.buyer_name
  from delivery_notes dn
  join sales_orders so on so.id = dn.sales_order_id
  join customers c on c.id = so.customer_id
  left join suppliers s on s.id = dn.supplier_id
`;

export type DeliveryListFilter = {
  salesOrderId?: number;
  customerId?: number;
  status?: string;
  q?: string;
};

export async function listDeliveryNotes(salesOrderIdOrFilter?: number | DeliveryListFilter): Promise<DeliveryNote[]> {
  const filter: DeliveryListFilter = typeof salesOrderIdOrFilter === "number"
    ? { salesOrderId: salesOrderIdOrFilter }
    : (salesOrderIdOrFilter ?? {});
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filter.salesOrderId) {
    params.push(filter.salesOrderId);
    clauses.push(`dn.sales_order_id=$${params.length}`);
  }
  if (filter.customerId) {
    params.push(filter.customerId);
    clauses.push(`so.customer_id=$${params.length}`);
  }
  if (filter.status === "未完成") {
    clauses.push(`dn.status not in ('已签收','已取消')`);
  } else if (filter.status && filter.status !== "全部") {
    params.push(filter.status);
    clauses.push(`dn.status=$${params.length}`);
  }
  const where = clauses.length ? ` where ${clauses.join(" and ")}` : "";
  const rows = await sql<Record<string, unknown>>(`${noteSelect}${where} order by dn.id desc`, params);
  const notes = rows.map(mapNote);
  const q = filter.q?.trim() ?? "";
  if (!q) return notes;
  if (notes.length === 0) return [];
  const items = await sql<Record<string, unknown>>(
    `select delivery_note_id, product_name, spec, brand
     from delivery_note_items
     where delivery_note_id in (${notes.map((_, index) => `$${index + 1}`).join(",")})`,
    notes.map((note) => note.id),
  );
  const byNote = new Map<number, Array<{ product_name: string; spec: string; brand: string }>>();
  for (const item of items) {
    const id = num(item.delivery_note_id);
    const list = byNote.get(id) ?? [];
    list.push({
      product_name: String(item.product_name ?? ""),
      spec: String(item.spec ?? ""),
      brand: String(item.brand ?? ""),
    });
    byNote.set(id, list);
  }
  return notes.flatMap((note) => {
    const reasons: string[] = [];
    const push = (reason: string) => {
      if (reason && !reasons.includes(reason)) reasons.push(reason);
    };
    if (fuzzyMatch(note.dn_no, q)) push(`送货单号 ${note.dn_no}`);
    if (note.order_no && fuzzyMatch(note.order_no, q)) push(`订单号 ${note.order_no}`);
    if (note.project_name && note.project_name !== note.order_no && fuzzyMatch(note.project_name, q)) push(`原名称 ${note.project_name}`);
    if (note.customer_name && fuzzyMatch(note.customer_name, q)) push(`客户 ${note.customer_name}`);
    if (note.buyer_name && fuzzyMatch(note.buyer_name, q)) push(`客户采购 ${note.buyer_name}`);
    if (note.tracking_no && fuzzyMatch(note.tracking_no, q)) push(`物流单号 ${note.tracking_no}`);
    if (note.driver_contact && fuzzyMatch(note.driver_contact, q)) push(`司机 ${note.driver_contact}`);
    if (note.sign_notes && fuzzyMatch(note.sign_notes, q)) push(`备注 ${note.sign_notes}`);
    for (const item of byNote.get(note.id) ?? []) {
      if (item.product_name && fuzzyMatch(item.product_name, q)) push(`品名 ${item.product_name}`);
      if (item.spec && fuzzyMatch(item.spec, q)) push(`型号 ${item.spec}`);
      if (item.brand && fuzzyMatch(item.brand, q)) push(`品牌 ${item.brand}`);
    }
    if (reasons.length === 0) return [];
    return [{ ...note, match_reasons: reasons.slice(0, 4) }];
  });
}

export async function getDeliveryNote(id: number): Promise<DeliveryNote | null> {
  const row = await sqlOne<Record<string, unknown>>(`${noteSelect} where dn.id=$1`, [id]);
  if (!row) return null;
  const note = mapNote(row);
  const items = await sql<Record<string, unknown>>(
    "select * from delivery_note_items where delivery_note_id=$1 order by id",
    [id],
  );
  note.items = items.map(
    (item): DeliveryNoteItem => ({
      id: num(item.id),
      order_item_id: item.order_item_id ? num(item.order_item_id) : null,
      quote_item_id: item.quote_item_id ? num(item.quote_item_id) : null,
      purchase_order_item_id: item.purchase_order_item_id ? num(item.purchase_order_item_id) : null,
      line_no: String(item.line_no ?? ""),
      product_name: String(item.product_name),
      brand: String(item.brand ?? ""),
      spec: String(item.spec ?? ""),
      unit: String(item.unit ?? ""),
      quantity: num(item.quantity),
      customer_price: num(item.customer_price),
      custom_values: parseCustomValues(item.custom_values),
    }),
  );
  return note;
}

export async function createDeliveryNote(input: {
  sales_order_id: number;
  supplier_id?: number | null;
  delivery_mode?: string;
  tracking_no?: string;
  delivery_date?: string | null;
  driver_contact?: string;
  receiver?: string;
  items: Array<{ order_item_id?: number; quote_item_id?: number; quantity: number }>;
  deduct_stock?: boolean;
}): Promise<DeliveryNote> {
  return withTransaction(async () => {
    if (!input.sales_order_id) throw new Error("请选择订单");
    const locked = await sqlOne<{ id: number }>("select id from sales_orders where id=$1 for update", [input.sales_order_id]);
    if (!locked) throw new Error("订单不存在");
    await sql("select id from order_items where sales_order_id=$1 for update", [input.sales_order_id]);
    const progress = await getOrderProgress(input.sales_order_id);
    const chosen = input.items.filter((item) => num(item.quantity) > 0);
    if (chosen.length === 0) throw new Error("请至少填写一行本次送货数量");
    const lines = new Map(progress.lines.map((line) => [line.order_item_id, line]));
    const legacy = new Map(progress.lines.map((line) => [line.quote_item_id, line]));
    const totals = new Map<number, { line: LineProgress; quantity: number }>();
    for (const item of chosen) {
      const line = lines.get(num(item.order_item_id)) ?? legacy.get(num(item.quote_item_id));
      if (!line) throw new Error("送货明细不属于该订单");
      const current = totals.get(line.order_item_id);
      totals.set(line.order_item_id, { line, quantity: round2((current?.quantity ?? 0) + num(item.quantity)) });
    }
    const resolved = [...totals.values()];
    for (const item of resolved) {
      if (item.quantity - item.line.remaining > 0.0001) {
        throw new Error(`${item.line.product_name} 本次数量超过剩余未送`);
      }
    }
    const dnNo = await nextDocNo("dn");
    const row = await sqlOne<{ id: number }>(
      `insert into delivery_notes
        (dn_no, sales_order_id, supplier_id, status, delivery_mode, tracking_no, delivery_date, driver_contact, receiver)
       values ($1,$2,$3,'待发货',$4,$5,$6,$7,$8) returning id`,
      [
        dnNo,
        input.sales_order_id,
        input.supplier_id || null,
        input.delivery_mode || "供应商直发",
        input.tracking_no ?? "",
        input.delivery_date || null,
        input.driver_contact ?? "",
        input.receiver ?? "",
      ],
    );
    if (!row) throw new Error("创建送货单失败");
    const visibleCustom = await customerVisibleCustomColumns();
    const sourceItems = await sql<{ id: number; custom_values: unknown }>(
      "select id, custom_values from order_items where sales_order_id=$1",
      [input.sales_order_id],
    );
    const customByItem = new Map(sourceItems.map((item) => [num(item.id), parseCustomValues(item.custom_values)]));
    for (const item of resolved) {
      const line = item.line;
      const source = customByItem.get(line.order_item_id) ?? {};
      const snapshot: Record<string, string> = {};
      for (const column of visibleCustom) snapshot[column.name] = source[String(column.id)] ?? "";
      await sql(
        `insert into delivery_note_items
          (delivery_note_id, order_item_id, quote_item_id, purchase_order_item_id, line_no, product_name, brand, spec, unit, quantity, customer_price, custom_values)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)`,
        [
          row.id,
          line.order_item_id,
          line.quote_item_id || null,
          line.purchase_order_item_id,
          line.line_no,
          line.product_name,
          line.brand,
          line.spec,
          line.unit,
          item.quantity,
          line.customer_price,
          JSON.stringify(snapshot),
        ],
      );
    }
    if (input.deduct_stock !== false) {
      const { deductDeliveryStock } = await import("./inventory");
      await deductDeliveryStock(
        row.id,
        dnNo,
        resolved.map((item) => ({ product_name: item.line.product_name, spec: item.line.spec, quantity: item.quantity })),
      );
    }
    await syncPurchaseStatus(input.sales_order_id);
    const { refreshOrderStatus } = await import("./orders");
    await refreshOrderStatus(input.sales_order_id);
    const note = await getDeliveryNote(row.id);
    if (!note) throw new Error("创建送货单失败");
    return note;
  });
}

export async function updateDeliveryNote(
  id: number,
  input: Partial<{
    status: string;
    delivery_mode: string;
    tracking_no: string;
    delivery_date: string | null;
    driver_contact: string;
    receiver: string;
    sign_date: string | null;
    sign_notes: string;
  }>,
): Promise<DeliveryNote> {
  return withTransaction(async () => {
  const current = await getDeliveryNote(id);
  if (!current) throw new Error("送货单不存在");
  if (current.status === "已取消") throw new Error("已取消的送货单不能再修改");
  if (current.status === "已签收" && input.status && input.status !== "已签收") {
    throw new Error("已签收的送货单不能取消或改回未签收");
  }
  const flow = ["待发货", "送货中", "已签收", "已取消"];
  if (input.status && !flow.includes(input.status)) throw new Error("送货单状态无效");
  if (input.status === "已取消" && current.status === "已签收") throw new Error("已签收的送货单不能取消");
  if (input.status === "已取消") {
    const { restoreDeliveryStock } = await import("./inventory");
    await restoreDeliveryStock(id, current.dn_no);
  }
  await sql(
    `update delivery_notes set
        status=$2, delivery_mode=$3, tracking_no=$4, delivery_date=$5, driver_contact=$6,
        receiver=$7, sign_date=$8, sign_notes=$9, updated_at=now()
     where id=$1`,
    [
      id,
      input.status ?? current.status,
      input.delivery_mode ?? current.delivery_mode,
      input.tracking_no ?? current.tracking_no,
      input.delivery_date === undefined ? current.delivery_date : input.delivery_date,
      input.driver_contact ?? current.driver_contact,
      input.receiver ?? current.receiver,
      input.sign_date === undefined ? current.sign_date : input.sign_date,
      input.sign_notes ?? current.sign_notes,
    ],
  );
  await syncPurchaseStatus(current.sales_order_id);
  const { refreshOrderStatus } = await import("./orders");
  await refreshOrderStatus(current.sales_order_id);
  const note = await getDeliveryNote(id);
  if (!note) throw new Error("送货单不存在");
  return note;
  });
}

export async function cancelDeliveryNote(id: number): Promise<DeliveryNote> {
  return withTransaction(async () => {
    const current = await getDeliveryNote(id);
    if (!current) throw new Error("送货单不存在");
    if (current.status === "已签收") throw new Error("已签收的送货单不能取消");
    if (current.status === "已取消") return current;
    await sql("select id from sales_orders where id=$1 for update", [current.sales_order_id]);
    return updateDeliveryNote(id, { status: "已取消" });
  });
}

async function syncPurchaseStatus(salesOrderId: number): Promise<void> {
  const progress = await getOrderProgress(salesOrderId);
  const pos = await sql<{ id: number; supplier_id: number; status: string }>(
    "select id, supplier_id, status from purchase_orders where sales_order_id=$1",
    [salesOrderId],
  );
  for (const po of pos) {
    const lines = progress.lines.filter((line) => line.supplier_id === po.supplier_id);
    if (lines.length === 0) continue;
    const allDelivered = lines.every((line) => line.delivered + 0.0001 >= line.ordered);
    const anyMoved = lines.some((line) => line.delivered > 0 || line.allocated > 0);
    let status = po.status;
    if (allDelivered) status = "已完成";
    else if (anyMoved) status = "部分送货";
    else if (po.status === "待下单") status = "待下单";
    else if (po.status === "已签收") status = "已完成";
    else if (po.status === "送货中") status = "部分送货";
    if (status !== po.status) {
      await sql("update purchase_orders set status=$2, updated_at=now() where id=$1", [po.id, status]);
    }
  }
}

export async function matchHistoryPrices(
  items: Array<{ product_name: string; spec: string; brand?: string }>,
): Promise<Array<{ supplier_id: number | null; supplier_name: string; purchase_price: number | null } | null>> {
  const history = await sql<Record<string, unknown>>(
    `select product_name, spec, brand, supplier_id, supplier_name, purchase_price
     from price_history
     where purchase_price is not null
     order by recorded_at desc, id desc`,
  );
  return items.map((item) => {
    const name = item.product_name.trim();
    const spec = item.spec.trim();
    const exact = history.find(
      (row) => String(row.product_name) === name && String(row.spec ?? "") === spec && num(row.purchase_price) > 0,
    );
    const loose = history.find((row) => String(row.product_name) === name && num(row.purchase_price) > 0);
    const hit = exact ?? loose;
    if (!hit) return null;
    return {
      supplier_id: hit.supplier_id ? num(hit.supplier_id) : null,
      supplier_name: String(hit.supplier_name ?? ""),
      purchase_price: num(hit.purchase_price),
    };
  });
}
