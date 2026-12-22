import { pool, withTransaction, type Tx } from "./db";
import { getSetting, sendLeadEmail } from "./mailer";
import { currentPeriod } from "./time";

export const SEATS_PER_LEAD = 3;

export type LeadInput = {
  customerName: string;
  mobile: string;
  city: string;
  serviceId: number;
  description: string;
};

export type AllocatedProvider = { id: number; name: string };

export type SubmitLeadResult =
  | {
      ok: true;
      leadId: number;
      status: "allocated" | "pending_allocation";
      providers: AllocatedProvider[];
      pendingReason: string | null;
    }
  | { ok: false; reason: "duplicate" };

type ProviderRow = {
  id: number;
  code: string;
  name: string;
  email: string;
  is_active: boolean;
  monthly_quota: number;
};

type AllocationOutcome = {
  assignmentIds: number[];
  providers: AllocatedProvider[];
  pendingReason: string | null;
};

/**
 * Saves an enquiry and distributes it in one transaction.
 *
 * The duplicate rule (same mobile + same service) is enforced by the unique
 * constraint on leads(mobile, service_id): two simultaneous submissions race on
 * that index and exactly one wins, no matter what the API layer does.
 */
export async function submitLead(input: LeadInput): Promise<SubmitLeadResult> {
  const period = currentPeriod();

  const outcome = await withTransaction(async (client) => {
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO leads (customer_name, mobile, city, service_id, description)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT ON CONSTRAINT leads_mobile_service_key DO NOTHING
       RETURNING id`,
      [input.customerName, input.mobile, input.city, input.serviceId, input.description],
    );

    if (inserted.rowCount === 0) {
      return { duplicate: true as const };
    }

    const leadId = Number(inserted.rows[0].id);
    const allocation = await allocateLead(client, leadId, input.serviceId, period);
    return { duplicate: false as const, leadId, allocation };
  });

  if (outcome.duplicate) {
    return { ok: false, reason: "duplicate" };
  }

  // Notifications run after the commit: a mail failure must never roll back a
  // saved lead or its assignments.
  await deliverNotifications(outcome.allocation.assignmentIds);

  return {
    ok: true,
    leadId: outcome.leadId,
    status: outcome.allocation.providers.length === SEATS_PER_LEAD ? "allocated" : "pending_allocation",
    providers: outcome.allocation.providers,
    pendingReason: outcome.allocation.pendingReason,
  };
}

async function markPending(client: Tx, leadId: number, reason: string) {
  await client.query(
    `UPDATE leads SET status = 'pending_allocation', pending_reason = $2 WHERE id = $1`,
    [leadId, reason],
  );
}

/**
 * Picks the three providers for one lead.
 *
 * Runs inside the caller's transaction. Every candidate provider row is locked
 * with SELECT ... FOR UPDATE in id order, and the service's allocation rule row
 * is locked as well. That gives a total order on the locks, so concurrent
 * submissions queue up instead of both reading "9 of 10 used" and both taking
 * the last seat. The unique index on lead_assignments(lead_id, provider_id) is
 * the second line of defence.
 */
async function allocateLead(client: Tx, leadId: number, serviceId: number, period: string): Promise<AllocationOutcome> {
  const rule = await client.query<{
    mandatory_codes: string[];
    optional_codes: string[];
    rotation_cursor: number;
  }>(
    `SELECT mandatory_codes, optional_codes, rotation_cursor
       FROM allocation_rules WHERE service_id = $1 FOR UPDATE`,
    [serviceId],
  );

  if (rule.rowCount === 0) {
    const reason = `No allocation rule is configured for service ${serviceId}`;
    await markPending(client, leadId, reason);
    return { assignmentIds: [], providers: [], pendingReason: reason };
  }

  const { mandatory_codes, optional_codes, rotation_cursor } = rule.rows[0];
  const codes = Array.from(new Set([...mandatory_codes, ...optional_codes]));

  const locked = await client.query<ProviderRow>(
    `SELECT id, code, name, email, is_active, monthly_quota
       FROM providers WHERE code = ANY($1) ORDER BY id FOR UPDATE`,
    [codes],
  );
  const byCode = new Map(locked.rows.map((provider) => [provider.code, provider]));

  const usageRows = await client.query<{ provider_id: number; used: number }>(
    `SELECT provider_id, used FROM provider_usage
      WHERE period = $1 AND provider_id = ANY($2)`,
    [period, locked.rows.map((provider) => provider.id)],
  );
  const used = new Map(usageRows.rows.map((row) => [row.provider_id, row.used]));
  const seatsLeftFor = (provider: ProviderRow) => provider.monthly_quota - (used.get(provider.id) ?? 0);

  const chosen: ProviderRow[] = [];
  const blocked: string[] = [];

  for (const code of mandatory_codes) {
    const provider = byCode.get(code);
    if (!provider) {
      blocked.push(`provider ${code} does not exist`);
    } else if (!provider.is_active) {
      blocked.push(`${provider.name} is inactive`);
    } else if (seatsLeftFor(provider) <= 0) {
      blocked.push(`${provider.name} has used the full monthly quota of ${provider.monthly_quota}`);
    } else {
      chosen.push(provider);
    }
  }

  if (blocked.length > 0) {
    // Never quietly bend the rule: the lead waits with the reason on record.
    const reason = `Mandatory provider unavailable: ${blocked.join("; ")}`;
    await markPending(client, leadId, reason);
    return { assignmentIds: [], providers: [], pendingReason: reason };
  }

  const seatsLeft = SEATS_PER_LEAD - chosen.length;
  const taken = new Set(chosen.map((provider) => provider.id));

  const isEligible = (provider: ProviderRow | undefined): provider is ProviderRow =>
    Boolean(provider) && !taken.has(provider!.id) && provider!.is_active && seatsLeftFor(provider!) > 0;

  const rotation = optional_codes.length > 0 ? optional_codes : [];
  let index = rotation.length > 0 ? rotation_cursor % rotation.length : 0;
  const picked: ProviderRow[] = [];
  let scanned = 0;

  while (picked.length < seatsLeft && scanned < rotation.length) {
    const candidate = byCode.get(rotation[index]);
    if (isEligible(candidate) && !picked.some((provider) => provider.id === candidate.id)) {
      picked.push(candidate);
    }
    index = (index + 1) % rotation.length;
    scanned += 1;
  }

  if (picked.length < seatsLeft) {
    const reason =
      `Only ${picked.length + chosen.length} eligible provider(s) available for ${SEATS_PER_LEAD} seats ` +
      `(optional pool exhausted, inactive or at quota)`;
    await markPending(client, leadId, reason);
    return { assignmentIds: [], providers: [], pendingReason: reason };
  }

  // Persist the rotation position so fairness survives a restart.
  await client.query(`UPDATE allocation_rules SET rotation_cursor = $2 WHERE service_id = $1`, [serviceId, index]);

  const selected = [...chosen, ...picked];
  const assignmentIds: number[] = [];

  for (const provider of selected) {
    const assignment = await client.query<{ id: string }>(
      `INSERT INTO lead_assignments (lead_id, provider_id, period) VALUES ($1, $2, $3) RETURNING id`,
      [leadId, provider.id, period],
    );
    const assignmentId = Number(assignment.rows[0].id);
    assignmentIds.push(assignmentId);

    await client.query(
      `INSERT INTO provider_usage (provider_id, period, used) VALUES ($1, $2, 1)
       ON CONFLICT (provider_id, period) DO UPDATE SET used = provider_usage.used + 1`,
      [provider.id, period],
    );

    await client.query(
      `INSERT INTO notification_jobs (assignment_id) VALUES ($1) ON CONFLICT (assignment_id) DO NOTHING`,
      [assignmentId],
    );
  }

  await client.query(
    `UPDATE leads SET status = 'allocated', pending_reason = NULL WHERE id = $1`,
    [leadId],
  );

  return {
    assignmentIds,
    providers: selected.map((provider) => ({ id: provider.id, name: provider.name })),
    pendingReason: null,
  };
}

/** Tries to email every provider that just received a lead. */
async function deliverNotifications(assignmentIds: number[]): Promise<void> {
  for (const assignmentId of assignmentIds) {
    await attemptNotification(assignmentId);
  }
}

export type NotificationResult = { assignmentId: number; status: "sent" | "failed"; error?: string };

/**
 * Sends (or re-sends) the notification for one assignment.
 *
 * The job row is keyed by assignment_id, so a retry can only ever update the
 * existing job: it can never create a second assignment.
 */
export async function attemptNotification(assignmentId: number): Promise<NotificationResult | null> {
  const job = await pool.query<{
    id: string;
    attempts: number;
    provider_name: string;
    provider_email: string;
    customer_name: string;
    mobile: string;
    city: string;
    service_name: string;
  }>(
    `SELECT n.id, n.attempts, p.name AS provider_name, p.email AS provider_email,
            l.customer_name, l.mobile, l.city, s.name AS service_name
       FROM notification_jobs n
       JOIN lead_assignments a ON a.id = n.assignment_id
       JOIN providers p ON p.id = a.provider_id
       JOIN leads l ON l.id = a.lead_id
       JOIN services s ON s.id = l.service_id
      WHERE n.assignment_id = $1`,
    [assignmentId],
  );

  if (job.rowCount === 0) return null;
  const row = job.rows[0];
  const attempts = row.attempts + 1;

  try {
    await sendLeadEmail({
      to: row.provider_email,
      providerName: row.provider_name,
      customerName: row.customer_name,
      mobile: row.mobile,
      city: row.city,
      serviceName: row.service_name,
    });
    await pool.query(
      `UPDATE notification_jobs SET status = 'sent', attempts = $2, last_error = NULL, sent_at = now(), updated_at = now()
        WHERE id = $1`,
      [row.id, attempts],
    );
    return { assignmentId, status: "sent" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await pool.query(
      `UPDATE notification_jobs SET status = 'failed', attempts = $2, last_error = $3, updated_at = now()
        WHERE id = $1`,
      [row.id, attempts, message],
    );
    return { assignmentId, status: "failed", error: message };
  }
}

export async function retryFailedNotifications(): Promise<NotificationResult[]> {
  const failed = await pool.query<{ assignment_id: string }>(
    `SELECT assignment_id FROM notification_jobs WHERE status = 'failed' ORDER BY id LIMIT 100`,
  );
  const results: NotificationResult[] = [];
  for (const row of failed.rows) {
    const result = await attemptNotification(Number(row.assignment_id));
    if (result) results.push(result);
  }
  return results;
}

export type PendingRetryResult = { leadId: number; allocated: boolean; providers: AllocatedProvider[]; reason: string | null };

/**
 * Re-runs distribution for leads that were parked. Used after a quota reset or
 * after a provider comes back online.
 */
export async function retryPendingAllocations(limit = 50): Promise<PendingRetryResult[]> {
  const pending = await pool.query<{ id: string; service_id: number }>(
    `SELECT id, service_id FROM leads WHERE status = 'pending_allocation' ORDER BY id LIMIT $1`,
    [limit],
  );

  const period = currentPeriod();
  const results: PendingRetryResult[] = [];

  for (const lead of pending.rows) {
    const leadId = Number(lead.id);
    const outcome = await withTransaction(async (client) => {
      const locked = await client.query<{ status: string }>(
        `SELECT status FROM leads WHERE id = $1 FOR UPDATE`,
        [leadId],
      );
      if (locked.rows[0]?.status !== "pending_allocation") return null;
      return allocateLead(client, leadId, lead.service_id, period);
    });

    if (!outcome) continue;
    await deliverNotifications(outcome.assignmentIds);
    results.push({
      leadId,
      allocated: outcome.providers.length === SEATS_PER_LEAD,
      providers: outcome.providers,
      reason: outcome.pendingReason,
    });
  }

  return results;
}
