"use client";

import { useEffect, useState } from "react";
import { Button, Card, ConfirmDialog, Field, Input, PageHeader, PageSkeleton, SearchInput, Tabs, useToast } from "@/components/ui";
import { api } from "@/lib/client";
import { cachedApi, invalidateAfterMutation, peekCache } from "@/lib/client-cache";
import { requiredToast, scrollToInvalid } from "@/lib/form-validate";
import { money } from "@/lib/format";
import type { Customer, PriceHistory, Supplier } from "@/lib/types";

const TABS = ["客户", "供应商", "历史采购价"] as const;

export default function MasterPage() {
  const toast = useToast();
  const [tab, setTab] = useState<(typeof TABS)[number]>("客户");
  const [customers, setCustomers] = useState<Customer[]>(() => peekCache<Customer[]>("/api/customers") ?? []);
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => peekCache<Supplier[]>("/api/suppliers") ?? []);
  const [history, setHistory] = useState<PriceHistory[]>([]);
  const [q, setQ] = useState("");
  const [customer, setCustomer] = useState<Partial<Customer>>({ name: "" });
  const [supplier, setSupplier] = useState<Partial<Supplier>>({ name: "" });
  const [ready, setReady] = useState(() => Boolean(peekCache("/api/customers")));
  const [pending, setPending] = useState<{ kind: "customer" | "supplier"; id: number; name: string } | null>(null);
  const [customerError, setCustomerError] = useState("");
  const [supplierError, setSupplierError] = useState("");

  async function load() {
    const [c, s, h] = await Promise.all([
      cachedApi<Customer[]>("/api/customers"),
      cachedApi<Supplier[]>("/api/suppliers"),
      api<PriceHistory[]>(`/api/price-history?q=${encodeURIComponent(q)}`),
    ]);
    setCustomers(c);
    setSuppliers(s);
    setHistory(h);
  }

  useEffect(() => {
    load().catch((err: Error) => toast.error(err.message)).finally(() => setReady(true));
    // 只在进入页面时加载。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!ready) return <PageSkeleton />;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="基础档案" description="客户、供应商和历史采购价都集中在这里。" actions={<Button variant="secondary" href="/settings">设置</Button>} />
      <Tabs items={TABS} value={tab} onChange={setTab} label="基础档案分类" />

      {tab === "客户" && (
        <section className="flex flex-col gap-3" aria-labelledby="customer-heading">
          <h2 id="customer-heading" className="sr-only">客户</h2>
          <Card className="grid gap-3 md:grid-cols-2">
            <Field label="客户名称" htmlFor="customer-name" required error={customerError}><Input id="customer-name" value={customer.name ?? ""} invalid={Boolean(customerError)} onChange={(e) => { setCustomer({ ...customer, name: e.target.value }); setCustomerError(""); }} /></Field>
            <Field label="联系人" htmlFor="customer-contact"><Input id="customer-contact" value={customer.contact ?? ""} onChange={(e) => setCustomer({ ...customer, contact: e.target.value })} /></Field>
            <Field label="电话" htmlFor="customer-phone"><Input id="customer-phone" value={customer.phone ?? ""} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} /></Field>
            <Field label="开票信息" htmlFor="customer-billing"><Input id="customer-billing" value={customer.billing_info ?? ""} onChange={(e) => setCustomer({ ...customer, billing_info: e.target.value })} /></Field>
            <Field label="备注" htmlFor="customer-notes" className="md:col-span-2"><Input id="customer-notes" value={customer.notes ?? ""} onChange={(e) => setCustomer({ ...customer, notes: e.target.value })} /></Field>
            <Button
              onClick={() => {
                if (!customer.name?.trim()) {
                  setCustomerError("请填写客户名称");
                  toast.error(requiredToast(["客户名称"]));
                  window.setTimeout(() => scrollToInvalid(), 0);
                  return;
                }
                api(customer.id ? `/api/customers/${customer.id}` : "/api/customers", {
                  method: customer.id ? "PATCH" : "POST",
                  body: JSON.stringify(customer),
                })
                  .then(() => { invalidateAfterMutation("/api/customers"); setCustomer({ name: "" }); toast.success(customer.id ? "客户已保存" : "客户已新增"); return load(); })
                  .catch((err: Error) => toast.error(err.message));
              }}
            >
              {customer.id ? "保存客户" : "新增客户"}
            </Button>
          </Card>
          {customers.map((row) => (
            <Card key={row.id}>
              <strong>{row.name}</strong>
              <p className="mt-1 text-sm text-muted">{row.contact} · {row.phone}</p>
              <p className="text-sm text-muted">{row.billing_info}</p>
              <div className="mt-3 flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => setCustomer(row)}>编辑</Button>
                <Button variant="danger" size="sm" onClick={() => setPending({ kind: "customer", id: row.id, name: row.name })}>删除</Button>
              </div>
            </Card>
          ))}
        </section>
      )}

      {tab === "供应商" && (
        <section className="flex flex-col gap-3" aria-labelledby="supplier-heading">
          <h2 id="supplier-heading" className="sr-only">供应商</h2>
          <Card className="grid gap-3 md:grid-cols-2">
            <Field label="供应商名称" htmlFor="supplier-name" required error={supplierError}><Input id="supplier-name" value={supplier.name ?? ""} invalid={Boolean(supplierError)} onChange={(e) => { setSupplier({ ...supplier, name: e.target.value }); setSupplierError(""); }} /></Field>
            <Field label="品类" htmlFor="supplier-categories"><Input id="supplier-categories" value={supplier.categories ?? ""} onChange={(e) => setSupplier({ ...supplier, categories: e.target.value })} /></Field>
            <Field label="联系人" htmlFor="supplier-contact"><Input id="supplier-contact" value={supplier.contact ?? ""} onChange={(e) => setSupplier({ ...supplier, contact: e.target.value })} /></Field>
            <Field label="电话" htmlFor="supplier-phone"><Input id="supplier-phone" value={supplier.phone ?? ""} onChange={(e) => setSupplier({ ...supplier, phone: e.target.value })} /></Field>
            <Field label="付款条件" htmlFor="supplier-terms"><Input id="supplier-terms" value={supplier.payment_terms ?? ""} onChange={(e) => setSupplier({ ...supplier, payment_terms: e.target.value })} /></Field>
            <Field label="备注" htmlFor="supplier-notes"><Input id="supplier-notes" value={supplier.notes ?? ""} onChange={(e) => setSupplier({ ...supplier, notes: e.target.value })} /></Field>
            <Button
              onClick={() => {
                if (!supplier.name?.trim()) {
                  setSupplierError("请填写供应商名称");
                  toast.error(requiredToast(["供应商名称"]));
                  window.setTimeout(() => scrollToInvalid(), 0);
                  return;
                }
                api(supplier.id ? `/api/suppliers/${supplier.id}` : "/api/suppliers", {
                  method: supplier.id ? "PATCH" : "POST",
                  body: JSON.stringify(supplier),
                })
                  .then(() => { invalidateAfterMutation("/api/suppliers"); setSupplier({ name: "" }); toast.success(supplier.id ? "供应商已保存" : "供应商已新增"); return load(); })
                  .catch((err: Error) => toast.error(err.message));
              }}
            >
              {supplier.id ? "保存供应商" : "新增供应商"}
            </Button>
          </Card>
          {suppliers.map((row) => (
            <Card key={row.id}>
              <strong>{row.name}</strong>
              <p className="mt-1 text-sm text-muted">{row.categories} · {row.contact} · {row.phone}</p>
              <p className="text-sm text-muted">{row.payment_terms}</p>
              <div className="mt-3 flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => setSupplier(row)}>编辑</Button>
                <Button variant="danger" size="sm" onClick={() => setPending({ kind: "supplier", id: row.id, name: row.name })}>删除</Button>
              </div>
            </Card>
          ))}
        </section>
      )}

      {tab === "历史采购价" && (
        <section className="flex flex-col gap-3" aria-labelledby="history-heading">
          <h2 id="history-heading" className="sr-only">历史采购价</h2>
          <Card className="flex flex-wrap items-center gap-2">
            <SearchInput
              value={q}
              onValueChange={setQ}
              placeholder="搜索品名、规格、供应商或单号"
              aria-label="搜索历史采购价"
              onKeyDown={(e) => { if (e.key === "Enter") load().catch((err: Error) => toast.error(err.message)); }}
            />
            <Button onClick={() => load().catch((err: Error) => toast.error(err.message))}>搜索</Button>
          </Card>
          {history.map((row) => (
            <Card key={row.id}>
              <strong>{row.product_name} {row.spec}</strong>
              <p className="mt-1 text-sm text-muted">
                {row.supplier_name || "未指定供应商"} · 采购 {row.purchase_price == null ? "—" : money(row.purchase_price)} · 客户 {row.customer_price == null ? "—" : money(row.customer_price)}
              </p>
              <p className="text-sm text-muted">{row.source_type} {row.source_no} · {String(row.recorded_at).slice(0, 10)}</p>
            </Card>
          ))}
        </section>
      )}

      <ConfirmDialog
        open={Boolean(pending)}
        title="确认删除"
        description={pending ? `删除「${pending.name}」后无法恢复。` : ""}
        confirmLabel="删除"
        danger
        onClose={() => setPending(null)}
        onConfirm={() => {
          if (!pending) return;
          const path = pending.kind === "customer" ? `/api/customers/${pending.id}` : `/api/suppliers/${pending.id}`;
          api(path, { method: "DELETE" })
            .then(() => { invalidateAfterMutation(path); setPending(null); toast.success("已删除"); return load(); })
            .catch((err: Error) => toast.error(err.message));
        }}
      />
    </div>
  );
}
