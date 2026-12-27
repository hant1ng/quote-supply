"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, Drawer, ThemeToggle, cn } from "@/components/ui";
import { PREFETCH_PATHS, prefetch } from "@/lib/client-cache";

const LINKS = [
  { href: "/", label: "工作台" },
  { href: "/orders", label: "订单" },
  { href: "/deliveries", label: "送货" },
  { href: "/inventory", label: "库存" },
  { href: "/finance", label: "对账" },
];

const SYSTEM = [
  { href: "/master", label: "基础档案" },
  { href: "/settings", label: "设置" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isPrint = pathname.includes("/print");
  const isLogin = pathname === "/login";
  const [canLogout, setCanLogout] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useEffect(() => {
    if (isLogin) return;
    fetch("/api/auth/me").then(async (response) => {
      if (!response.ok) return;
      const data = (await response.json()) as { mode?: string };
      setCanLogout(data.mode === "standalone" || data.mode === "access");
    }).catch(() => undefined);
    const idle = window.setTimeout(() => {
      for (const paths of Object.values(PREFETCH_PATHS)) paths.forEach((path) => prefetch(path));
    }, 400);
    return () => window.clearTimeout(idle);
  }, [isLogin]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  if (isPrint) return <main>{children}</main>;

  const active = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  const nav = (
    <>
      <p className="px-2 pt-2 pb-1 text-xs text-muted">业务</p>
      {LINKS.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={active(link.href) ? "page" : undefined}
          className={cn("rounded-md border border-transparent px-2.5 py-2 text-sm font-medium text-muted hover:bg-hover hover:text-body", active(link.href) && "border-line-strong bg-selected text-ink")}
          onClick={() => setMenuOpen(false)}
          onMouseEnter={() => (PREFETCH_PATHS[link.href] ?? []).forEach((path) => prefetch(path))}
        >
          {link.label}
        </Link>
      ))}
      <p className="px-2 pt-4 pb-1 text-xs text-muted">系统</p>
      {SYSTEM.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={active(link.href) ? "page" : undefined}
          className={cn("rounded-md border border-transparent px-2.5 py-2 text-sm font-medium text-muted hover:bg-hover", active(link.href) && "border-line-strong bg-selected text-ink")}
          onClick={() => setMenuOpen(false)}
          onMouseEnter={() => (PREFETCH_PATHS[link.href] ?? []).forEach((path) => prefetch(path))}
        >
          {link.label}
        </Link>
      ))}
    </>
  );

  if (isLogin) {
    return (
      <div className="min-h-screen">
        <div className="absolute top-4 right-4"><ThemeToggle /></div>
        {children}
      </div>
    );
  }

  return (
    <div className="min-h-screen md:grid md:grid-cols-[232px_1fr]">
      <aside className="app-chrome sticky top-0 hidden h-screen flex-col gap-5 overflow-auto border-r border-line bg-page px-3.5 py-5 md:flex">
        <div className="flex items-center gap-2.5 px-2">
          <span className="size-7 rounded-sm bg-accent shadow-button" aria-hidden />
          <span>
            <strong className="block text-base tracking-tight">销采台</strong>
            <span className="block text-xs text-muted">订单 · 送货 · 库存 · 对账</span>
          </span>
        </div>
        <ThemeToggle />
        <nav aria-label="主导航" className="flex flex-col gap-1">{nav}</nav>
        {canLogout && <Button variant="secondary" className="mt-auto" onClick={() => logout()}>退出登录</Button>}
      </aside>
      <div className="min-w-0">
        <header className="app-chrome sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-line bg-page/90 px-3 py-2 backdrop-blur md:hidden">
          <div className="flex items-center gap-2">
            <span className="size-6 rounded-sm bg-accent" aria-hidden />
            <strong>销采台</strong>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            <Button variant="secondary" size="sm" aria-label="打开导航" onClick={() => setMenuOpen(true)}>菜单</Button>
          </div>
        </header>
        <Drawer open={menuOpen} title="导航" onClose={closeMenu}>
          <nav aria-label="移动导航" className="flex flex-col gap-1">{nav}</nav>
          {canLogout && <Button variant="secondary" className="mt-4" onClick={() => logout()}>退出登录</Button>}
        </Drawer>
        <main className="px-4 py-5 pb-24 md:px-6 md:pb-12">{children}</main>
        <nav aria-label="底部导航" className="app-chrome fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-surface px-1 pt-1 pb-[calc(4px+env(safe-area-inset-bottom))] md:hidden">
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href} aria-current={active(link.href) ? "page" : undefined} onMouseEnter={() => (PREFETCH_PATHS[link.href] ?? []).forEach((path) => prefetch(path))} className={cn("rounded-md py-2 text-center text-xs text-muted", active(link.href) && "bg-selected text-ink")}>
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
