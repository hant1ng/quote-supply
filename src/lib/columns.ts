import { sql, sqlOne } from "./db";
import type { QuoteColumn } from "./types";

const BUILTIN: Array<Omit<QuoteColumn, "id" | "options"> & { options?: string[] }> = [
  { key: "line_no", name: "原序号", kind: "text", builtin: true, visible: true, customer_visible: true, locked: true, sort_order: 1 },
  { key: "product_name", name: "品名", kind: "text", builtin: true, visible: true, customer_visible: true, locked: true, sort_order: 2 },
  { key: "brand", name: "品牌", kind: "text", builtin: true, visible: true, customer_visible: true, locked: false, sort_order: 3 },
  { key: "spec", name: "规格型号", kind: "text", builtin: true, visible: true, customer_visible: true, locked: false, sort_order: 4 },
  { key: "unit", name: "单位", kind: "text", builtin: true, visible: true, customer_visible: true, locked: false, sort_order: 7 },
  { key: "quantity", name: "订货数量", kind: "number", builtin: true, visible: true, customer_visible: true, locked: true, sort_order: 8 },
  { key: "customer_price", name: "客户成交单价", kind: "number", builtin: true, visible: true, customer_visible: true, locked: true, sort_order: 9 },
  { key: "amount", name: "成交金额", kind: "number", builtin: true, visible: true, customer_visible: true, locked: false, sort_order: 10 },
  { key: "supplier", name: "选定供应商", kind: "text", builtin: true, visible: true, customer_visible: false, locked: false, sort_order: 11 },
  { key: "purchase_price", name: "采购单价", kind: "number", builtin: true, visible: true, customer_visible: false, locked: false, sort_order: 12 },
  { key: "purchase_amount", name: "采购小计", kind: "number", builtin: true, visible: true, customer_visible: false, locked: false, sort_order: 13 },
  { key: "profit", name: "单行毛利", kind: "number", builtin: true, visible: true, customer_visible: false, locked: false, sort_order: 14 },
  { key: "delivered_qty", name: "已送数", kind: "number", builtin: true, visible: true, customer_visible: false, locked: false, sort_order: 15 },
  { key: "remaining_qty", name: "剩余数", kind: "number", builtin: true, visible: true, customer_visible: false, locked: false, sort_order: 16 },
  { key: "item_notes", name: "备注", kind: "text", builtin: true, visible: true, customer_visible: false, locked: false, sort_order: 17 },
  { key: "markup_rate", name: "加价%", kind: "number", builtin: true, visible: false, customer_visible: false, locked: false, sort_order: 90 },
  { key: "margin", name: "毛利率", kind: "number", builtin: true, visible: false, customer_visible: false, locked: false, sort_order: 91 },
];

function parseOptions(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  try {
    const parsed = JSON.parse(String(value ?? "[]")) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function mapColumn(row: Record<string, unknown>): QuoteColumn {
  return {
    id: Number(row.id),
    key: String(row.key),
    name: String(row.name),
    kind: (["text", "number", "date", "select"].includes(String(row.kind)) ? String(row.kind) : "text") as QuoteColumn["kind"],
    options: parseOptions(row.options),
    builtin: Boolean(row.builtin),
    visible: Boolean(row.visible),
    customer_visible: Boolean(row.customer_visible),
    locked: Boolean(row.locked),
    sort_order: Number(row.sort_order ?? 0),
  };
}

export function parseCustomValues(value: unknown): Record<string, string> {
  if (!value) return {};
  if (typeof value === "object" && !Array.isArray(value)) {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, String(item ?? "")]));
  }
  try {
    return parseCustomValues(JSON.parse(String(value)));
  } catch {
    return {};
  }
}

export async function ensureBuiltinColumns(): Promise<void> {
  for (const column of BUILTIN) {
    await sql(
      `insert into quote_columns (key, name, kind, options, builtin, visible, customer_visible, locked, sort_order)
       values ($1,$2,$3,'[]',true,$4,$5,$6,$7)
       on conflict (key) do nothing`,
      [column.key, column.name, column.kind, column.visible, column.customer_visible, column.locked, column.sort_order],
    );
  }
}

