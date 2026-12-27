import { redirect } from "next/navigation";

export default function PurchaseDetailRedirectPage() {
  redirect("/orders");
}
