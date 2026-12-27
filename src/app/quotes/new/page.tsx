import { redirect } from "next/navigation";

export default function NewQuoteRedirectPage() {
  redirect("/orders/new");
}
