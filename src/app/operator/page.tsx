import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { OperatorPortal } from "@/components/OperatorPortal";

export default async function OperatorPage() {
  const session = await getSession();
  if (!session) redirect("/");
  if (session.role !== "OPERATOR" && session.role !== "OWNER" && session.role !== "MANAGER") {
    redirect("/farmer");
  }
  return <OperatorPortal user={session} />;
}
