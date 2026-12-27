"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, ConfirmDialog, Field, Input, PageHeader, PageSkeleton, Select, StatusBadge, Textarea, useToast } from "@/components/ui";
import { api } from "@/lib/client";
import { invalidateAfterMutation } from "@/lib/client-cache";
import { customColumnNames, DELIVERY_MODES, DN_STATUSES, todayISO } from "@/lib/format";
import type { DeliveryNote } from "@/lib/types";

export default function DeliveryDetailPage() {
  const params = useParams<{ id: string }>();
  const toast = useToast();
  const [note, setNote] = useState<DeliveryNote | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const closeCancel = useCallback(() => setConfirmCancel(false), []);

  useEffect(() => {
    api<DeliveryNote>(`/api/deliveries/${params.id}`).then(setNote).catch((err: Error) => toast.error(err.message));
  }, [params.id, toast]);

  async function save() {
    if (!note) return;
    setSaving(true);
    try {
      const updated = await api<DeliveryNote>(`/api/deliveries/${note.id}`, {
        method: "PATCH",
        body: JSON.stringify(note),
      });
      setNote(updated);
      invalidateAfterMutation(`/api/deliveries/${note.id}`);
      toast.success("已保存");
    } finally {
      setSaving(false);
    }
  }

  async function cancelNote() {
    if (!note) return;
    setCancelling(true);
    try {
      const updated = await api<DeliveryNote>(`/api/deliveries/${note.id}/cancel`, { method: "POST" });
      setNote(updated);
      invalidateAfterMutation(`/api/deliveries/${note.id}`);
      setConfirmCancel(false);
      toast.success("送货单已取消");
    } finally {
      setCancelling(false);
    }
  }

  if (!note) return <PageSkeleton />;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={note.dn_no} description={`${note.order_no ?? ""} · ${note.customer_name}${note.buyer_name ? ` · 客户采购 ${note.buyer_name}` : ""}`} actions={<StatusBadge status={note.status} />} />
      <Card className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Field label="状态" htmlFor="dn-status">
          <Select id="dn-status" value={note.status} disabled={note.status === "已取消" || note.status === "已签收"} onChange={(e) => setNote({ ...note, status: e.target.value, sign_date: e.target.value === "已签收" ? note.sign_date || todayISO() : note.sign_date })}>
            {DN_STATUSES.filter((status) => status !== "已取消" || note.status === "已取消").map((status) => <option key={status}>{status}</option>)}
          </Select>
        </Field>
        <Field label="送货方式" htmlFor="dn-mode">
          <Select id="dn-mode" value={note.delivery_mode} onChange={(e) => setNote({ ...note, delivery_mode: e.target.value })}>
            {DELIVERY_MODES.map((mode) => <option key={mode}>{mode}</option>)}
          </Select>
        </Field>
        <Field label="运单号" htmlFor="dn-tracking"><Input id="dn-tracking" value={note.tracking_no} onChange={(e) => setNote({ ...note, tracking_no: e.target.value })} /></Field>
        <Field label="送货日期" htmlFor="dn-date"><Input id="dn-date" type="date" value={note.delivery_date ?? ""} onChange={(e) => setNote({ ...note, delivery_date: e.target.value })} /></Field>
        <Field label="司机 / 联系人" htmlFor="dn-driver"><Input id="dn-driver" value={note.driver_contact} onChange={(e) => setNote({ ...note, driver_contact: e.target.value })} /></Field>
        <Field label="收货人" htmlFor="dn-receiver"><Input id="dn-receiver" value={note.receiver} onChange={(e) => setNote({ ...note, receiver: e.target.value })} /></Field>
        <Field label="签收日期" htmlFor="dn-sign"><Input id="dn-sign" type="date" value={note.sign_date ?? ""} onChange={(e) => setNote({ ...note, sign_date: e.target.value })} /></Field>
        <Field label="签收备注" htmlFor="dn-notes" className="md:col-span-2 xl:col-span-3">
          <Textarea id="dn-notes" value={note.sign_notes} onChange={(e) => setNote({ ...note, sign_notes: e.target.value })} />
        </Field>
        <div className="flex flex-wrap gap-2 md:col-span-2 xl:col-span-3">
          <Button loading={saving} disabled={note.status === "已取消"} onClick={() => save().catch((err: Error) => toast.error(err.message))}>保存送货单</Button>
          {note.status !== "已签收" && note.status !== "已取消" && (
            <Button variant="danger" onClick={() => setConfirmCancel(true)}>取消送货单</Button>
          )}
        </div>
      </Card>
      <div className="sheet-wrap">
        <table className="sheet">
          <thead>
            <tr>
              <th scope="col">行号</th><th scope="col">品名</th><th scope="col">品牌</th><th scope="col">规格</th>
              {customColumnNames(note.items).map((name) => <th scope="col" key={name}>{name}</th>)}
              <th scope="col">单位</th><th scope="col">本次数量</th>
            </tr>
          </thead>
          <tbody>
            {(note.items ?? []).map((item) => (
              <tr key={item.id}>
                <td>{item.line_no}</td><td>{item.product_name}</td><td>{item.brand}</td><td>{item.spec}</td>
                {customColumnNames(note.items).map((name) => <td key={name}>{item.custom_values?.[name] ?? ""}</td>)}
                <td>{item.unit}</td><td>{item.quantity}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" href={`/api/deliveries/${note.id}/export`}>导出送货单 Excel</Button>
        <Button variant="secondary" href={`/deliveries/${note.id}/print`}>打印送货签收单</Button>
        <Button href="/finance">查看对账</Button>
      </div>
      <ConfirmDialog
        open={confirmCancel}
        title="取消送货单"
        description="取消后，这张送货单占用的数量会立即释放。确定取消吗？"
        confirmLabel="取消送货单"
        danger
        busy={cancelling}
        onClose={closeCancel}
        onConfirm={() => cancelNote().catch((err: Error) => toast.error(err.message))}
      />
    </div>
  );
}
