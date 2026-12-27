"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  Drawer,
  EmptyState,
  Field,
  Input,
  KpiCard,
  NumberInput,
  PageHeader,
  PageSkeleton,
  SearchInput,
  StatusBadge,
  SupplierCombobox,
  Tabs,
  Textarea,
  useToast,
} from "@/components/ui";
import { api } from "@/lib/client";
import { cachedApi, invalidateAfterMutation, peekCache } from "@/lib/client-cache";
import { requiredToast, scrollToInvalid } from "@/lib/form-validate";
import { dateTimeText, moneyYuan, qty } from "@/lib/format";
import type { InventoryItem, InventoryMovement, Supplier } from "@/lib/types";

const TABS = ["库存商品", "出入库流水"] as const;
type MoveType = "in" | "out" | "adjust";

const emptyForm = {
  name: "",
  model: "",
  unit: "件",
  quantity: "",
  avg_cost: "",
  min_stock: "0",
  location: "",
  supplier_id: null as number | null,
  notes: "",
};

export default function InventoryPage() {
  const toast = useToast();
  const [items, setItems] = useState<InventoryItem[]>(() => peekCache<InventoryItem[]>("/api/inventory") ?? []);
  const [moves, setMoves] = useState<InventoryMovement[]>(() => peekCache<InventoryMovement[]>("/api/inventory/movements") ?? []);
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => peekCache<Supplier[]>("/api/suppliers") ?? []);
  const [summary, setSummary] = useState(() => peekCache<{ sku_count: number; total_qty: number; total_value: number; low_stock_count: number }>("/api/inventory/summary") ?? { sku_count: 0, total_qty: 0, total_value: 0, low_stock_count: 0 });
  const [query, setQuery] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [tab, setTab] = useState<(typeof TABS)[number]>("库存商品");
  const [ready, setReady] = useState(() => Boolean(peekCache("/api/inventory")));
  const [createOpen, setCreateOpen] = useState(false);
  const [moveType, setMoveType] = useState<MoveType | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [moveItemId, setMoveItemId] = useState(0);
  const [moveQty, setMoveQty] = useState("");
  const [moveCost, setMoveCost] = useState("");
  const [moveNote, setMoveNote] = useState("");
  const [ledgerItem, setLedgerItem] = useState<InventoryItem | null>(null);
  const [ledgerMoves, setLedgerMoves] = useState<InventoryMovement[]>([]);
  const [busy, setBusy] = useState(false);
  const [nameError, setNameError] = useState("");
  const [moveErrors, setMoveErrors] = useState<{ item?: string; qty?: string }>({});
  const closeCreate = useCallback(() => setCreateOpen(false), []);
  const closeMove = useCallback(() => setMoveType(null), []);
  const closeLedger = useCallback(() => setLedgerItem(null), []);

  const load = useCallback(async (q = query, low = lowOnly) => {
    const [rows, movementRows, totals] = await Promise.all([
      cachedApi<InventoryItem[]>(q || low ? `/api/inventory?q=${encodeURIComponent(q)}&low=${low ? "1" : "0"}` : "/api/inventory"),
      cachedApi<InventoryMovement[]>("/api/inventory/movements"),
      cachedApi<typeof summary>("/api/inventory/summary"),
    ]);
    setItems(rows);
    setMoves(movementRows);
    setSummary(totals);
  }, [query, lowOnly]);

  useEffect(() => {
    Promise.all([load("", false), cachedApi<Supplier[]>("/api/suppliers")])
      .then(([, supplierRows]) => setSuppliers(supplierRows))
      .catch((err: Error) => toast.error(err.message))
      .finally(() => setReady(true));
    // 进入页面时加载库存。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready) return;
    const handle = window.setTimeout(() => {
      load(query, lowOnly).catch((err: Error) => toast.error(err.message));
    }, 160);
    return () => window.clearTimeout(handle);
  }, [query, lowOnly, ready, load, toast]);

  const selectedMoveItem = useMemo(() => items.find((item) => item.id === moveItemId) ?? items[0], [items, moveItemId]);

  async function openLedger(item: InventoryItem) {
    setLedgerItem(item);
    setLedgerMoves(await api<InventoryMovement[]>(`/api/inventory/movements?item_id=${item.id}`));
  }

  function openMove(type: MoveType, item?: InventoryItem) {
    setMoveType(type);
    setMoveItemId(item?.id || items[0]?.id || 0);
    setMoveQty(type === "adjust" && item ? String(item.quantity) : "");
    setMoveCost(item ? String(item.avg_cost) : "");
    setMoveNote("");
    setMoveErrors({});
  }

  if (!ready) return <PageSkeleton />;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="库存"
        description="维护商品库存、出入库和盘点流水。新建送货单默认勾选同步扣减库存。"
        actions={
          <>
            <Button onClick={() => { setForm(emptyForm); setNameError(""); setCreateOpen(true); }}>新增商品</Button>
            <Button variant="secondary" onClick={() => openMove("in")}>入库</Button>
            <Button variant="secondary" onClick={() => openMove("out")}>出库</Button>
            <Button variant="secondary" onClick={() => openMove("adjust")}>盘点调整</Button>
          </>
        }
      />
      <section aria-label="库存指标" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="SKU 总数" value={String(summary.sku_count)} />
        <KpiCard label="库存总数量" value={qty(summary.total_qty)} />
        <KpiCard label="库存总货值" value={moneyYuan(summary.total_value)} accent />
        <KpiCard label="低库存预警数" value={String(summary.low_stock_count)} />
      </section>
      <Card className="flex flex-wrap items-center gap-3">
        <SearchInput value={query} onValueChange={setQuery} placeholder="搜索品名、型号、库位、备注" aria-label="搜索库存" />
        <Checkbox label="只看低库存" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />
      </Card>
      <Tabs items={TABS} value={tab} onChange={setTab} label="库存视图" />
      {tab === "库存商品" && (
        items.length === 0 ? <EmptyState title="还没有库存商品" description="先新增商品，再做入库、出库或盘点。" /> : (
          <div className="sheet-wrap overflow-x-auto">
            <table className="sheet inventory-sheet">
              <thead>
                <tr>
                  <th scope="col" className="text-col">品名</th>
                  <th scope="col" className="text-col">型号</th>
                  <th scope="col" className="text-col">单位</th>
                  <th scope="col" className="num">当前库存</th>
                  <th scope="col" className="num">参考成本</th>
                  <th scope="col" className="num">库存货值</th>
                  <th scope="col" className="num">安全库存</th>
                  <th scope="col" className="text-col">库位</th>
                  <th scope="col" className="text-col">供应商</th>
                  <th scope="col" className="text-col">备注</th>
                  <th scope="col" className="action-col">操作</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="text-col">{item.name}{item.low_stock ? <Badge tone="warning" className="ml-2">低库存</Badge> : null}</td>
                    <td className="text-col">{item.model || "—"}</td>
                    <td className="text-col">{item.unit}</td>
                    <td className="num">{qty(item.quantity)}</td>
                    <td className="num">{moneyYuan(item.avg_cost)}</td>
                    <td className="num">{moneyYuan(item.stock_value)}</td>
                    <td className="num">{qty(item.min_stock)}</td>
                    <td className="text-col">{item.location || "—"}</td>
                    <td className="text-col">{item.supplier_name || "—"}</td>
                    <td className="text-col">{item.notes || "—"}</td>
                    <td className="action-col">
                      <div className="flex flex-nowrap justify-end gap-1 whitespace-nowrap">
                        <Button size="sm" variant="secondary" onClick={() => openMove("in", item)}>入库</Button>
                        <Button size="sm" variant="secondary" onClick={() => openMove("out", item)}>出库</Button>
                        <Button size="sm" variant="secondary" onClick={() => openMove("adjust", item)}>盘点</Button>
                        <Button size="sm" variant="ghost" onClick={() => openLedger(item).catch((err: Error) => toast.error(err.message))}>流水</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      {tab === "出入库流水" && <MovementTable rows={moves} />}

      <Dialog
        open={createOpen}
        title="新增商品"
        onClose={closeCreate}
        footer={
          <>
            <Button variant="secondary" onClick={closeCreate}>取消</Button>
            <Button
              loading={busy}
              onClick={() => {
                if (!form.name.trim()) {
                  setNameError("请填写品名");
                  toast.error(requiredToast(["品名"]));
                  window.setTimeout(() => scrollToInvalid(), 0);
                  return;
                }
                setBusy(true);
                api("/api/inventory", {
                  method: "POST",
                  body: JSON.stringify({
                    ...form,
                    quantity: Number(form.quantity || 0),
                    avg_cost: Number(form.avg_cost || 0),
                    min_stock: Number(form.min_stock || 0),
                  }),
                })
                  .then(() => { invalidateAfterMutation("/api/inventory"); setCreateOpen(false); toast.success("商品已加入库存"); return load(); })
                  .catch((err: Error) => toast.error(err.message))
                  .finally(() => setBusy(false));
              }}
            >
              保存
            </Button>
          </>
        }
      >
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="品名" htmlFor="inv-name" required error={nameError}><Input id="inv-name" value={form.name} invalid={Boolean(nameError)} onChange={(e) => { setForm({ ...form, name: e.target.value }); setNameError(""); }} /></Field>
          <Field label="型号/规格" htmlFor="inv-model"><Input id="inv-model" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} /></Field>
          <Field label="单位" htmlFor="inv-unit"><Input id="inv-unit" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></Field>
          <Field label="期初数量" htmlFor="inv-qty"><NumberInput id="inv-qty" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></Field>
          <Field label="参考成本" htmlFor="inv-cost"><NumberInput id="inv-cost" value={form.avg_cost} onChange={(e) => setForm({ ...form, avg_cost: e.target.value })} /></Field>
          <Field label="安全库存" htmlFor="inv-min"><NumberInput id="inv-min" value={form.min_stock} onChange={(e) => setForm({ ...form, min_stock: e.target.value })} /></Field>
          <Field label="库位/仓库" htmlFor="inv-loc"><Input id="inv-loc" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></Field>
          <Field label="默认供应商" htmlFor="inv-supplier">
            <SupplierCombobox
              suppliers={suppliers}
              value={form.supplier_id}
              onChange={(id) => setForm({ ...form, supplier_id: id })}
              onCreated={(supplier) => setSuppliers((prev) => [...prev, supplier])}
              emptyLabel="不指定"
              placeholder="搜索供应商"
              ariaLabel="默认供应商"
            />
          </Field>
          <Field label="备注" htmlFor="inv-notes" className="md:col-span-2">
            <Textarea id="inv-notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} />
          </Field>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(moveType)}
        title={moveType === "in" ? "入库" : moveType === "out" ? "出库" : "盘点调整"}
        onClose={closeMove}
        footer={
          <>
            <Button variant="secondary" onClick={closeMove}>取消</Button>
            <Button
              loading={busy}
              onClick={() => {
                const nextErrors: { item?: string; qty?: string } = {};
                const missing: string[] = [];
                if (!selectedMoveItem) {
                  nextErrors.item = "请选择商品";
                  missing.push("商品");
                }
                const amount = Number(moveQty);
                if (moveQty.trim() === "" || Number.isNaN(amount) || (moveType === "adjust" ? amount < 0 : !(amount > 0))) {
                  nextErrors.qty = moveType === "adjust" ? "盘点数量不能为负数" : "数量需大于 0";
                  missing.push(moveType === "adjust" ? "盘点后数量" : "数量");
                }
                if (missing.length) {
                  setMoveErrors(nextErrors);
                  toast.error(requiredToast(missing));
                  window.setTimeout(() => scrollToInvalid(), 0);
                  return;
                }
                if (!selectedMoveItem) return;
                const previous = items;
                const nextQty = moveType === "adjust" ? amount : moveType === "in" ? selectedMoveItem.quantity + amount : selectedMoveItem.quantity - amount;
                setItems((prev) => prev.map((item) => item.id === selectedMoveItem.id ? { ...item, quantity: nextQty, stock_value: nextQty * item.avg_cost, low_stock: nextQty <= item.min_stock } : item));
                setMoveType(null);
                setBusy(true);
                api(`/api/inventory/${selectedMoveItem.id}/move`, {
                  method: "POST",
                  body: JSON.stringify({ type: moveType, quantity: amount, unit_cost: Number(moveCost || 0), note: moveNote }),
                })
                  .then(() => { invalidateAfterMutation("/api/inventory"); toast.success("库存已更新"); return load(); })
                  .catch((err: Error) => { setItems(previous); toast.error(err.message); })
                  .finally(() => setBusy(false));
              }}
            >
              确认
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="商品" htmlFor="move-item" required error={moveErrors.item}>
            <select id="move-item" aria-invalid={moveErrors.item ? true : undefined} className={`h-9 w-full rounded-md border bg-surface px-3 text-sm ${moveErrors.item ? "border-danger" : "border-line-strong"}`} value={selectedMoveItem?.id ?? 0} onChange={(e) => { setMoveItemId(Number(e.target.value)); setMoveErrors((prev) => ({ ...prev, item: undefined })); }}>
              {items.map((item) => <option key={item.id} value={item.id}>{item.name}{item.model ? ` · ${item.model}` : ""} · 库存 {qty(item.quantity)}</option>)}
            </select>
          </Field>
          <Field label={moveType === "adjust" ? "盘点后数量" : "数量"} htmlFor="move-qty" required error={moveErrors.qty}>
            <NumberInput id="move-qty" value={moveQty} invalid={Boolean(moveErrors.qty)} onChange={(e) => { setMoveQty(e.target.value); setMoveErrors((prev) => ({ ...prev, qty: undefined })); }} />
          </Field>
          {moveType === "in" && (
            <Field label="入库成本" htmlFor="move-cost">
              <NumberInput id="move-cost" value={moveCost} onChange={(e) => setMoveCost(e.target.value)} />
            </Field>
          )}
          <Field label="备注" htmlFor="move-note"><Input id="move-note" value={moveNote} onChange={(e) => setMoveNote(e.target.value)} /></Field>
        </div>
      </Dialog>

      <Drawer wide open={Boolean(ledgerItem)} title={ledgerItem ? `${ledgerItem.name} 出入库流水` : "出入库流水"} onClose={closeLedger}>
        <MovementTable rows={ledgerMoves} compact />
      </Drawer>
    </div>
  );
}

