import { num, round2, round4, sql, sqlOne, withTransaction } from "./db";
import { shanghaiDay, todayISO } from "./format";
import type {
  Customer,
  PriceHistory,
  PurchaseOrder,
  PurchaseOrderItem,
  SalesOrder,
  Settings,
  Supplier,
} from "./types";

function asDate(value: unknown): string | null {
  if (!value) return null;
  return shanghaiDay(value instanceof Date ? value : String(value)) || null;
}

function asTime(value: unknown): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export function lineAmount(quantity: number, price: number): number {
  return round2(quantity * price);
}

export function lineProfit(quantity: number, customerPrice: number, purchasePrice: number): number {
  return round2((customerPrice - purchasePrice) * quantity);
}

export function lineMargin(quantity: number, customerPrice: number, purchasePrice: number): number {
  const sales = lineAmount(quantity, customerPrice);
  if (sales === 0) return 0;
  return lineProfit(quantity, customerPrice, purchasePrice) / sales;
}

export async function getSettings(): Promise<Settings> {
  const rows = await sql<{ key: string; value: string }>("select key, value from app_settings");
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    company_name: map.company_name || "本公司",
    company_contact: map.company_contact || "",
    company_phone: map.company_phone || "",
    company_address: map.company_address || "",
    default_tax_rate: num(map.default_tax_rate || 0.13),
    demo_cleared: map.demo_cleared === "1",
  };
}

export async function saveSettings(input: Partial<Settings>): Promise<Settings> {
  const entries: Array<[string, string]> = [];
  if (input.company_name !== undefined) entries.push(["company_name", input.company_name]);
  if (input.company_contact !== undefined) entries.push(["company_contact", input.company_contact]);
  if (input.company_phone !== undefined) entries.push(["company_phone", input.company_phone]);
  if (input.company_address !== undefined) entries.push(["company_address", input.company_address]);
  if (input.default_tax_rate !== undefined) entries.push(["default_tax_rate", String(input.default_tax_rate)]);
  for (const [key, value] of entries) {
    await sql(
      `insert into app_settings (key, value) values ($1, $2)
       on conflict (key) do update set value = excluded.value`,
      [key, value],
    );
  }
  return getSettings();
}

export async function listCustomers(): Promise<Customer[]> {
  return sql<Customer>("select id, name, contact, phone, billing_info, notes from customers order by id desc");
}

export async function saveCustomer(input: Partial<Customer> & { name: string }): Promise<Customer> {
  const name = input.name?.trim() ?? "";
  if (!name) throw new Error("请填写客户名称");
  input = { ...input, name };
  if (input.id) {
    const row = await sqlOne<Customer>(
      `update customers set name=$2, contact=$3, phone=$4, billing_info=$5, notes=$6, updated_at=now()
       where id=$1 returning id, name, contact, phone, billing_info, notes`,
      [input.id, input.name, input.contact ?? "", input.phone ?? "", input.billing_info ?? "", input.notes ?? ""],
    );
    if (!row) throw new Error("客户不存在");
    return row;
  }
  const row = await sqlOne<Customer>(
    `insert into customers (name, contact, phone, billing_info, notes)
     values ($1,$2,$3,$4,$5) returning id, name, contact, phone, billing_info, notes`,
    [input.name, input.contact ?? "", input.phone ?? "", input.billing_info ?? "", input.notes ?? ""],
  );
  if (!row) throw new Error("保存客户失败");
  return row;
}

export async function deleteCustomer(id: number): Promise<void> {
  const used = await sqlOne<{ n: string }>("select count(*)::text as n from sales_orders where customer_id=$1", [id]);
  if (Number(used?.n ?? 0) > 0) throw new Error("该客户已有订单，不能删除");
  await sql("delete from customers where id=$1", [id]);
}

export async function listSuppliers(): Promise<Supplier[]> {
  return sql<Supplier>(
    "select id, name, categories, contact, phone, payment_terms, notes from suppliers order by id desc",
  );
}

