import { num, round2, sql, sqlOne } from "./db";
import { shanghaiDay } from "./format";
import { fuzzyMatch } from "./fuzzy";
import type { ReconcileLine } from "./types";

export type ReconcileFilter = {
  side: "customer" | "supplier";
  customerId?: number;
  supplierId?: number;
  from?: string;
  to?: string;
  status?: string;
  q?: string;
  limit?: number;
  offset?: number;
};

function mapLine(row: Record<string, unknown>, side: "customer" | "supplier"): ReconcileLine {
  const quantity = num(row.quantity);
  const price = side === "customer" ? num(row.customer_price) : num(row.purchase_price);
  const reconciled = side === "customer" ? Boolean(row.customer_reconciled) : Boolean(row.supplier_reconciled);
  return {
    id: num(row.id),
    sales_order_id: num(row.sales_order_id),
    order_date: shanghaiDay(row.order_date instanceof Date ? row.order_date : String(row.order_date ?? row.created_at ?? "")),
    order_no: String(row.order_no ?? ""),
    customer_id: num(row.customer_id),
    customer_name: String(row.customer_name ?? ""),
    buyer_name: String(row.buyer_name ?? ""),
    supplier_id: row.supplier_id ? num(row.supplier_id) : null,
    supplier_name: String(row.supplier_name ?? ""),
    product_name: String(row.product_name ?? ""),
    spec: String(row.spec ?? ""),
    unit: String(row.unit ?? ""),
    quantity,
    delivered_qty: num(row.delivered_qty),
    unit_price: price,
    amount: round2(quantity * price),
    item_notes: String(row.item_notes ?? ""),
    reconciled,
    reconciled_at: row.reconciled_at ? String(row.reconciled_at) : null,
  };
}

export async function listReconcileLines(filter: ReconcileFilter): Promise<ReconcileLine[]> {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filter.side === "supplier") clauses.push("i.selected_supplier_id is not null");
  if (filter.customerId) {
    params.push(filter.customerId);
    clauses.push(`so.customer_id=$${params.length}`);
  }
  if (filter.supplierId) {
    params.push(filter.supplierId);
    clauses.push(`i.selected_supplier_id=$${params.length}`);
  }
  if (filter.from) {
    params.push(filter.from);
    clauses.push(`coalesce(so.order_date, so.created_at::date) >= $${params.length}::date`);
  }
  if (filter.to) {
    params.push(filter.to);
    clauses.push(`coalesce(so.order_date, so.created_at::date) <= $${params.length}::date`);
  }
  if (filter.status === "未对账") {
    clauses.push(filter.side === "customer" ? "i.customer_reconciled = false" : "i.supplier_reconciled = false");
  } else if (filter.status === "已对账") {
    clauses.push(filter.side === "customer" ? "i.customer_reconciled = true" : "i.supplier_reconciled = true");
  }
  const where = clauses.length ? ` where ${clauses.join(" and ")}` : "";
  const useSqlLimit = Boolean(filter.limit && filter.limit > 0 && !filter.q?.trim());
  let limitSql = "";
  if (useSqlLimit) {
    params.push(filter.limit);
    limitSql += ` limit $${params.length}`;
    if (filter.offset && filter.offset > 0) {
      params.push(filter.offset);
      limitSql += ` offset $${params.length}`;
    }
  }
  const rows = await sql<Record<string, unknown>>(
    `select i.id, i.sales_order_id, i.product_name, i.spec, i.unit, i.quantity, i.customer_price, i.purchase_price, i.item_notes,
            i.customer_reconciled, i.customer_reconciled_at, i.supplier_reconciled, i.supplier_reconciled_at,
            so.order_no, so.order_date, so.created_at, so.customer_id, so.buyer_name,
            c.name as customer_name, i.selected_supplier_id as supplier_id, s.name as supplier_name,
            coalesce(d.delivered_qty, 0) as delivered_qty
     from order_items i
     join sales_orders so on so.id = i.sales_order_id
     join customers c on c.id = so.customer_id
     left join suppliers s on s.id = i.selected_supplier_id
     left join (
       select dni.order_item_id, coalesce(sum(dni.quantity),0) as delivered_qty
       from delivery_note_items dni
       join delivery_notes dn on dn.id = dni.delivery_note_id
       where dn.status in ('送货中','已签收') and dni.order_item_id is not null
       group by dni.order_item_id
     ) d on d.order_item_id = i.id
     ${where}
     order by so.order_date desc nulls last, so.id desc, i.sort_order, i.id${limitSql}`,
    params,
  );
  return rows
    .map((row) => mapLine({
      ...row,
      reconciled_at: filter.side === "customer" ? row.customer_reconciled_at : row.supplier_reconciled_at,
    }, filter.side))
    .filter((line) => {
      if (!filter.q?.trim()) return true;
      const hay = `${line.order_no} ${line.customer_name} ${line.buyer_name} ${line.supplier_name} ${line.product_name} ${line.spec} ${line.item_notes}`;
      return fuzzyMatch(hay, filter.q);
    });
}

