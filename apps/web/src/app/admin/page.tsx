import { redirect } from "next/navigation";
import { getServerAdminSession } from "@/lib/server/admin-session";
import { AdminOverviewClient } from "./AdminOverviewClient";

export default async function AdminPage() {
  const session = await getServerAdminSession();
  if (!session) {
    redirect("/admin/login?next=/admin");
  }

  return <AdminOverviewClient />;
}
