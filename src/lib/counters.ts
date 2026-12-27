import { sqlOne } from "./db";
import { ymdCompact } from "./format";

const SOURCES = {
  order: { table: "sales_orders", column: "order_no", prefix: "DD" },
  po: { table: "purchase_orders", column: "po_no", prefix: "CG" },
  dn: { table: "delivery_notes", column: "dn_no", prefix: "SH" },
} as const;

export async function nextDocNo(kind: keyof typeof SOURCES): Promise<string> {
  const source = SOURCES[kind];
  const day = ymdCompact();
  const row = await sqlOne<{ seq: number }>(
    `insert into doc_counters (kind, day, seq)
     values (
       $1,
       $2,
       coalesce((
         select max(substring(${source.column} from '[0-9]+$')::int)
         from ${source.table}
         where ${source.column} like $3
       ), 0) + 1
     )
     on conflict (kind, day) do update set seq = doc_counters.seq + 1
     returning seq`,
    [kind, day, `${source.prefix}-${day}-%`],
  );
  if (!row) throw new Error("生成单号失败");
  return `${source.prefix}-${day}-${String(row.seq).padStart(3, "0")}`;
}
