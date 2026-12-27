import { getIdentity } from "../../../../../cursor/identity";
import { json } from "@/lib/auth";
import {
  accessLockMessage,
  hasGrokIdentityHeader,
  loginMode,
  readCookie,
  readSessionToken,
  SESSION_COOKIE,
} from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (hasGrokIdentityHeader(request)) {
    const identity = await getIdentity(request);
    if (!identity.verified) return json({ authenticated: false, mode: "grok" }, 401);
    return json({ authenticated: true, mode: "grok", username: identity.name || identity.email });
  }
  const mode = loginMode();
  const session = readSessionToken(readCookie(request.headers.get("cookie"), SESSION_COOKIE));
  if (!session) {
    return json({
      authenticated: false,
      mode,
      error: mode === "locked" ? accessLockMessage() : "未登录",
    }, 401);
  }
  return json({ authenticated: true, mode, username: session.username });
}