function MovementTable({ rows, compact = false }: { rows: InventoryMovement[]; compact?: boolean }) {
  if (rows.length === 0) return <EmptyState title="暂无出入库流水" />;
  return (
    <div className={compact ? "overflow-x-auto" : "sheet-wrap"}>
      <table className="sheet inventory-sheet">
        <thead>
          <tr>
            <th scope="col" className="text-col">日期</th>
            {!compact && <th scope="col" className="text-col">品名</th>}
            {!compact && <th scope="col" className="text-col">型号</th>}
            <th scope="col" className="text-col">类型</th>
            <th scope="col" className="num">数量变动</th>
            <th scope="col" className="num">结存</th>
            <th scope="col" className="text-col">关联单号</th>
            <th scope="col" className="text-col">备注</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="text-col">{dateTimeText(row.created_at)}</td>
              {!compact && <td className="text-col">{row.item_name}</td>}
              {!compact && <td className="text-col">{row.item_model || "—"}</td>}
              <td className="text-col"><StatusBadge status={row.type === "in" ? "入库" : row.type === "out" ? "出库" : "盘点调整"} /></td>
              <td className="num">{row.quantity_delta > 0 ? `+${qty(row.quantity_delta)}` : qty(row.quantity_delta)}</td>
              <td className="num">{qty(row.balance_after)}</td>
              <td className="text-col">{row.ref_no || "—"}</td>
              <td className="text-col max-w-56 whitespace-normal">{row.note || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
