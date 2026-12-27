export function safeNextPath(value: string | null | undefined): string {
  const next = (value ?? "").trim();
  if (!next.startsWith("/")) return "/";
  if (next.startsWith("//") || next.startsWith("/\\") || next.includes("\\") || next.includes("://")) return "/";
  if (next.includes("\n") || next.includes("\r")) return "/";
  return next;
}
