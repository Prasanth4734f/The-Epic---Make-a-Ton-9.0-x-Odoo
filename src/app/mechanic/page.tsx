import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { MechanicPortal } from "@/components/MechanicPortal";

export default async function MechanicPage() {
  const session = await getSession();
  if (!session) redirect("/");
  if (session.role !== "MECHANIC" && session.role !== "OWNER" && session.role !== "MANAGER") {
    redirect("/");
  }
  return <MechanicPortal user={session} />;
}
