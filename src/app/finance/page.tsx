"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { memo, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import {
  Button,
  Card,
  CustomerCombobox,
  EmptyState,
  Field,
  Input,
  KpiCard,
  PageHeader,
  PageSkeleton,
  SearchInput,
  Select,
  StatusBadge,
  SupplierCombobox,
  Tabs,
  useToast,
} from "@/components/ui";
import { api } from "@/lib/client";
import { cachedApi, invalidateAfterMutation, peekCache } from "@/lib/client-cache";
import { moneyYuan, qty } from "@/lib/format";
import type { Customer, ReconcileLine, Supplier } from "@/lib/types";

const TABS = ["客户应收明细", "供应商应付明细"] as const;
type Summary = { line_count: number; total_qty: number; total_amount: number; reconciled_amount: number; open_amount: number };
const PAGE = 300;
const DEFAULT_FINANCE = `/api/finance/lines?${new URLSearchParams({ side: "customer", status: "全部", q: "", from: "", to: "" }).toString()}&limit=300&offset=0`;

const FinanceRow = memo(function FinanceRow({
  line,
  side,
  checked,
  onToggle,
}: {
  line: ReconcileLine;
  side: "customer" | "supplier";
  checked: boolean;
  onToggle: (id: number) => void;
}) {
  return (
    <tr>
      <td><input type="checkbox" aria-label={`选择 ${line.order_no} ${line.product_name}`} checked={checked} onChange={() => onToggle(line.id)} /></td>
      <td>{line.order_date}</td>
      <td>{line.order_no}</td>
      <td>{side === "customer" ? line.customer_name : line.supplier_name}</td>
      {side === "customer" && <td>{line.buyer_name || "—"}</td>}
      <td>{line.product_name}</td>
      <td>{line.spec || "—"}</td>
      <td>{line.unit}</td>
      <td className="num">{qty(line.quantity)}</td>
      {side === "customer" && <td className="num">{qty(line.delivered_qty)}</td>}
      <td className="num">{moneyYuan(line.unit_price)}</td>
      <td className="num">{moneyYuan(line.amount)}</td>
      <td><StatusBadge status={line.reconciled ? "已对账" : "未对账"} /></td>
    </tr>
  );
});

