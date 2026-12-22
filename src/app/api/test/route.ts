import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { pool } from "@/lib/db";
import { retryFailedNotifications, retryPendingAllocations, submitLead } from "@/lib/leads";
import { setSetting } from "@/lib/mailer";
import { SIGNATURE_HEADER, createSubscriptionRequest, handleWebhook, signPayload } from "@/lib/payments";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FIRST_NAMES = ["Rahul", "Sneha", "Imran", "Priya", "Karan", "Meera", "Aditya", "Fatima", "Rohit", "Anjali", "Vikram", "Neha", "Sameer", "Divya", "Arjun", "Pooja"];
const LAST_NAMES = ["Sharma", "Patil", "Khan", "Iyer", "Mehta", "Desai", "Rao", "Shaikh", "Nair", "Joshi", "Gupta", "Kulkarni"];
const CITIES = ["Mumbai", "Thane", "Navi Mumbai", "Pune", "Nashik", "Nagpur", "Surat", "Indore", "Bengaluru", "Hyderabad"];
const NEEDS = [
  "Need a two bedroom flat deep cleaned before moving in.",
  "AC not cooling, wants a service visit this week.",
  "Looking for a plumber to fix a leaking kitchen tap.",
  "Wants a quote for repainting a one bedroom hall.",
  "Pest control needed for a ground floor flat.",
  "Water purifier installation and filter change.",
  "Interior deep clean after renovation work.",
  "Wants weekly housekeeping for a rented flat.",
];

function randomInt(max: number) {
  return Math.floor(Math.random() * max);
}

function randomMobile() {
  return `9${String(Math.floor(Math.random() * 900_000_000) + 100_000_000)}`;
}

function randomLead(serviceIds: number[]) {
  return {
    customerName: `${FIRST_NAMES[randomInt(FIRST_NAMES.length)]} ${LAST_NAMES[randomInt(LAST_NAMES.length)]}`,
    mobile: randomMobile(),
    city: CITIES[randomInt(CITIES.length)],
    serviceId: serviceIds[randomInt(serviceIds.length)],
    description: NEEDS[randomInt(NEEDS.length)],
  };
}

async function serviceIds(): Promise<number[]> {
  const result = await pool.query<{ id: number }>("SELECT id FROM services ORDER BY id");
  return result.rows.map((row) => row.id);
}

