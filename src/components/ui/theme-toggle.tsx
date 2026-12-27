"use client";

import { useEffect, useState } from "react";
import { cn } from "./cn";

export type ThemeChoice = "light" | "dark" | "system";

export function applyTheme(choice: ThemeChoice) {
  const dark = choice === "dark" || (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

function readChoice(): ThemeChoice {
  const stored = localStorage.getItem("qs-theme");
  return stored === "light" || stored === "dark" || stored === "system" ? stored : "system";
}

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const [choice, setChoice] = useState<ThemeChoice>("system");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const next = readChoice();
    setChoice(next);
    applyTheme(next);
    setReady(true);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      const current = readChoice();
      setChoice(current);
      applyTheme(current);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === "qs-theme") sync();
    };
    media.addEventListener("change", sync);
    window.addEventListener("storage", onStorage);
    window.addEventListener("qs-theme", sync);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("qs-theme", sync);
    };
  }, []);

  function cycle() {
    const order: ThemeChoice[] = ["light", "dark", "system"];
    const next = order[(order.indexOf(choice) + 1) % order.length];
    setChoice(next);
    localStorage.setItem("qs-theme", next);
    applyTheme(next);
    window.dispatchEvent(new Event("qs-theme"));
  }

  const label = !ready ? "主题" : choice === "light" ? "浅色" : choice === "dark" ? "深色" : "跟随系统";
  return (
    <button
      type="button"
      onClick={cycle}
      aria-label={`主题：${label}，点击切换`}
      className={cn("inline-flex h-9 items-center gap-2 rounded-full border border-line-strong bg-surface px-3 text-[13px] text-ink transition-colors hover:bg-hover", compact && "px-2")}
    >
      <span className="relative size-4" aria-hidden>
        <span className={cn("absolute inset-0 rounded-full border border-current transition-transform duration-300", choice === "dark" ? "scale-75 rotate-45" : "scale-100")} />
        <span className={cn("absolute top-0.5 right-0.5 size-1.5 rounded-full bg-accent transition-opacity duration-300", choice === "light" ? "opacity-100" : "opacity-40")} />
      </span>
      {compact ? null : label}
    </button>
  );
}
