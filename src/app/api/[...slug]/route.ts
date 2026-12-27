import { fail, guard, json, jsonMaster, publicErrorMessage, readJson } from "@/lib/auth";
import {
  addPayment,
  addReceipt,
  clearDemoData,
  deleteCustomer,
  deleteSupplier,
  getDashboard,
  getPurchaseOrder,
  getSalesOrder,
  getSettings,
  listCustomers,
  listPurchaseOrders,
  listSalesOrders,
  listSuppliers,
  saveCustomer,
  saveSettings,
  saveSupplier,
  searchPriceHistory,
  suggestPrices,
  updatePurchaseOrder,
  updateSalesInvoice,
} from "@/lib/repo";
import {
  createOrder,
  createPurchaseOrder,
  deleteOrder,
  generatePurchaseOrders,
  getOrder,
  listOrders,
  orderDeletePreview,
  updateOrder,
  type OrderInput,
} from "@/lib/orders";
import { listBuyerNames, suggestItems } from "@/lib/order-search";
import { listSupplierPayables, updateSupplierInvoice } from "@/lib/payables";
import {
  cancelDeliveryNote,
  createDeliveryNote,
  getDeliveryNote,
  getOrderProgress,
  listDeliveryNotes,
  matchHistoryPrices,
  updateDeliveryNote,
} from "@/lib/delivery";
import {
  createQuoteColumn,
  deleteQuoteColumn,
  listQuoteColumns,
  reorderQuoteColumns,
  updateQuoteColumn,
} from "@/lib/columns";
import type { ColumnMap, SheetPreview } from "@/lib/sheet";
import { shanghaiDay } from "@/lib/format";
import {
  inventorySummary,
  listInventory,
  listInventoryLookup,
  listMovements,
  moveInventory,
  saveInventoryItem,
} from "@/lib/inventory";
import { listReconcileLines, reconcileCsv, setReconciled, summarizeReconcile, summarizeReconcileFilter, type ReconcileFilter } from "@/lib/reconcile";
import type { Customer, Settings, Supplier } from "@/lib/types";

export const dynamic = "force-dynamic";

async function sheet() {
  return import("@/lib/sheet");
}

type Ctx = { params: Promise<{ slug: string[] }> };