function sign(raw: string) {
  return { raw, signature: signPayload(raw) };
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }
  if (session.role !== "admin") {
    return NextResponse.json({ error: "forbidden", message: "Test tools are limited to the admin account." }, { status: 403 });
  }

  let body: { action?: string; count?: number; providerId?: number; enabled?: boolean } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const action = body.action ?? "";
  const ids = await serviceIds();

  try {
    switch (action) {
      case "generate_lead": {
        const result = await submitLead(randomLead(ids));
        return NextResponse.json({ action, result });
      }

      case "generate_batch": {
        const count = body.count === 20 ? 20 : 10;
        const started = Date.now();
        // Fired together on purpose: this is the concurrency test.
        const results = await Promise.all(
          Array.from({ length: count }, () => submitLead(randomLead(ids))),
        );
        const allocated = results.filter((r) => r.ok && r.status === "allocated").length;
        const pending = results.filter((r) => r.ok && r.status === "pending_allocation").length;
        const duplicates = results.filter((r) => !r.ok).length;
        return NextResponse.json({
          action,
          count,
          allocated,
          pending,
          duplicates,
          durationMs: Date.now() - started,
        });
      }

      case "payment_success":
      case "payment_failed": {
        const providerId = Number(body.providerId ?? 0);
        if (!providerId) {
          return NextResponse.json({ error: "provider_required" }, { status: 422 });
        }
        const payment = await createSubscriptionRequest(providerId);
        const payload = {
          event_id: `evt_${crypto.randomUUID()}`,
          event_type: action === "payment_success" ? "payment.success" : "payment.failed",
          payment_reference: payment.reference,
          amount_paise: payment.amountPaise,
          provider_id: providerId,
        };
        const { raw, signature } = sign(JSON.stringify(payload));
        const result = await handleWebhook(raw, signature);
        return NextResponse.json({ action, payload, webhook: result.body, httpStatus: result.httpStatus });
      }

      case "duplicate_webhook": {
        const providerId = Number(body.providerId ?? 0);
        if (!providerId) {
          return NextResponse.json({ error: "provider_required" }, { status: 422 });
        }
        const payment = await createSubscriptionRequest(providerId);
        const payload = {
          event_id: `evt_${crypto.randomUUID()}`,
          event_type: "payment.success",
          payment_reference: payment.reference,
          amount_paise: payment.amountPaise,
          provider_id: providerId,
        };
        const { raw, signature } = sign(JSON.stringify(payload));
        const first = await handleWebhook(raw, signature);
        const second = await handleWebhook(raw, signature);
        return NextResponse.json({
          action,
          eventId: payload.event_id,
          first: first.body,
          second: second.body,
          note: "The second call carries the same event_id and must not reset the quota again.",
        });
      }

      case "invalid_signature": {
        const providerId = Number(body.providerId ?? 0);
        const payment = providerId ? await createSubscriptionRequest(providerId) : null;
        const payload = {
          event_id: `evt_${crypto.randomUUID()}`,
          event_type: "payment.success",
          payment_reference: payment?.reference ?? "pay_unknown",
          amount_paise: payment?.amountPaise ?? 0,
        };
        const raw = JSON.stringify(payload);
        const result = await handleWebhook(raw, "deadbeef".repeat(8));
        return NextResponse.json({ action, webhook: result.body, httpStatus: result.httpStatus });
      }

      case "retry_notifications": {
        const results = await retryFailedNotifications();
        return NextResponse.json({
          action,
          attempted: results.length,
          sent: results.filter((r) => r.status === "sent").length,
          stillFailing: results.filter((r) => r.status === "failed").length,
          results,
        });
      }

      case "retry_allocations": {
        const results = await retryPendingAllocations();
        return NextResponse.json({
          action,
          attempted: results.length,
          allocated: results.filter((r) => r.allocated).length,
          stillPending: results.filter((r) => !r.allocated).length,
          results,
        });
      }

      case "toggle_email_failure": {
        const enabled = Boolean(body.enabled);
        await setSetting("simulate_email_failure", enabled ? "on" : "off");
        return NextResponse.json({
          action,
          enabled,
          note: enabled
            ? "New notifications will fail until this is switched off."
            : "Notifications are being delivered again.",
        });
      }

      default:
        return NextResponse.json({ error: "unknown_action", action }, { status: 400 });
    }
  } catch (error) {
    console.error("test action failed", action, error);
    return NextResponse.json(
      { error: "action_failed", action, message: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "admin") {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }
  const [quotas, pending, failed, webhooks, payments] = await Promise.all([
    pool.query(
      `SELECT p.code, p.name, p.monthly_quota,
              COALESCE(u.used, 0) AS used
         FROM providers p
         LEFT JOIN provider_usage u ON u.provider_id = p.id AND u.period = to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM')
        ORDER BY p.id`,
    ),
    pool.query(
      `SELECT id, customer_name, city, status, pending_reason, created_at
         FROM leads WHERE status = 'pending_allocation' ORDER BY id DESC LIMIT 20`,
    ),
    pool.query(
      `SELECT n.id, p.name AS provider, n.attempts, n.last_error, n.updated_at, l.customer_name
         FROM notification_jobs n
         JOIN lead_assignments a ON a.id = n.assignment_id
         JOIN providers p ON p.id = a.provider_id
         JOIN leads l ON l.id = a.lead_id
        WHERE n.status = 'failed' ORDER BY n.updated_at DESC LIMIT 20`,
    ),
    pool.query(
      `SELECT event_id, event_type, signature_valid, processed, outcome, received_at
         FROM webhook_events ORDER BY id DESC LIMIT 15`,
    ),
    pool.query(
      `SELECT reference, status, amount_paise, created_at FROM payments ORDER BY id DESC LIMIT 10`,
    ),
  ]);

  return NextResponse.json({
    quotas: quotas.rows,
    pendingAllocations: pending.rows,
    failedNotifications: failed.rows,
    webhookEvents: webhooks.rows,
    payments: payments.rows,
    signatureHeader: SIGNATURE_HEADER,
  });
}
