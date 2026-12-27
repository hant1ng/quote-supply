"use client";

import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "./cn";

const control =
  "h-9 min-w-0 rounded-md border border-line-strong bg-surface px-3 text-sm text-ink transition-shadow placeholder:text-faint focus-visible:border-accent disabled:cursor-not-allowed disabled:opacity-50";

export function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  className,
  children,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-[13px] text-muted">
        {label}
        {required ? <span className="ml-0.5 text-danger" aria-hidden="true">*</span> : null}
      </label>
      <div className="w-full [&_input]:w-full [&_select]:w-full [&_textarea]:w-full">{children}</div>
      {error ? <p className="text-xs text-danger-text">{error}</p> : hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Input({ className, invalid, ...props }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input className={cn(control, invalid && "border-danger", className)} aria-invalid={invalid || undefined} {...props} />;
}

export function NumberInput(props: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <Input type="number" inputMode="decimal" {...props} />;
}

export function Textarea({ className, invalid, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return (
    <textarea
      className={cn("min-h-20 min-w-0 rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-faint focus-visible:border-accent disabled:opacity-50", invalid && "border-danger", className)}
      aria-invalid={invalid || undefined}
      {...props}
    />
  );
}

export function Select({ className, invalid, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <select className={cn(control, invalid && "border-danger", className)} aria-invalid={invalid || undefined} {...props}>
      {children}
    </select>
  );
}

export function SearchInput({
  value,
  onValueChange,
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onValueChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className={cn("relative min-w-40 flex-1", className)}>
      <input
        id={id}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        className={cn(control, "w-full pr-8")}
        {...props}
      />
      {value ? (
        <button
          type="button"
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full px-1 text-xs text-muted hover:text-ink"
          aria-label="清除搜索"
          onClick={() => onValueChange("")}
        >
          清除
        </button>
      ) : null}
    </div>
  );
}