export async function summarizeReconcileFilter(filter: ReconcileFilter) {
  if (filter.q?.trim()) return summarizeReconcile(await listReconcileLines({ ...filter, limit: undefined, offset: undefined }));
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filter.side === "supplier") clauses.push("i.selected_supplier_id is not null");
  if (filter.customerId) {
    params.push(filter.customerId);
    clauses.push(`so.customer_id=$${params.length}`);
  }
  if (filter.supplierId) {
    params.push(filter.supplierId);
    clauses.push(`i.selected_supplier_id=$${params.length}`);
  }
  if (filter.from) {
    params.push(filter.from);
    clauses.push(`coalesce(so.order_date, so.created_at::date) >= $${params.length}::date`);
  }
  if (filter.to) {
    params.push(filter.to);
    clauses.push(`coalesce(so.order_date, so.created_at::date) <= $${params.length}::date`);
  }
  const reconciledCol = filter.side === "customer" ? "i.customer_reconciled" : "i.supplier_reconciled";
  if (filter.status === "未对账") clauses.push(`${reconciledCol} = false`);
  else if (filter.status === "已对账") clauses.push(`${reconciledCol} = true`);
  const where = clauses.length ? ` where ${clauses.join(" and ")}` : "";
  const price = filter.side === "customer" ? "i.customer_price" : "i.purchase_price";
  const row = await sqlOne<{ line_count: string; total_qty: string; total_amount: string; reconciled_amount: string }>(
    `select count(*)::text as line_count,
            coalesce(sum(i.quantity),0)::text as total_qty,
            coalesce(sum(i.quantity * ${price}),0)::text as total_amount,
            coalesce(sum(case when ${reconciledCol} then i.quantity * ${price} else 0 end),0)::text as reconciled_amount
     from order_items i
     join sales_orders so on so.id = i.sales_order_id
     ${where}`,
    params,
  );
  const total_amount = round2(num(row?.total_amount));
  const reconciled_amount = round2(num(row?.reconciled_amount));
  return {
    line_count: Number(row?.line_count ?? 0),
    total_qty: round2(num(row?.total_qty)),
    total_amount,
    reconciled_amount,
    open_amount: round2(total_amount - reconciled_amount),
  };
}

export function summarizeReconcile(lines: ReconcileLine[]) {
  const reconciled = lines.filter((line) => line.reconciled);
  const open = lines.filter((line) => !line.reconciled);
  return {
    line_count: lines.length,
    total_qty: round2(lines.reduce((sum, line) => sum + line.quantity, 0)),
    total_amount: round2(lines.reduce((sum, line) => sum + line.amount, 0)),
    reconciled_amount: round2(reconciled.reduce((sum, line) => sum + line.amount, 0)),
    open_amount: round2(open.reduce((sum, line) => sum + line.amount, 0)),
  };
}

export async function setReconciled(side: "customer" | "supplier", ids: number[], reconciled: boolean): Promise<number> {
  const clean = ids.map(Number).filter((id) => id > 0);
  if (clean.length === 0) throw new Error("请先勾选明细");
  const placeholders = clean.map((_, index) => `$${index + 2}`).join(",");
  if (side === "customer") {
    await sql(
      `update order_items set customer_reconciled=$1, customer_reconciled_at=case when $1 then now() else null end
       where id in (${placeholders})`,
      [reconciled, ...clean],
    );
  } else {
    await sql(
      `update order_items set supplier_reconciled=$1, supplier_reconciled_at=case when $1 then now() else null end
       where selected_supplier_id is not null and id in (${placeholders})`,
      [reconciled, ...clean],
    );
  }
  return clean.length;
}

export function reconcileCsv(side: "customer" | "supplier", title: string, range: string, lines: ReconcileLine[]): string {
  const header = side === "customer"
    ? ["订单日期", "订单号", "客户", "客户采购", "品名", "型号", "单位", "数量", "已送数", "销售单价", "应收小计", "对账状态"]
    : ["订单日期", "订单号", "供应商", "品名", "型号", "单位", "数量", "采购单价", "应付小计", "对账状态"];
  const rows = lines.map((line) => side === "customer"
    ? [line.order_date, line.order_no, line.customer_name, line.buyer_name, line.product_name, line.spec, line.unit, line.quantity, line.delivered_qty, line.unit_price, line.amount, line.reconciled ? "已对账" : "未对账"]
    : [line.order_date, line.order_no, line.supplier_name, line.product_name, line.spec, line.unit, line.quantity, line.unit_price, line.amount, line.reconciled ? "已对账" : "未对账"]);
  const total = summarizeReconcile(lines);
  const totalRow = side === "customer"
    ? ["合计", "", "", "", "", "", "", total.total_qty, "", "", total.total_amount, ""]
    : ["合计", "", "", "", "", "", total.total_qty, "", total.total_amount, ""];
  const body = [
    [title],
    [range],
    header,
    ...rows,
    totalRow,
  ];
  return `\uFEFF${body.map((row) => row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(",")).join("\n")}`;
}
