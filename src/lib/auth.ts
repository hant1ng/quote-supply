import { requireIdentity } from "../../cursor/identity";
import { ensureSeeded } from "./seed";
import {
  hasGrokIdentityHeader,
  readCookie,
  readSessionToken,
  SESSION_COOKIE,
} from "./session";

export async function guard(request: Request): Promise<Response | null> {
  try {
    // A signed-in visitor or API key carries an identity header and must verify.
    if (hasGrokIdentityHeader(request)) {
      const identity = await requireIdentity(request);
      if (identity instanceof Response) return identity;
      await ensureSeeded();
      return null;
    }
    const session = readSessionToken(readCookie(request.headers.get("cookie"), SESSION_COOKIE));
    if (session) {
      await ensureSeeded();
      return null;
    }
    return fail("未登录", 401);
  } catch (error) {
    console.error(error);
    return fail("数据暂时不可用，请稍后重试", 503);
  }
}

export function json(data: unknown, status = 200, cacheControl = "private, no-store"): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": cacheControl },
  });
}

export function jsonMaster(data: unknown): Response {
  return json(data, 200, "private, max-age=20, stale-while-revalidate=60");
}

export function fail(message: string, status = 400): Response {
  return json({ error: message }, status);
}

export async function readJson<T>(request: Request): Promise<T> {
  return (await request.json()) as T;
}

export function publicErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message && /[\u4e00-\u9fff]/.test(message)) return message;
  console.error(error);
  return "操作失败，请稍后重试";
}
