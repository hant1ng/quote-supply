import type { ReactNode } from "react";
import { cn } from "./cn";

const tones = {
  neutral: "border-line bg-hover text-body",
  success: "border-transparent bg-success-soft text-success-text",
  warning: "border-transparent bg-warning-soft text-warning-text",
  danger: "border-transparent bg-danger-soft text-danger-text",
  info: "border-transparent bg-info-soft text-info-text",
  accent: "border-transparent bg-accent-soft text-accent-text",
} as const;

export type BadgeTone = keyof typeof tones;

export function Badge({ tone = "neutral", className, children }: { tone?: BadgeTone; className?: string; children: ReactNode }) {
  return <span className={cn("inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium", tones[tone], className)}>{children}</span>;
}

export function statusTone(status: string): BadgeTone {
  if (["已送完", "已完成", "已送齐", "已签收", "已开票", "已收票", "已对账", "入库"].includes(status)) return "success";
  if (["出库"].includes(status)) return "warning";
  if (["盘点调整", "未对账"].includes(status)) return "info";
  if (["部分送货", "送货中", "部分开票", "部分收票", "已下单"].includes(status)) return "warning";
  if (["待送货", "待采购", "待下单", "待发货"].includes(status)) return "accent";
  if (status === "已取消") return "danger";
  return "neutral";
}

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={statusTone(status)}>{status}</Badge>;
}
