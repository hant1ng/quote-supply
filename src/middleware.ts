import { NextResponse, type NextRequest } from "next/server";
import { getIdentity } from "../cursor/identity";
import { safeNextPath } from "./lib/redirect";

const SESSION_COOKIE = "qs_session";
const PUBLIC_PREFIXES = ["/login", "/api/auth/", "/api/health", "/_next/", "/favicon.ico"];

function standaloneAuthEnabled(): boolean {
  return (process.env.AUTH_MODE ?? "").trim() === "standalone";
}

function hasGrokIdentity(request: NextRequest): boolean {
  return Boolean(request.headers.get("x-cursor-identity-v2") || request.headers.get("x-cursor-identity"));
}

function accessPassword(): string {
  return process.env.APP_ACCESS_PASSWORD ?? "";
}

function base64Url(bytes: ArrayBuffer): string {
  const binary = String.fromCharCode(...new Uint8Array(bytes));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualText(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  const length = Math.max(a.length, b.length);
  let diff = a.length === b.length ? 0 : 1;
  for (let i = 0; i < length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

async function hmacSha256(secret: string, payload: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
}

async function sessionSecret(): Promise<string> {
  const explicit = (process.env.SESSION_SECRET ?? "").trim();
  if (standaloneAuthEnabled()) return explicit;
  if (explicit && !explicit.startsWith("change_me_")) return explicit;
  const password = accessPassword();
  if (!password) return "";
  return hex(await hmacSha256("qs-hosted-session", password));
}

async function sessionValid(token: string | undefined): Promise<boolean> {
  const secret = await sessionSecret();
  if (!secret || !token) return false;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  const signed = await hmacSha256(secret, payload);
  if (!timingSafeEqualText(base64Url(signed), signature)) return false;
  try {
    const padded = payload.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (payload.length % 4)) % 4);
    const parsed = JSON.parse(atob(padded)) as { u?: unknown; exp?: unknown };
    return typeof parsed.u === "string" && typeof parsed.exp === "number" && parsed.exp >= Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function deny(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "未登录" }, { status: 401, headers: { "cache-control": "private, no-store" } });
  }
  const next = safeNextPath(pathname);
  // Next.js rejects a relative Location and may rewrite nextUrl to localhost,
  // so rebuild the login URL from a validated Host header.
  return NextResponse.redirect(`${requestOrigin(request)}/login?next=${encodeURIComponent(next)}`);
}

function requestOrigin(request: NextRequest): string {
  const host = request.headers.get("host") ?? "";
  const safeHost = /^[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(host) || /^\[[0-9a-fA-F:.]+\](?::\d{1,5})?$/.test(host);
  const forwarded = request.headers.get("x-forwarded-proto");
  const proto = forwarded === "https" || forwarded === "http" ? forwarded : request.nextUrl.protocol.replace(":", "") || "http";
  if (safeHost) return `${proto}://${host}`;
  return request.nextUrl.origin;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix))) {
    return NextResponse.next();
  }
  if (hasGrokIdentity(request)) {
    const identity = await getIdentity(request);
    if (identity.verified) return NextResponse.next();
    return deny(request);
  }
  if (await sessionValid(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  return deny(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
