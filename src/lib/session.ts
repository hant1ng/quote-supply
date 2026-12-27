import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "qs_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const ACCESS_SESSION_USER = "access";

export type SessionUser = {
  username: string;
  exp: number;
};

export type LoginMode = "standalone" | "access" | "locked";

export function standaloneAuthEnabled(): boolean {
  return (process.env.AUTH_MODE ?? "").trim() === "standalone";
}

export function productionRuntime(): boolean {
  return process.env.NODE_ENV === "production";
}

export function accessPassword(): string {
  return process.env.APP_ACCESS_PASSWORD ?? "";
}

export function accessPasswordConfigured(): boolean {
  return accessPassword().trim() !== "";
}

export function loginMode(): LoginMode {
  if (standaloneAuthEnabled()) return "standalone";
  if (accessPasswordConfigured()) return "access";
  return "locked";
}

export function accessLockMessage(): string {
  return "访问密码尚未配置，应用保持锁定。请在应用密钥中设置 APP_ACCESS_PASSWORD。";
}

export function standaloneSecretsProblem(): string | null {
  if (!standaloneAuthEnabled() || !productionRuntime()) return null;
  const password = standalonePassword();
  const secret = (process.env.SESSION_SECRET ?? "").trim();
  if (!password || password.startsWith("change_me_")) {
    return "独立登录未配置有效的管理员密码，请修改 AUTH_PASSWORD 后再启动";
  }
  if (secret.length < 32 || secret.startsWith("change_me_")) {
    return "SESSION_SECRET 至少需要 32 个字符，且不能使用占位值";
  }
  return null;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
const loginState = globalThis as unknown as { loginAttempts?: Map<string, number[]> };

function loginBuckets(): Map<string, number[]> {
  loginState.loginAttempts ??= new Map();
  return loginState.loginAttempts;
}

function recentAttempts(key: string, now: number): number[] {
  const hits = (loginBuckets().get(key) ?? []).filter((stamp) => now - stamp < LOGIN_WINDOW_MS);
  loginBuckets().set(key, hits);
  return hits;
}

export function loginRateLimited(keys: string[]): boolean {
  const now = Date.now();
  return keys.some((key) => recentAttempts(key, now).length >= LOGIN_MAX_ATTEMPTS);
}

export function recordLoginAttempt(keys: string[]): void {
  const now = Date.now();
  for (const key of keys) {
    const hits = recentAttempts(key, now);
    hits.push(now);
    loginBuckets().set(key, hits);
  }
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

export function adminUsername(): string {
  return (process.env.AUTH_USERNAME ?? process.env.ADMIN_USERNAME ?? "admin").trim() || "admin";
}

function standalonePassword(): string {
  return process.env.AUTH_PASSWORD ?? process.env.ADMIN_PASSWORD ?? "";
}

export function sessionSecret(): string {
  const explicit = (process.env.SESSION_SECRET ?? "").trim();
  if (standaloneAuthEnabled()) return explicit;
  if (explicit && !explicit.startsWith("change_me_")) return explicit;
  const password = accessPassword();
  if (!password) return "";
  // Hosted apps persist only APP_ACCESS_PASSWORD. Derive the cookie key from it
  // so SESSION_SECRET does not need to be a user-supplied secret.
  return createHmac("sha256", "qs-hosted-session").update(password).digest("hex");
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}

export function passwordsMatch(input: string, expected: string): boolean {
  const left = createHmac("sha256", "qs-password").update(input).digest();
  const right = createHmac("sha256", "qs-password").update(expected).digest();
  return timingSafeEqual(left, right);
}

export function credentialsMatch(username: string, password: string): boolean {
  const expectedPassword = standalonePassword();
  if (!expectedPassword || !sessionSecret()) return false;
  const userOk = safeEqual(username, adminUsername());
  const passOk = passwordsMatch(password, expectedPassword);
  return userOk && passOk;
}

export function accessPasswordMatch(password: string): boolean {
  const expected = accessPassword();
  if (!expected || !sessionSecret()) return false;
  return passwordsMatch(password, expected);
}

export function accessSessionUsername(): string {
  return ACCESS_SESSION_USER;
}

export function createSessionToken(username: string): string {
  const secret = sessionSecret();
  if (!secret) throw new Error("未配置会话密钥");
  const payload = Buffer.from(
    JSON.stringify({ u: username, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS }),
  ).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

export function readSessionToken(token: string | undefined): SessionUser | null {
  const secret = sessionSecret();
  if (!secret || !token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  const expected = sign(payload, secret);
  if (!safeEqual(signature, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u?: unknown; exp?: unknown };
    if (typeof parsed.u !== "string" || typeof parsed.exp !== "number") return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return { username: parsed.u, exp: parsed.exp };
  } catch {
    return null;
  }
}

export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

export function sessionCookie(token: string, request: Request): string {
  const secure = cookieSecure(request) ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

export function clearSessionCookie(request: Request): string {
  const secure = cookieSecure(request) ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

function cookieSecure(request: Request): boolean {
  if (process.env.COOKIE_SECURE === "1") return true;
  if (process.env.COOKIE_SECURE === "0") return false;
  return request.headers.get("x-forwarded-proto") === "https";
}

export function hasGrokIdentityHeader(request: Request): boolean {
  return Boolean(request.headers.get("x-cursor-identity-v2") || request.headers.get("x-cursor-identity"));
}
