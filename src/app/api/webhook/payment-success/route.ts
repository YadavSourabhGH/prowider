import { NextResponse } from "next/server";
import { SIGNATURE_HEADER, handleWebhook } from "@/lib/payments";

export const dynamic = "force-dynamic";

/**
 * Payment gateway callback. The raw body is read as text, not JSON, because the
 * signature is computed over the exact bytes that were sent.
 */
export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get(SIGNATURE_HEADER);
  const result = await handleWebhook(rawBody, signature);
  return NextResponse.json(result.body, { status: result.httpStatus });
}
