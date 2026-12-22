import crypto from "crypto";
import { pool, withTransaction } from "./db";
import { currentPeriod, nextPeriod } from "./time";

export const SIGNATURE_HEADER = "x-prowider-signature";
export const SUBSCRIPTION_PRICE_PAISE = 49900; // INR 499 per month

export function signPayload(rawBody: string): string {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret) throw new Error("WEBHOOK_SECRET is not set");
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

export function isValidSignature(rawBody: string, signature: string | null): boolean {
  if (!signature) return false;
  const expected = Buffer.from(signPayload(rawBody), "utf8");
  const given = Buffer.from(signature.trim().toLowerCase(), "utf8");
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(given, expected);
}

/** Creates the pending payment record for a provider subscription. */
export async function createSubscriptionRequest(providerId: number) {
  const reference = `pay_${crypto.randomBytes(10).toString("hex")}`;
  await pool.query(
    `INSERT INTO payments (provider_id, reference, amount_paise) VALUES ($1, $2, $3)`,
    [providerId, reference, SUBSCRIPTION_PRICE_PAISE],
  );
  return { reference, amountPaise: SUBSCRIPTION_PRICE_PAISE, providerId };
}

export type WebhookResult = {
  httpStatus: number;
  body: Record<string, unknown>;
};

type WebhookPayload = {
  event_id?: string;
  event_type?: string;
  payment_reference?: string;
  amount_paise?: number;
};

/**
 * Payment gateway callback.
 *
 * Three guards, in order:
 *  1. HMAC-SHA256 of the raw request body with the shared secret. An invalid
 *     signature is recorded for audit and never processed.
 *  2. webhook_events.event_id is UNIQUE, so a replay of the same event is
 *     rejected by the database even if two callbacks arrive at once.
 *  3. The payment row is locked and only moves out of 'pending' once, so a
 *     second (different) success event for the same payment cannot reset the
 *     quota a second time.
 */
export async function handleWebhook(rawBody: string, signature: string | null): Promise<WebhookResult> {
  let payload: WebhookPayload = {};
  try {
    payload = JSON.parse(rawBody) as WebhookPayload;
  } catch {
    payload = {};
  }

  if (!isValidSignature(rawBody, signature)) {
    await pool.query(
      `INSERT INTO webhook_events (event_id, event_type, payment_reference, signature_valid, outcome, payload)
       VALUES ($1, $2, $3, false, 'rejected_invalid_signature', $4)
       ON CONFLICT (event_id) DO NOTHING`,
      [
        payload.event_id ?? `invalid_${crypto.randomUUID()}`,
        payload.event_type ?? "unknown",
        payload.payment_reference ?? null,
        JSON.stringify(payload),
      ],
    );
    return { httpStatus: 401, body: { status: "rejected", error: "invalid_signature" } };
  }

  if (!payload.event_id || !payload.payment_reference || !payload.event_type) {
    return { httpStatus: 400, body: { status: "rejected", error: "missing_fields" } };
  }

  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO webhook_events (event_id, event_type, payment_reference, signature_valid, payload)
     VALUES ($1, $2, $3, true, $4)
     ON CONFLICT (event_id) DO NOTHING
     RETURNING id`,
    [payload.event_id, payload.event_type, payload.payment_reference, JSON.stringify(payload)],
  );

  if (inserted.rowCount === 0) {
    // Same event id seen before: acknowledge but do nothing.
    await pool.query(
      `UPDATE webhook_events SET outcome = COALESCE(outcome, 'duplicate_ignored') WHERE event_id = $1`,
      [payload.event_id],
    );
    return {
      httpStatus: 200,
      body: { status: "duplicate_ignored", event_id: payload.event_id },
    };
  }

  const eventRowId = Number(inserted.rows[0].id);
  const period = currentPeriod();

  const result = await withTransaction(async (client) => {
    const payment = await client.query<{ id: string; provider_id: number; status: string }>(
      `SELECT id, provider_id, status FROM payments WHERE reference = $1 FOR UPDATE`,
      [payload.payment_reference],
    );

    if (payment.rowCount === 0) {
      return { status: "payment_not_found" as const };
    }

    const row = payment.rows[0];

    if (row.status !== "pending") {
      return { status: "already_processed" as const, paymentStatus: row.status };
    }

    if (payload.event_type === "payment.success") {
      await client.query(`UPDATE payments SET status = 'success', updated_at = now() WHERE id = $1`, [row.id]);

      await client.query(
        `INSERT INTO subscriptions (provider_id, status, payment_id, activated_at, expires_at)
         VALUES ($1, 'active', $2, now(), $3)
         ON CONFLICT (provider_id) DO UPDATE
           SET status = 'active', payment_id = EXCLUDED.payment_id,
               activated_at = now(), expires_at = EXCLUDED.expires_at`,
        [row.provider_id, row.id, `${nextPeriod(period)}-01`],
      );

      // A paid subscription resets this month's counter back to a full quota.
      await client.query(
        `INSERT INTO provider_usage (provider_id, period, used) VALUES ($1, $2, 0)
         ON CONFLICT (provider_id, period) DO UPDATE SET used = 0`,
        [row.provider_id, period],
      );

      return { status: "processed" as const, providerId: row.provider_id, quotaReset: true };
    }

    if (payload.event_type === "payment.failed") {
      await client.query(`UPDATE payments SET status = 'failed', updated_at = now() WHERE id = $1`, [row.id]);
      return { status: "processed" as const, providerId: row.provider_id, quotaReset: false };
    }

    return { status: "ignored_event_type" as const };
  });

  await pool.query(
    `UPDATE webhook_events SET processed = $2, outcome = $3 WHERE id = $1`,
    [eventRowId, result.status === "processed", result.status],
  );

  return {
    httpStatus: 200,
    body: { ...result, event_id: payload.event_id, payment_reference: payload.payment_reference },
  };
}
