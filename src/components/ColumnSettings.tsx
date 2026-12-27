"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card, Checkbox, ConfirmDialog, Drawer, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/client";
import { invalidateAfterMutation } from "@/lib/client-cache";
import type { QuoteColumn } from "@/lib/types";

const KINDS: Array<[QuoteColumn["kind"], string]> = [
  ["text", "文本"],
  ["number", "数字"],
  ["date", "日期"],
  ["select", "单选下拉"],
];

export function ColumnSettings({ onChange, embedded = false }: { onChange?: (columns: QuoteColumn[]) => void; embedded?: boolean }) {
  const [columns, setColumns] = useState<QuoteColumn[]>([]);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<QuoteColumn["kind"]>("text");
  const [options, setOptions] = useState("");
  const [customerVisible, setCustomerVisible] = useState(false);
  const [error, setError] = useState("");
  const [pendingDelete, setPendingDelete] = useState<QuoteColumn | null>(null);

  const load = useCallback(async () => {
    const rows = await api<QuoteColumn[]>("/api/quote-columns");
    setColumns(rows);
    onChange?.(rows);
  }, [onChange]);

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, [load]);

  async function save(column: QuoteColumn, patch: Partial<QuoteColumn>) {
    await api(`/api/quote-columns/${column.id}`, { method: "PATCH", body: JSON.stringify(patch) });
    invalidateAfterMutation("/api/quote-columns");
    await load();
  }

  async function move(index: number, delta: number) {
    const next = [...columns];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    const rows = await api<QuoteColumn[]>("/api/quote-columns/reorder", {
      method: "POST",
      body: JSON.stringify({ ids: next.map((column) => column.id) }),
    });
    invalidateAfterMutation("/api/quote-columns");
    setColumns(rows);
    onChange?.(rows);
  }

  return (
    <div className="flex flex-col gap-3">
      {!embedded && (
        <div>
          <h2 className="text-section font-semibold">列设置 / 自定义列</h2>
          <p className="mt-1 text-sm text-muted">可调整内置列显示，并新增文本、数字、日期或下拉列。</p>
        </div>
      )}
      {error && <p className="text-sm text-danger-text">{error}</p>}
      {columns.map((column, index) => (
        <Card key={column.id} className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <Field label={`${column.name} 列名`} htmlFor={`column-name-${column.id}`}>
              <Input
                id={`column-name-${column.id}`}
                value={column.name}
                onChange={(e) => setColumns((prev) => prev.map((row) => (row.id === column.id ? { ...row, name: e.target.value } : row)))}
                onBlur={(e) => save(column, { name: e.target.value }).catch((err: Error) => setError(err.message))}
              />
            </Field>
            <p className="mt-1 text-xs text-muted">
              {column.builtin ? "内置列" : "自定义列"}
              {column.locked ? " · 必填显示" : ""}
            </p>
            {!column.builtin && (
              <Field label="类型" htmlFor={`column-kind-${column.id}`} className="mt-2">
                <Select
                  id={`column-kind-${column.id}`}
                  value={column.kind}
                  onChange={(e) => save(column, { kind: e.target.value as QuoteColumn["kind"] }).catch((err: Error) => setError(err.message))}
                >
                  {KINDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </Select>
              </Field>
            )}
            {!column.builtin && column.kind === "select" && (
              <Field label="选项，用逗号分隔" htmlFor={`column-options-${column.id}`} className="mt-2">
                <Input
                  id={`column-options-${column.id}`}
                  value={column.options.join("，")}
                  onChange={(e) => setColumns((prev) => prev.map((row) => (row.id === column.id ? { ...row, options: e.target.value.split(/[,，]/).map((item) => item.trim()).filter(Boolean) } : row)))}
                  onBlur={(e) => save(column, { options: e.target.value.split(/[,，]/).map((item) => item.trim()).filter(Boolean) }).catch((err: Error) => setError(err.message))}
                />
              </Field>
            )}
            <div className="mt-2 flex flex-col gap-2">
              <Checkbox
                label="工作表显示"
                checked={column.visible}
                disabled={column.locked}
                onChange={(e) => save(column, { visible: e.target.checked }).catch((err: Error) => setError(err.message))}
              />
              {!column.builtin && (
                <Checkbox
                  label="对外可见"
                  checked={column.customer_visible}
                  onChange={(e) => save(column, { customer_visible: e.target.checked }).catch((err: Error) => setError(err.message))}
                />
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => move(index, -1).catch((err: Error) => setError(err.message))}>上移</Button>
            <Button variant="secondary" size="sm" onClick={() => move(index, 1).catch((err: Error) => setError(err.message))}>下移</Button>
            {!column.builtin && (
              <Button variant="danger" size="sm" onClick={() => setPendingDelete(column)}>删除</Button>
            )}
          </div>
        </Card>
      ))}
      <Card className="flex flex-col gap-3">
        <h3 className="font-semibold">新增自定义列</h3>
        <Field label="列名" htmlFor="new-column-name">
          <Input id="new-column-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如 物料编码、产地、图号" />
        </Field>
        <Field label="类型" htmlFor="new-column-kind">
          <Select id="new-column-kind" value={kind} onChange={(e) => setKind(e.target.value as QuoteColumn["kind"])}>
            {KINDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        {kind === "select" && (
          <Field label="选项，用逗号分隔" htmlFor="new-column-options">
            <Input id="new-column-options" value={options} onChange={(e) => setOptions(e.target.value)} placeholder="现货, 订货, 替代" />
          </Field>
        )}
        <Checkbox label="对外可见" checked={customerVisible} onChange={(e) => setCustomerVisible(e.target.checked)} />
        <Button
          variant="outline"
          onClick={() =>
            api("/api/quote-columns", {
              method: "POST",
              body: JSON.stringify({
                name,
                kind,
                customer_visible: customerVisible,
                options: options.split(/[,，]/).map((item) => item.trim()).filter(Boolean),
              }),
            })
              .then(() => {
                invalidateAfterMutation("/api/quote-columns");
                setName("");
                setOptions("");
                return load();
              })
              .catch((err: Error) => setError(err.message))
          }
        >
          添加列
        </Button>
      </Card>
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="删除自定义列"
        description={pendingDelete ? `删除「${pendingDelete.name}」后，工作表不再显示这一列。` : ""}
        confirmLabel="删除"
        danger
        onClose={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return;
          api(`/api/quote-columns/${pendingDelete.id}`, { method: "DELETE" })
            .then(() => invalidateAfterMutation("/api/quote-columns"))
            .then(load)
            .then(() => setPendingDelete(null))
            .catch((err: Error) => setError(err.message));
        }}
      />
    </div>
  );
}

export function ColumnDrawer({ open, onClose, onChange }: { open: boolean; onClose: () => void; onChange?: (columns: QuoteColumn[]) => void }) {
  return (
    <Drawer open={open} title="列设置 / 自定义列" onClose={onClose}>
      <ColumnSettings embedded onChange={onChange} />
    </Drawer>
  );
}
