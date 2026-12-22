import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { createSubscriptionRequest } from "@/lib/payments";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Starts a subscription purchase. Nothing is activated here - the provider row
 * only changes when a signed payment webhook arrives.
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }

  let body: { providerId?: number } = {};
  try {
    body = (await request.json()) as { providerId?: number };
  } catch {
    body = {};
  }

  const providerId = session.role === "admin" ? Number(body.providerId ?? 0) : Number(session.providerId ?? 0);
  if (!providerId) {
    return NextResponse.json({ error: "provider_required" }, { status: 422 });
  }

  const provider = await pool.query("SELECT id, name FROM providers WHERE id = $1", [providerId]);
  if (provider.rowCount === 0) {
    return NextResponse.json({ error: "provider_not_found" }, { status: 404 });
  }

  const payment = await createSubscriptionRequest(providerId);

  return NextResponse.json(
    {
      status: "pending",
      message: "Payment created. The subscription activates only after the gateway webhook is verified.",
      provider: provider.rows[0].name,
      reference: payment.reference,
      amountPaise: payment.amountPaise,
    },
    { status: 201 },
  );
}
