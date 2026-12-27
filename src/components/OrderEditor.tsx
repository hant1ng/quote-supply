"use client";

import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ColumnDrawer } from "@/components/ColumnSettings";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  CustomerCombobox,
  Dialog,
  Field,
  Input,
  ItemSuggestInput,
  NumberInput,
  PageHeader,
  PageSkeleton,
  SearchInput,
  Select,
  StatusBadge,
  SupplierCombobox,
  Textarea,
  TextSuggest,
  useToast,
} from "@/components/ui";
import { api } from "@/lib/client";
import { cachedApi, invalidateAfterMutation } from "@/lib/client-cache";
import { requiredToast, scrollToInvalid } from "@/lib/form-validate";
import { money, todayISO } from "@/lib/format";
import type { Customer, ItemSuggestion, OrderItem, QuoteColumn, SalesOrder, Supplier } from "@/lib/types";

type Preview = { headers: string[]; rows: string[][]; map: { custom?: Record<string, number> } & Record<string, number | Record<string, number> | undefined> };
type DeletePreview = { order_no: string; deliveries: number; items: number };
type StockLookup = { name: string; model: string; quantity: number; unit: string };

function stockKey(name: string, model: string) {
  return `${name.trim().toLowerCase()}||${model.trim().toLowerCase()}`;
}

const FIELDS: Array<[string, string]> = [
  ["line_no", "原序号"],
  ["product_name", "品名"],
  ["brand", "品牌"],
  ["spec", "规格型号"],
  ["unit", "单位"],
  ["quantity", "订货数量"],
  ["customer_price", "客户成交单价"],
  ["purchase_price", "采购单价"],
  ["item_notes", "备注"],
];

const emptyItem = (line = 1, etaId?: number, dueDate = ""): OrderItem => ({
  line_no: String(line),
  product_name: "",
  brand: "",
  spec: "",
  unit: "件",
  quantity: 1,
  item_notes: "",
  customer_price: 0,
  selected_supplier_id: null,
  purchase_price: 0,
  custom_values: etaId && dueDate ? { [String(etaId)]: dueDate } : {},
});

function findEtaColumn(columns: QuoteColumn[]) {
  return columns.find((column) => column.key === "custom_eta" || column.name === "预计交期" || column.name === "交期") ?? null;
}

function lineDueDate(item: OrderItem, etaId?: number) {
  if (!etaId) return "";
  return String(item.custom_values?.[String(etaId)] ?? "").trim();
}

function withDueDate(item: OrderItem, etaId: number, dueDate: string, overwrite: boolean): OrderItem {
  const current = lineDueDate(item, etaId);
  if (!overwrite && current) return item;
  return { ...item, custom_values: { ...(item.custom_values ?? {}), [String(etaId)]: dueDate } };
}

function rowHasContent(item: OrderItem, etaId?: number) {
  return Boolean(
    item.product_name.trim() ||
      item.brand.trim() ||
      item.spec.trim() ||
      item.item_notes.trim() ||
      item.selected_supplier_id ||
      item.customer_price > 0 ||
      item.purchase_price > 0 ||
      (item.quantity > 0 && item.quantity !== 1) ||
      Object.entries(item.custom_values ?? {}).some(([key, value]) => key !== String(etaId ?? "") && String(value ?? "").trim()),
  );
}

function applySuggestion(item: OrderItem, suggestion: ItemSuggestion): Partial<OrderItem> {
  const blank = !item.product_name.trim();
  return {
    product_name: suggestion.product_name,
    spec: suggestion.spec,
    brand: item.brand.trim() ? item.brand : suggestion.brand,
    unit: blank || !item.unit.trim() ? suggestion.unit || item.unit : item.unit,
    customer_price: item.customer_price > 0 ? item.customer_price : suggestion.customer_price,
    purchase_price: item.purchase_price > 0 ? item.purchase_price : suggestion.purchase_price,
    selected_supplier_id: item.selected_supplier_id ?? suggestion.supplier_id,
    stock_qty: suggestion.stock_qty ?? item.stock_qty ?? null,
  };
}

