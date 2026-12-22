import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import TestToolsClient from "./TestToolsClient";

export const dynamic = "force-dynamic";

export default async function TestToolsPage() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }
  if (session.role !== "admin") {
    return (
      <>
        <h1>Test tools</h1>
        <div className="notice warn">
          This page is limited to the admin account. Sign in as <code>admin@prowider.test</code> to use
          it. Provider accounts cannot trigger payments or retries.
        </div>
      </>
    );
  }

  return <TestToolsClient />;
}
