"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { cn } from "./cn";

type Tone = "success" | "error" | "info";
type ToastItem = { id: number; message: string; tone: Tone };

const ToastContext = createContext<{ push: (message: string, tone?: Tone) => void } | null>(null);

function noop() {}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((message: string, tone: Tone = "info") => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => setItems((prev) => prev.filter((item) => item.id !== id)), tone === "error" ? 5200 : 2800);
  }, []);
  const value = useMemo(() => ({ push }), [push]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-24 z-[60] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2 md:bottom-6" aria-live="polite">
        {items.map((item) => (
          <div
            key={item.id}
            role="status"
            className={cn(
              "pointer-events-auto rounded-lg border px-3 py-2 text-sm shadow-overlay",
              item.tone === "success" && "border-transparent bg-success-soft text-success-text",
              item.tone === "error" && "border-transparent bg-danger-soft text-danger-text",
              item.tone === "info" && "border-line bg-surface text-ink",
            )}
          >
            {item.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  const push = ctx?.push ?? noop;
  return useMemo(() => ({
    success: (message: string) => push(message, "success"),
    error: (message: string) => push(message, "error"),
    info: (message: string) => push(message, "info"),
    setMessage: (message: string) => {
      const failed = /失败|错误|请|无效|不存在/.test(message);
      push(message, failed ? "error" : "success");
    },
  }), [push]);
}
