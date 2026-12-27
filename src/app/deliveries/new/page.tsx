import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui";
import NewDeliveryForm from "./form";

export default function NewDeliveryPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewDeliveryForm />
    </Suspense>
  );
}