function FinancePageInner() {
  const toast = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<(typeof TABS)[number]>(searchParams.get("side") === "supplier" ? "供应商应付明细" : "客户应收明细");
  const [customers, setCustomers] = useState<Customer[]>(() => peekCache<Customer[]>("/api/customers") ?? []);
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => peekCache<Supplier[]>("/api/suppliers") ?? []);
  const [customerId, setCustomerId] = useState(Number(searchParams.get("customer_id") || 0));
  const [supplierId, setSupplierId] = useState(Number(searchParams.get("supplier_id") || 0));
  const [from, setFrom] = useState(searchParams.get("from") || "");
  const [to, setTo] = useState(searchParams.get("to") || "");
  const [status, setStatus] = useState(searchParams.get("status") || "全部");
  const [query, setQuery] = useState(searchParams.get("q") || "");
  const cached = peekCache<{ lines: ReconcileLine[]; summary: Summary; total: number }>(DEFAULT_FINANCE);
  const [lines, setLines] = useState<ReconcileLine[]>(cached?.lines ?? []);
  const [summary, setSummary] = useState<Summary>(cached?.summary ?? { line_count: 0, total_qty: 0, total_amount: 0, reconciled_amount: 0, open_amount: 0 });
  const [total, setTotal] = useState(cached?.total ?? 0);
  const [selected, setSelected] = useState<number[]>([]);
  const [ready, setReady] = useState(Boolean(cached));
  const [busy, setBusy] = useState(false);
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const side = tab === "客户应收明细" ? "customer" : "supplier";

  useEffect(() => {
    const handle = window.setTimeout(() => setDebouncedQuery(query), query ? 150 : 0);
    return () => window.clearTimeout(handle);
  }, [query]);

  const params = useMemo(() => {
    const search = new URLSearchParams({ side, status, q: debouncedQuery, from, to });
    if (customerId) search.set("customer_id", String(customerId));
    if (supplierId) search.set("supplier_id", String(supplierId));
    return search.toString();
  }, [side, status, debouncedQuery, from, to, customerId, supplierId]);

  const load = useCallback(async (offset = 0, signal?: AbortSignal) => {
    const path = `/api/finance/lines?${params}&limit=${PAGE}&offset=${offset}`;
    const data = offset === 0 && !debouncedQuery
      ? await cachedApi<{ lines: ReconcileLine[]; summary: Summary; total: number }>(path)
      : await api<{ lines: ReconcileLine[]; summary: Summary; total: number }>(path, { signal });
    setLines((prev) => (offset > 0 ? [...prev, ...data.lines] : data.lines));
    setSummary(data.summary);
    setTotal(data.total ?? data.summary.line_count);
    if (offset === 0) setSelected([]);
  }, [params, debouncedQuery]);

  useEffect(() => {
    Promise.all([cachedApi<Customer[]>("/api/customers"), cachedApi<Supplier[]>("/api/suppliers")])
      .then(([customerRows, supplierRows]) => {
        setCustomers(customerRows);
        setSuppliers(supplierRows);
      })
      .catch((err: Error) => toast.error(err.message));
  }, [toast]);

  useEffect(() => {
    const controller = new AbortController();
    load(0, controller.signal)
      .catch((err: Error) => {
        if (err.name !== "AbortError") toast.error(err.message);
      })
      .finally(() => setReady(true));
    return () => controller.abort();
  }, [load, toast]);

  useEffect(() => {
    if (!ready) return;
    router.replace(`/finance?${params}`, { scroll: false });
  }, [params, ready, router]);

  const selectedAmount = useMemo(
    () => lines.filter((line) => selected.includes(line.id)).reduce((sum, line) => sum + line.amount, 0),
    [lines, selected],
  );

  const toggle = useCallback((id: number) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }, []);

  async function mark(reconciled: boolean) {
    const ids = selected;
    const previous = lines;
    const previousSummary = summary;
    const delta = previous.filter((line) => ids.includes(line.id) && line.reconciled !== reconciled)
      .reduce((sum, line) => sum + line.amount, 0);
    setLines(previous.map((line) => ids.includes(line.id) ? { ...line, reconciled } : line));
    setSummary({
      ...previousSummary,
      reconciled_amount: previousSummary.reconciled_amount + (reconciled ? delta : -delta),
      open_amount: previousSummary.open_amount + (reconciled ? -delta : delta),
    });
    setSelected([]);
    setBusy(true);
    try {
      await api("/api/finance/reconcile", { method: "PATCH", body: JSON.stringify({ side, ids, reconciled }) });
      invalidateAfterMutation("/api/finance/reconcile");
      toast.success(reconciled ? "已标记为已对账" : "已取消对账");
    } catch (err) {
      setLines(previous);
      setSummary(previousSummary);
      setSelected(ids);
      toast.error(err instanceof Error ? err.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <PageSkeleton />;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="对账"
        description="按订单明细核对客户应收和供应商应付，可批量标记、导出和打印。"
        actions={
          <>
            <Button variant="secondary" href={`/api/finance/lines/export?${params}&format=xlsx`}>导出 Excel</Button>
            <Button variant="secondary" href={`/api/finance/lines/export?${params}&format=csv`}>导出 CSV</Button>
            <Button variant="secondary" href={`/finance/print?${params}`}>打印对账单</Button>
          </>
        }
      />
      <Tabs items={TABS} value={tab} onChange={setTab} label="对账视图" />
      <Card className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        {side === "customer" ? (
          <Field label="客户" htmlFor="finance-customer">
            <CustomerCombobox customers={customers} value={customerId || null} onChange={(id) => setCustomerId(id ?? 0)} />
          </Field>
        ) : (
          <Field label="供应商" htmlFor="finance-supplier">
            <SupplierCombobox
              suppliers={suppliers}
              value={supplierId || null}
              onChange={(id) => setSupplierId(id ?? 0)}
              onCreated={(supplier) => setSuppliers((prev) => [...prev, supplier])}
              emptyLabel="全部供应商"
              placeholder="搜索供应商"
              ariaLabel="供应商"
            />
          </Field>
        )}
        <Field label="开始日期" htmlFor="finance-from"><Input id="finance-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="结束日期" htmlFor="finance-to"><Input id="finance-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="对账状态" htmlFor="finance-status">
          <Select id="finance-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            {["全部", "未对账", "已对账"].map((item) => <option key={item}>{item}</option>)}
          </Select>
        </Field>
        <Field label="关键词" htmlFor="finance-q">
          <SearchInput id="finance-q" value={query} onValueChange={setQuery} placeholder={side === "customer" ? "订单号、客户采购、品名、型号、备注" : "订单号、品名、型号、备注"} aria-label="搜索对账明细" />
        </Field>
      </Card>
      <section aria-label="对账汇总" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard label="明细行数" value={String(summary.line_count)} />
        <KpiCard label="总数量" value={qty(summary.total_qty)} />
        <KpiCard label={side === "customer" ? "应收合计" : "应付合计"} value={moneyYuan(summary.total_amount)} accent />
        <KpiCard label="已对账金额" value={moneyYuan(summary.reconciled_amount)} />
        <KpiCard label="未对账金额" value={moneyYuan(summary.open_amount)} />
      </section>
      {selected.length > 0 && (
        <Card className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted">已选 {selected.length} 行 · 小计 {moneyYuan(selectedAmount)}</span>
          <Button loading={busy} onClick={() => mark(true)}>勾选批量标记「已对账」</Button>
          <Button variant="secondary" loading={busy} onClick={() => mark(false)}>取消对账</Button>
        </Card>
      )}
      {lines.length === 0 ? <EmptyState title="没有符合条件的明细" /> : (
        <div className="sheet-wrap">
          <table className="sheet">
            <thead>
              <tr>
                <th scope="col">
                  <input
                    type="checkbox"
                    aria-label="全选明细"
                    checked={lines.length > 0 && lines.every((line) => selected.includes(line.id))}
                    onChange={(e) => setSelected(e.target.checked ? lines.map((line) => line.id) : [])}
                  />
                </th>
                <th scope="col">订单日期</th>
                <th scope="col">订单号</th>
                {side === "customer" ? <th scope="col">客户</th> : <th scope="col">供应商</th>}
                {side === "customer" && <th scope="col">客户采购</th>}
                <th scope="col">品名</th>
                <th scope="col">型号</th>
                <th scope="col">单位</th>
                <th scope="col">数量</th>
                {side === "customer" && <th scope="col">已送数</th>}
                <th scope="col">{side === "customer" ? "销售单价" : "采购单价"}</th>
                <th scope="col">{side === "customer" ? "应收小计" : "应付小计"}</th>
                <th scope="col">对账状态</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <FinanceRow key={line.id} line={line} side={side} checked={selected.includes(line.id)} onToggle={toggle} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {lines.length < total ? <Button variant="secondary" onClick={() => load(lines.length).catch((err: Error) => toast.error(err.message))}>加载更多明细</Button> : null}
    </div>
  );
}

export default function FinancePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <FinancePageInner />
    </Suspense>
  );
}