export async function ensureEtaColumn(): Promise<void> {
  await sql(
    `insert into quote_columns (key, name, kind, options, builtin, visible, customer_visible, locked, sort_order)
     values ('custom_eta', '预计交期', 'date', '[]', false, true, false, false, 16)
     on conflict (key) do nothing`,
  );
}

export async function ensureSampleCustomColumns(): Promise<void> {
  await ensureBuiltinColumns();
  const cleared = await sqlOne<{ value: string }>("select value from app_settings where key = $1", ["demo_cleared"]);
  if (cleared?.value === "1") return;
  const existing = await sqlOne<{ n: string }>("select count(*)::text as n from quote_columns where builtin = false");
  if (Number(existing?.n ?? 0) > 0) {
    await backfillSampleValues();
    return;
  }
  await sql(
    `insert into quote_columns (key, name, kind, options, builtin, visible, customer_visible, locked, sort_order)
     values
       ('custom_material_code', '物料编码', 'text', '[]', false, true, true, false, 15),
       ('custom_eta', '预计交期', 'date', '[]', false, true, false, false, 16)
     on conflict (key) do nothing`,
  );
  await placeSampleColumnsNearFront();
  await backfillSampleValues();
}

async function placeSampleColumnsNearFront(): Promise<void> {
  const code = await sqlOne<{ id: number; sort_order: number }>(
    "select id, sort_order from quote_columns where key = 'custom_material_code'",
  );
  const eta = await sqlOne<{ id: number; sort_order: number }>(
    "select id, sort_order from quote_columns where key = 'custom_eta'",
  );
  const spec = await sqlOne<{ sort_order: number }>("select sort_order from quote_columns where key = 'spec'");
  if (!code || !eta || !spec) return;
  if (code.sort_order === spec.sort_order + 1 && eta.sort_order === spec.sort_order + 2) return;
  await sql("update quote_columns set sort_order = $2 where id = $1", [code.id, spec.sort_order + 1]);
  await sql("update quote_columns set sort_order = $2 where id = $1", [eta.id, spec.sort_order + 2]);
}

async function backfillSampleValues(): Promise<void> {
  const code = await sqlOne<{ id: number }>("select id from quote_columns where key = 'custom_material_code'");
  const eta = await sqlOne<{ id: number }>("select id from quote_columns where key = 'custom_eta'");
  if (!code || !eta) return;
  const items = await sql<{ id: number; line_no: string; custom_values: unknown; legacy_quote_item_id: number | null }>(
    `select i.id, i.line_no, i.custom_values, i.legacy_quote_item_id
     from order_items i
     join sales_orders so on so.id = i.sales_order_id
     where so.order_no = 'XS-20261221-002' or so.project_name = '西湖项目部十二月综合物资大单'`,
  );
  for (const item of items) {
    const values = parseCustomValues(item.custom_values);
    if (values[String(code.id)] && values[String(eta.id)]) continue;
    const line = String(item.line_no || "0").padStart(3, "0");
    values[String(code.id)] = values[String(code.id)] || `WL-${line}`;
    values[String(eta.id)] = values[String(eta.id)] || "2026-12-28";
    await sql("update order_items set custom_values = $2::jsonb where id = $1", [item.id, JSON.stringify(values)]);
    if (item.legacy_quote_item_id) {
      await sql("update quote_items set custom_values = $2::jsonb where id = $1", [item.legacy_quote_item_id, JSON.stringify(values)]);
    }
  }
  const notes = await sql<{ id: number; order_item_id: number | null; custom_values: unknown }>(
    `select dni.id, dni.order_item_id, dni.custom_values
     from delivery_note_items dni
     join delivery_notes dn on dn.id = dni.delivery_note_id
     join sales_orders so on so.id = dn.sales_order_id
     where so.order_no = 'XS-20261221-002' or so.project_name = '西湖项目部十二月综合物资大单'`,
  );
  const byItem = new Map(items.map((item) => [item.id, item]));
  for (const note of notes) {
    const current = parseCustomValues(note.custom_values);
    if (current["物料编码"]) continue;
    const source = note.order_item_id ? byItem.get(note.order_item_id) : undefined;
    const values = source ? parseCustomValues(source.custom_values) : {};
    const line = String(source?.line_no || "0").padStart(3, "0");
    await sql("update delivery_note_items set custom_values = $2::jsonb where id = $1", [
      note.id,
      JSON.stringify({ 物料编码: values[String(code.id)] || `WL-${line}` }),
    ]);
  }
}

