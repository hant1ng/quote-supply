import { api } from "./client";

type Entry = { data: unknown; at: number };

const store = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();
const FRESH_MS = 12_000;

export function peekCache<T>(path: string): T | undefined {
  return store.get(path)?.data as T | undefined;
}

export function writeCache(path: string, data: unknown): void {
  store.set(path, { data, at: Date.now() });
}

export function invalidateCache(prefix = ""): void {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of [...store.keys()]) {
    if (key === prefix || key.startsWith(prefix)) store.delete(key);
  }
}

export function invalidateAfterMutation(path: string): void {
  if (path.startsWith("/api/orders")) {
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
    invalidateCache("/api/deliveries");
    invalidateCache("/api/finance");
  } else if (path.startsWith("/api/deliveries")) {
    invalidateCache("/api/deliveries");
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
    invalidateCache("/api/finance");
    invalidateCache("/api/inventory");
  } else if (path.startsWith("/api/finance")) {
    invalidateCache("/api/finance");
    invalidateCache("/api/dashboard");
  } else if (path.startsWith("/api/inventory")) {
    invalidateCache("/api/inventory");
    invalidateCache("/api/dashboard");
  } else if (path.startsWith("/api/customers") || path.startsWith("/api/suppliers") || path.startsWith("/api/quote-columns") || path.startsWith("/api/settings")) {
    invalidateCache(path.split("?")[0]);
    invalidateCache("/api/dashboard");
  } else {
    invalidateCache();
  }
}

export async function cachedApi<T>(path: string, init?: RequestInit & { force?: boolean }): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  if (method !== "GET") {
    const result = await api<T>(path, init);
    invalidateAfterMutation(path);
    return result;
  }
  const hit = store.get(path);
  const fresh = hit && Date.now() - hit.at < FRESH_MS;
  if (hit && fresh && !init?.force) return hit.data as T;
  return refresh<T>(path, init);
}

async function refresh<T>(path: string, init?: RequestInit): Promise<T> {
  const pending = inflight.get(path);
  if (pending) return pending as Promise<T>;
  const task = api<T>(path, init)
    .then((data) => {
      writeCache(path, data);
      return data;
    })
    .finally(() => {
      inflight.delete(path);
    });
  inflight.set(path, task);
  return task;
}

export function prefetch(path: string): void {
  void cachedApi(path).catch(() => undefined);
}

export const PREFETCH_PATHS: Record<string, string[]> = {
  "/": ["/api/dashboard"],
  "/orders": ["/api/orders?limit=200"],
  "/deliveries": ["/api/deliveries", "/api/customers"],
  "/inventory": ["/api/inventory", "/api/inventory/summary", "/api/inventory/movements", "/api/suppliers"],
  "/finance": [`/api/finance/lines?${new URLSearchParams({ side: "customer", status: "全部", q: "", from: "", to: "" }).toString()}&limit=300&offset=0`, "/api/customers", "/api/suppliers"],
  "/master": ["/api/customers", "/api/suppliers", "/api/price-history?q="],
};
