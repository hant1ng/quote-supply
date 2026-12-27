"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Badge, Button, Card, Checkbox, CustomerCombobox, Field, Input, NumberInput, OrderCombobox, PageHeader, PageSkeleton, SearchInput, Select, useToast } from "@/components/ui";
import { api } from "@/lib/client";
import { cachedApi, invalidateAfterMutation } from "@/lib/client-cache";
import { requiredToast, scrollToInvalid } from "@/lib/form-validate";
import { DELIVERY_MODES, todayISO } from "@/lib/format";
import type { Customer, LineProgress, SalesOrder } from "@/lib/types";

type StockLookup = { name: string; model: string; quantity: number; unit: string };

function stockKey(name: string, model: string) {
  return `${name.trim().toLowerCase()}||${model.trim().toLowerCase()}`;
}

type Progress = { lines: LineProgress[] };

export default function NewDeliveryForm() {
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const salesOrderId = Number(params.get("sales_order_id"));
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerId, setCustomerId] = useState(0);
  const [showAllOrders, setShowAllOrders] = useState(false);
  const [lines, setLines] = useState<LineProgress[]>([]);
  const [order, setOrder] = useState<SalesOrder | null>(null);
  const [onlyRemain, setOnlyRemain] = useState(true);
  const [query, setQuery] = useState("");
  const [qty, setQty] = useState<Record<number, string>>({});
  const [checked, setChecked] = useState<number[]>([]);
  const [mode, setMode] = useState("供应商直发");
  const [tracking, setTracking] = useState("");
  const [date, setDate] = useState(todayISO());
  const [driver, setDriver] = useState("");
  const [receiver, setReceiver] = useState("");
  const [ready, setReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deductStock, setDeductStock] = useState(true);
  const [stockLookup, setStockLookup] = useState<StockLookup[]>([]);
  const [qtyError, setQtyError] = useState("");
  const [orderError, setOrderError] = useState("");

  useEffect(() => {
    if (!salesOrderId) {
      cachedApi<Customer[]>("/api/customers").then(setCustomers).finally(() => setReady(true));
      return;
    }
    Promise.all([
      api<Progress>(`/api/deliveries/progress?sales_order_id=${salesOrderId}`),
      api<SalesOrder>(`/api/orders/${salesOrderId}`),
      api<StockLookup[]>("/api/inventory/lookup"),
    ])
      .then(([progress, orderRow, stockRows]) => {
        setLines(progress.lines);
        setOrder(orderRow);
        setStockLookup(stockRows);
        setReady(true);
      })
      .catch((err: Error) => {
        toast.error(err.message);
        setReady(true);
      });
  }, [salesOrderId, toast]);

  const stockMap = useMemo(() => new Map(stockLookup.map((row) => [stockKey(row.name, row.model), row])), [stockLookup]);

  const visible = useMemo(() => {
    const q = query.trim();
    return lines.filter((line) => {
      if (onlyRemain && line.remaining <= 0) return false;
      if (q && !`${line.product_name} ${line.brand} ${line.spec} ${line.line_no}`.includes(q)) return false;
      return true;
    });
  }, [lines, onlyRemain, query]);

  function toggle(id: number) {
    setChecked((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  function fillRemain() {
    const nextQty = { ...qty };
    const nextChecked = new Set(checked);
    for (const line of visible) {
      if (line.remaining <= 0) continue;
      nextQty[line.order_item_id] = String(line.remaining);
      nextChecked.add(line.order_item_id);
    }
    setQty(nextQty);
    setChecked([...nextChecked]);
  }

  async function submit() {
    if (!salesOrderId) {
      setOrderError("请选择订单");
      toast.error(requiredToast(["订单"]));
      window.setTimeout(() => scrollToInvalid(), 0);
      return;
    }
    const selected = visible.filter((line) => checked.includes(line.order_item_id) || Number(qty[line.order_item_id]) > 0);
    const positive = selected.filter((line) => Number(qty[line.order_item_id]) > 0);
    if (positive.length === 0) {
      setQtyError("请至少填写一行本次送货数量，且大于 0");
      toast.error("请先填写必填项：至少一行本次送货数量大于 0");
      window.setTimeout(() => scrollToInvalid("[aria-label$='本次数量']"), 0);
      return;
    }
    setQtyError("");
    setSubmitting(true);
    try {
      const note = await api<{ id: number }>("/api/deliveries", {
        method: "POST",
        body: JSON.stringify({
          sales_order_id: salesOrderId,
          delivery_mode: mode,
          tracking_no: tracking,
          delivery_date: date,
          driver_contact: driver,
          receiver,
          deduct_stock: deductStock,
          items: positive.map((line) => ({
            order_item_id: line.order_item_id,
            quantity: Number(qty[line.order_item_id] || 0),
          })),
        }),
      });
      invalidateAfterMutation("/api/deliveries");
      toast.success("送货单已生成");
      router.push(`/deliveries/${note.id}`);
    } finally {
      setSubmitting(false);
    }
  }

  if (!ready) return <PageSkeleton />;
  if (!salesOrderId) {
    return (
      <Card className="flex max-w-2xl flex-col gap-4">
        <PageHeader title="新建送货单" description="先按客户缩小范围，再搜索要分批送货的订单。" />
        <Field label="客户筛选" htmlFor="delivery-pick-customer">
          <CustomerCombobox
            id="delivery-pick-customer"
            customers={customers}
            value={customerId || null}
            onChange={(id) => setCustomerId(id ?? 0)}
            emptyLabel="全部客户"
            placeholder="搜索客户"
            ariaLabel="客户筛选"
          />
        </Field>
        <Field label="选择订单" htmlFor="delivery-pick-order" required error={orderError}>
          <OrderCombobox
            id="delivery-pick-order"
            value={null}
            customerId={customerId}
            deliverableOnly={!showAllOrders}
            onChange={(order) => { if (order) router.push(`/deliveries/new?sales_order_id=${order.id}`); }}
            ariaLabel="选择订单"
          />
        </Field>
        <Checkbox label="查看全部订单（默认只显示仍有未送明细的订单）" checked={showAllOrders} onChange={(e) => setShowAllOrders(e.target.checked)} />
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="新建送货单"
        description={`${order?.order_no ?? ""}${order?.customer_name ? ` · ${order.customer_name}` : ""}${order?.buyer_name ? ` · 客户采购 ${order.buyer_name}` : ""}。按剩余未送数量分批出库。`}
        actions={<Button variant="secondary" href="/deliveries/new">更换订单</Button>}
      />
      <Card className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Field label="送货方式" htmlFor="new-dn-mode">
          <Select id="new-dn-mode" value={mode} onChange={(e) => setMode(e.target.value)}>
            {DELIVERY_MODES.map((item) => <option key={item}>{item}</option>)}
          </Select>
        </Field>
        <Field label="运单号" htmlFor="new-dn-tracking"><Input id="new-dn-tracking" value={tracking} onChange={(e) => setTracking(e.target.value)} /></Field>
        <Field label="送货日期" htmlFor="new-dn-date"><Input id="new-dn-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="司机 / 联系人" htmlFor="new-dn-driver"><Input id="new-dn-driver" value={driver} onChange={(e) => setDriver(e.target.value)} /></Field>
        <Field label="收货人" htmlFor="new-dn-receiver"><Input id="new-dn-receiver" value={receiver} onChange={(e) => setReceiver(e.target.value)} /></Field>
      </Card>
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={query} onValueChange={setQuery} placeholder="搜索品名、品牌、规格、行号" aria-label="搜索送货明细" />
        <Checkbox label="仅看未送完" checked={onlyRemain} onChange={(e) => setOnlyRemain(e.target.checked)} />
        <Checkbox
          label="全选当前筛选"
          checked={visible.length > 0 && visible.every((line) => checked.includes(line.order_item_id))}
          onChange={(e) => setChecked(e.target.checked ? visible.map((line) => line.order_item_id) : [])}
        />
        <Button variant="secondary" onClick={fillRemain}>一键带入全部剩余</Button>
      </div>
      <div className="sheet-wrap">
        <table className="sheet">
          <thead>
            <tr>
              <th scope="col">选择</th><th scope="col">行号</th><th scope="col">品名</th><th scope="col">品牌</th><th scope="col">规格</th><th scope="col">订货</th><th scope="col">已送</th><th scope="col">剩余</th><th scope="col">库存</th><th scope="col">本次<span className="ml-0.5 text-danger">*</span></th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr><td colSpan={10} className="text-muted">没有匹配的未送明细</td></tr>
            ) : visible.map((line) => {
              const stock = stockMap.get(stockKey(line.product_name, line.spec));
              const lineInvalid = Boolean(qtyError) && !(Number(qty[line.order_item_id]) > 0);
              return (
              <tr key={line.order_item_id}>
                <td>
                  <input type="checkbox" aria-label={`选择 ${line.product_name}`} checked={checked.includes(line.order_item_id)} onChange={() => toggle(line.order_item_id)} />
                </td>
                <td>{line.line_no}</td>
                <td>{line.product_name}</td>
                <td>{line.brand}</td>
                <td>{line.spec}</td>
                <td>{line.ordered}{line.unit}</td>
                <td>{line.delivered}</td>
                <td>
                  <Badge tone={line.remaining > 0 ? "warning" : "success"}>{line.remaining}</Badge>
                </td>
                <td className="num">{stock ? `${stock.quantity}${stock.unit || line.unit}` : "未建档"}</td>
                <td>
                  <NumberInput
                    className="h-8 w-24"
                    aria-label={`${line.product_name} 本次数量`}
                    invalid={lineInvalid}
                    value={qty[line.order_item_id] ?? ""}
                    onChange={(e) => {
                      const value = e.target.value;
                      setQty({ ...qty, [line.order_item_id]: value });
                      setQtyError("");
                      if (Number(value) > 0 && !checked.includes(line.order_item_id)) {
                        setChecked((prev) => [...prev, line.order_item_id]);
                      }
                    }}
                  />
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Checkbox
        label="同步扣减库存（默认勾选；仅扣减品名和型号都匹配的库存商品）"
        checked={deductStock}
        onChange={(e) => setDeductStock(e.target.checked)}
      />
      {qtyError ? <p className="text-sm text-danger-text">{qtyError}</p> : null}
      <Button loading={submitting} onClick={() => submit().catch((err: Error) => toast.error(err.message))}>生成送货单</Button>
    </div>
  );
}
