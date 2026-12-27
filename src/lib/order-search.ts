import { parseCustomValues } from "./columns";
import { num, sql } from "./db";
import { fuzzyMatch } from "./fuzzy";
import type { ItemSuggestion, SalesOrder } from "./types";

type SearchRow = {
  id: number;
  order_no: string;
  buyer_name: string;
  notes: string;
  project_name: string;
  customer_name: string;
  product_name: string | null;
  spec: string | null;
  brand: string | null;
  item_notes: string | null;
  custom_values: unknown;
  supplier_name: string | null;
};

function pushReason(reasons: string[], reason: string) {
  if (reason && !reasons.includes(reason)) reasons.push(reason);
}

export async function searchOrderMatches(query: string, ids?: number[]): Promise<Map<number, string[]>> {
  const q = query.trim();
  const reasons = new Map<number, string[]>();
  if (!q) return reasons;
  if (ids && ids.length === 0) return reasons;
  const params: unknown[] = [...(ids ?? [])];
  const clauses: string[] = [];
  if (ids?.length) clauses.push(`so.id in (${ids.map((_, index) => `$${index + 1}`).join(",")})`);
  if (!ids?.length) {
    const compact = q.replace(/[\s\-_/·.]+/g, "");
    params.push(`%${q}%`);
    const like = `$${params.length}`;
    let text = `(so.order_no ilike ${like} or c.name ilike ${like} or so.buyer_name ilike ${like} or so.notes ilike ${like} or so.project_name ilike ${like}
      or i.product_name ilike ${like} or i.spec ilike ${like} or i.brand ilike ${like} or i.item_notes ilike ${like} or s.name ilike ${like}
      or i.custom_values::text ilike ${like})`;
    if (compact && compact !== q) {
      params.push(`%${compact}%`);
      const compactLike = `$${params.length}`;
      text = `(${text} or so.order_no ilike ${compactLike} or i.product_name ilike ${compactLike} or i.spec ilike ${compactLike})`;
    }
    clauses.push(text);
  }
  const where = clauses.length ? ` where ${clauses.join(" and ")}` : "";
  let rows = await sql<SearchRow>(
    `select so.id, so.order_no, so.buyer_name, so.notes, so.project_name, c.name as customer_name,
            i.product_name, i.spec, i.brand, i.item_notes, i.custom_values, s.name as supplier_name
     from sales_orders so
     join customers c on c.id = so.customer_id
     left join order_items i on i.sales_order_id = so.id
     left join suppliers s on s.id = i.selected_supplier_id
     ${where}`,
    params,
  );
  if (!ids?.length && rows.length === 0) {
    rows = await sql<SearchRow>(
      `select so.id, so.order_no, so.buyer_name, so.notes, so.project_name, c.name as customer_name,
              i.product_name, i.spec, i.brand, i.item_notes, i.custom_values, s.name as supplier_name
       from sales_orders so
       join customers c on c.id = so.customer_id
       left join order_items i on i.sales_order_id = so.id
       left join suppliers s on s.id = i.selected_supplier_id`,
    );
  }
  for (const row of rows) {
    const list = reasons.get(row.id) ?? [];
    if (fuzzyMatch(row.order_no, q)) pushReason(list, `订单号 ${row.order_no}`);
    if (fuzzyMatch(row.customer_name, q)) pushReason(list, `客户 ${row.customer_name}`);
    if (row.buyer_name && fuzzyMatch(row.buyer_name, q)) pushReason(list, `客户采购 ${row.buyer_name}`);
    if (row.notes && fuzzyMatch(row.notes, q)) pushReason(list, `订单备注 ${row.notes}`);
    if (row.project_name && row.project_name !== row.order_no && fuzzyMatch(row.project_name, q)) {
      pushReason(list, `原名称 ${row.project_name}`);
    }
    if (row.product_name && fuzzyMatch(row.product_name, q)) pushReason(list, `品名 ${row.product_name}`);
    if (row.spec && fuzzyMatch(row.spec, q)) pushReason(list, `型号 ${row.spec}`);
    if (row.brand && fuzzyMatch(row.brand, q)) pushReason(list, `品牌 ${row.brand}`);
    if (row.item_notes && fuzzyMatch(row.item_notes, q)) pushReason(list, `明细备注 ${row.item_notes}`);
    if (row.supplier_name && fuzzyMatch(row.supplier_name, q)) pushReason(list, `供应商 ${row.supplier_name}`);
    const custom = parseCustomValues(row.custom_values);
    for (const [key, value] of Object.entries(custom)) {
      if (value && fuzzyMatch(`${key} ${value}`, q)) pushReason(list, `自定义列 ${value}`);
    }
    reasons.set(row.id, list);
  }
  for (const [id, list] of [...reasons.entries()]) {
    if (list.length === 0) reasons.delete(id);
  }
  return reasons;
}