export async function saveSupplier(input: Partial<Supplier> & { name: string }): Promise<Supplier> {
  const name = input.name?.trim() ?? "";
  if (!name) throw new Error("请填写供应商名称");
  input = { ...input, name };
  if (input.id) {
    const row = await sqlOne<Supplier>(
      `update suppliers set name=$2, categories=$3, contact=$4, phone=$5, payment_terms=$6, notes=$7, updated_at=now()
       where id=$1 returning id, name, categories, contact, phone, payment_terms, notes`,
      [
        input.id,
        input.name,
        input.categories ?? "",
        input.contact ?? "",
        input.phone ?? "",
        input.payment_terms ?? "",
        input.notes ?? "",
      ],
    );
    if (!row) throw new Error("供应商不存在");
    return row;
  }
  const row = await sqlOne<Supplier>(
    `insert into suppliers (name, categories, contact, phone, payment_terms, notes)
     values ($1,$2,$3,$4,$5,$6) returning id, name, categories, contact, phone, payment_terms, notes`,
    [
      input.name,
      input.categories ?? "",
      input.contact ?? "",
      input.phone ?? "",
      input.payment_terms ?? "",
      input.notes ?? "",
    ],
  );
  if (!row) throw new Error("保存供应商失败");
  return row;
}

export async function deleteSupplier(id: number): Promise<void> {
  const used = await sqlOne<{ n: string }>(
    `select (
        (select count(*) from order_items where selected_supplier_id=$1) +
        (select count(*) from purchase_orders where supplier_id=$1)
      )::text as n`,
    [id],
  );
  if (Number(used?.n ?? 0) > 0) throw new Error("该供应商已有订单或采购记录，不能删除");
  await sql("delete from suppliers where id=$1", [id]);
}

function mapPO(row: Record<string, unknown>): PurchaseOrder {
  const itemsAmount = num(row.items_amount);
  const freight = num(row.freight_cost);
  const misc = num(row.misc_cost);
  return {
    id: num(row.id),
    po_no: String(row.po_no),
    sales_order_id: num(row.sales_order_id),
    quote_id: row.quote_id ? num(row.quote_id) : null,
    order_no: row.order_no ? String(row.order_no) : undefined,
    quote_no: row.quote_no ? String(row.quote_no) : undefined,
    supplier_id: num(row.supplier_id),
    supplier_name: row.supplier_name ? String(row.supplier_name) : undefined,
    customer_name: row.customer_name ? String(row.customer_name) : undefined,
    project_name: row.project_name ? String(row.project_name) : undefined,
    status: String(row.status),
    delivery_mode: String(row.delivery_mode),
    tracking_no: String(row.tracking_no ?? ""),
    delivery_date: asDate(row.delivery_date),
    acceptance_notes: String(row.acceptance_notes ?? ""),
    freight_cost: freight,
    misc_cost: misc,
    paid_amount: num(row.paid_amount),
    invoice_status: String(row.invoice_status),
    items_amount: itemsAmount,
    payable_amount: round2(itemsAmount + freight + misc),
    created_at: asTime(row.created_at),
  };
}

export async function listPurchaseOrders(filter?: { quoteId?: number; salesOrderId?: number; supplierId?: number; status?: string; activeOnly?: boolean }): Promise<PurchaseOrder[]> {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filter?.quoteId) {
    params.push(filter.quoteId);
    clauses.push(`po.quote_id=$${params.length}`);
  }
  if (filter?.salesOrderId) {
    params.push(filter.salesOrderId);
    clauses.push(`po.sales_order_id=$${params.length}`);
  }
  if (filter?.supplierId) {
    params.push(filter.supplierId);
    clauses.push(`po.supplier_id=$${params.length}`);
  }
  if (filter?.status) {
    params.push(filter.status);
    clauses.push(`po.status=$${params.length}`);
  }
  if (filter?.activeOnly) clauses.push(`po.status <> '已完成' and po.status <> '已签收'`);
  const where = clauses.length ? `where ${clauses.join(" and ")}` : "";
  const rows = await sql<Record<string, unknown>>(
    `select po.*, s.name as supplier_name, so.order_no, so.project_name, c.name as customer_name,
            coalesce((select sum(amount) from purchase_order_items i where i.po_id=po.id),0) as items_amount
     from purchase_orders po
     join suppliers s on s.id = po.supplier_id
     join sales_orders so on so.id = po.sales_order_id
     join customers c on c.id = so.customer_id
     ${where}
     order by po.id desc`,
    params,
  );
  return rows.map(mapPO);
}

