"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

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

function jobNumber(id: number) {
  return `#${String(id).padStart(4, "0")}`;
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
  const router = useRouter();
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

  async function signOut() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  if (!data) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Provider dashboard</h1>
            <p className="lede">Loading the ledger...</p>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Provider dashboard</h1>
          <p className="lede">
            Signed in as {sessionName}
            {role === "admin" ? ", admin" : ""}. Quota window {data.period} in Asia/Kolkata time.
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14, paddingBottom: 4 }}>
          <span className={`live ${live === "live" ? "on" : live === "polling" ? "poll" : ""}`}>
            <i />
            {live === "live" ? "live" : live === "polling" ? "polling" : "connecting"}
            {lastUpdate ? `, ${lastUpdate}` : ""}
          </span>
          <button type="button" className="secondary small-btn" onClick={signOut}>
            Sign out
          </button>
        </div>
      </div>

      <div className="figures">
        <div>
          <b>{data.totals.leads}</b>
          <span>enquiries stored</span>
        </div>
        <div>
          <b>{data.totals.allocated}</b>
          <span>distributed</span>
        </div>
        <div>
          <b>{data.pendingAllocations}</b>
          <span>waiting for allocation</span>
        </div>
        <div>
          <b>{data.failedNotifications}</b>
          <span>failed notifications</span>
        </div>
      </div>

      <section className="sheet">
        <div className="sheet-title">
          <h2>Providers this month</h2>
          <span className="note">ten leads each, counted in provider_usage</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Provider</th>
                <th>State</th>
                <th>Leads used</th>
                <th>Left</th>
                <th>All time</th>
                <th>Plan</th>
                <th>Latest leads</th>
              </tr>
            </thead>
            <tbody>
              {data.providers.map((provider) => {
                const mine = providerId === provider.id;
                return (
                  <tr key={provider.id} className={mine ? "mine" : undefined}>
                    <td>
                      <div className="provider-name">{provider.name}</div>
                      <div className="provider-meta">
                        {provider.code} {provider.email}
                      </div>
                    </td>
                    <td>
                      <span className={`stamp ${provider.isActive ? "ok" : "bad"}`}>
                        {provider.isActive ? "active" : "inactive"}
                      </span>
                    </td>
                    <td>
                      <div className="cells" aria-hidden="true">
                        {Array.from({ length: provider.quota }).map((_, index) => (
                          <i
                            key={index}
                            className={`${index < provider.used ? "on" : ""} ${provider.remaining === 0 ? "at-limit" : ""}`}
                          />
                        ))}
                      </div>
                      <div className="provider-meta" style={{ marginTop: 4 }}>
                        {provider.used} / {provider.quota}
                        {provider.remaining === 0 ? ", full" : ""}
                      </div>
                    </td>
                    <td className="num">{provider.remaining}</td>
                    <td className="num">{provider.totalAssigned}</td>
                    <td>
                      {provider.subscription === "active" ? (
                        <span className="stamp ok">subscribed</span>
                      ) : (
                        <span className="stamp">free</span>
                      )}
                    </td>
                    <td>
                      <div className="recent">
                        {provider.recentLeads.length === 0 && <span>No leads yet.</span>}
                        {provider.recentLeads.map((lead) => (
                          <span key={lead.id} title={`${lead.customerName} (${lead.city}) - ${lead.service}`}>
                            {when(lead.createdAt)} {lead.customerName}, {lead.service}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="sheet">
        <div className="sheet-title">
          <h2>Enquiries</h2>
          <span className="note">newest first, three providers each</span>
        </div>

        <div className="toolbar">
          <div className="field">
            <label htmlFor="q">Search</label>
            <input
              id="q"
              value={query}
              onChange={(event) => {
                setPage(1);
                setQuery(event.target.value);
              }}
              placeholder="name, mobile, city, text"
            />
          </div>
          <div className="field">
            <label htmlFor="service">Service</label>
            <select
              id="service"
              value={service}
              onChange={(event) => {
                setPage(1);
                setService(event.target.value);
              }}
            >
              <option value="">All services</option>
              {data.services.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          <div className="count">
            {data.leads.total} result{data.leads.total === 1 ? "" : "s"}
          </div>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Job</th>
                <th>Received</th>
                <th>Customer</th>
                <th>Mobile</th>
                <th>City</th>
                <th>Service</th>
                <th>Requirement</th>
                <th>Sent to</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {data.leads.rows.length === 0 && (
                <tr>
                  <td colSpan={9} className="muted">
                    No enquiries match this search.
                  </td>
                </tr>
              )}
              {data.leads.rows.map((lead) => (
                <tr key={lead.id}>
                  <td className="num">{jobNumber(lead.id)}</td>
                  <td className="num muted">{when(lead.createdAt)}</td>
                  <td>{lead.customerName}</td>
                  <td className="num">{lead.mobile}</td>
                  <td>{lead.city}</td>
                  <td className="small svc">{lead.service}</td>
                  <td className="small">{lead.description}</td>
                  <td className="small sent">{lead.providers.length > 0 ? lead.providers.join(", ") : "-"}</td>
                  <td>
                    {lead.status === "allocated" ? (
                      <span className="stamp ok">allocated</span>
                    ) : (
                      <>
                        <span className="stamp warn">parked</span>
                        <div className="tiny muted" style={{ marginTop: 4, maxWidth: "26ch" }}>
                          {lead.pendingReason}
                        </div>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="pager">
          <button type="button" className="secondary small-btn" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1}>
            Previous
          </button>
          <span>
            Page {data.leads.page} of {data.leads.pageCount}
          </span>
          <button
            type="button"
            className="secondary small-btn"
            onClick={() => setPage((current) => Math.min(data.leads.pageCount, current + 1))}
            disabled={page >= data.leads.pageCount}
          >
            Next
          </button>
        </div>
      </section>
    </>
  );
}
