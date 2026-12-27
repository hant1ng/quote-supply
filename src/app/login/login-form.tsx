"use client";

import { FormEvent, Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Card, Field, Input, PageSkeleton } from "@/components/ui";
import { safeNextPath } from "@/lib/redirect";

type LoginMode = "standalone" | "access" | "locked";

function LoginFormInner({ mode, lockMessage }: { mode: LoginMode; lockMessage: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const standalone = mode === "standalone";
  const locked = mode === "locked";

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (locked) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(standalone ? { username, password } : { password }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "登录失败");
        return;
      }
      router.replace(safeNextPath(params.get("next")));
      router.refresh();
    } catch {
      setError("登录失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-md">
        <form className="flex flex-col gap-4" onSubmit={onSubmit}>
          <div className="flex items-center gap-3">
            <span className="size-8 rounded-sm bg-accent shadow-button" aria-hidden />
            <div>
              <h1 className="text-xl font-semibold">销采台登录</h1>
              <p className="text-sm text-muted">订单 · 采购 · 送货 · 对账</p>
            </div>
          </div>
          {locked ? (
            <p className="text-sm text-danger-text">{lockMessage}</p>
          ) : (
            <>
              {standalone ? (
                <Field label="账号" htmlFor="username">
                  <Input id="username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
                </Field>
              ) : (
                <p className="text-sm text-muted">请输入访问密码后继续。</p>
              )}
              <Field label={standalone ? "密码" : "访问密码"} htmlFor="password" error={error || undefined}>
                <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" invalid={Boolean(error)} />
              </Field>
              <Button type="submit" loading={busy}>{busy ? "正在登录…" : "登录"}</Button>
            </>
          )}
        </form>
      </Card>
    </main>
  );
}

export function LoginForm({ mode, lockMessage }: { mode: LoginMode; lockMessage: string }) {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center"><PageSkeleton /></div>}>
      <LoginFormInner mode={mode} lockMessage={lockMessage} />
    </Suspense>
  );
}