export async function listQuoteColumns(): Promise<QuoteColumn[]> {
  const rows = await sql<Record<string, unknown>>("select * from quote_columns order by sort_order, id");
  return rows.map(mapColumn);
}

export async function createQuoteColumn(input: {
  name: string;
  kind?: string;
  options?: string[];
  customer_visible?: boolean;
}): Promise<QuoteColumn> {
  const name = input.name?.trim();
  if (!name) throw new Error("请填写列名");
  const kind = ["text", "number", "date", "select"].includes(input.kind ?? "") ? input.kind! : "text";
  const max = await sqlOne<{ n: string }>("select coalesce(max(sort_order), 0)::text as n from quote_columns");
  const row = await sqlOne<{ id: number }>(
    `insert into quote_columns (key, name, kind, options, builtin, visible, customer_visible, locked, sort_order)
     values ($1,$2,$3,$4,false,true,$5,false,$6) returning id`,
    [`custom_${Date.now()}`, name, kind, JSON.stringify(input.options ?? []), Boolean(input.customer_visible), Number(max?.n ?? 0) + 1],
  );
  if (!row) throw new Error("创建自定义列失败");
  await sql("update quote_columns set key = $2 where id = $1", [row.id, `custom_${row.id}`]);
  const saved = await sqlOne<Record<string, unknown>>("select * from quote_columns where id = $1", [row.id]);
  if (!saved) throw new Error("创建自定义列失败");
  return mapColumn(saved);
}

export async function updateQuoteColumn(
  id: number,
  input: Partial<{ name: string; kind: string; options: string[]; visible: boolean; customer_visible: boolean; sort_order: number }>,
): Promise<QuoteColumn> {
  const current = await sqlOne<Record<string, unknown>>("select * from quote_columns where id = $1", [id]);
  if (!current) throw new Error("列不存在");
  const column = mapColumn(current);
  const name = input.name?.trim() || column.name;
  const kind = column.builtin ? column.kind : ["text", "number", "date", "select"].includes(input.kind ?? "") ? input.kind! : column.kind;
  const visible = column.locked ? true : input.visible ?? column.visible;
  await sql(
    `update quote_columns set name=$2, kind=$3, options=$4, visible=$5, customer_visible=$6, sort_order=$7 where id=$1`,
    [
      id,
      name,
      kind,
      JSON.stringify(input.options ?? column.options),
      visible,
      input.customer_visible ?? column.customer_visible,
      input.sort_order ?? column.sort_order,
    ],
  );
  const saved = await sqlOne<Record<string, unknown>>("select * from quote_columns where id = $1", [id]);
  if (!saved) throw new Error("列不存在");
  return mapColumn(saved);
}

export async function reorderQuoteColumns(ids: number[]): Promise<QuoteColumn[]> {
  for (const [index, id] of ids.entries()) {
    await sql("update quote_columns set sort_order = $2 where id = $1", [id, index + 1]);
  }
  return listQuoteColumns();
}

export async function deleteQuoteColumn(id: number): Promise<void> {
  const current = await sqlOne<{ builtin: boolean }>("select builtin from quote_columns where id = $1", [id]);
  if (!current) throw new Error("列不存在");
  if (current.builtin) throw new Error("内置列不能删除，可以隐藏");
  await sql("delete from quote_columns where id = $1", [id]);
}

export async function customerVisibleCustomColumns(): Promise<QuoteColumn[]> {
  const columns = await listQuoteColumns();
  return columns.filter((column) => !column.builtin && column.customer_visible);
}