export async function getPurchaseOrder(id: number): Promise<PurchaseOrder | null> {
  const row = await sqlOne<Record<string, unknown>>(
    `select po.*, s.name as supplier_name, so.order_no, so.project_name, c.name as customer_name,
            coalesce((select sum(amount) from purchase_order_items i where i.po_id=po.id),0) as items_amount
     from purchase_orders po
     join suppliers s on s.id = po.supplier_id
     join sales_orders so on so.id = po.sales_order_id
     join customers c on c.id = so.customer_id
     where po.id=$1`,
    [id],
  );
  if (!row) return null;
  const po = mapPO(row);
  const items = await sql<Record<string, unknown>>(
    "select * from purchase_order_items where po_id=$1 order by id",
    [id],
  );
  const { getOrderProgress } = await import("./delivery");
  const progress = await getOrderProgress(po.sales_order_id);
  const byOrderItem = new Map(progress.lines.map((line) => [line.order_item_id, line]));
  po.items = items.map((item): PurchaseOrderItem => {
    const line = item.order_item_id ? byOrderItem.get(num(item.order_item_id)) : undefined;
    return {
      id: num(item.id),
      order_item_id: item.order_item_id ? num(item.order_item_id) : null,
      quote_item_id: item.quote_item_id ? num(item.quote_item_id) : null,
      line_no: String(item.line_no ?? ""),
      product_name: String(item.product_name),
      brand: String(item.brand ?? ""),
      spec: String(item.spec ?? ""),
      unit: String(item.unit ?? ""),
      quantity: num(item.quantity),
      unit_price: num(item.unit_price),
      amount: num(item.amount),
      delivered_qty: line?.delivered ?? 0,
      remaining_qty: line?.remaining ?? num(item.quantity),
    };
  });
  return po;
}

export async function updatePurchaseOrder(
  id: number,
  input: Partial<{
    status: string;
    delivery_mode: string;
    tracking_no: string;
    delivery_date: string | null;
    acceptance_notes: string;
    freight_cost: number;
    misc_cost: number;
    invoice_status: string;
    items?: Array<{ id: number; unit_price: number }>;
  }>,
): Promise<PurchaseOrder> {
  const current = await getPurchaseOrder(id);
  if (!current) throw new Error("采购单不存在");
  const flow = ["待下单", "已下单", "部分送货", "已完成", "送货中", "已签收"];
  if (input.status && !flow.includes(input.status)) throw new Error("采购状态无效");
  for (const item of input.items ?? []) {
    const price = num(item.unit_price);
    const row = await sqlOne<{ quantity: string; order_item_id: number | null }>(
      "select quantity, order_item_id from purchase_order_items where id=$1 and po_id=$2",
      [item.id, id],
    );
    if (!row) continue;
    await sql("update purchase_order_items set unit_price=$2, amount=$3 where id=$1", [
      item.id,
      price,
      round2(num(row.quantity) * price),
    ]);
    if (row.order_item_id) {
      await sql("update order_items set purchase_price=$2 where id=$1", [row.order_item_id, price]);
    }
  }
  await sql(
    `update purchase_orders set
        status=$2, delivery_mode=$3, tracking_no=$4, delivery_date=$5, acceptance_notes=$6,
        freight_cost=$7, misc_cost=$8, invoice_status=$9, updated_at=now()
     where id=$1`,
    [
      id,
      input.status ?? current.status,
      input.delivery_mode ?? current.delivery_mode,
      input.tracking_no ?? current.tracking_no,
      input.delivery_date === undefined ? current.delivery_date : input.delivery_date,
      input.acceptance_notes ?? current.acceptance_notes,
      input.freight_cost === undefined ? current.freight_cost : num(input.freight_cost),
      input.misc_cost === undefined ? current.misc_cost : num(input.misc_cost),
      input.invoice_status ?? current.invoice_status,
    ],
  );
  const { refreshOrderStatus } = await import("./orders");
  await refreshOrderStatus(current.sales_order_id);
  const updated = await getPurchaseOrder(id);
  if (!updated) throw new Error("采购单不存在");
  return updated;
}

