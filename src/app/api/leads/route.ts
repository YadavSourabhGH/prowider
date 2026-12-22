import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { submitLead } from "@/lib/leads";

export const dynamic = "force-dynamic";

type Body = {
  customerName?: string;
  mobile?: string;
  city?: string;
  serviceId?: number | string;
  description?: string;
};

export async function POST(request: Request) {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const customerName = String(body.customerName ?? "").trim();
  const mobile = String(body.mobile ?? "").replace(/[\s-]/g, "");
  const city = String(body.city ?? "").trim();
  const description = String(body.description ?? "").trim();
  const serviceId = Number(body.serviceId);

  const errors: Record<string, string> = {};
  if (customerName.length < 2) errors.customerName = "Enter the customer name.";
  if (!/^[6-9]\d{9}$/.test(mobile)) errors.mobile = "Enter a valid 10 digit mobile number.";
  if (city.length < 2) errors.city = "Enter the city.";
  if (!Number.isInteger(serviceId) || serviceId <= 0) errors.serviceId = "Choose a service.";
  if (description.length < 10) errors.description = "Describe the requirement in a few words.";

  if (Object.keys(errors).length > 0) {
    return NextResponse.json({ error: "validation_failed", errors }, { status: 422 });
  }

  const service = await pool.query("SELECT id FROM services WHERE id = $1", [serviceId]);
  if (service.rowCount === 0) {
    return NextResponse.json({ error: "validation_failed", errors: { serviceId: "Unknown service." } }, { status: 422 });
  }

  try {
    const result = await submitLead({ customerName, mobile, city, serviceId, description });

    if (!result.ok) {
      return NextResponse.json(
        {
          error: "duplicate_enquiry",
          message: "This mobile number has already sent an enquiry for this service.",
        },
        { status: 409 },
      );
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    // A concurrent duplicate can still surface as a unique violation if the
    // insert loses the race after the conflict check; report it as a duplicate.
    if ((error as { code?: string })?.code === "23505") {
      return NextResponse.json(
        { error: "duplicate_enquiry", message: "This mobile number has already sent an enquiry for this service." },
        { status: 409 },
      );
    }
    console.error("submit lead failed", error);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
