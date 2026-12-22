"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type ProviderCard = {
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
  recentLeads: { id: number; customerName: string; city: string; service: string; createdAt: string }[];
};

type LeadRow = {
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

type Payload = {
  period: string;
  services: { id: number; name: string }[];
  providers: ProviderCard[];
  leads: { rows: LeadRow[]; total: number; page: number; perPage: number; pageCount: number };
  pendingAllocations: number;
  failedNotifications: number;
  totals: { leads: number; allocated: number; pending: number };
  serverTime: string;
};

function when(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function DashboardClient({
  sessionName,
  role,
  providerId,
}: {
  sessionName: string;
  role: "admin" | "provider";
  providerId: number | null;
}) {
  const [data, setData] = useState<Payload | null>(null);
  const [query, setQuery] = useState("");
  const [service, setService] = useState("");
  const [page, setPage] = useState(1);
  const [live, setLive] = useState<"connecting" | "live" | "polling">("connecting");
  const [lastUpdate, setLastUpdate] = useState<string | null>(null);

  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (service) params.set("service", service);
    params.set("page", String(page));

    const response = await fetch(`/api/dashboard?${params.toString()}`, { cache: "no-store" });
    if (!response.ok) return;
    const payload = (await response.json()) as Payload;
    if (requestId !== requestRef.current) return;
    setData(payload);
    setLastUpdate(new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }));
  }, [query, service, page]);

  useEffect(() => {
    const handle = setTimeout(load, query ? 250 : 0);
    return () => clearTimeout(handle);
  }, [load, query]);

  useEffect(() => {
    let source: EventSource | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let failures = 0;

    const startPolling = () => {
      if (pollTimer) return;
      setLive("polling");
      pollTimer = setInterval(load, 4000);
    };

    const connect = () => {
      source = new EventSource("/api/stream");
      source.addEventListener("ready", () => {
        failures = 0;
        setLive("live");
      });
      source.addEventListener("update", () => {
        void load();
      });
      source.onerror = () => {
        failures += 1;
        if (failures >= 2) {
          source?.close();
          startPolling();
        }
      };
    };

    connect();

    return () => {
      source?.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [load]);

  if (!data) {
    return (
      <>
        <h1>Provider dashboard</h1>
        <p className="muted">Loading leads...</p>
      </>
    );
  }

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h1>Provider dashboard</h1>
          <p className="muted small" style={{ marginBottom: 4 }}>
            Signed in as {sessionName}
            {role === "admin" ? " (admin)" : ""}. Quota window {data.period} (IST).
          </p>
        </div>
        <div className="small muted">
          <span className={`tag ${live === "live" ? "ok" : live === "polling" ? "warn" : ""}`}>
            {live === "live" ? "live" : live === "polling" ? "polling" : "connecting"}
          </span>{" "}
          {lastUpdate ? `updated ${lastUpdate}` : ""}
          <form action="/api/logout" method="post" style={{ display: "inline", marginLeft: 12 }}>
            <button className="secondary" style={{ padding: "2px 8px", fontSize: "0.8rem" }} type="submit">
              Sign out
            </button>
          </form>
        </div>
      </div>

      <div className="grid" style={{ marginBottom: 20 }}>
        <div className="stat">
          <strong>{data.totals.leads}</strong>
          <span className="small muted">enquiries stored</span>
        </div>
        <div className="stat">
          <strong>{data.totals.allocated}</strong>
          <span className="small muted">distributed</span>
        </div>
        <div className="stat">
          <strong>{data.pendingAllocations}</strong>
          <span className="small muted">waiting for allocation</span>
        </div>
        <div className="stat">
          <strong>{data.failedNotifications}</strong>
          <span className="small muted">failed notifications</span>
        </div>
      </div>

      <h2>Providers</h2>
      <div className="grid" style={{ marginBottom: 24 }}>
        {data.providers.map((provider) => {
          const percent = Math.min(100, Math.round((provider.used / provider.quota) * 100));
          const mine = providerId === provider.id;
          return (
            <div key={provider.id} className="provider-card" style={mine ? { borderColor: "#2f5d50" } : undefined}>
              <header>
                <strong>{provider.name}</strong>
                <span className={`tag ${provider.isActive ? "ok" : "bad"}`}>{provider.isActive ? "active" : "inactive"}</span>
              </header>
              <div className="small muted">
                {provider.code} · quota {provider.used}/{provider.quota} used this month
              </div>
              <div className="quota-bar">
                <span className={provider.remaining === 0 ? "full" : ""} style={{ width: `${percent}%` }} />
              </div>
              <div className="small">
                Remaining {provider.remaining} · {provider.totalAssigned} leads all time ·{" "}
                {provider.subscription === "active" ? <span className="tag ok">subscribed</span> : <span className="tag">free</span>}
              </div>
              <div className="stack small" style={{ marginTop: 10 }}>
                {provider.recentLeads.length === 0 && <span className="muted">No leads yet.</span>}
                {provider.recentLeads.map((lead) => (
                  <div key={lead.id}>
                    <span className="muted">{when(lead.createdAt)}</span> · {lead.customerName} ({lead.city}) ·{" "}
                    {lead.service}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <h2>Enquiries</h2>
      <div className="toolbar">
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" value={query} onChange={(event) => { setPage(1); setQuery(event.target.value); }} placeholder="name, mobile, city, text" />
        </div>
        <div className="field">
          <label htmlFor="service">Service</label>
          <select id="service" value={service} onChange={(event) => { setPage(1); setService(event.target.value); }}>
            <option value="">All services</option>
            {data.services.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
        <div className="small muted" style={{ paddingBottom: 8 }}>
          {data.leads.total} result{data.leads.total === 1 ? "" : "s"}
        </div>
      </div>

      <div className="panel" style={{ padding: 0 }}>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Received</th>
                <th>Customer</th>
                <th>Mobile</th>
                <th>City</th>
                <th>Service</th>
                <th>Requirement</th>
                <th>Sent to</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.leads.rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="muted">
                    No enquiries match this search.
                  </td>
                </tr>
              )}
              {data.leads.rows.map((lead) => (
                <tr key={lead.id}>
                  <td className="small muted">{when(lead.createdAt)}</td>
                  <td>{lead.customerName}</td>
                  <td>{lead.mobile}</td>
                  <td>{lead.city}</td>
                  <td>{lead.service}</td>
                  <td className="small">{lead.description}</td>
                  <td className="small">{lead.providers.length > 0 ? lead.providers.join(", ") : "-"}</td>
                  <td>
                    {lead.status === "allocated" ? (
                      <span className="tag ok">allocated</span>
                    ) : (
                      <>
                        <span className="tag warn">pending</span>
                        <div className="small muted">{lead.pendingReason}</div>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="pager">
        <button className="secondary" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1}>
          Previous
        </button>
        <span className="muted small">
          Page {data.leads.page} of {data.leads.pageCount}
        </span>
        <button
          className="secondary"
          onClick={() => setPage((current) => Math.min(data.leads.pageCount, current + 1))}
          disabled={page >= data.leads.pageCount}
        >
          Next
        </button>
      </div>
    </>
  );
}
