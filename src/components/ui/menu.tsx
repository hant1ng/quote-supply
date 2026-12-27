"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "./cn";

export function DropdownMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={root} className="relative inline-flex">
      <button
        type="button"
        className="inline-flex h-9 items-center rounded-full border border-line-strong bg-surface px-3 text-[13px] text-ink hover:bg-hover"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        {label}
      </button>
      {open ? (
        <div id={menuId} role="menu" className="absolute top-full right-0 z-30 mt-1 min-w-40 rounded-lg border border-line bg-surface p-1 shadow-overlay">
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function MenuItem({ children, onSelect }: { children: ReactNode; onSelect: () => void }) {
  return (
    <button type="button" role="menuitem" className="block w-full rounded-md px-3 py-2 text-left text-sm text-body hover:bg-hover" onClick={onSelect}>
      {children}
    </button>
  );
}

export function Popover({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative inline-flex">
      <button type="button" className="text-sm text-accent-text" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {label}
      </button>
      {open ? <div className="absolute top-full left-0 z-30 mt-2 w-64 rounded-lg border border-line bg-surface p-3 text-sm shadow-overlay">{children}</div> : null}
    </div>
  );
}

export function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <span className="group relative inline-flex">
      <span aria-describedby={id}>{children}</span>
      <span id={id} role="tooltip" className={cn("pointer-events-none absolute bottom-full left-1/2 z-30 mb-1 hidden -translate-x-1/2 rounded-md bg-ink px-2 py-1 text-xs whitespace-nowrap text-surface group-hover:block group-focus-within:block")}>
        {label}
      </span>
    </span>
  );
}