export async function attachOrderMatches(orders: SalesOrder[], query: string): Promise<SalesOrder[]> {
  const reasons = await searchOrderMatches(query, orders.map((order) => order.id).filter((id) => id > 0));
  return orders
    .filter((order) => reasons.has(order.id))
    .map((order) => ({ ...order, match_reasons: (reasons.get(order.id) ?? []).slice(0, 4) }));
}

export async function listBuyerNames(customerId: number): Promise<string[]> {
  if (!customerId) return [];
  const rows = await sql<{ buyer_name: string }>(
    `select buyer_name
     from sales_orders
     where customer_id=$1 and buyer_name <> ''
     group by buyer_name
     order by max(id) desc
     limit 30`,
    [customerId],
  );
  return rows.map((row) => row.buyer_name);
}

export async function suggestItems(query: string): Promise<ItemSuggestion[]> {
  const q = query.trim();
  const like = `%${q}%`;
  const rows = await sql<Record<string, unknown>>(
    `select i.product_name, i.spec, i.brand, i.unit, i.customer_price, i.purchase_price,
            i.selected_supplier_id, coalesce(s.name, '') as supplier_name, so.id as order_id
     from order_items i
     join sales_orders so on so.id = i.sales_order_id
     left join suppliers s on s.id = i.selected_supplier_id
     where i.product_name <> ''
       and ($1 = '' or i.product_name ilike $2 or i.spec ilike $2 or i.brand ilike $2)
     order by so.id desc, i.id desc
     limit 800`,
    [q, like],
  );
  const grouped = new Map<string, ItemSuggestion & { freq: number; last: number }>();
  for (const row of rows) {
    const product = String(row.product_name ?? "");
    const spec = String(row.spec ?? "");
    const brand = String(row.brand ?? "");
    const hay = `${product} ${spec} ${brand}`;
    if (q && !fuzzyMatch(hay, q)) continue;
    const key = `${product.toLowerCase()}||${spec.toLowerCase()}`;
    const current = grouped.get(key);
    if (!current) {
      grouped.set(key, {
        product_name: product,
        spec,
        brand,
        unit: String(row.unit ?? "件"),
        customer_price: num(row.customer_price),
        purchase_price: num(row.purchase_price),
        supplier_id: row.selected_supplier_id ? num(row.selected_supplier_id) : null,
        supplier_name: String(row.supplier_name ?? ""),
        freq: 1,
        last: num(row.order_id),
      });
    } else {
      current.freq += 1;
    }
  }
  const inventory = await sql<Record<string, unknown>>(
    `select i.name, i.model, i.unit, i.quantity, i.avg_cost, i.supplier_id, coalesce(s.name, '') as supplier_name
     from inventory_items i
     left join suppliers s on s.id = i.supplier_id`,
  );
  for (const row of inventory) {
    const product = String(row.name ?? "");
    const spec = String(row.model ?? "");
    const hay = `${product} ${spec}`;
    if (q && !fuzzyMatch(hay, q)) continue;
    const key = `${product.toLowerCase()}||${spec.toLowerCase()}`;
    const current = grouped.get(key);
    if (!current) {
      grouped.set(key, {
        product_name: product,
        spec,
        brand: "",
        unit: String(row.unit ?? "件"),
        customer_price: 0,
        purchase_price: num(row.avg_cost),
        supplier_id: row.supplier_id ? num(row.supplier_id) : null,
        supplier_name: String(row.supplier_name ?? ""),
        stock_qty: num(row.quantity),
        freq: 1,
        last: 0,
      });
    } else {
      current.stock_qty = num(row.quantity);
      if (!current.purchase_price && num(row.avg_cost) > 0) current.purchase_price = num(row.avg_cost);
      if (!current.supplier_id && row.supplier_id) {
        current.supplier_id = num(row.supplier_id);
        current.supplier_name = String(row.supplier_name ?? "");
      }
    }
  }
  return [...grouped.values()]
    .sort((a, b) => b.last - a.last || b.freq - a.freq || a.product_name.localeCompare(b.product_name, "zh-CN"))
    .slice(0, 30)
    .map((row) => ({
      product_name: row.product_name,
      spec: row.spec,
      brand: row.brand,
      unit: row.unit,
      customer_price: row.customer_price,
      purchase_price: row.purchase_price,
      supplier_id: row.supplier_id,
      supplier_name: row.supplier_name,
      stock_qty: row.stock_qty ?? null,
    }));
}
