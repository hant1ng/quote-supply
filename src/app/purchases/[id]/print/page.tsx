import { redirect } from "next/navigation";

export default function PurchasePrintRedirectPage() {
  redirect("/orders");
}
