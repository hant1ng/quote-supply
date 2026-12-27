import { fail, json, readJson } from "@/lib/auth";
import {
  accessLockMessage,
  accessPasswordConfigured,
  accessPasswordMatch,
  accessSessionUsername,
  adminUsername,
  clientIp,
  createSessionToken,
  credentialsMatch,
  loginMode,
  loginRateLimited,
  recordLoginAttempt,
  sessionCookie,
  sessionSecret,
  standaloneSecretsProblem,
} from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const mode = loginMode();
  if (mode === "locked") {
    return fail(accessLockMessage(), 503);
  }
  if (mode === "standalone") {
    const problem = standaloneSecretsProblem();
    if (problem) {
      console.error(problem);
      return fail(problem, 503);
    }
    if (!sessionSecret() || !(process.env.AUTH_PASSWORD ?? process.env.ADMIN_PASSWORD ?? "")) {
      return fail("请先配置 AUTH_PASSWORD 和 SESSION_SECRET", 500);
    }
  } else if (!accessPasswordConfigured() || !sessionSecret()) {
    return fail(accessLockMessage(), 503);
  }

  const body = await readJson<{ username?: string; password?: string }>(request);
  const username = (body.username ?? "").trim();
  const password = body.password ?? "";
  const rateUser = mode === "standalone" ? username || "-" : "access";
  const keys = [`ip:${clientIp(request)}`, `user:${rateUser}`];
  if (loginRateLimited(keys)) return fail("登录尝试过多，请 15 分钟后再试", 429);
  recordLoginAttempt(keys);

  if (mode === "standalone") {
    if (!credentialsMatch(username, password)) return fail("账号或密码不正确", 401);
    const response = json({ ok: true, username: adminUsername() });
    response.headers.set("set-cookie", sessionCookie(createSessionToken(adminUsername()), request));
    return response;
  }

  if (!accessPasswordMatch(password)) return fail("密码不正确", 401);
  const response = json({ ok: true, username: accessSessionUsername() });
  response.headers.set("set-cookie", sessionCookie(createSessionToken(accessSessionUsername()), request));
  return response;
}
