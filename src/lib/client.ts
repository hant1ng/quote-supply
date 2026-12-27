export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "content-type": "application/json" }),
      ...(init?.headers ?? {}),
    },
  });
  if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const contentType = response.headers.get("content-type") ?? "";
  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined" && window.location.pathname !== "/login") {
      const next = `${window.location.pathname}${window.location.search}`;
      window.location.href = `/login?next=${encodeURIComponent(next)}`;
    }
    if (contentType.includes("application/json")) {
      const data = (await response.json()) as { error?: string };
      throw new Error(data.error || "请求失败");
    }
    throw new Error("请求失败");
  }
  if (contentType.includes("application/json")) return (await response.json()) as T;
  return undefined as T;
}