function DraftCell({
  value,
  numeric,
  date,
  invalid,
  className,
  ariaLabel,
  dataRow,
  dataCol,
  onCommit,
}: {
  value: string | number;
  numeric?: boolean;
  date?: boolean;
  invalid?: boolean;
  className: string;
  ariaLabel: string;
  dataRow: number;
  dataCol: number;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(String(value ?? ""));
  useEffect(() => { setDraft(String(value ?? "")); }, [value]);
  return (
    <input
      className={`${className}${invalid ? " invalid" : ""}`}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      type={numeric ? "number" : date ? "date" : "text"}
      value={draft}
      data-row={dataRow}
      data-col={dataCol}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => { if (draft !== String(value ?? "")) onCommit(draft); }}
      onKeyDown={(event) => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }}
    />
  );
}

const SheetRow = memo(function SheetRow({
  item,
  index,
  selected,
  suppliers,
  columns,
  onToggle,
  onChange,
  onSupplierCreated,
  stockQty,
  nameInvalid,
  qtyInvalid,
}: {
  item: OrderItem;
  index: number;
  selected: boolean;
  suppliers: Supplier[];
  columns: QuoteColumn[];
  onToggle: (index: number) => void;
  onChange: (index: number, patch: Partial<OrderItem>) => void;
  onSupplierCreated: (supplier: Supplier) => void;
  stockQty: number | null;
  nameInvalid?: boolean;
  qtyInvalid?: boolean;
}) {
  const sales = item.quantity * item.customer_price;
  const cost = item.quantity * item.purchase_price;
  return (
    <tr>
      <td>
        <input type="checkbox" checked={selected} aria-label={`选择第 ${index + 1} 行`} onChange={() => onToggle(index)} />
      </td>
      {columns.map((column, col) => {
        const customValue = item.custom_values?.[String(column.id)] ?? "";
        if (!column.builtin) {
          if (column.kind === "select") {
            return (
              <td key={column.id}>
                <select className="cell" aria-label={column.name} data-row={index} data-col={col} value={customValue} onChange={(e) => onChange(index, { custom_values: { ...(item.custom_values ?? {}), [String(column.id)]: e.target.value } })}>
                  <option value="">未选</option>
                  {column.options.map((option) => <option key={option}>{option}</option>)}
                </select>
              </td>
            );
          }
          return (
            <td key={column.id}>
              <DraftCell className={`cell ${column.kind === "date" ? "date" : column.kind === "number" ? "narrow" : ""}`} ariaLabel={column.name} numeric={column.kind === "number"} date={column.kind === "date"} value={customValue} dataRow={index} dataCol={col} onCommit={(next) => onChange(index, { custom_values: { ...(item.custom_values ?? {}), [String(column.id)]: next } })} />
            </td>
          );
        }
        if (column.key === "supplier") {
          return (
            <td key={column.id}>
              <SupplierCombobox
                suppliers={suppliers}
                value={item.selected_supplier_id}
                onChange={(id) => onChange(index, { selected_supplier_id: id })}
                onCreated={onSupplierCreated}
                ariaLabel="供应商"
                dataRow={index}
                dataCol={col}
                inputClassName="cell"
              />
            </td>
          );
        }
        if (column.key === "amount") return <td className="num" key={column.id}>{money(sales)}</td>;
        if (column.key === "purchase_amount") return <td className="num" key={column.id}>{money(cost)}</td>;
        if (column.key === "profit") return <td className="num" key={column.id}>{money(sales - cost)}</td>;
        if (column.key === "delivered_qty") return <td className="num" key={column.id}>{item.delivered_qty ?? 0}</td>;
        if (column.key === "remaining_qty") return <td className="num" key={column.id}>{item.remaining_qty ?? item.quantity}</td>;
        if (column.key === "markup_rate" || column.key === "margin") return <td key={column.id}>—</td>;
        if (column.key === "product_name" || column.key === "spec") {
          return (
            <td key={column.id}>
              <ItemSuggestInput
                className="cell wide"
                ariaLabel={column.name}
                invalid={column.key === "product_name" ? nameInvalid : false}
                value={column.key === "product_name" ? item.product_name : item.spec}
                dataRow={index}
                dataCol={col}
                onChange={(value) => onChange(index, { [column.key]: value })}
                onPick={(suggestion) => onChange(index, applySuggestion(item, suggestion))}
              />
              {column.key === "product_name" && nameInvalid ? <p className="mt-1 text-xs text-danger-text">请填写品名</p> : null}
              {column.key === "product_name" && stockQty != null ? (
                <Badge tone={stockQty <= 0 ? "warning" : "info"} className="mt-1">库存 {stockQty}</Badge>
              ) : null}
            </td>
          );
        }
        const numeric = column.key === "quantity" || column.key === "purchase_price" || column.key === "customer_price";
        const value = column.key === "quantity" ? item.quantity : column.key === "purchase_price" ? item.purchase_price : column.key === "customer_price" ? item.customer_price : column.key === "line_no" ? item.line_no : column.key === "brand" ? item.brand : column.key === "unit" ? item.unit : item.item_notes;
        return (
          <td key={column.id}>
            <DraftCell
              className={`cell ${column.key === "item_notes" ? "wide" : numeric ? "narrow" : ""}`}
              ariaLabel={column.name}
              numeric={numeric}
              invalid={column.key === "quantity" ? qtyInvalid : false}
              value={value}
              dataRow={index}
              dataCol={col}
              onCommit={(next) => {
                if (column.key === "quantity") onChange(index, { quantity: Number(next) });
                else if (column.key === "purchase_price") onChange(index, { purchase_price: Number(next) });
                else if (column.key === "customer_price") onChange(index, { customer_price: Number(next) });
                else onChange(index, { [column.key]: next });
              }}
            />
            {column.key === "quantity" && qtyInvalid ? <p className="mt-1 text-xs text-danger-text">数量需大于 0</p> : null}
          </td>
        );
      })}
    </tr>
  );
});

