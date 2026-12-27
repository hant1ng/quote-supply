"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { api } from "@/lib/client";
import { moneyYuan, qty } from "@/lib/format";
import type { ReconcileLine, Settings } from "@/lib/types";

type Summary = { line_count: number; total_qty: number; total_amount: number; reconciled_amount: number; open_amount: number };

function FinancePrintInner() {
  const params = useSearchParams();
  const side = params.get("side") === "supplier" ? "supplier" : "customer";
  const [lines, setLines] = useState<ReconcileLine[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [party, setParty] = useState(side === "customer" ? "全部客户" : "全部供应商");

  useEffect(() => {
    const search = params.toString();
    Promise.all([
      api<{ lines: ReconcileLine[]; summary: Summary }>(`/api/finance/lines?${search}`),
      api<Settings>("/api/settings"),
      side === "customer" ? api<Array<{ id: number; name: string }>>("/api/customers") : api<Array<{ id: number; name: string }>>("/api/suppliers"),
    ]).then(([data, company, parties]) => {
      setLines(data.lines);
      setSummary(data.summary);
      setSettings(company);
      const id = Number(params.get(side === "customer" ? "customer_id" : "supplier_id") || 0);
      setParty(parties.find((row) => row.id === id)?.name || (side === "customer" ? "全部客户" : "全部供应商"));
    });
  }, [params, side]);

  if (!summary || !settings) return <div className="print-sheet">正在生成对账单…</div>;
  const from = params.get("from") || "不限";
  const to = params.get("to") || "不限";

  return (
    <article className="print-sheet compact-print">
      <div className="no-print mb-4 flex flex-wrap gap-2">
        <Button onClick={() => window.print()}>打印</Button>
        <Button variant="secondary" href={`/finance?${params.toString()}`}>返回对账</Button>
      </div>
      <h1>{side === "customer" ? "客户应收明细对账单" : "供应商应付明细对账单"}</h1>
      <p>
        {settings.company_name}<br />
        {side === "customer" ? "客户" : "供应商"}：{party}<br />
        日期范围：{from} 至 {to}<br />
        明细 {summary.line_count} 行 · 数量 {qty(summary.total_qty)} · 合计 {moneyYuan(summary.total_amount)}
      </p>
      <table className="compact-table">
        <thead>
          <tr>
            <th>订单日期</th><th>订单号</th>
            {side === "customer" ? <><th>客户</th><th>客户采购</th></> : <th>供应商</th>}
            <th>品名</th><th>型号</th><th>单位</th><th>数量</th>
            {side === "customer" && <th>已送数</th>}
            <th>{side === "customer" ? "销售单价" : "采购单价"}</th>
            <th>{side === "customer" ? "应收小计" : "应付小计"}</th>
            <th>对账状态</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id}>
              <td>{line.order_date}</td>
              <td>{line.order_no}</td>
              {side === "customer" ? <><td>{line.customer_name}</td><td>{line.buyer_name || "—"}</td></> : <td>{line.supplier_name}</td>}
              <td>{line.product_name}</td>
              <td>{line.spec || "—"}</td>
              <td>{line.unit}</td>
              <td>{qty(line.quantity)}</td>
              {side === "customer" && <td>{qty(line.delivered_qty)}</td>}
              <td>{moneyYuan(line.unit_price)}</td>
              <td>{moneyYuan(line.amount)}</td>
              <td>{line.reconciled ? "已对账" : "未对账"}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={side === "customer" ? 7 : 6}>合计</td>
            <td>{qty(summary.total_qty)}</td>
            {side === "customer" && <td />}
            <td />
            <td>{moneyYuan(summary.total_amount)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </article>
  );
}

export default function FinancePrintPage() {
  return (
    <Suspense fallback={<div className="print-sheet">正在生成对账单…</div>}>
      <FinancePrintInner />
    </Suspense>
  );
}
