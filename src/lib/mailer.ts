import { pool } from "./db";

export type LeadEmail = {
  to: string;
  providerName: string;
  customerName: string;
  mobile: string;
  city: string;
  serviceName: string;
};

export async function getSetting(key: string): Promise<string | null> {
  const result = await pool.query<{ value: string }>("SELECT value FROM app_settings WHERE key = $1", [key]);
  return result.rows[0]?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await pool.query(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, value],
  );
}

/**
 * Single seam for lead notification email.
 *
 * This build does not send real mail: the assignment's test accounts are not
 * real inboxes and an unverified sending domain would only bounce. Delivery is
 * simulated here, and the failure path is real - the caller records the error
 * against the notification job so it can be retried. Swapping this function for
 * a Resend/SES/SMTP call is the only change needed to go live.
 */
export async function sendLeadEmail(email: LeadEmail): Promise<void> {
  if ((await getSetting("simulate_email_failure")) === "on") {
    throw new Error("SMTP 451: mailbox temporarily unavailable (simulated failure)");
  }
  if (!email.to || !email.to.includes("@")) {
    throw new Error(`Invalid provider email address: "${email.to}"`);
  }
  // Simulated delivery.
  console.log(`[mail] new lead for ${email.providerName} <${email.to}>: ${email.customerName}, ${email.city}`);
}