export function OrderEditor({ orderId }: { orderId?: number }) {
  const router = useRouter();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [order, setOrder] = useState<SalesOrder | null>(null);
  const [customerId, setCustomerId] = useState(0);
  const [orderNo, setOrderNo] = useState("");
  const [buyerName, setBuyerName] = useState("");
  const [buyerOptions, setBuyerOptions] = useState<string[]>([]);
  const [orderDate, setOrderDate] = useState(todayISO());
  const [requiredDate, setRequiredDate] = useState("");
  const [taxIncluded, setTaxIncluded] = useState(true);
  const [taxRate, setTaxRate] = useState(0.13);
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<OrderItem[]>([emptyItem()]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("全部");
  const [selected, setSelected] = useState<number[]>([]);
  const [bulkSupplier, setBulkSupplier] = useState(0);
  const [bulkPrice, setBulkPrice] = useState("");
  const [columns, setColumns] = useState<QuoteColumn[]>([]);
  const [columnOpen, setColumnOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [importMode, setImportMode] = useState<"append" | "replace">("append");
  const [paste, setPaste] = useState("");
  const [ready, setReady] = useState(!orderId);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmOrderDelete, setConfirmOrderDelete] = useState(false);
  const [deletePreview, setDeletePreview] = useState<DeletePreview | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [stockLookup, setStockLookup] = useState<StockLookup[]>([]);
  const [formErrors, setFormErrors] = useState<{ orderNo?: string; customer?: string }>({});
  const [lineErrors, setLineErrors] = useState<Record<number, { name?: boolean; qty?: boolean }>>({});
  const closeColumns = useCallback(() => setColumnOpen(false), []);
  const closePreview = useCallback(() => setPreview(null), []);
  const addSupplier = useCallback((supplier: Supplier) => {
    setSuppliers((prev) => (prev.some((item) => item.id === supplier.id) ? prev : [...prev, supplier]));
  }, []);

  useEffect(() => {
    Promise.all([cachedApi<Customer[]>("/api/customers"), cachedApi<Supplier[]>("/api/suppliers"), cachedApi<{ default_tax_rate: number }>("/api/settings"), cachedApi<QuoteColumn[]>("/api/quote-columns"), api<StockLookup[]>("/api/inventory/lookup")]).then(
      ([c, s, settings, columnRows, stockRows]) => {
        setCustomers(c);
        setSuppliers(s);
        setColumns(columnRows);
        setStockLookup(stockRows);
        if (!orderId) {
          setCustomerId(c[0]?.id ?? 0);
          setTaxRate(settings.default_tax_rate || 0.13);
        }
      },
    ).catch((err: Error) => toast.error(err.message));
  }, [orderId, toast]);

  useEffect(() => {
    if (!orderId) return;
    api<SalesOrder>(`/api/orders/${orderId}`).then((data) => {
      setOrder(data);
      setCustomerId(data.customer_id);
      setOrderNo(data.order_no);
      setBuyerName(data.buyer_name ?? "");
      setOrderDate(data.order_date ?? todayISO());
      setRequiredDate(data.required_date ?? "");
      setTaxIncluded(data.tax_included);
      setTaxRate(data.tax_rate);
      setNotes(data.notes ?? "");
      setItems(data.items?.length ? data.items : [emptyItem(1)]);
      setReady(true);
    }).catch((err: Error) => toast.error(err.message));
  }, [orderId, toast]);

  useEffect(() => {
    if (!customerId) {
      setBuyerOptions([]);
      return;
    }
    api<string[]>(`/api/orders/buyers?customer_id=${customerId}`).then(setBuyerOptions).catch(() => setBuyerOptions([]));
  }, [customerId]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => {
        const hay = `${item.line_no} ${item.product_name} ${item.brand} ${item.spec} ${item.item_notes} ${Object.values(item.custom_values ?? {}).join(" ")} ${item.selected_supplier_name ?? ""} ${suppliers.find((s) => s.id === item.selected_supplier_id)?.name ?? ""}`.toLowerCase();
        if (q && !hay.includes(q)) return false;
        if (statusFilter === "未填采购价") return item.purchase_price <= 0;
        if (statusFilter === "未选供应商") return !item.selected_supplier_id;
        if (statusFilter === "未送完") return (item.remaining_qty ?? item.quantity) > 0;
        return true;
      });
  }, [items, query, statusFilter, suppliers]);

  const totals = useMemo(() => {
    const sales = items.reduce((sum, item) => sum + item.quantity * item.customer_price, 0);
    const cost = items.reduce((sum, item) => sum + item.quantity * item.purchase_price, 0);
    return { sales, cost, profit: sales - cost, count: items.filter((item) => item.product_name).length };
  }, [items]);
  const stockMap = useMemo(() => new Map(stockLookup.map((row) => [stockKey(row.name, row.model), row.quantity])), [stockLookup]);
  const etaColumn = useMemo(() => findEtaColumn(columns), [columns]);

  useEffect(() => {
    if (!etaColumn || !requiredDate) return;
    setItems((prev) => prev.map((item) => withDueDate(item, etaColumn.id, requiredDate, false)));
  }, [etaColumn, requiredDate]);

  const updateItem = useCallback((index: number, patch: Partial<OrderItem>) => {
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
    setLineErrors((prev) => {
      if (!prev[index]) return prev;
      const next = { ...prev };
      delete next[index];
      return next;
    });
  }, []);
  const toggle = useCallback((index: number) => {
    setSelected((prev) => (prev.includes(index) ? prev.filter((item) => item !== index) : [...prev, index]));
  }, []);
  function selectedOrVisible(): number[] {
    return selected.length ? selected : visible.map((row) => row.index);
  }

  function applyRequiredDate(overwrite: boolean) {
    if (!requiredDate) {
      toast.error("请先填写要求交期");
      return;
    }
    if (!etaColumn) {
      toast.error("当前没有交期列，请先在列设置中保留「预计交期」");
      return;
    }
    setItems((prev) => prev.map((item) => withDueDate(item, etaColumn.id, requiredDate, overwrite)));
    if (overwrite) toast.success("已按要求交期统一填入");
  }

  function validateOrder(): boolean {
    const missing: string[] = [];
    const nextForm: { orderNo?: string; customer?: string } = {};
    if (!orderNo.trim()) {
      missing.push("订单号");
      nextForm.orderNo = "请填写订单号";
    }
    if (!customerId) {
      missing.push("客户");
      nextForm.customer = "请选择客户";
    }
    const nextLines: Record<number, { name?: boolean; qty?: boolean }> = {};
    const lineMessages: string[] = [];
    items.forEach((item, index) => {
      if (!item.product_name.trim() && !rowHasContent(item, etaColumn?.id)) return;
      const issue: { name?: boolean; qty?: boolean } = {};
      if (!item.product_name.trim()) {
        issue.name = true;
        lineMessages.push(`第 ${index + 1} 行缺少「品名」`);
      }
      if (!(item.quantity > 0)) {
        issue.qty = true;
        lineMessages.push(`第 ${index + 1} 行「数量」需大于 0`);
      }
      if (issue.name || issue.qty) nextLines[index] = issue;
    });
    setFormErrors(nextForm);
    setLineErrors(nextLines);
    if (missing.length === 0 && lineMessages.length === 0) return true;
    const parts = [
      missing.length ? requiredToast(missing) : "",
      lineMessages.join("，"),
    ].filter(Boolean);
    toast.error(parts.join("；"));
    window.setTimeout(() => scrollToInvalid(), 0);
    return false;
  }

  async function save() {
    if (!validateOrder()) return;
    setSaving(true);
    try {
      const payload = { customer_id: customerId, order_no: orderNo, buyer_name: buyerName, order_date: orderDate, required_date: requiredDate || null, tax_included: taxIncluded, tax_rate: taxRate, notes, items };
      const saved = orderId
        ? await api<SalesOrder>(`/api/orders/${orderId}`, { method: "PATCH", body: JSON.stringify(payload) })
        : await api<SalesOrder>("/api/orders", { method: "POST", body: JSON.stringify(payload) });
      invalidateAfterMutation("/api/orders");
      toast.success("已保存");
      if (!orderId) router.replace(`/orders/${saved.id}`);
      else {
        setOrder(saved);
        setOrderNo(saved.order_no);
        setBuyerName(saved.buyer_name ?? "");
        setItems(saved.items ?? []);
      }
      return saved;
    } finally {
      setSaving(false);
    }
  }

  async function openPreview(file?: File, text?: string) {
    if (file) {
      const form = new FormData();
      form.set("file", file);
      setPreview(await api<Preview>("/api/orders/preview", { method: "POST", body: form }));
      return;
    }
    setPreview(await api<Preview>("/api/orders/preview", { method: "POST", body: JSON.stringify({ text: text ?? paste }) }));
  }

  async function confirmImport() {
    if (!preview) return;
    setImporting(true);
    try {
      const result = await api<{ items: Array<OrderItem & { unit_price?: number }>; warnings?: string[] }>("/api/orders/apply-map", {
        method: "POST",
        body: JSON.stringify({ preview, map: preview.map }),
      });
      const imported = result.items.map((row, index) => {
        const next = {
          ...emptyItem(index + 1, etaColumn?.id, requiredDate),
          ...row,
          id: undefined,
          customer_price: row.customer_price || row.unit_price || 0,
          purchase_price: row.purchase_price || 0,
        };
        if (etaColumn && requiredDate && !lineDueDate(next, etaColumn.id)) {
          return withDueDate(next, etaColumn.id, requiredDate, false);
        }
        return next;
      });
      setItems((prev) => {
        const kept = importMode === "replace" ? [] : prev.filter((item) => item.product_name.trim());
        return [
          ...kept,
          ...imported.map((row, index) => ({ ...row, line_no: row.line_no || String(kept.length + index + 1) })),
        ];
      });
      setPreview(null);
      setPaste("");
      toast.success(importMode === "replace" ? `已覆盖为 ${imported.length} 行` : `已追加 ${imported.length} 行`);
    } finally {
      setImporting(false);
    }
  }

  async function fillHistory() {
    const indexes = selectedOrVisible();
    const matches = await api<Array<{ supplier_id: number | null; purchase_price: number | null } | null>>("/api/price-history/match", {
      method: "POST",
      body: JSON.stringify({ items: indexes.map((index) => items[index]) }),
    });
    setItems((prev) => prev.map((item, index) => {
      const pos = indexes.indexOf(index);
      const hit = pos >= 0 ? matches[pos] : null;
      if (!hit?.purchase_price) return item;
      return { ...item, purchase_price: hit.purchase_price, selected_supplier_id: hit.supplier_id ?? item.selected_supplier_id };
    }));
    toast.success("已按历史采购价回填");
  }

  function applyBulkSupplier() {
    if (!bulkSupplier) { toast.error("请先选择要指定的供应商"); return; }
    const indexes = selectedOrVisible();
    setItems((prev) => prev.map((item, index) => indexes.includes(index) ? { ...item, selected_supplier_id: bulkSupplier } : item));
  }

  function applyBulkPrice() {
    const raw = bulkPrice.trim();
    const indexes = selectedOrVisible();
    if (!raw) { toast.error("请填写采购单价，或用 + / - 调价"); return; }
    setItems((prev) => prev.map((item, index) => {
      if (!indexes.includes(index)) return item;
      if (raw.endsWith("%") && (raw.startsWith("+") || raw.startsWith("-"))) {
        const rate = Number(raw.slice(0, -1)) / 100;
        return { ...item, purchase_price: Number((item.purchase_price * (1 + rate)).toFixed(4)) };
      }
      if (raw.startsWith("+") || raw.startsWith("-")) {
        return { ...item, purchase_price: Number((item.purchase_price + Number(raw)).toFixed(4)) };
      }
      const price = Number(raw);
      if (!(price > 0)) return item;
      return { ...item, purchase_price: price };
    }));
  }

  function onSheetKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Enter" && event.key !== "Tab") return;
    const target = event.target as HTMLElement;
    if (target.dataset.row == null || target.dataset.col == null) return;
    const cells = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-row][data-col]"));
    const index = cells.indexOf(target);
    if (index < 0) return;
    event.preventDefault();
    if (event.key === "Tab") {
      cells[index + (event.shiftKey ? -1 : 1)]?.focus();
      return;
    }
    const row = Number(target.dataset.row);
    const col = Number(target.dataset.col);
    cells.find((cell) => Number(cell.dataset.col) === col && Number(cell.dataset.row) > row)?.focus();
  }

  async function openOrderDelete() {
    if (!orderId) return;
    setDeletePreview(await api<DeletePreview>(`/api/orders/${orderId}/delete-preview`));
    setConfirmOrderDelete(true);
  }

  async function deleteCurrentOrder() {
    if (!orderId) return;
    setDeleting(true);
    try {
      await api(`/api/orders/${orderId}`, { method: "DELETE" });
      invalidateAfterMutation(`/api/orders/${orderId}`);
      toast.success("订单已删除");
      router.push("/orders");
    } finally {
      setDeleting(false);
    }
  }

  if (!ready) return <PageSkeleton />;
  const shown = columns.filter((column) => column.visible);
  const deleteText = deletePreview
    ? `将删除订单 ${deletePreview.order_no}，同时删除 ${deletePreview.items} 行明细和 ${deletePreview.deliveries} 张送货单。此操作不可恢复。`
    : "将删除这张订单及其明细和送货单。";

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={order ? order.order_no : "新建订单"}
        description={order ? `${order.customer_name ?? ""}${order.buyer_name ? ` · 客户采购 ${order.buyer_name}` : ""} · ${items.length} 行` : "填写订单号和客户采购，导入清单后指派供应商并安排送货。"}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {order?.status ? <StatusBadge status={order.status} /> : null}
            {orderId ? <Button variant="danger" onClick={() => openOrderDelete().catch((err: Error) => toast.error(err.message))}>删除订单</Button> : null}
          </div>
        }
      />

      <Card className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Field label="订单号" htmlFor="order-no" required error={formErrors.orderNo}>
          <Input id="order-no" value={orderNo} invalid={Boolean(formErrors.orderNo)} onChange={(e) => { setOrderNo(e.target.value); setFormErrors((prev) => ({ ...prev, orderNo: undefined })); }} placeholder="例如 XS-20261227-01" />
        </Field>
        <Field label="客户" htmlFor="order-customer" required error={formErrors.customer}>
          <CustomerCombobox
            id="order-customer"
            customers={customers}
            value={customerId || null}
            invalid={Boolean(formErrors.customer)}
            onChange={(id) => { setCustomerId(id ?? 0); setFormErrors((prev) => ({ ...prev, customer: undefined })); }}
            allowEmpty={false}
            placeholder="搜索客户"
            ariaLabel="客户"
          />
        </Field>
        <Field label="客户采购" htmlFor="order-buyer">
          <TextSuggest id="order-buyer" value={buyerName} onChange={setBuyerName} suggestions={buyerOptions} placeholder="客户方采购姓名" ariaLabel="客户采购" />
        </Field>
        <Field label="下单日期" htmlFor="order-date">
          <Input id="order-date" type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
        </Field>
        <Field label="要求交期" htmlFor="order-required">
          <Input
            id="order-required"
            type="date"
            value={requiredDate}
            onChange={(e) => {
              const next = e.target.value;
              setRequiredDate(next);
              if (!next || !etaColumn) return;
              setItems((prev) => prev.map((item) => withDueDate(item, etaColumn.id, next, false)));
            }}
          />
        </Field>
        <Field label="税务口径 / 税率%" htmlFor="order-tax">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant={taxIncluded ? "primary" : "secondary"} onClick={() => setTaxIncluded(true)}>含税</Button>
            <Button size="sm" variant={taxIncluded ? "secondary" : "primary"} onClick={() => setTaxIncluded(false)}>不含税</Button>
            <NumberInput id="order-tax" className="w-24" value={Number((taxRate * 100).toFixed(2))} onChange={(e) => setTaxRate(Number(e.target.value) / 100)} />
          </div>
        </Field>
        <Field label="备注" htmlFor="order-notes" className="md:col-span-2 xl:col-span-3">
          <Textarea id="order-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </Field>
      </Card>

      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={query} onValueChange={setQuery} placeholder="搜索品名、品牌、规格、供应商、自定义列" aria-label="搜索订单明细" />
          <Select className="w-40 shrink-0" aria-label="明细筛选" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            {["全部", "未填采购价", "未选供应商", "未送完"].map((item) => <option key={item}>{item}</option>)}
          </Select>
          <Checkbox
            label="全选当前筛选"
            checked={visible.length > 0 && visible.every((row) => selected.includes(row.index))}
            onChange={(e) => setSelected(e.target.checked ? visible.map((row) => row.index) : [])}
          />
          <Button variant="secondary" onClick={() => setColumnOpen(true)}>列设置 / 自定义列</Button>
          <Button variant="secondary" onClick={() => applyRequiredDate(true)}>按要求交期统一填入</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => { window.location.href = "/api/orders/template"; }}>下载模板</Button>
          <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls,.txt" className="sr-only" aria-label="选择要导入的订单文件" onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) openPreview(file).catch((err: Error) => toast.error(err.message));
          }} />
          <Button variant="secondary" onClick={() => fileRef.current?.click()}>导入 Excel</Button>
          <Textarea className="min-h-9 min-w-56 flex-1" rows={1} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="从 Excel / WPS 复制后粘贴到这里" aria-label="粘贴订单内容" />
          <Button variant="secondary" onClick={() => openPreview(undefined, paste).catch((err: Error) => toast.error(err.message))}>预览粘贴内容</Button>
        </div>
      </Card>

      {selected.length === 0 && (
        <Card className="flex flex-wrap items-center gap-2">
          <SupplierCombobox
            className="w-56 shrink-0"
            suppliers={suppliers}
            value={bulkSupplier || null}
            onChange={(id) => setBulkSupplier(id ?? 0)}
            onCreated={addSupplier}
            emptyLabel="选择供应商"
            placeholder="搜索供应商"
            ariaLabel="批量供应商"
          />
          <Button variant="secondary" size="sm" onClick={applyBulkSupplier}>批量指派供应商</Button>
          <Input className="w-40 shrink-0" value={bulkPrice} onChange={(e) => setBulkPrice(e.target.value)} placeholder="单价，或 +0.2 / -5%" aria-label="批量采购价" />
          <Button variant="secondary" size="sm" onClick={applyBulkPrice}>批量填/调采购价</Button>
          <Button variant="secondary" size="sm" onClick={() => fillHistory().catch((err: Error) => toast.error(err.message))}>一键回填历史采购价</Button>
        </Card>
      )}

      <div className="sheet-wrap" onKeyDown={onSheetKey}>
        <table className="sheet">
          <thead>
            <tr>
              <th scope="col">选择</th>
              {shown.map((column) => (
                <th scope="col" key={column.id}>
                  {column.name}
                  {column.key === "product_name" || column.key === "quantity" ? <span className="ml-0.5 text-danger">*</span> : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr><td colSpan={shown.length + 1} className="text-muted">没有匹配的明细</td></tr>
            ) : visible.map(({ item, index }) => (
              <SheetRow
                key={item.id ?? `new-${index}`}
                item={item}
                index={index}
                selected={selected.includes(index)}
                suppliers={suppliers}
                columns={shown}
                onToggle={toggle}
                onChange={updateItem}
                onSupplierCreated={addSupplier}
                stockQty={stockMap.has(stockKey(item.product_name, item.spec)) ? stockMap.get(stockKey(item.product_name, item.spec)) ?? 0 : item.stock_qty ?? null}
                nameInvalid={Boolean(lineErrors[index]?.name)}
                qtyInvalid={Boolean(lineErrors[index]?.qty)}
              />
            ))}
          </tbody>
        </table>
      </div>
      <p className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink">
        {items.length} 行 · 成交合计 {money(totals.sales)} · 采购成本 {money(totals.cost)} · 行毛利 {money(totals.profit)}（未扣运费杂费）
      </p>

      {selected.length > 0 && (
        <div className="sticky bottom-20 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-line-strong bg-surface p-2 shadow-overlay md:bottom-4">
          <span className="shrink-0 text-sm text-muted">已选 {selected.length} 行</span>
          <SupplierCombobox
            className="w-56 shrink-0"
            suppliers={suppliers}
            value={bulkSupplier || null}
            onChange={(id) => setBulkSupplier(id ?? 0)}
            onCreated={addSupplier}
            emptyLabel="选择供应商"
            placeholder="搜索供应商"
            ariaLabel="批量供应商"
          />
          <Button variant="secondary" size="sm" onClick={applyBulkSupplier}>批量指派供应商</Button>
          <Input className="w-40 shrink-0" value={bulkPrice} onChange={(e) => setBulkPrice(e.target.value)} placeholder="单价，或 +0.2 / -5%" aria-label="批量采购价" />
          <Button variant="secondary" size="sm" onClick={applyBulkPrice}>批量填/调采购价</Button>
          <Button variant="secondary" size="sm" onClick={() => fillHistory().catch((err: Error) => toast.error(err.message))}>一键回填历史采购价</Button>
          <Button variant="danger" size="sm" onClick={() => setConfirmDelete(true)}>批量删除</Button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setItems((prev) => [...prev, emptyItem(prev.length + 1, etaColumn?.id, requiredDate)])}>添加一行</Button>
        <Button loading={saving} onClick={() => save().catch((err: Error) => toast.error(err.message))}>保存</Button>
        {orderId && <Button variant="secondary" href={`/deliveries/new?sales_order_id=${orderId}`}>新建送货单</Button>}
        {orderId && <Button variant="secondary" href="/finance">查看对账</Button>}
      </div>

      <Dialog
        open={Boolean(preview)}
        title="导入预览与列对应"
        onClose={closePreview}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={closePreview}>取消</Button>
            <Button loading={importing} onClick={() => confirmImport().catch((err: Error) => toast.error(err.message))}>确认导入</Button>
          </>
        }
      >
        {preview && (
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              {[...FIELDS, ...columns.filter((column) => !column.builtin).map((column) => [`custom:${column.id}`, column.name] as [string, string])].map(([key, label]) => (
                <Field label={label} htmlFor={`map-${key}`} key={key}>
                  <Select
                    id={`map-${key}`}
                    value={key.startsWith("custom:") ? preview.map.custom?.[key.slice(7)] ?? -1 : Number(preview.map[key] ?? -1)}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      if (key.startsWith("custom:")) setPreview({ ...preview, map: { ...preview.map, custom: { ...(preview.map.custom ?? {}), [key.slice(7)]: value } } });
                      else setPreview({ ...preview, map: { ...preview.map, [key]: value } });
                    }}
                  >
                    <option value={-1}>不导入</option>
                    {preview.headers.map((header, index) => <option key={header + index} value={index}>{header}</option>)}
                  </Select>
                </Field>
              ))}
            </div>
            <div className="sheet-wrap max-h-56">
              <table className="sheet">
                <thead><tr>{preview.headers.map((header) => <th scope="col" key={header}>{header}</th>)}</tr></thead>
                <tbody>{preview.rows.slice(0, 8).map((row, index) => <tr key={index}>{preview.headers.map((_, col) => <td key={col}>{row[col]}</td>)}</tr>)}</tbody>
              </table>
            </div>
            <p className="text-sm text-muted">共 {preview.rows.length} 行，一次最多导入 2000 行。</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={importMode === "append" ? "primary" : "secondary"} onClick={() => setImportMode("append")}>追加行</Button>
              <Button size="sm" variant={importMode === "replace" ? "primary" : "secondary"} onClick={() => setImportMode("replace")}>覆盖当前明细</Button>
            </div>
          </div>
        )}
      </Dialog>
      <ConfirmDialog
        open={confirmDelete}
        title="批量删除明细"
        description={`将删除已勾选的 ${selected.length} 行，保存前仍可重新导入。`}
        confirmLabel="删除"
        danger
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          const indexes = new Set(selected);
          setItems((prev) => prev.filter((_, index) => !indexes.has(index)));
          setSelected([]);
          setConfirmDelete(false);
        }}
      />
      <ConfirmDialog
        open={confirmOrderDelete}
        title="删除订单"
        description={deleteText}
        confirmLabel="删除订单"
        danger
        busy={deleting}
        onClose={() => setConfirmOrderDelete(false)}
        onConfirm={() => deleteCurrentOrder().catch((err: Error) => toast.error(err.message))}
      />
      <ColumnDrawer open={columnOpen} onClose={closeColumns} onChange={setColumns} />
    </div>
  );
}
