import { num, round2, sql, sqlOne } from "./db";
import { shanghaiDay } from "./format";
import type { SupplierPayable } from "./types";

function mapPayable(row: Record<string, unknown>): SupplierPayable {
  const itemsAmount = round2(num(row.items_amount));
  const paid = round2(num(row.paid_amount));
  return {
    id: `${num(row.sales_order_id)}-${num(row.supplier_id)}`,
    sales_order_id: num(row.sales_order_id),
    order_no: String(row.order_no ?? ""),
    buyer_name: String(row.buyer_name ?? ""),
    customer_name: String(row.customer_name ?? ""),
    supplier_id: num(row.supplier_id),
    supplier_name: String(row.supplier_name ?? ""),
    order_date: shanghaiDay(row.order_date instanceof Date ? row.order_date : String(row.order_date ?? "")),
    items_amount: itemsAmount,
    paid_amount: paid,
    unpaid_amount: round2(Math.max(0, itemsAmount - paid)),
    invoice_status: String(row.invoice_status ?? "未收票"),
  };
}

const payableSelect = `
  select so.id as sales_order_id, so.order_no, so.buyer_name, so.order_date, c.name as customer_name,
         s.id as supplier_id, s.name as supplier_name,
         coalesce(sum(i.quantity * i.purchase_price), 0) as items_amount,
         coalesce((
           select sum(p.amount) from payments p
           where p.direction = 'payable'
             and p.supplier_id = s.id
             and (
               p.sales_order_id = so.id
               or p.purchase_order_id in (select po.id from purchase_orders po where po.sales_order_id = so.id and po.supplier_id = s.id)
             )
         ), 0) as paid_amount,
         coalesce(sa.invoice_status, '未收票') as invoice_status
  from order_items i
  join sales_orders so on so.id = i.sales_order_id
  join customers c on c.id = so.customer_id
  join suppliers s on s.id = i.selected_supplier_id
  left join supplier_accounts sa on sa.sales_order_id = so.id and sa.supplier_id = s.id
`;

export async function listSupplierPayables(filter?: { salesOrderId?: number; supplierId?: number }): Promise<SupplierPayable[]> {
  const clauses = ["i.selected_supplier_id is not null"];
  const params: unknown[] = [];
  if (filter?.salesOrderId) {
    params.push(filter.salesOrderId);
    clauses.push(`so.id = $${params.length}`);
  }
  if (filter?.supplierId) {
    params.push(filter.supplierId);
    clauses.push(`s.id = $${params.length}`);
  }
  const rows = await sql<Record<string, unknown>>(
    `${payableSelect}
     where ${clauses.join(" and ")}
     group by so.id, so.order_no, so.buyer_name, so.order_date, c.name, s.id, s.name, sa.invoice_status
     order by so.id desc, s.name`,
    params,
  );
  return rows.map(mapPayable);
}

export async function updateSupplierInvoice(salesOrderId: number, supplierId: number, invoiceStatus: string): Promise<SupplierPayable> {
  await sql(
    `insert into supplier_accounts (sales_order_id, supplier_id, invoice_status)
     values ($1, $2, $3)
     on conflict (sales_order_id, supplier_id) do update set invoice_status = excluded.invoice_status`,
    [salesOrderId, supplierId, invoiceStatus],
  );
  const rows = await listSupplierPayables({ salesOrderId, supplierId });
  if (!rows[0]) throw new Error("没有找到该供应商的应付");
  return rows[0];
}

export async function payableBalance(salesOrderId: number, supplierId: number): Promise<number> {
  const row = await sqlOne<{ amount: string; paid: string }>(
    `select coalesce(sum(quantity * purchase_price), 0)::text as amount,
            coalesce((
              select sum(p.amount) from payments p
              where p.direction = 'payable' and p.supplier_id = $2
                and (p.sales_order_id = $1 or p.purchase_order_id in (
                  select po.id from purchase_orders po where po.sales_order_id = $1 and po.supplier_id = $2
                ))
            ), 0)::text as paid
     from order_items
     where sales_order_id = $1 and selected_supplier_id = $2`,
    [salesOrderId, supplierId],
  );
  return round2(num(row?.amount) - num(row?.paid));
}
