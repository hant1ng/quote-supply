import { redirect } from "next/navigation";

export default function OldPurchaseDeliveryRedirect() {
  redirect("/deliveries");
}
