import { pool } from "./db";
import { currentPeriod } from "./time";

export type ProviderCard = {
  id: number;
  code: string;
  name: string;
  email: string;
  isActive: boolean;
  quota: number;
  used: number;
  remaining: number;
  totalAssigned: number;
  subscription: string;
  recentLeads: {
    id: number;
    customerName: string;
    city: string;
    service: string;
    createdAt: string;
  }[];
};

export type LeadRow = {
  id: number;
  customerName: string;
  mobile: string;
  city: string;
  serviceId: number;
  service: string;
  description: string;
  status: string;
  pendingReason: string | null;
  createdAt: string;
  providers: string[];
};

export type DashboardPayload = {
  period: string;
  services: { id: number; name: string }[];
  providers: ProviderCard[];
  leads: {
    rows: LeadRow[];
    total: number;
    page: number;
    perPage: number;
    pageCount: number;
  };
  pendingAllocations: number;
  failedNotifications: number;
  totals: { leads: number; allocated: number; pending: number };
  serverTime: string;
};

export async function getDashboard(params: {
  q?: string;
  serviceId?: number | null;
  page?: number;
  perPage?: number;
}): Promise<DashboardPayload> {
  const period = currentPeriod();
  const page = Math.max(1, params.page ?? 1);
  const perPage = Math.min(50, Math.max(5, params.perPage ?? 10));
  const search = params.q?.trim() ? `%${params.q.trim()}%` : null;
  const serviceId = params.serviceId ?? null;

  const [services, providers, usage, recent, leads, leadCount, pending, failed, totals] = await Promise.all([
    pool.query<{ id: number; name: string }>(`SELECT id, name FROM services ORDER BY id`),
    pool.query<{
      id: number;
      code: string;
      name: string;
      email: string;
      is_active: boolean;
      monthly_quota: number;
      used: number | null;
      total_assigned: string;
      subscription: string | null;
    }>(
      `SELECT p.id, p.code, p.name, p.email, p.is_active, p.monthly_quota,
              u.used,
              (SELECT count(*) FROM lead_assignments a WHERE a.provider_id = p.id) AS total_assigned,
              s.status AS subscription
         FROM providers p
         LEFT JOIN provider_usage u ON u.provider_id = p.id AND u.period = $1
         LEFT JOIN subscriptions s ON s.provider_id = p.id
        ORDER BY p.id`,
      [period],
    ),
    pool.query(`SELECT 1`), // placeholder kept out of the result
    pool.query<{
      provider_id: number;
      id: string;
      customer_name: string;
      city: string;
      created_at: Date;
      service: string;
    }>(
      `SELECT a.provider_id, l.id, l.customer_name, l.city, l.created_at, sv.name AS service
         FROM lead_assignments a
         JOIN leads l ON l.id = a.lead_id
         JOIN services sv ON sv.id = l.service_id
        ORDER BY a.id DESC
        LIMIT 400`,
    ),
    pool.query<{
      id: string;
      customer_name: string;
      mobile: string;
      city: string;
      description: string;
      status: string;
      pending_reason: string | null;
      created_at: Date;
      service_id: number;
      service: string;
      providers: string[];
    }>(
      `SELECT l.id, l.customer_name, l.mobile, l.city, l.description, l.status, l.pending_reason,
              l.created_at, sv.id AS service_id, sv.name AS service,
              COALESCE(array_agg(p.name ORDER BY p.id) FILTER (WHERE p.id IS NOT NULL), '{}') AS providers
         FROM leads l
         JOIN services sv ON sv.id = l.service_id
         LEFT JOIN lead_assignments a ON a.lead_id = l.id
         LEFT JOIN providers p ON p.id = a.provider_id
        WHERE ($1::text IS NULL OR l.customer_name ILIKE $1 OR l.mobile ILIKE $1 OR l.city ILIKE $1 OR l.description ILIKE $1)
          AND ($2::int IS NULL OR l.service_id = $2)
        GROUP BY l.id, sv.id
        ORDER BY l.id DESC
        LIMIT $3 OFFSET $4`,
      [search, serviceId, perPage, (page - 1) * perPage],
    ),
    pool.query<{ count: string }>(
      `SELECT count(*) FROM leads l
        WHERE ($1::text IS NULL OR l.customer_name ILIKE $1 OR l.mobile ILIKE $1 OR l.city ILIKE $1 OR l.description ILIKE $1)
          AND ($2::int IS NULL OR l.service_id = $2)`,
      [search, serviceId],
    ),
    pool.query<{ count: string }>(`SELECT count(*) FROM leads WHERE status = 'pending_allocation'`),
    pool.query<{ count: string }>(`SELECT count(*) FROM notification_jobs WHERE status = 'failed'`),
    pool.query<{ allocated: string; pending: string; total: string }>(
      `SELECT count(*) FILTER (WHERE status = 'allocated') AS allocated,
              count(*) FILTER (WHERE status = 'pending_allocation') AS pending,
              count(*) AS total
         FROM leads`,
    ),
  ]);

  const recentByProvider = new Map<number, ProviderCard["recentLeads"]>();
  for (const row of recent.rows) {
    const list = recentByProvider.get(row.provider_id) ?? [];
    if (list.length < 3) {
      list.push({
        id: Number(row.id),
        customerName: row.customer_name,
        city: row.city,
        service: row.service,
        createdAt: row.created_at.toISOString(),
      });
    }
    recentByProvider.set(row.provider_id, list);
  }

  const providerCards: ProviderCard[] = providers.rows.map((row) => {
    const used = row.used ?? 0;
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      email: row.email,
      isActive: row.is_active,
      quota: row.monthly_quota,
      used,
      remaining: Math.max(0, row.monthly_quota - used),
      totalAssigned: Number(row.total_assigned),
      subscription: row.subscription ?? "inactive",
      recentLeads: recentByProvider.get(row.id) ?? [],
    };
  });

  const total = Number(leadCount.rows[0]?.count ?? 0);

  return {
    period,
    services: services.rows,
    providers: providerCards,
    leads: {
      rows: leads.rows.map((row) => ({
        id: Number(row.id),
        customerName: row.customer_name,
        mobile: row.mobile,
        city: row.city,
        serviceId: row.service_id,
        service: row.service,
        description: row.description,
        status: row.status,
        pendingReason: row.pending_reason,
        createdAt: row.created_at.toISOString(),
        providers: row.providers,
      })),
      total,
      page,
      perPage,
      pageCount: Math.max(1, Math.ceil(total / perPage)),
    },
    pendingAllocations: Number(pending.rows[0]?.count ?? 0),
    failedNotifications: Number(failed.rows[0]?.count ?? 0),
    totals: {
      leads: Number(totals.rows[0]?.total ?? 0),
      allocated: Number(totals.rows[0]?.allocated ?? 0),
      pending: Number(totals.rows[0]?.pending ?? 0),
    },
    serverTime: new Date().toISOString(),
  };
}
