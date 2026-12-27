"use client";

import { Button, EmptyState } from "@/components/ui";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">页面出错了</h1>
      <EmptyState title="暂时无法显示这一页" description={error.message || "请稍后重试。"} />
      <Button onClick={reset}>重试</Button>
    </div>
  );
}