async function handle(request: Request, slug: string[], method: string): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  const [a, b, c] = slug;
  const url = new URL(request.url);

  try {
    if (a === "dashboard" && method === "GET") return json(await getDashboard());

    if (a === "customers" && !b && method === "GET") return jsonMaster(await listCustomers());
    if (a === "customers" && !b && method === "POST") {
      return json(await saveCustomer(await readJson<Customer>(request)));
    }
    if (a === "customers" && b && method === "PATCH") {
      const body = await readJson<Customer>(request);
      return json(await saveCustomer({ ...body, id: Number(b) }));
    }
    if (a === "customers" && b && method === "DELETE") {
      await deleteCustomer(Number(b));
      return json({ ok: true });
    }

    if (a === "suppliers" && !b && method === "GET") return jsonMaster(await listSuppliers());
    if (a === "suppliers" && !b && method === "POST") {
      return json(await saveSupplier(await readJson<Supplier>(request)));
    }
    if (a === "suppliers" && b && method === "PATCH") {
      const body = await readJson<Supplier>(request);
      return json(await saveSupplier({ ...body, id: Number(b) }));
    }
    if (a === "suppliers" && b && method === "DELETE") {
      await deleteSupplier(Number(b));
      return json({ ok: true });
    }

    if (a === "quote-columns" && !b && method === "GET") return jsonMaster(await listQuoteColumns());
    if (a === "quote-columns" && !b && method === "POST") {
      return json(await createQuoteColumn(await readJson(request)));
    }
    if (a === "quote-columns" && b === "reorder" && method === "POST") {
      const body = await readJson<{ ids: number[] }>(request);
      return json(await reorderQuoteColumns(body.ids ?? []));
    }
    if (a === "quote-columns" && b && method === "PATCH") {
      return json(await updateQuoteColumn(Number(b), await readJson(request)));
    }
    if (a === "quote-columns" && b && method === "DELETE") {
      await deleteQuoteColumn(Number(b));
      return json({ ok: true });
    }

    if (a === "orders" && b === "template" && method === "GET") {
      return fileResponse(await (await sheet()).templateWorkbook(), "订单明细模板.xlsx");
    }
    if (a === "orders" && b === "preview" && method === "POST") {
      const preview = await readPreview(request);
      const columns = (await listQuoteColumns()).filter((column) => !column.builtin);
      return json({ ...preview, map: (await sheet()).detectColumnMap(preview.headers, columns), custom_columns: columns });
    }
    if (a === "orders" && b === "apply-map" && method === "POST") {
      const body = await readJson<{ preview: SheetPreview; map: ColumnMap }>(request);
      return json((await sheet()).applyColumnMap(body.preview, body.map));
    }
    if (a === "orders" && !b && method === "GET") {
      return json(await listOrders({
        q: url.searchParams.get("q") ?? "",
        customerId: Number(url.searchParams.get("customer_id") || 0) || undefined,
        status: url.searchParams.get("status") || undefined,
        deliverableOnly: url.searchParams.get("deliverable_only") === "true",
        limit: Number(url.searchParams.get("limit") || 0) || undefined,
        offset: Number(url.searchParams.get("offset") || 0) || undefined,
      }));
    }
    if (a === "orders" && !b && method === "POST") {
      return json(await createOrder(await readJson<OrderInput>(request)));
    }
    if (a === "orders" && b === "buyers" && method === "GET") {
      return json(await listBuyerNames(Number(url.searchParams.get("customer_id") || 0)));
    }
    if (a === "orders" && b && c === "delete-preview" && method === "GET") {
      return json(await orderDeletePreview(Number(b)));
    }
    if (a === "orders" && b && !c && method === "GET") {
      const order = await getOrder(Number(b));
      return order ? json(order) : fail("订单不存在", 404);
    }
    if (a === "orders" && b && !c && method === "PATCH") {
      return json(await updateOrder(Number(b), await readJson<OrderInput>(request)));
    }
    if (a === "orders" && b && !c && method === "DELETE") {
      return json(await deleteOrder(Number(b)));
    }
    if (a === "orders" && b && c === "generate-pos" && method === "POST") {
      return json(await generatePurchaseOrders(Number(b)));
    }
    if (a === "item-suggestions" && method === "GET") {
      return json(await suggestItems(url.searchParams.get("q") ?? ""));
    }

    if (a === "inventory" && b === "summary" && method === "GET") return json(await inventorySummary());
    if (a === "inventory" && b === "lookup" && method === "GET") return json(await listInventoryLookup());
    if (a === "inventory" && b === "movements" && method === "GET") {
      const itemId = Number(url.searchParams.get("item_id") || 0) || undefined;
      return json(await listMovements(itemId));
    }
    if (a === "inventory" && !b && method === "GET") {
      return json(await listInventory(url.searchParams.get("q") ?? "", url.searchParams.get("low") === "1"));
    }
    if (a === "inventory" && !b && method === "POST") {
      return json(await saveInventoryItem(await readJson(request)));
    }
    if (a === "inventory" && b && c === "move" && method === "POST") {
      const body = await readJson<{ type: "in" | "out" | "adjust"; quantity: number; unit_cost?: number; note?: string }>(request);
      return json(await moveInventory({ item_id: Number(b), ...body }));
    }
    if (a === "inventory" && b && !c && method === "PATCH") {
      const body = await readJson<Parameters<typeof saveInventoryItem>[0]>(request);
      return json(await saveInventoryItem({ ...body, id: Number(b) }));
    }

    if (a === "purchases" && !b && method === "GET") {
      return json(await listPurchaseOrders({
        salesOrderId: Number(url.searchParams.get("sales_order_id") || 0) || undefined,
        supplierId: Number(url.searchParams.get("supplier_id") || 0) || undefined,
        status: url.searchParams.get("status") || undefined,
      }));
    }
    if (a === "purchases" && !b && method === "POST") {
      return json(await createPurchaseOrder(await readJson(request)));
    }
    if (a === "purchases" && b && !c && method === "GET") {
      const order = await getPurchaseOrder(Number(b));
      return order ? json(order) : fail("采购单不存在", 404);
    }
    if (a === "purchases" && b && !c && method === "PATCH") {
      return json(await updatePurchaseOrder(Number(b), await readJson(request)));
    }
    if (a === "purchases" && b && c === "export" && method === "GET") {
      const po = await getPurchaseOrder(Number(b));
      if (!po) return fail("采购单不存在", 404);
      const columns = (await listQuoteColumns()).filter((column) => !column.builtin && column.visible);
      const order = await getOrder(po.sales_order_id);
      const byId = new Map((order?.items ?? []).map((item) => [item.id, item]));
      const file = await (await sheet()).purchaseOrderWorkbook({
        po_no: po.po_no,
        supplier_name: po.supplier_name,
        order_no: po.order_no,
        project_name: po.project_name,
        delivery_mode: po.delivery_mode,
        custom_columns: columns.map((column) => column.name),
        items: (po.items ?? []).map((item) => {
          const source = item.order_item_id ? byId.get(item.order_item_id) : undefined;
          return {
            line_no: item.line_no,
            product_name: item.product_name,
            brand: item.brand,
            spec: item.spec,
            unit: item.unit,
            quantity: item.quantity,
            unit_price: item.unit_price,
            amount: item.amount,
            custom: columns.map((column) => source?.custom_values?.[String(column.id)] ?? ""),
          };
        }),
        freight_cost: po.freight_cost,
        misc_cost: po.misc_cost,
        payable_amount: po.payable_amount,
      });
      return fileResponse(file, `${po.po_no}-采购单.xlsx`);
    }

    if (a === "deliveries" && !b && method === "GET") {
      const notes = await listDeliveryNotes({
        salesOrderId: Number(url.searchParams.get("sales_order_id") || 0) || undefined,
        customerId: Number(url.searchParams.get("customer_id") || 0) || undefined,
        status: url.searchParams.get("status") || undefined,
        q: url.searchParams.get("q") ?? "",
      });
      const limit = Number(url.searchParams.get("limit") || 0);
      const offset = Number(url.searchParams.get("offset") || 0);
      return json(limit > 0 ? notes.slice(offset, offset + limit) : notes);
    }
    if (a === "deliveries" && b === "progress" && method === "GET") {
      const salesOrderId = Number(url.searchParams.get("sales_order_id"));
      return json(await getOrderProgress(salesOrderId));
    }
    if (a === "deliveries" && !b && method === "POST") {
      return json(await createDeliveryNote(await readJson(request)));
    }
    if (a === "deliveries" && b && !c && method === "GET") {
      const note = await getDeliveryNote(Number(b));
      return note ? json(note) : fail("送货单不存在", 404);
    }
    if (a === "deliveries" && b && !c && method === "PATCH") {
      return json(await updateDeliveryNote(Number(b), await readJson(request)));
    }
    if (a === "deliveries" && b && !c && method === "DELETE") {
      return json(await cancelDeliveryNote(Number(b)));
    }
    if (a === "deliveries" && b && c === "cancel" && method === "POST") {
      return json(await cancelDeliveryNote(Number(b)));
    }
    if (a === "deliveries" && b && c === "export" && method === "GET") {
      const note = await getDeliveryNote(Number(b));
      if (!note) return fail("送货单不存在", 404);
      const file = await (await sheet()).deliveryNoteWorkbook({
        dn_no: note.dn_no,
        customer_name: note.customer_name,
        order_no: note.order_no,
        buyer_name: note.buyer_name,
        project_name: note.order_no,
        delivery_mode: note.delivery_mode,
        tracking_no: note.tracking_no,
        delivery_date: note.delivery_date,
        receiver: note.receiver,
        items: note.items ?? [],
      });
      return fileResponse(file, `${note.dn_no}-送货单.xlsx`);
    }

    if (a === "finance" && b === "lines" && c === "export" && method === "GET") {
      const filter = readReconcileFilter(url);
      const lines = await listReconcileLines(filter);
      const format = url.searchParams.get("format") === "csv" ? "csv" : "xlsx";
      const party = await reconcileParty(filter);
      const range = `${filter.from || "不限"} 至 ${filter.to || "不限"}`;
      const title = filter.side === "customer" ? "客户应收明细对账单" : "供应商应付明细对账单";
      if (format === "csv") {
        return csvResponse(reconcileCsv(filter.side, title, `${party} · ${range}`, lines), `${title}.csv`);
      }
      const summary = summarizeReconcile(lines);
      const headers = filter.side === "customer"
        ? ["订单日期", "订单号", "客户", "客户采购", "品名", "型号", "单位", "数量", "已送数", "销售单价", "应收小计", "对账状态"]
        : ["订单日期", "订单号", "供应商", "品名", "型号", "单位", "数量", "采购单价", "应付小计", "对账状态"];
      const rows = lines.map((line) => filter.side === "customer"
        ? [line.order_date, line.order_no, line.customer_name, line.buyer_name, line.product_name, line.spec, line.unit, line.quantity, line.delivered_qty, line.unit_price, line.amount, line.reconciled ? "已对账" : "未对账"]
        : [line.order_date, line.order_no, line.supplier_name, line.product_name, line.spec, line.unit, line.quantity, line.unit_price, line.amount, line.reconciled ? "已对账" : "未对账"]);
      const total = filter.side === "customer"
        ? ["合计", "", "", "", "", "", "", summary.total_qty, "", "", summary.total_amount, ""]
        : ["合计", "", "", "", "", "", summary.total_qty, "", summary.total_amount, ""];
      const file = await (await sheet()).lineStatementWorkbook({
        title,
        party_label: filter.side === "customer" ? "客户" : "供应商",
        party_name: party,
        range,
        headers,
        rows,
        total,
      });
      return fileResponse(file, `${title}.xlsx`);
    }
    if (a === "finance" && b === "lines" && method === "GET") {
      const filter = readReconcileFilter(url);
      const limit = Number(url.searchParams.get("limit") || 0);
      const offset = Number(url.searchParams.get("offset") || 0);
      if (limit > 0) {
        const [lines, summary] = await Promise.all([
          listReconcileLines({ ...filter, limit, offset }),
          summarizeReconcileFilter(filter),
        ]);
        return json({ lines, summary, total: summary.line_count });
      }
      const lines = await listReconcileLines(filter);
      return json({ lines, summary: summarizeReconcile(lines), total: lines.length });
    }
    if (a === "finance" && b === "reconcile" && method === "PATCH") {
      const body = await readJson<{ side: "customer" | "supplier"; ids: number[]; reconciled: boolean }>(request);
      if (body.side !== "customer" && body.side !== "supplier") throw new Error("对账类型无效");
      return json({ ok: true, count: await setReconciled(body.side, body.ids ?? [], Boolean(body.reconciled)) });
    }
    if (a === "finance" && !b && method === "GET") {
      return json({
        sales: await listSalesOrders(),
        payables: await listSupplierPayables(),
      });
    }
    if (a === "finance" && b === "payables" && method === "PATCH") {
      const body = await readJson<{ sales_order_id: number; supplier_id: number; invoice_status: string }>(request);
      return json(await updateSupplierInvoice(Number(body.sales_order_id), Number(body.supplier_id), body.invoice_status));
    }
    if (a === "finance" && b === "customer-statement" && method === "GET") {
      const customerId = Number(url.searchParams.get("customer_id") || 0);
      const from = url.searchParams.get("from") || "";
      const to = url.searchParams.get("to") || "";
      const sales = (await listSalesOrders()).filter((order) => {
        if (customerId && order.customer_id !== customerId) return false;
        const day = order.order_date || shanghaiDay(order.created_at);
        if (from && day < from) return false;
        if (to && day > to) return false;
        return true;
      });
      const customer = (await listCustomers()).find((row) => row.id === customerId);
      const notes = [];
      for (const order of sales) {
        const detail = await getSalesOrder(order.id);
        for (const summary of (detail?.delivery_notes ?? []) as Array<{ id: number; status: string }>) {
          if (summary.status !== "已签收") continue;
          const note = await getDeliveryNote(summary.id);
          if (!note) continue;
          notes.push({
            dn_no: note.dn_no,
            order_no: order.order_no,
            delivery_date: note.delivery_date ?? "",
            status: note.status,
            amount: (note.items ?? []).reduce((sum, item) => sum + item.quantity * item.customer_price, 0),
          });
        }
      }
      const file = await (await sheet()).customerStatementWorkbook({
        customer_name: customer?.name || "全部客户",
        rows: sales.map((order) => ({
          order_no: order.order_no,
          buyer_name: order.buyer_name ?? "",
          order_date: order.order_date ?? "",
          amount: order.amount,
          delivered_amount: order.delivered_amount ?? 0,
          received_amount: order.received_amount,
          unpaid: order.unpaid_receivable ?? 0,
          invoice_status: order.invoice_status,
        })),
        notes,
      });
      return fileResponse(file, "客户对账单.xlsx");
    }
    if (a === "finance" && b === "supplier-statement" && method === "GET") {
      const supplierId = Number(url.searchParams.get("supplier_id") || 0);
      const from = url.searchParams.get("from") || "";
      const to = url.searchParams.get("to") || "";
      const rows = (await listSupplierPayables({ supplierId: supplierId || undefined })).filter((row) => {
        const day = row.order_date;
        if (from && day < from) return false;
        if (to && day > to) return false;
        return true;
      });
      const supplier = (await listSuppliers()).find((row) => row.id === supplierId);
      const file = await (await sheet()).supplierStatementWorkbook({
        supplier_name: supplier?.name || "全部供应商",
        rows: rows.map((row) => ({
          order_no: row.order_no,
          buyer_name: row.buyer_name,
          customer_name: row.customer_name,
          items_amount: row.items_amount,
          paid_amount: row.paid_amount,
          unpaid: row.unpaid_amount,
          invoice_status: row.invoice_status,
        })),
      });
      return fileResponse(file, "供应商对账单.xlsx");
    }
    if (a === "finance" && b && method === "GET") {
      const order = await getSalesOrder(Number(b));
      return order ? json(order) : fail("订单不存在", 404);
    }
    if (a === "finance" && b && method === "PATCH") {
      const body = await readJson<{ invoice_status: string }>(request);
      return json(await updateSalesInvoice(Number(b), body.invoice_status));
    }

    if (a === "receipts" && method === "POST") {
      await addReceipt(await readJson(request));
      return json({ ok: true });
    }
    if (a === "payments" && method === "POST") {
      await addPayment(await readJson(request));
      return json({ ok: true });
    }

    if (a === "price-history" && b === "match" && method === "POST") {
      const body = await readJson<{ items: Array<{ product_name: string; spec: string; brand?: string }> }>(request);
      return json(await matchHistoryPrices(body.items ?? []));
    }
    if (a === "price-history" && method === "GET") {
      const q = url.searchParams.get("q") ?? "";
      const product = url.searchParams.get("product") ?? "";
      const spec = url.searchParams.get("spec") ?? "";
      if (product) return json(await suggestPrices(product, spec));
      return json(await searchPriceHistory(q));
    }

    if (a === "settings" && !b && method === "GET") return jsonMaster(await getSettings());
    if (a === "settings" && !b && method === "PATCH") {
      return json(await saveSettings(await readJson<Partial<Settings>>(request)));
    }
    if (a === "settings" && b === "clear-demo" && method === "POST") {
      await clearDemoData();
      return json({ ok: true });
    }

    return fail("接口不存在", 404);
  } catch (error) {
    return fail(publicErrorMessage(error), 400);
  }
}