function mapSales(row: Record<string, unknown>): SalesOrder {
  return {
    id: num(row.id),
    order_no: String(row.order_no),
    quote_id: row.quote_id ? num(row.quote_id) : null,
    quote_no: row.quote_no ? String(row.quote_no) : undefined,
    customer_id: num(row.customer_id),
    customer_name: row.customer_name ? String(row.customer_name) : undefined,
    project_name: row.project_name ? String(row.project_name) : undefined,
    buyer_name: String(row.buyer_name ?? ""),
    order_date: asDate(row.order_date) ?? asDate(row.created_at),
    required_date: asDate(row.required_date),
    notes: String(row.notes ?? ""),
    status: String(row.status ?? "待送货"),
    amount: num(row.amount),
    tax_included: Boolean(row.tax_included),
    tax_rate: num(row.tax_rate),
    received_amount: num(row.received_amount),
    invoice_status: String(row.invoice_status),
    created_at: asTime(row.created_at),
    purchase_cost: row.purchase_cost !== undefined ? num(row.purchase_cost) : undefined,
    freight_misc: row.freight_misc !== undefined ? num(row.freight_misc) : undefined,
    net_profit: row.net_profit !== undefined ? num(row.net_profit) : undefined,
    net_margin: row.net_margin !== undefined ? num(row.net_margin) : undefined,
    unpaid_receivable: row.unpaid_receivable !== undefined ? num(row.unpaid_receivable) : undefined,
    unpaid_payable: row.unpaid_payable !== undefined ? num(row.unpaid_payable) : undefined,
  };
}

const salesSelect = `
  select so.*, c.name as customer_name,
         coalesce(cost.purchase_cost,0) as purchase_cost,
         coalesce(po.freight_misc,0) as freight_misc,
         (so.amount - so.received_amount) as unpaid_receivable,
         greatest(coalesce(cost.assigned_cost,0) - coalesce(pay.paid,0), 0) as unpaid_payable
  from sales_orders so
  join customers c on c.id = so.customer_id
  left join (
    select sales_order_id,
           coalesce(sum(quantity * purchase_price),0) as purchase_cost,
           coalesce(sum(case when selected_supplier_id is not null then quantity * purchase_price else 0 end),0) as assigned_cost
    from order_items
    group by sales_order_id
  ) cost on cost.sales_order_id = so.id
  left join (
    select sales_order_id, coalesce(sum(freight_cost + misc_cost),0) as freight_misc
    from purchase_orders
    group by sales_order_id
  ) po on po.sales_order_id = so.id
  left join (
    select coalesce(p.sales_order_id, po.sales_order_id) as sales_order_id, coalesce(sum(p.amount),0) as paid
    from payments p
    left join purchase_orders po on po.id = p.purchase_order_id
    where p.direction = 'payable'
    group by 1
  ) pay on pay.sales_order_id = so.id
`;

function withProfit(order: SalesOrder): SalesOrder {
  const purchase = order.purchase_cost ?? 0;
  const freight = order.freight_misc ?? 0;
  const profit = round2(order.amount - purchase - freight);
  return {
    ...order,
    net_profit: profit,
    net_margin: order.amount === 0 ? 0 : profit / order.amount,
  };
}

