export function money(value: number | null | undefined): string {
  const n = Number(value ?? 0);
  return n.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function moneyYuan(value: number | null | undefined): string {
  return `¥${money(value)}`;
}

export function pct(value: number | null | undefined): string {
  const n = Number(value ?? 0);
  return `${(n * 100).toFixed(1)}%`;
}

export function qty(value: number | null | undefined): string {
  const n = Number(value ?? 0);
  return Number.isInteger(n) ? String(n) : n.toLocaleString("zh-CN", { maximumFractionDigits: 3 });
}

export function shanghaiDay(value: string | Date | null | undefined): string {
  if (!value) return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(value);
  }
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return text.slice(0, 10);
  return shanghaiDay(parsed);
}

export function dateText(value: string | null | undefined): string {
  if (!value) return "—";
  return shanghaiDay(value) || "—";
}

export function dateTimeText(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    const text = String(value).trim();
    return text ? text.slice(0, 16).replace("T", " ") : "—";
  }
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${shanghaiDay(date)} ${time}`;
}

export function customColumnNames(items: Array<{ custom_values?: Record<string, string> }> | undefined): string[] {
  return [...new Set((items ?? []).flatMap((item) => Object.keys(item.custom_values ?? {})))];
}

export function todayISO(): string {
  return shanghaiDay(new Date());
}

export function ymdCompact(date = new Date()): string {
  return shanghaiDay(date).replaceAll("-", "");
}

export const ORDER_STATUSES = ["待送货", "部分送货", "已送完", "已取消"] as const;
export const PO_STATUSES = ["待下单", "已下单", "部分送货", "已完成"] as const;
export const DELIVERY_MODES = ["供应商直发", "中转送货", "自提", "物流"] as const;
export const DN_STATUSES = ["待发货", "送货中", "已签收", "已取消"] as const;
export const LOW_MARGIN = 0.15;
export const INVOICE_OUT = ["未开票", "部分开票", "已开票"] as const;
export const INVOICE_IN = ["未收票", "部分收票", "已收票"] as const;
export const PAY_METHODS = ["转账", "承兑", "现金", "其他"] as const;
