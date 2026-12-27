"use client";

import { useId, type InputHTMLAttributes } from "react";
import { cn } from "./cn";

export function Checkbox({ label, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const id = useId();
  return (
    <label htmlFor={props.id ?? id} className={cn("inline-flex items-center gap-2 text-[13px] text-muted", className)}>
      <input id={props.id ?? id} type="checkbox" className="size-4 accent-accent" {...props} />
      {label}
    </label>
  );
}

export function Switch({ checked, onCheckedChange, label }: { checked: boolean; onCheckedChange: (checked: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="inline-flex items-center gap-2 text-[13px] text-body"
      onClick={() => onCheckedChange(!checked)}
    >
      <span className={cn("relative h-5 w-9 rounded-full transition-colors", checked ? "bg-accent" : "bg-track")}>
        <span className={cn("absolute top-0.5 size-4 rounded-full bg-surface shadow-card transition-transform", checked ? "translate-x-4" : "translate-x-0.5")} />
      </span>
      {label}
    </button>
  );
}