export type SalesOrderListFilter = {
  ids?: number[];
  customerId?: number;
  status?: string;
  openOnly?: boolean;
  limit?: number;
  offset?: number;
};

export async function listSalesOrders(filter: SalesOrderListFilter = {}): Promise<SalesOrder[]> {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filter.ids) {
    if (filter.ids.length === 0) return [];
    params.push(...filter.ids);
    clauses.push(`so.id in (${filter.ids.map((_, index) => `$${index + 1}`).join(",")})`);
  }
  if (filter.customerId) {
    params.push(filter.customerId);
    clauses.push(`so.customer_id=$${params.length}`);
  }
  if (filter.status && filter.status !== "全部") {
    params.push(filter.status);
    clauses.push(`so.status=$${params.length}`);
  }
  if (filter.openOnly) clauses.push(`so.status not in ('已送完','已完成','已送齐','已取消')`);
  const where = clauses.length ? ` where ${clauses.join(" and ")}` : "";
  let limitSql = "";
  if (filter.limit && filter.limit > 0) {
    params.push(filter.limit);
    limitSql += ` limit $${params.length}`;
    if (filter.offset && filter.offset > 0) {
      params.push(filter.offset);
      limitSql += ` offset $${params.length}`;
    }
  }
  const rows = await sql<Record<string, unknown>>(`${salesSelect}${where} order by so.id desc${limitSql}`, params);
  const orders = rows.map((row) => withProfit(mapSales(row)));
  const { attachDeliverySummaries } = await import("./delivery");
  return attachDeliverySummaries(orders);
}

export async function getSalesOrder(id: number): Promise<(SalesOrder & { purchase_orders: PurchaseOrder[]; payables: import("./types").SupplierPayable[]; receipts: unknown[]; payments: unknown[]; progress: unknown; delivery_notes: unknown[] }) | null> {
  const row = await sqlOne<Record<string, unknown>>(`${salesSelect} where so.id=$1`, [id]);
  if (!row) return null;
  const order = withProfit(mapSales(row));
  const { attachDeliverySummary, getOrderProgress, listDeliveryNotes } = await import("./delivery");
  const { listSupplierPayables } = await import("./payables");
  const [summarized, progress, purchase_orders, delivery_notes, receipts, payments, payables] = await Promise.all([
    attachDeliverySummary(order),
    getOrderProgress(order.id),
    listPurchaseOrders({ salesOrderId: order.id }),
    listDeliveryNotes(order.id),
    sql("select * from receipts where sales_order_id=$1 order by id", [id]),
    sql(
      `select p.*, coalesce(po.po_no, '') as po_no, coalesce(s.name, '') as supplier_name
       from payments p
       left join purchase_orders po on po.id = p.purchase_order_id
       left join suppliers s on s.id = coalesce(p.supplier_id, po.supplier_id)
       where p.sales_order_id=$1 or po.sales_order_id=$1
       order by p.id`,
      [id],
    ),
    listSupplierPayables({ salesOrderId: id }),
  ]);
  return { ...summarized, purchase_orders, payables, receipts, payments, progress, delivery_notes };
}

export async function updateSalesInvoice(id: number, invoice_status: string): Promise<SalesOrder> {
  await sql("update sales_orders set invoice_status=$2, updated_at=now() where id=$1", [id, invoice_status]);
  const order = await getSalesOrder(id);
  if (!order) throw new Error("销售订单不存在");
  return order;
}

