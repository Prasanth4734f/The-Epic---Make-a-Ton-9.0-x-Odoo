import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { ManagerPortal } from "@/components/ManagerPortal";

export default async function ManagerPage() {
  const session = await getSession();
  if (!session) redirect("/");
  if (session.role !== "MANAGER" && session.role !== "OWNER") {
    redirect(session.role === "OPERATOR" ? "/operator" : "/farmer");
  }
  return <ManagerPortal user={session} />;
}
