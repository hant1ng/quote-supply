"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui";
import { api } from "@/lib/client";
import { customColumnNames, dateText } from "@/lib/format";
import type { DeliveryNote, Settings } from "@/lib/types";

export default function DeliveryPrintPage() {
  const params = useParams<{ id: string }>();
  const [note, setNote] = useState<DeliveryNote | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    Promise.all([api<DeliveryNote>(`/api/deliveries/${params.id}`), api<Settings>("/api/settings")]).then(([row, company]) => {
      setNote(row);
      setSettings(company);
    });
  }, [params.id]);

  if (!note || !settings) return <div className="print-sheet">正在生成签收单…</div>;

  return (
    <article className="print-sheet compact-print">
      <div className="no-print mb-4 flex flex-wrap gap-2">
        <Button onClick={() => window.print()}>打印</Button>
        <Button variant="secondary" href={`/deliveries/${params.id}`}>返回</Button>
      </div>
      <h1>送 货 签 收 单</h1>
      <p>
        供货单位：{settings.company_name}<br />
        收货单位：{note.customer_name}<br />
        订单号：{note.order_no}<br />
        客户采购：{note.buyer_name || "—"}<br />
        送货单号：{note.dn_no}　方式：{note.delivery_mode}　运单号：{note.tracking_no || "—"}<br />
        送货日期：{dateText(note.delivery_date)}　收货人：{note.receiver || "—"}
      </p>
      <table className="compact-table">
        <thead>
          <tr>
            <th scope="col">行号</th><th scope="col">品名</th><th scope="col">品牌</th><th scope="col">规格型号</th>
            {customColumnNames(note.items).map((name) => <th scope="col" key={name}>{name}</th>)}
            <th scope="col">单位</th><th scope="col">数量</th><th scope="col">实收</th>
          </tr>
        </thead>
        <tbody>
          {(note.items ?? []).map((item) => (
            <tr key={item.id}>
              <td>{item.line_no}</td><td>{item.product_name}</td><td>{item.brand}</td><td>{item.spec}</td>
              {customColumnNames(note.items).map((name) => <td key={name}>{item.custom_values?.[name] ?? ""}</td>)}
              <td>{item.unit}</td><td>{item.quantity}</td><td></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="sign-footer">
        <p>本单共 {(note.items ?? []).length} 行。签收备注：{note.sign_notes || " "}</p>
        <p>送货人签字：______________　　收货人签字：______________　　日期：______________</p>
      </div>
    </article>
  );
}
