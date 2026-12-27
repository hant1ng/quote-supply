"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Card, Checkbox, CustomerCombobox, EmptyState, PageHeader, PageSkeleton, SearchInput, StatusBadge } from "@/components/ui";
import { api } from "@/lib/client";
import { cachedApi, peekCache } from "@/lib/client-cache";
import type { Customer, DeliveryNote } from "@/lib/types";

export default function DeliveriesPage() {
  const searchRef = useRef<HTMLDivElement>(null);
  const [notes, setNotes] = useState<DeliveryNote[] | null>(() => peekCache<DeliveryNote[]>("/api/deliveries") ?? null);
  const [customers, setCustomers] = useState<Customer[]>(() => peekCache<Customer[]>("/api/customers") ?? []);
  const [customerId, setCustomerId] = useState(0);
  const [query, setQuery] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [openSuggest, setOpenSuggest] = useState(false);
  const [error, setError] = useState("");
  const [box, setBox] = useState({ top: 0, left: 0, width: 320 });

  async function load(q = query, customer = customerId, openOnly = onlyOpen, signal?: AbortSignal) {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (customer) params.set("customer_id", String(customer));
    if (openOnly) params.set("status", "未完成");
    const path = params.toString() ? `/api/deliveries?${params.toString()}` : "/api/deliveries";
    const rows = !q.trim() && !customer && !openOnly
      ? await cachedApi<DeliveryNote[]>(path)
      : await api<DeliveryNote[]>(path, { signal });
    setNotes(rows);
  }

  useEffect(() => {
    cachedApi<Customer[]>("/api/customers").then(setCustomers).catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const handle = window.setTimeout(() => {
      load(query, customerId, onlyOpen, controller.signal).catch((err: Error) => {
        if (err.name !== "AbortError") setError(err.message);
      });
    }, query ? 150 : 0);
    return () => {
      controller.abort();
      window.clearTimeout(handle);
    };
    // 搜索词、客户和未完成筛选变化时重新拉取送货单。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, customerId, onlyOpen]);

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

  if (error && !notes) return <EmptyState title="送货单加载失败" description={error} />;
  if (!notes) return <PageSkeleton />;

  const suggestions = query.trim() ? notes.slice(0, 8) : [];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="送货管理"
        description="按送货单号、订单号、客户、客户采购、品名或型号即时搜索，再按客户筛选后分批送货。"
        actions={<Button href="/deliveries/new">新建送货单</Button>}
      />
      <div ref={searchRef} className="relative">
        <SearchInput
          value={query}
          onValueChange={(value) => {
            setQuery(value);
            setOpenSuggest(Boolean(value.trim()));
          }}
          placeholder="搜索送货单号、订单号、客户、客户采购、品名、型号、物流单号、司机、备注"
          aria-label="搜索送货单"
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
              {suggestions.map((note) => (
                <Link
                  key={note.id}
                  href={`/deliveries/${note.id}`}
                  className="block px-3 py-2 hover:bg-hover"
                  onClick={() => setOpenSuggest(false)}
                >
                  <strong className="block text-sm text-ink">{note.dn_no}</strong>
                  <span className="block text-xs text-muted">
                    {note.order_no} · {note.customer_name}
                    {note.buyer_name ? ` · 客户采购 ${note.buyer_name}` : ""}
                  </span>
                  <span className="block text-xs text-accent-text">{(note.match_reasons ?? []).join(" · ")}</span>
                </Link>
              ))}
            </div>,
            document.body,
          )
        : null}
      <Card className="grid gap-3 md:grid-cols-2">
        <div>
          <p className="mb-1.5 text-[13px] text-muted">按客户筛选</p>
          <CustomerCombobox
            customers={customers}
            value={customerId || null}
            onChange={(id) => setCustomerId(id ?? 0)}
            emptyLabel="全部客户"
            placeholder="搜索客户"
            ariaLabel="按客户筛选"
          />
        </div>
        <div className="flex items-end">
          <Checkbox label="仅看未完成" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
        </div>
      </Card>
      {notes.length === 0 ? <EmptyState title="没有符合条件的送货单" /> : (
        <ul className="flex flex-col gap-3">
          {notes.map((note) => (
            <li key={note.id}>
              <Link href={`/deliveries/${note.id}`} className="block rounded-lg hover:bg-hover">
                <Card>
                  <div className="flex items-start justify-between gap-3">
                    <strong>{note.dn_no} · {note.customer_name || "未指定客户"}</strong>
                    <StatusBadge status={note.status} />
                  </div>
                  <p className="mt-2 text-sm text-muted">{note.order_no}{note.buyer_name ? ` · 客户采购 ${note.buyer_name}` : ""}</p>
                  {query.trim() && note.match_reasons?.length ? (
                    <p className="mt-1 text-xs text-accent-text">{note.match_reasons.join(" · ")}</p>
                  ) : null}
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
