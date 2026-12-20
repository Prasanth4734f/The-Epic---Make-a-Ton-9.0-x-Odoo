import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { FarmerPortal } from "@/components/FarmerPortal";

export default async function FarmerPage() {
  const session = await getSession();
  if (!session) redirect("/");
  if (session.role !== "FARMER" && session.role !== "OWNER" && session.role !== "MANAGER") {
    redirect("/operator");
  }
  return <FarmerPortal user={session} />;
}
