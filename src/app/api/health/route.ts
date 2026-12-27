import { sqlOne } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await sqlOne("select 1 as ok");
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