export async function addReceipt(input: {
  sales_order_id: number;
  amount: number;
  paid_at?: string;
  method?: string;
  notes?: string;
}): Promise<void> {
  const amount = round2(num(input.amount));
  if (amount <= 0) throw new Error("收款金额必须大于 0");
  await withTransaction(async () => {
    const order = await sqlOne<{ amount: string; received_amount: string }>(
      "select amount, received_amount from sales_orders where id=$1 for update",
      [input.sales_order_id],
    );
    if (!order) throw new Error("销售订单不存在");
    const next = round2(num(order.received_amount) + amount);
    if (next - num(order.amount) > 0.009) throw new Error("收款金额超过未收余额");
    await sql(
      `insert into receipts (sales_order_id, amount, paid_at, method, notes) values ($1,$2,$3,$4,$5)`,
      [input.sales_order_id, amount, input.paid_at || null, input.method || "转账", input.notes ?? ""],
    );
    await sql("update sales_orders set received_amount=$2, updated_at=now() where id=$1", [
      input.sales_order_id,
      next,
    ]);
    const { refreshOrderStatus } = await import("./orders");
    await refreshOrderStatus(input.sales_order_id);
  });
}

export async function addPayment(input: {
  purchase_order_id?: number;
  sales_order_id?: number;
  supplier_id?: number;
  amount: number;
  paid_at?: string;
  method?: string;
  notes?: string;
}): Promise<void> {
  const amount = round2(num(input.amount));
  if (amount <= 0) throw new Error("付款金额必须大于 0");
  await withTransaction(async () => {
    let salesOrderId = Number(input.sales_order_id || 0);
    let supplierId = Number(input.supplier_id || 0);
    const purchaseOrderId = Number(input.purchase_order_id || 0) || null;
    if (purchaseOrderId) {
      const po = await sqlOne<{ sales_order_id: number; supplier_id: number }>(
        "select sales_order_id, supplier_id from purchase_orders where id=$1 for update",
        [purchaseOrderId],
      );
      if (!po) throw new Error("采购单不存在");
      salesOrderId = po.sales_order_id;
      supplierId = po.supplier_id;
    }
    if (!salesOrderId || !supplierId) throw new Error("请选择订单和供应商");
    const locked = await sqlOne<{ id: number }>("select id from sales_orders where id=$1 for update", [salesOrderId]);
    if (!locked) throw new Error("订单不存在");
    const { payableBalance } = await import("./payables");
    const unpaid = await payableBalance(salesOrderId, supplierId);
    if (amount - unpaid > 0.009) throw new Error("付款金额超过未付余额");
    await sql(
      `insert into payments (purchase_order_id, sales_order_id, supplier_id, direction, amount, paid_at, method, notes)
       values ($1,$2,$3,'payable',$4,$5,$6,$7)`,
      [purchaseOrderId, salesOrderId, supplierId, amount, input.paid_at || todayISO(), input.method || "转账", input.notes ?? ""],
    );
    if (purchaseOrderId) {
      await sql(
        "update purchase_orders set paid_amount = paid_amount + $2, updated_at=now() where id=$1",
        [purchaseOrderId, amount],
      );
    }
  });
}

export async function searchPriceHistory(q: string): Promise<PriceHistory[]> {
  const keyword = `%${q.trim()}%`;
  const rows = await sql<Record<string, unknown>>(
    `select * from price_history
     where $1 = '%%' or product_name ilike $1 or brand ilike $1 or spec ilike $1 or supplier_name ilike $1 or source_no ilike $1
     order by recorded_at desc, id desc
     limit 200`,
    [q.trim() ? keyword : "%%"],
  );
  return rows.map((row) => ({
    id: num(row.id),
    product_name: String(row.product_name),
    brand: String(row.brand ?? ""),
    spec: String(row.spec ?? ""),
    unit: String(row.unit ?? ""),
    supplier_id: row.supplier_id ? num(row.supplier_id) : null,
    supplier_name: String(row.supplier_name ?? ""),
    purchase_price: row.purchase_price === null || row.purchase_price === undefined ? null : num(row.purchase_price),
    customer_price: row.customer_price === null || row.customer_price === undefined ? null : num(row.customer_price),
    source_type: String(row.source_type),
    source_no: String(row.source_no ?? ""),
    recorded_at: asTime(row.recorded_at),
  }));
}

