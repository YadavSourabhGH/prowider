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
        <div className="page-head">
          <div>
            <h1>Test tools</h1>
            <p className="lede">This page runs payments, retries and bulk lead generation.</p>
          </div>
        </div>
        <div className="notice">
          This page is limited to the admin account. Sign in as <code>admin@prowider.test</code> to use
          it. Provider accounts cannot trigger payments or retries.
        </div>
      </>
    );
  }

  return <TestToolsClient />;
}
