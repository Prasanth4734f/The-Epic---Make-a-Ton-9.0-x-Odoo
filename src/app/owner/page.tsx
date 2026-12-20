import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { OwnerPortal } from "@/components/OwnerPortal";

export default async function OwnerPage() {
  const session = await getSession();
  if (!session) redirect("/");
  if (session.role !== "OWNER") {
    redirect(session.role === "MANAGER" ? "/manager" : session.role === "OPERATOR" ? "/operator" : "/farmer");
  }
  return <OwnerPortal user={session} />;
}
