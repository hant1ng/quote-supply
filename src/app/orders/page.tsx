"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Card, ConfirmDialog, EmptyState, PageHeader, PageSkeleton, SearchInput, StatusBadge, useToast } from "@/components/ui";
import { api } from "@/lib/client";
import { cachedApi, invalidateAfterMutation, peekCache, writeCache } from "@/lib/client-cache";
import { ORDER_STATUSES, moneyYuan } from "@/lib/format";
import type { SalesOrder } from "@/lib/types";

type DeletePreview = { order_no: string; deliveries: number; items: number };

export default function OrdersPage() {
  const toast = useToast();
  const searchRef = useRef<HTMLDivElement>(null);
  const [orders, setOrders] = useState<SalesOrder[] | null>(() => peekCache<SalesOrder[]>("/api/orders?limit=200") ?? null);
  const [status, setStatus] = useState("全部");
  const [query, setQuery] = useState("");
  const [openSuggest, setOpenSuggest] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<SalesOrder | null>(null);
  const [preview, setPreview] = useState<DeletePreview | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [box, setBox] = useState({ top: 0, left: 0, width: 320 });
  const [hasMore, setHasMore] = useState(false);

  async function load(q = query, offset = 0, signal?: AbortSignal) {
    const params = new URLSearchParams({ limit: "200" });
    if (offset > 0) params.set("offset", String(offset));
    if (q.trim()) params.set("q", q.trim());
    if (status !== "全部") params.set("status", status);
    const path = `/api/orders?${params.toString()}`;
    const rows = q.trim() || offset > 0 || status !== "全部"
      ? await api<SalesOrder[]>(path, { signal })
      : await cachedApi<SalesOrder[]>(path);
    setOrders((prev) => (offset > 0 && prev ? [...prev, ...rows] : rows));
    setHasMore(rows.length === 200);
    if (!q.trim() && status === "全部" && offset === 0) writeCache("/api/orders?limit=200", rows);
  }

  useEffect(() => {
    const controller = new AbortController();
    const handle = window.setTimeout(() => {
      load(query, 0, controller.signal).catch((err: Error) => {
        if (err.name !== "AbortError") setError(err.message);
      });
    }, query ? 150 : 0);
    return () => {
      controller.abort();
      window.clearTimeout(handle);
    };
    // 搜索词或状态变化时重新拉取订单。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, status]);

  useEffect(() => {
    if (!openSuggest || !searchRef.current) return;
    const update = () => {
      const rect = searchRef.current?.getBoundingClientRect();
      if (!rect) return;
      setBox({ top: rect.bottom + 4, left: rect.left, width: Math.max(rect.width, 320) });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [openSuggest, query]);

  const filtered = useMemo(() => orders ?? [], [orders]);

  async function askDelete(order: SalesOrder) {
    setPending(order);
    setPreview(await api<DeletePreview>(`/api/orders/${order.id}/delete-preview`));
  }

  async function confirmDelete() {
    if (!pending) return;
    setDeleting(true);
    try {
      const removed = pending;
      setOrders((prev) => (prev ?? []).filter((order) => order.id !== removed.id));
      setPending(null);
      setPreview(null);
      try {
        await api(`/api/orders/${removed.id}`, { method: "DELETE" });
        invalidateAfterMutation(`/api/orders/${removed.id}`);
        toast.success(`已删除订单 ${removed.order_no}`);
      } catch (err) {
        setOrders((prev) => [removed, ...(prev ?? [])]);
        throw err;
      }
    } finally {
      setDeleting(false);
    }
  }

  if (error && !orders) return <EmptyState title="订单加载失败" description={error} />;
  if (!orders) return <PageSkeleton />;

  const suggestions = query.trim() ? filtered.slice(0, 8) : [];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="订单"
        description="按订单号、客户、客户采购、品名、型号或供应商即时搜索，点选即可进入订单。"
        actions={<Button href="/orders/new">新建订单</Button>}
      />
      <div ref={searchRef} className="relative">
        <SearchInput
          value={query}
          onValueChange={(value) => {
            setQuery(value);
            setOpenSuggest(Boolean(value.trim()));
          }}
          placeholder="搜索订单号、客户、客户采购、品名、型号、品牌、供应商、备注"
          aria-label="搜索订单"
          onFocus={() => setOpenSuggest(Boolean(query.trim()))}
        />
      </div>
      {openSuggest && suggestions.length > 0 && typeof document !== "undefined"
        ? createPortal(
            <div
              role="listbox"
              className="fixed z-50 overflow-auto rounded-lg border border-line bg-surface py-1 shadow-overlay"
              style={{ top: box.top, left: box.left, width: box.width, maxHeight: 320 }}
            >
              {suggestions.map((order) => (
                <Link
                  key={order.id}
                  href={`/orders/${order.id}`}
                  className="block px-3 py-2 hover:bg-hover"
                  onClick={() => setOpenSuggest(false)}
                >
                  <strong className="block text-sm text-ink">{order.order_no}</strong>
                  <span className="block text-xs text-muted">
                    {order.customer_name}
                    {order.buyer_name ? ` · 客户采购 ${order.buyer_name}` : ""}
                  </span>
                  <span className="block text-xs text-accent-text">{(order.match_reasons ?? []).join(" · ")}</span>
                </Link>
              ))}
            </div>,
            document.body,
          )
        : null}
      <div className="flex flex-wrap gap-2" role="group" aria-label="按状态筛选订单">
        {["全部", ...ORDER_STATUSES].map((item) => (
          <Button key={item} size="sm" variant={status === item ? "primary" : "secondary"} onClick={() => setStatus(item)}>
            {item}
          </Button>
        ))}
      </div>
      {filtered.length === 0 ? <EmptyState title="没有符合条件的订单" /> : (
        <ul className="flex flex-col gap-3">
          {filtered.map((order) => (
            <li key={order.id}>
              <Card>
                <div className="flex items-start justify-between gap-3">
                  <Link href={`/orders/${order.id}`} className="min-w-0 flex-1 rounded-lg hover:bg-hover">
                    <strong className="text-ink">{order.order_no}</strong>
                    <p className="mt-2 text-sm text-muted">
                      {order.customer_name}
                      {order.buyer_name ? ` · 客户采购 ${order.buyer_name}` : ""}
                      {" · "}成交 {moneyYuan(order.amount)} · 已送完 {order.delivered_items ?? 0} / {order.total_items ?? 0} 项
                    </p>
                    {query.trim() && order.match_reasons?.length ? (
                      <p className="mt-1 text-xs text-accent-text">{order.match_reasons.join(" · ")}</p>
                    ) : null}
                  </Link>
                  <div className="flex shrink-0 items-center gap-2">
                    <StatusBadge status={order.status ?? "待送货"} />
                    <Button variant="danger" size="sm" onClick={() => askDelete(order).catch((err: Error) => toast.error(err.message))}>删除</Button>
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={Boolean(pending)}
        title="删除订单"
        description={preview ? `将删除订单 ${preview.order_no}，同时删除 ${preview.items} 行明细和 ${preview.deliveries} 张送货单。此操作不可恢复。` : "将删除这张订单及其明细和送货单。"}
        confirmLabel="删除订单"
        danger
        busy={deleting}
        onClose={() => { setPending(null); setPreview(null); }}
        onConfirm={() => confirmDelete().catch((err: Error) => toast.error(err.message))}
      />
      {hasMore ? <Button variant="secondary" onClick={() => load(query, orders?.length ?? 0).catch((err: Error) => toast.error(err.message))}>加载更多订单</Button> : null}
    </div>
  );
}
