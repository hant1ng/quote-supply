import type { ReactNode } from "react";
import { cn } from "./cn";

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-lg border border-line bg-surface p-4 shadow-card", className)}>{children}</div>;
}

export function CardHeader({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("mb-3 flex items-start justify-between gap-3", className)}>{children}</div>;
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("text-sm text-body", className)}>{children}</div>;
}

export function KpiCard({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <Card className="min-w-0">
      <p className="text-[13px] text-muted">{label}</p>
      <p className={cn("mt-2 text-[22px] font-semibold tracking-tight", accent ? "text-accent-text" : "text-ink")}>{value}</p>
    </Card>
  );
}
