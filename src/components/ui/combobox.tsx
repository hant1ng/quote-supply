"use client";

import { createPortal } from "react-dom";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { api } from "@/lib/client";
import { fuzzyMatch, scoreMatch } from "@/lib/fuzzy";
import { money } from "@/lib/format";
import type { Customer, ItemSuggestion, SalesOrder, Supplier } from "@/lib/types";
import { cn } from "./cn";

const RECENT_KEY = "qs-recent-suppliers";
const MAX_VISIBLE = 40;

function readRecent(): number[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.map(Number).filter((id) => id > 0) : [];
  } catch {
    return [];
  }
}

function rememberSupplier(id: number) {
  const next = [id, ...readRecent().filter((item) => item !== id)].slice(0, 12);
  window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
}

function useFloating(open: boolean, anchor: RefObject<HTMLElement | null>) {
  const [style, setStyle] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const update = () => {
      const rect = anchor.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.max(rect.width, 280);
      const left = Math.min(rect.left, window.innerWidth - width - 8);
      const below = window.innerHeight - rect.bottom;
      const openUp = below < 220 && rect.top > below;
      setStyle({
        position: "fixed",
        left: Math.max(8, left),
        width,
        zIndex: 80,
        maxHeight: 280,
        ...(openUp ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, anchor]);
  return style;
}

function FloatingList({
  open,
  anchor,
  children,
}: {
  open: boolean;
  anchor: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const style = useFloating(open, anchor);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!open || !mounted) return null;
  return createPortal(
    <div
      role="listbox"
      className="overflow-auto rounded-lg border border-line bg-surface py-1 shadow-overlay"
      style={style}
    >
      {children}
    </div>,
    document.body,
  );
}

export function TextSuggest({
  value,
  onChange,
  suggestions,
  placeholder,
  ariaLabel,
  id,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  suggestions: string[];
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  className?: string;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const matches = useMemo(() => {
    const q = value.trim();
    return suggestions.filter((item) => !q || fuzzyMatch(item, q)).slice(0, 12);
  }, [suggestions, value]);

  function choose(next: string) {
    onChange(next);
    setOpen(false);
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      setOpen(true);
      return;
    }
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(matches.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter" && matches[active]) {
      event.preventDefault();
      choose(matches[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div ref={anchor} className={cn("relative", className)}>
      <input
        id={id}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        className="h-9 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-faint focus-visible:border-accent"
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKey}
      />
      <FloatingList open={open && matches.length > 0} anchor={anchor}>
        <div id={listId}>
          {matches.map((item, index) => (
            <button
              key={item}
              type="button"
              role="option"
              aria-selected={index === active}
              aria-label={item}
              className={cn("block w-full px-3 py-2 text-left text-sm hover:bg-hover", index === active && "bg-selected")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(item)}
            >
              {item}
            </button>
          ))}
        </div>
      </FloatingList>
    </div>
  );
}

export function SupplierCombobox({
  suppliers,
  value,
  onChange,
  onCreated,
  allowEmpty = true,
  emptyLabel = "未选",
  placeholder = "搜索供应商",
  ariaLabel = "供应商",
  className,
  inputClassName,
  dataRow,
  dataCol,
}: {
  suppliers: Supplier[];
  value: number | null;
  onChange: (id: number | null) => void;
  onCreated?: (supplier: Supplier) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  inputClassName?: string;
  dataRow?: number;
  dataCol?: number;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
  const listId = useId();
  const selected = suppliers.find((item) => item.id === value) ?? null;
  const recent = readRecent();

  const ranked = useMemo(() => {
    const q = query.trim();
    const scored = suppliers
      .map((supplier) => {
        const hay = `${supplier.name} ${supplier.contact} ${supplier.phone} ${supplier.notes} ${supplier.categories}`;
        return { supplier, score: q ? scoreMatch(hay, q) || (fuzzyMatch(hay, q) ? 20 : 0) : 1 };
      })
      .filter((row) => row.score > 0)
      .sort((a, b) => {
        if (!q) {
          const ai = recent.indexOf(a.supplier.id);
          const bi = recent.indexOf(b.supplier.id);
          if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
        }
        return b.score - a.score || a.supplier.name.localeCompare(b.supplier.name, "zh-CN");
      });
    return scored;
  }, [suppliers, query, recent]);

  const visible = ranked.slice(0, MAX_VISIBLE);
  const exact = suppliers.some((supplier) => supplier.name.trim().toLowerCase() === query.trim().toLowerCase());
  const canCreate = Boolean(query.trim()) && !exact;
  const optionCount = (allowEmpty ? 1 : 0) + visible.length + (canCreate ? 1 : 0);

  function pick(id: number | null) {
    onChange(id);
    if (id) rememberSupplier(id);
    setQuery("");
    setOpen(false);
  }

  async function createSupplier() {
    const name = query.trim();
    if (!name || creating) return;
    setCreating(true);
    try {
      const created = await api<Supplier>("/api/suppliers", {
        method: "POST",
        body: JSON.stringify({ name, categories: "", contact: "", phone: "", payment_terms: "", notes: "" }),
      });
      onCreated?.(created);
      pick(created.id);
    } finally {
      setCreating(false);
    }
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === "Escape") {
      event.stopPropagation();
    }
    if (!open && (event.key === "ArrowDown" || event.key === "Enter")) {
      setOpen(true);
      return;
    }
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(optionCount - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      let cursor = 0;
      if (allowEmpty) {
        if (active === 0) {
          pick(null);
          return;
        }
        cursor = 1;
      }
      const supplier = visible[active - cursor]?.supplier;
      if (supplier) pick(supplier.id);
      else if (canCreate) void createSupplier();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      setQuery("");
    }
  }

  return (
    <div ref={anchor} className={cn("relative min-w-36", className)}>
      <input
        value={open ? query : selected?.name ?? ""}
        placeholder={selected ? selected.name : placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        data-row={dataRow}
        data-col={dataCol}
        className={cn(
          "h-9 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-faint focus-visible:border-accent",
          inputClassName,
        )}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => {
          setQuery("");
          setOpen(true);
          setActive(0);
        }}
        onBlur={() => window.setTimeout(() => { setOpen(false); setQuery(""); }, 140)}
        onKeyDown={onKey}
      />
      <FloatingList open={open} anchor={anchor}>
        {allowEmpty ? (
          <button
            type="button"
            role="option"
            aria-selected={value == null}
            className={cn("block w-full px-3 py-2 text-left text-sm text-muted hover:bg-hover", active === 0 && "bg-selected")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(null)}
          >
            {emptyLabel}
          </button>
        ) : null}
        {!query.trim() && recent.length > 0 ? <p className="px-3 py-1 text-xs text-muted">最近使用</p> : null}
        {visible.map((row, index) => {
          const optionIndex = (allowEmpty ? 1 : 0) + index;
          return (
            <button
              key={row.supplier.id}
              type="button"
              role="option"
              aria-selected={row.supplier.id === value}
              className={cn("block w-full px-3 py-2 text-left text-sm hover:bg-hover", optionIndex === active && "bg-selected")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(row.supplier.id)}
            >
              <span className="block text-ink">{row.supplier.name}</span>
              <span className="block text-xs text-muted">{[row.supplier.contact, row.supplier.phone].filter(Boolean).join(" · ") || "无联系人"}</span>
            </button>
          );
        })}
        {ranked.length > MAX_VISIBLE ? <p className="px-3 py-1 text-xs text-muted">仅显示前 {MAX_VISIBLE} 条，请继续输入缩小范围</p> : null}
        {visible.length === 0 && !canCreate ? <p className="px-3 py-2 text-sm text-muted">没有匹配的供应商</p> : null}
        {canCreate ? (
          <button
            type="button"
            role="option"
            aria-selected={false}
            className={cn("block w-full px-3 py-2 text-left text-sm text-accent-text hover:bg-hover", active === optionCount - 1 && "bg-selected")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void createSupplier()}
          >
            + 新建供应商「{query.trim()}」
          </button>
        ) : null}
      </FloatingList>
    </div>
  );
}

export function ItemSuggestInput({
  value,
  onChange,
  onPick,
  ariaLabel,
  dataRow,
  dataCol,
  className,
  invalid,
}: {
  value: string;
  onChange: (value: string) => void;
  onPick: (suggestion: ItemSuggestion) => void;
  ariaLabel: string;
  dataRow: number;
  dataCol: number;
  className?: string;
  invalid?: boolean;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [items, setItems] = useState<ItemSuggestion[]>([]);
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const handle = window.setTimeout(() => {
      api<ItemSuggestion[]>(`/api/item-suggestions?q=${encodeURIComponent(draft)}`, { signal: controller.signal })
        .then(setItems)
        .catch((err: Error) => {
          if (err.name !== "AbortError") setItems([]);
        });
    }, 140);
    return () => {
      controller.abort();
      window.clearTimeout(handle);
    };
  }, [open, draft]);

  function choose(item: ItemSuggestion) {
    onPick(item);
    setOpen(false);
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === "Escape") {
      event.stopPropagation();
    }
    if (!open && event.key === "ArrowDown") {
      setOpen(true);
      return;
    }
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(items.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter" && items[active]) {
      event.preventDefault();
      choose(items[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div ref={anchor} className="relative">
      <input
        className={cn(className, invalid && "invalid")}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        value={draft}
        data-row={dataRow}
        data-col={dataCol}
        autoComplete="off"
        onChange={(event) => {
          setDraft(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          if (draft !== value) onChange(draft);
          window.setTimeout(() => setOpen(false), 140);
        }}
        onKeyDown={onKey}
      />
      <FloatingList open={open && items.length > 0} anchor={anchor}>
        {items.map((item, index) => (
          <button
            key={`${item.product_name}-${item.spec}-${index}`}
            type="button"
            role="option"
            aria-selected={index === active}
            className={cn("block w-full px-3 py-2 text-left text-sm hover:bg-hover", index === active && "bg-selected")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(item)}
          >
            <span className="block text-ink">{item.product_name}{item.spec ? ` · ${item.spec}` : ""}</span>
            <span className="block text-xs text-muted">
              {item.unit} · 售价 {money(item.customer_price)} / 成本 {money(item.purchase_price)}
              {item.supplier_name ? ` · ${item.supplier_name}` : ""}
              {item.stock_qty != null ? ` · 库存 ${item.stock_qty}` : ""}
            </span>
          </button>
        ))}
      </FloatingList>
    </div>
  );
}

export function CustomerCombobox({
  customers,
  value,
  onChange,
  allowEmpty = true,
  emptyLabel = "全部客户",
  placeholder = "搜索客户",
  ariaLabel = "客户",
  className,
  id,
  invalid,
}: {
  customers: Customer[];
  value: number | null;
  onChange: (id: number | null) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  id?: string;
  invalid?: boolean;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const selected = customers.find((item) => item.id === value) ?? null;
  const visible = useMemo(() => {
    const q = query.trim();
    return customers
      .map((customer) => {
        const hay = `${customer.name} ${customer.contact} ${customer.phone} ${customer.notes}`;
        return { customer, score: q ? scoreMatch(hay, q) || (fuzzyMatch(hay, q) ? 20 : 0) : 1 };
      })
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score || a.customer.name.localeCompare(b.customer.name, "zh-CN"))
      .slice(0, MAX_VISIBLE);
  }, [customers, query]);
  const optionCount = (allowEmpty ? 1 : 0) + visible.length;

  function pick(id: number | null) {
    onChange(id);
    setQuery("");
    setOpen(false);
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === "Escape") {
      event.stopPropagation();
    }
    if (!open && (event.key === "ArrowDown" || event.key === "Enter")) {
      setOpen(true);
      return;
    }
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(optionCount - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (allowEmpty && active === 0) pick(null);
      else {
        const customer = visible[active - (allowEmpty ? 1 : 0)]?.customer;
        if (customer) pick(customer.id);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      setQuery("");
    }
  }

  return (
    <div ref={anchor} className={cn("relative min-w-36", className)}>
      <input
        id={id}
        value={open ? query : selected?.name ?? ""}
        placeholder={selected ? selected.name : placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-invalid={invalid || undefined}
        className={cn(
          "h-9 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-faint focus-visible:border-accent",
          invalid && "border-danger",
        )}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => {
          setOpen(true);
          setQuery("");
        }}
        onBlur={() => window.setTimeout(() => { setOpen(false); setQuery(""); }, 140)}
        onKeyDown={onKey}
      />
      <FloatingList open={open} anchor={anchor}>
        <div id={listId} role="listbox" aria-label={ariaLabel}>
          {allowEmpty ? (
            <button
              type="button"
              role="option"
              aria-selected={active === 0}
              className={cn("block w-full px-3 py-2 text-left text-sm hover:bg-hover", active === 0 && "bg-selected")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(null)}
            >
              {emptyLabel}
            </button>
          ) : null}
          {visible.map((row, index) => (
            <button
              key={row.customer.id}
              type="button"
              role="option"
              aria-selected={active === index + (allowEmpty ? 1 : 0)}
              className={cn("block w-full px-3 py-2 text-left text-sm hover:bg-hover", active === index + (allowEmpty ? 1 : 0) && "bg-selected")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(row.customer.id)}
            >
              {row.customer.name}
            </button>
          ))}
        </div>
      </FloatingList>
    </div>
  );
}

function remainingText(order: SalesOrder): string {
  return `待送 ${order.remaining_qty ?? 0}件 / ${order.total_items ?? 0}行`;
}

function orderLabel(order: SalesOrder): string {
  return `${order.order_no} · ${order.customer_name ?? "未指定客户"} · ${order.buyer_name || "未填客户采购"} · ${remainingText(order)} · ${order.order_date || "未填日期"}`;
}

export function OrderCombobox({
  value,
  onChange,
  customerId = 0,
  deliverableOnly = true,
  placeholder = "搜索订单号、客户、客户采购、品名、型号",
  ariaLabel = "选择订单",
  id,
}: {
  value: number | null;
  onChange: (order: SalesOrder | null) => void;
  customerId?: number;
  deliverableOnly?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [selected, setSelected] = useState<SalesOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const listId = useId();

  useEffect(() => {
    if (!value) {
      setSelected(null);
      return;
    }
    if (selected?.id === value) return;
    api<SalesOrder>(`/api/orders/${value}`).then(setSelected).catch(() => setSelected(null));
  }, [value, selected?.id]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    const handle = window.setTimeout(() => {
      const params = new URLSearchParams({
        q: query.trim(),
        deliverable_only: deliverableOnly ? "true" : "false",
        limit: "30",
      });
      if (customerId) params.set("customer_id", String(customerId));
      api<SalesOrder[]>(`/api/orders?${params.toString()}`, { signal: controller.signal })
        .then((rows) => {
          setOrders(rows);
          setActive(0);
        })
        .catch((err: Error) => {
          if (err.name !== "AbortError") setOrders([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 160);
    return () => {
      controller.abort();
      window.clearTimeout(handle);
    };
  }, [open, query, customerId, deliverableOnly]);

  function pick(order: SalesOrder | null) {
    setSelected(order);
    onChange(order);
    setQuery("");
    setOpen(false);
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === "Escape") {
      event.stopPropagation();
    }
    if (!open && (event.key === "ArrowDown" || event.key === "Enter")) {
      setOpen(true);
      return;
    }
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(Math.max(orders.length - 1, 0), index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const order = orders[active];
      if (order) pick(order);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      setQuery("");
    }
  }

  return (
    <div ref={anchor} className="relative min-w-36">
      <input
        id={id}
        value={open ? query : selected ? orderLabel(selected) : ""}
        placeholder={selected ? orderLabel(selected) : placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        className="h-9 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-faint focus-visible:border-accent"
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => {
          setOpen(true);
          setQuery("");
        }}
        onBlur={() => window.setTimeout(() => { setOpen(false); setQuery(""); }, 140)}
        onKeyDown={onKey}
      />
      <FloatingList open={open} anchor={anchor}>
        <div id={listId} role="listbox" aria-label={ariaLabel}>
          {loading ? <p className="px-3 py-2 text-sm text-muted">正在搜索订单…</p> : null}
          {!loading && orders.length === 0 ? <p className="px-3 py-2 text-sm text-muted">没有匹配的订单</p> : null}
          {orders.map((order, index) => (
            <button
              key={order.id}
              type="button"
              role="option"
              aria-selected={active === index}
              className={cn("block w-full px-3 py-2 text-left text-sm hover:bg-hover", active === index && "bg-selected")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(order)}
            >
              <span className="block text-ink">
                {order.order_no} · {order.customer_name ?? "未指定客户"} · {order.buyer_name || "未填客户采购"}
              </span>
              <span className="block text-xs text-muted">
                {remainingText(order)}
                {order.order_date ? ` · ${order.order_date}` : ""}
                {(order.match_reasons ?? []).length ? ` · ${(order.match_reasons ?? []).join(" · ")}` : ""}
              </span>
            </button>
          ))}
        </div>
      </FloatingList>
    </div>
  );
}
