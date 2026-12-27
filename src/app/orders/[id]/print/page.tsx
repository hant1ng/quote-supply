import { redirect } from "next/navigation";

export default function OldOrderPrintRedirect() {
  redirect("/orders");
}
