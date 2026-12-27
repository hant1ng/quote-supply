"use client";

import { useCallback, useEffect, useState } from "react";
import { ColumnSettings } from "@/components/ColumnSettings";
import { Button, Card, ConfirmDialog, Field, Input, NumberInput, PageHeader, PageSkeleton, useToast } from "@/components/ui";
import { api } from "@/lib/client";
import { invalidateAfterMutation, invalidateCache } from "@/lib/client-cache";
import type { Settings } from "@/lib/types";

export default function SettingsPage() {
  const toast = useToast();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const closeClear = useCallback(() => setConfirmClear(false), []);

  useEffect(() => {
    api<Settings>("/api/settings").then(setSettings).catch((err: Error) => toast.error(err.message));
  }, [toast]);

  if (!settings) return <PageSkeleton />;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="设置" description="公司抬头会印在送货签收单和对账单上。" />
      <Card className="grid gap-3 md:grid-cols-2">
        <Field label="公司名称" htmlFor="company-name"><Input id="company-name" value={settings.company_name} onChange={(e) => setSettings({ ...settings, company_name: e.target.value })} /></Field>
        <Field label="联系人" htmlFor="company-contact"><Input id="company-contact" value={settings.company_contact} onChange={(e) => setSettings({ ...settings, company_contact: e.target.value })} /></Field>
        <Field label="电话" htmlFor="company-phone"><Input id="company-phone" value={settings.company_phone} onChange={(e) => setSettings({ ...settings, company_phone: e.target.value })} /></Field>
        <Field label="地址" htmlFor="company-address"><Input id="company-address" value={settings.company_address} onChange={(e) => setSettings({ ...settings, company_address: e.target.value })} /></Field>
        <Field label="默认税率%" htmlFor="company-tax">
          <NumberInput id="company-tax" step="0.1" value={Number((settings.default_tax_rate * 100).toFixed(2))} onChange={(e) => setSettings({ ...settings, default_tax_rate: Number(e.target.value) / 100 })} />
        </Field>
        <div className="flex items-end">
          <Button
            loading={saving}
            onClick={() => {
              setSaving(true);
              api<Settings>("/api/settings", { method: "PATCH", body: JSON.stringify(settings) })
                .then(setSettings)
                .then(() => invalidateAfterMutation("/api/settings"))
                .then(() => toast.success("设置已保存"))
                .catch((err: Error) => toast.error(err.message))
                .finally(() => setSaving(false));
            }}
          >
            保存设置
          </Button>
        </div>
      </Card>
      <Card>
        <ColumnSettings />
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="text-section font-semibold">演示数据</h2>
        <p className="text-sm text-muted">清空后将删除全部客户、供应商、订单、采购、送货和对账记录，便于开始真实业务。此操作不可恢复。</p>
        <Button variant="danger" onClick={() => setConfirmClear(true)}>清空演示数据</Button>
      </Card>
      <ConfirmDialog
        open={confirmClear}
        title="清空演示数据"
        description="确定清空全部演示数据？此操作不可恢复。"
        confirmLabel="清空"
        danger
        busy={clearing}
        onClose={closeClear}
        onConfirm={() => {
          setClearing(true);
          api("/api/settings/clear-demo", { method: "POST" })
            .then(() => { invalidateCache(); setConfirmClear(false); toast.success("演示数据已清空"); })
            .catch((err: Error) => toast.error(err.message))
            .finally(() => setClearing(false));
        }}
      />
    </div>
  );
}
