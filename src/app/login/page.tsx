import { accessLockMessage, loginMode } from "@/lib/session";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const mode = loginMode();
  return <LoginForm mode={mode} lockMessage={mode === "locked" ? accessLockMessage() : ""} />;
}
