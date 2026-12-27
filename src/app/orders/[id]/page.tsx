import { OrderEditor } from "@/components/OrderEditor";

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderEditor orderId={Number(id)} />;
}
