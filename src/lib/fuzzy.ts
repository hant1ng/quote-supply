export function normalizeQuery(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function fuzzyMatch(haystack: string, query: string): boolean {
  const hay = haystack.toLowerCase();
  const q = normalizeQuery(query);
  if (!q) return true;
  if (hay.includes(q)) return true;
  const compactHay = hay.replace(/[\s\-_/·.]+/g, "");
  const compactQuery = q.replace(/[\s\-_/·.]+/g, "");
  if (compactQuery && compactHay.includes(compactQuery)) return true;
  const tokens = q.split(" ").filter(Boolean);
  return tokens.length > 1 && tokens.every((token) => hay.includes(token) || compactHay.includes(token.replace(/[\s\-_/·.]+/g, "")));
}

export function scoreMatch(haystack: string, query: string): number {
  const hay = haystack.toLowerCase();
  const q = normalizeQuery(query);
  if (!q) return 0;
  if (hay === q) return 100;
  if (hay.startsWith(q)) return 80;
  if (hay.includes(q)) return 60;
  if (fuzzyMatch(haystack, query)) return 40;
  return 0;
}
