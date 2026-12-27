"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Button, Card, CardHeader, EmptyState, KpiCard, PageHeader, PageSkeleton, StatusBadge } from "@/components/ui";
import { cachedApi, peekCache } from "@/lib/client-cache";
import { ORDER_STATUSES, moneyYuan } from "@/lib/format";
import type { SalesOrder } from "@/lib/types";

type Dashboard = {
  order_total: number;
  open_receivable: number;
  open_payable: number;
  inventory_value: number;
  pending_delivery_orders: number;
  recent_orders: SalesOrder[];
  pending_delivery: SalesOrder[];
  status_counts?: Record<string, number>;
};

export default function HomePage() {
  const [data, setData] = useState<Dashboard | null>(() => peekCache<Dashboard>("/api/dashboard") ?? null);
  const [error, setError] = useState("");

  useEffect(() => {
    cachedApi<Dashboard>("/api/dashboard")
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, []);

  const breakdown = useMemo(() => {
    return ORDER_STATUSES.map((status) => ({
      status,
      count: data?.status_counts?.[status] ?? 0,
    }));
  }, [data]);

  if (error && !data) return <EmptyState title="工作台加载失败" description={error} />;
  if (!data) return <PageSkeleton />;

  const kpis = [
    ["订单总额", moneyYuan(data.order_total), true],
    ["未对账应收", moneyYuan(data.open_receivable), false],
    ["未对账应付", moneyYuan(data.open_payable), false],
    ["库存总值", moneyYuan(data.inventory_value), true],
    ["待送货订单", String(data.pending_delivery_orders), false],
  ] as const;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="工作台"
        description="客户订单进来后安排送货，核对库存，再按明细对账。"
        actions={<Button href="/orders/new">新建订单</Button>}
      />
      <section aria-labelledby="quick-actions">
        <h2 id="quick-actions" className="sr-only">快捷操作</h2>
        <div className="flex flex-wrap gap-2">
          <Button href="/orders/new" variant="secondary">录入订单</Button>
          <Button href="/orders" variant="secondary">查看订单</Button>
          <Button href="/deliveries/new" variant="secondary">新建送货单</Button>
          <Button href="/inventory" variant="secondary">查看库存</Button>
          <Button href="/finance" variant="secondary">去对账</Button>
        </div>
      </section>
      <section aria-labelledby="kpi-heading" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <h2 id="kpi-heading" className="sr-only">经营指标</h2>
        {kpis.map(([label, value, accent]) => (
          <KpiCard key={label} label={label} value={value} accent={accent} />
        ))}
      </section>
      <section aria-labelledby="status-heading">
        <Card>
          <CardHeader>
            <h2 id="status-heading" className="text-section font-semibold">订单状态分布</h2>
          </CardHeader>
          <ul className="grid gap-2 sm:grid-cols-5">
            {breakdown.map((row) => (
              <li key={row.status} className="rounded-md border border-line bg-sunken px-3 py-2">
                <StatusBadge status={row.status} />
                <p className="mt-2 text-xl font-semibold tabular-nums">{row.count}</p>
              </li>
            ))}
          </ul>
        </Card>
      </section>
      <section aria-labelledby="recent-orders">
        <Card>
          <CardHeader>
            <h2 id="recent-orders" className="text-section font-semibold">最近订单</h2>
            <Link href="/orders" className="text-sm text-muted hover:text-ink">全部</Link>
          </CardHeader>
          {data.recent_orders.length === 0 ? <EmptyState title="还没有订单" /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-muted">
                    <th scope="col" className="py-2 pr-3 font-medium">订单号</th>
                    <th scope="col" className="py-2 pr-3 font-medium">客户</th>
                    <th scope="col" className="py-2 pr-3 font-medium">客户采购</th>
                    <th scope="col" className="py-2 font-medium">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent_orders.map((order) => (
                    <tr key={order.id} className="border-b border-line last:border-0">
                      <td className="py-2 pr-3">
                        <Link href={`/orders/${order.id}`} className="font-medium hover:text-accent-text">{order.order_no}</Link>
                      </td>
                      <td className="py-2 pr-3 text-body">{order.customer_name}</td>
                      <td className="py-2 pr-3 text-body">{order.buyer_name || "—"}</td>
                      <td className="py-2"><StatusBadge status={order.status ?? "待送货"} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>
      <section aria-labelledby="pending-delivery">
        <Card>
          <CardHeader>
            <h2 id="pending-delivery" className="text-section font-semibold">待送货订单</h2>
            <Link href="/deliveries" className="text-sm text-muted hover:text-ink">全部</Link>
          </CardHeader>
          {(data.pending_delivery ?? []).length === 0 ? <EmptyState title="当前没有待送货订单" /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-muted">
                    <th scope="col" className="py-2 pr-3 font-medium">订单号</th>
                    <th scope="col" className="py-2 pr-3 font-medium">客户</th>
                    <th scope="col" className="py-2 font-medium">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {data.pending_delivery.map((order) => (
                    <tr key={order.id} className="border-b border-line last:border-0">
                      <td className="py-2 pr-3">
                        <Link href={`/orders/${order.id}`} className="font-medium hover:text-accent-text">{order.order_no}</Link>
                      </td>
                      <td className="py-2 pr-3 text-body">{order.customer_name}</td>
                      <td className="py-2"><StatusBadge status={order.status ?? "待送货"} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}
