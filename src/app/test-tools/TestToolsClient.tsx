"use client";

import { useCallback, useEffect, useState } from "react";

type TestState = {
  quotas: { code: string; name: string; monthly_quota: number; used: number }[];
  pendingAllocations: { id: number; customer_name: string; city: string; pending_reason: string; created_at: string }[];
  failedNotifications: { id: number; provider: string; attempts: number; last_error: string; customer_name: string }[];
  webhookEvents: { event_id: string; event_type: string; signature_valid: boolean; processed: boolean; outcome: string; received_at: string }[];
  payments: { reference: string; status: string; amount_paise: number; created_at: string }[];
};

type Result = { label: string; ok: boolean; body: unknown };

export default function TestToolsClient() {
  const [state, setState] = useState<TestState | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [providerId, setProviderId] = useState("1");
  const [failMode, setFailMode] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/test", { cache: "no-store" });
    if (response.ok) setState((await response.json()) as TestState);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = useCallback(
    async (label: string, action: string, extra: Record<string, unknown> = {}) => {
      setBusy(label);
      try {
        const response = await fetch("/api/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...extra }),
        });
        const body = await response.json();
        setResults((current) => [{ label, ok: response.ok, body }, ...current].slice(0, 8));
        if (action === "toggle_email_failure") {
          setFailMode(Boolean(extra.enabled));
        }
        await refresh();
      } catch (error) {
        setResults((current) => [
          { label, ok: false, body: { error: error instanceof Error ? error.message : String(error) } },
          ...current,
        ]);
      } finally {
        setBusy(null);
      }
    },
    [refresh],
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Test tools</h1>
          <p className="lede">
            Every action here calls the real API. Nothing writes to the database directly, so what you
            see is what a customer, a payment gateway or an operator would see.
          </p>
        </div>
      </div>

      <section className="sheet">
        <div className="sheet-title">
          <h2>Leads</h2>
          <span className="note">through the public enquiry endpoint</span>
        </div>
        <div className="button-row">
          <button onClick={() => run("Generate one lead", "generate_lead")} disabled={busy !== null}>
            Generate a test lead
          </button>
          <button className="secondary" onClick={() => run("Generate 10 leads", "generate_batch", { count: 10 })} disabled={busy !== null}>
            Generate 10 at once
          </button>
          <button className="secondary" onClick={() => run("Generate 20 leads", "generate_batch", { count: 20 })} disabled={busy !== null}>
            Generate 20 at once
          </button>
        </div>
        <p className="small muted" style={{ marginTop: 12 }}>
          The batch buttons fire every request at the same moment. Duplicate mobile numbers are rejected
          by the database, and no provider can cross the monthly quota.
        </p>
      </section>

      <section className="sheet">
        <div className="sheet-title">
          <h2>Payments and webhooks</h2>
          <span className="note">signed HMAC callbacks</span>
        </div>
        <div className="toolbar">
          <div className="field narrow">
            <label htmlFor="provider">Provider id</label>
            <input id="provider" value={providerId} onChange={(event) => setProviderId(event.target.value)} />
          </div>
          <div className="button-row">
            <button onClick={() => run("Simulate successful payment", "payment_success", { providerId: Number(providerId) })} disabled={busy !== null}>
              Successful payment
            </button>
            <button className="secondary" onClick={() => run("Simulate failed payment", "payment_failed", { providerId: Number(providerId) })} disabled={busy !== null}>
              Failed payment
            </button>
            <button className="secondary" onClick={() => run("Duplicate webhook", "duplicate_webhook", { providerId: Number(providerId) })} disabled={busy !== null}>
              Duplicate webhook
            </button>
            <button className="secondary" onClick={() => run("Invalid signature", "invalid_signature", { providerId: Number(providerId) })} disabled={busy !== null}>
              Invalid signature
            </button>
          </div>
        </div>
        <p className="small muted">
          A successful payment resets that provider&apos;s counter to zero for the current month. The
          duplicate button sends the same event id twice and the second call must be ignored.
        </p>
      </section>

      <section className="sheet">
        <div className="sheet-title">
          <h2>Recovery</h2>
          <span className="note">nothing is ever lost, only parked</span>
        </div>
        <div className="button-row">
          <button onClick={() => run("Retry failed notifications", "retry_notifications")} disabled={busy !== null}>
            Retry failed notifications
          </button>
          <button className="secondary" onClick={() => run("Retry pending allocations", "retry_allocations")} disabled={busy !== null}>
            Retry parked allocations
          </button>
          <button
            className="secondary"
            onClick={() => run(failMode ? "Email delivery on" : "Force email failures", "toggle_email_failure", { enabled: !failMode })}
            disabled={busy !== null}
          >
            {failMode ? "Stop forcing email failures" : "Force next notifications to fail"}
          </button>
        </div>
        <p className="small muted" style={{ marginTop: 12 }}>
          While failures are forced, every notification is recorded as failed with its error. Switch it
          back off, then press retry: the same jobs are sent, no lead or assignment is duplicated.
        </p>
      </section>

      {results.length > 0 && (
        <section className="sheet">
          <div className="sheet-title">
            <h2>Results</h2>
            <span className="note">newest first</span>
          </div>
          {results.map((result, index) => (
            <div key={`${result.label}-${index}`} style={{ marginBottom: index === results.length - 1 ? 0 : 14 }}>
              <div className="small">
                <span className={`stamp ${result.ok ? "ok" : "bad"}`}>{result.ok ? "ok" : "error"}</span>{" "}
                <strong style={{ fontWeight: 500 }}>{result.label}</strong>
              </div>
              <pre>{JSON.stringify(result.body, null, 2)}</pre>
            </div>
          ))}
        </section>
      )}

      <section className="sheet">
        <div className="sheet-title">
          <h2>Provider quotas</h2>
          <span className="note">current month</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Provider</th>
                <th>Used</th>
                <th>Left</th>
                <th>Quota</th>
              </tr>
            </thead>
            <tbody>
              {(state?.quotas ?? []).map((row) => (
                <tr key={row.code}>
                  <td>
                    <span className="provider-name">{row.name}</span>{" "}
                    <span className="provider-meta">{row.code}</span>
                  </td>
                  <td>
                    <div className="cells" aria-hidden="true">
                      {Array.from({ length: row.monthly_quota }).map((_, index) => (
                        <i
                          key={index}
                          className={`${index < row.used ? "on" : ""} ${
                            row.monthly_quota - row.used <= 0 ? "at-limit" : ""
                          }`}
                        />
                      ))}
                    </div>
                  </td>
                  <td className="num">{Math.max(0, row.monthly_quota - row.used)}</td>
                  <td className="num muted">{row.monthly_quota}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="sheet">
        <div className="sheet-title">
          <h2>Parked allocations</h2>
          <span className="note">saved with the reason, waiting for a seat</span>
        </div>
        {(state?.pendingAllocations ?? []).length === 0 ? (
          <p className="muted small">Nothing is waiting.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Customer</th>
                  <th>City</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {state?.pendingAllocations.map((row) => (
                  <tr key={row.id}>
                    <td className="num">#{String(row.id).padStart(4, "0")}</td>
                    <td>{row.customer_name}</td>
                    <td>{row.city}</td>
                    <td className="small">{row.pending_reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="sheet">
        <div className="sheet-title">
          <h2>Failed notifications</h2>
          <span className="note">retry sends the same job, never a new assignment</span>
        </div>
        {(state?.failedNotifications ?? []).length === 0 ? (
          <p className="muted small">No failed notifications.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>Customer</th>
                  <th>Attempts</th>
                  <th>Last error</th>
                </tr>
              </thead>
              <tbody>
                {state?.failedNotifications.map((row) => (
                  <tr key={row.id}>
                    <td>{row.provider}</td>
                    <td>{row.customer_name}</td>
                    <td className="num">{row.attempts}</td>
                    <td className="small muted">{row.last_error}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="sheet">
        <div className="sheet-title">
          <h2>Webhook log</h2>
          <span className="note">every callback, including the ones that failed the signature</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>Type</th>
                <th>Signature</th>
                <th>Outcome</th>
                <th>Received</th>
              </tr>
            </thead>
            <tbody>
              {(state?.webhookEvents ?? []).length === 0 && (
                <tr>
                  <td colSpan={5} className="muted small">
                    No callbacks yet.
                  </td>
                </tr>
              )}
              {(state?.webhookEvents ?? []).map((row) => (
                <tr key={row.event_id}>
                  <td className="num">{row.event_id}</td>
                  <td className="small">{row.event_type}</td>
                  <td>
                    <span className={`stamp ${row.signature_valid ? "ok" : "bad"}`}>
                      {row.signature_valid ? "valid" : "invalid"}
                    </span>
                  </td>
                  <td className="small">{row.outcome ?? (row.processed ? "processed" : "recorded")}</td>
                  <td className="num muted">{new Date(row.received_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