async function readPreview(request: Request): Promise<SheetPreview> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new Error("请上传文件");
    if (file.size > 8_000_000) throw new Error("文件不能超过 8MB");
    const name = file.name.toLowerCase();
    if (name.endsWith(".csv") || name.endsWith(".txt")) return (await sheet()).previewTableText(await file.text());
    if (name.endsWith(".xlsx")) return (await sheet()).previewWorkbook(await file.arrayBuffer());
    if (name.endsWith(".xls")) throw new Error("请将 .xls 另存为 .xlsx 后再导入");
    throw new Error("仅支持 CSV 或 Excel 文件");
  }
  const body = await readJson<{ text?: string }>(request);
  const text = body.text ?? "";
  if (text.length > 500_000) throw new Error("粘贴内容过长");
  return (await sheet()).previewTableText(text);
}

function readReconcileFilter(url: URL): ReconcileFilter {
  const side = url.searchParams.get("side") === "supplier" ? "supplier" : "customer";
  return {
    side,
    customerId: Number(url.searchParams.get("customer_id") || 0) || undefined,
    supplierId: Number(url.searchParams.get("supplier_id") || 0) || undefined,
    from: url.searchParams.get("from") || undefined,
    to: url.searchParams.get("to") || undefined,
    status: url.searchParams.get("status") || undefined,
    q: url.searchParams.get("q") || undefined,
  };
}

async function reconcileParty(filter: ReconcileFilter): Promise<string> {
  if (filter.side === "customer") {
    if (!filter.customerId) return "全部客户";
    return (await listCustomers()).find((row) => row.id === filter.customerId)?.name || "全部客户";
  }
  if (!filter.supplierId) return "全部供应商";
  return (await listSuppliers()).find((row) => row.id === filter.supplierId)?.name || "全部供应商";
}

function fileResponse(file: Buffer, filename: string): Response {
  return new Response(new Uint8Array(file), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "cache-control": "private, no-store",
    },
  });
}

function csvResponse(text: string, filename: string): Response {
  return new Response(text, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "cache-control": "private, no-store",
    },
  });
}

export async function GET(request: Request, ctx: Ctx) {
  return handle(request, (await ctx.params).slug, "GET");
}
export async function POST(request: Request, ctx: Ctx) {
  return handle(request, (await ctx.params).slug, "POST");
}
export async function PATCH(request: Request, ctx: Ctx) {
  return handle(request, (await ctx.params).slug, "PATCH");
}
export async function DELETE(request: Request, ctx: Ctx) {
  return handle(request, (await ctx.params).slug, "DELETE");
}