export async function suggestPrices(product: string, spec: string): Promise<PriceHistory[]> {
  const name = product.trim();
  const model = spec.trim();
  if (!name) return [];
  const rows = await sql<Record<string, unknown>>(
    `select * from price_history
     where product_name ilike $1
       and ($2 = '' or spec ilike $3 or $3 = '%%')
     order by recorded_at desc, id desc
     limit 20`,
    [`%${name}%`, model, model ? `%${model}%` : "%%"],
  );
  return rows.map((row) => ({
    id: num(row.id),
    product_name: String(row.product_name),
    brand: String(row.brand ?? ""),
    spec: String(row.spec ?? ""),
    unit: String(row.unit ?? ""),
    supplier_id: row.supplier_id ? num(row.supplier_id) : null,
    supplier_name: String(row.supplier_name ?? ""),
    purchase_price: row.purchase_price === null || row.purchase_price === undefined ? null : num(row.purchase_price),
    customer_price: row.customer_price === null || row.customer_price === undefined ? null : num(row.customer_price),
    source_type: String(row.source_type),
    source_no: String(row.source_no ?? ""),
    recorded_at: asTime(row.recorded_at),
  }));
}

export async function getDashboard() {
  const { inventorySummary } = await import("./inventory");
  const [totals, statusRows, recent, pending, receivable, payable, inventory] = await Promise.all([
    sqlOne<{ order_total: string; pending_delivery_orders: string }>(
      `select coalesce(sum(amount),0)::text as order_total,
              count(*) filter (where status not in ('已送完','已完成','已送齐','已取消'))::text as pending_delivery_orders
       from sales_orders`,
    ),
    sql<{ status: string; n: string }>("select status, count(*)::text as n from sales_orders group by status"),
    listSalesOrders({ limit: 6 }),
    listSalesOrders({ openOnly: true, limit: 6 }),
    sqlOne<{ open_amount: string }>(
      `select coalesce(sum(i.quantity * i.customer_price),0)::text as open_amount
       from order_items i
       where i.customer_reconciled = false`,
    ),
    sqlOne<{ open_amount: string }>(
      `select coalesce(sum(i.quantity * i.purchase_price),0)::text as open_amount
       from order_items i
       where i.selected_supplier_id is not null and i.supplier_reconciled = false`,
    ),
    inventorySummary(),
  ]);
  const status_counts = Object.fromEntries(statusRows.map((row) => [row.status || "待送货", Number(row.n)]));
  return {
    order_total: round2(num(totals?.order_total)),
    open_receivable: round2(num(receivable?.open_amount)),
    open_payable: round2(num(payable?.open_amount)),
    inventory_value: inventory.total_value,
    pending_delivery_orders: Number(totals?.pending_delivery_orders ?? 0),
    recent_orders: recent,
    pending_delivery: pending,
    status_counts,
  };
}

export async function clearDemoData(): Promise<void> {
  await withTransaction(async () => {
  await sql("delete from inventory_movements");
  await sql("delete from inventory_items");
  await sql("delete from delivery_note_items");
  await sql("delete from delivery_notes");
  await sql("delete from payments");
  await sql("delete from supplier_accounts");
  await sql("delete from receipts");
  await sql("delete from purchase_order_items");
  await sql("delete from purchase_orders");
  await sql("delete from order_items");
  await sql("delete from sales_orders");
  await sql("delete from quote_item_bids");
  await sql("delete from quote_items");
  await sql("delete from quotes");
  await sql("delete from quote_columns where builtin = false");
  await sql("delete from price_history");
  await sql("delete from suppliers");
  await sql("delete from customers");
  await sql(
    `insert into app_settings (key, value) values ('demo_cleared', '1')
     on conflict (key) do update set value = '1'`,
  );
  await sql("delete from doc_counters");
  });
}

export { round4 };
