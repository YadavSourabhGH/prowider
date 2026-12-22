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
      <h1>Test tools</h1>
      <p className="lede">
        Every action here calls the real API. Nothing writes to the database directly, so what you see is
        what a customer, a payment gateway or an operator would see.
      </p>

      <div className="panel">
        <h2>Leads</h2>
        <div className="button-row">
          <button onClick={() => run("Generate one lead", "generate_lead")} disabled={busy !== null}>
            Generate a test lead
          </button>
          <button onClick={() => run("Generate 10 leads", "generate_batch", { count: 10 })} disabled={busy !== null}>
            Generate 10 leads simultaneously
          </button>
          <button onClick={() => run("Generate 20 leads", "generate_batch", { count: 20 })} disabled={busy !== null}>
            Generate 20 leads simultaneously
          </button>
        </div>
        <p className="small muted" style={{ marginTop: 10 }}>
          The batch buttons fire every request at once. Duplicate mobile numbers are rejected by the
          database, and no provider can cross the monthly quota.
        </p>
      </div>

      <div className="panel">
        <h2>Payments and webhooks</h2>
        <div className="toolbar">
          <div className="field">
            <label htmlFor="provider">Provider id</label>
            <input id="provider" value={providerId} onChange={(event) => setProviderId(event.target.value)} style={{ width: 90 }} />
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
      </div>

      <div className="panel">
        <h2>Recovery</h2>
        <div className="button-row">
          <button onClick={() => run("Retry failed notifications", "retry_notifications")} disabled={busy !== null}>
            Retry failed notifications
          </button>
          <button onClick={() => run("Retry pending allocations", "retry_allocations")} disabled={busy !== null}>
            Retry pending allocations
          </button>
          <button
            className="secondary"
            onClick={() => run(failMode ? "Email delivery on" : "Force email failures", "toggle_email_failure", { enabled: !failMode })}
            disabled={busy !== null}
          >
            {failMode ? "Stop forcing email failures" : "Force next notifications to fail"}
          </button>
        </div>
        <p className="small muted" style={{ marginTop: 10 }}>
          While failures are forced, every notification is recorded as failed with its error. Switch it
          back off, then press retry: the same jobs are sent, no lead or assignment is duplicated.
        </p>
      </div>

      {results.length > 0 && (
        <div className="panel">
          <h2>Results</h2>
          {results.map((result, index) => (
            <div key={`${result.label}-${index}`} style={{ marginBottom: 12 }}>
              <div className="small">
                <span className={`tag ${result.ok ? "ok" : "bad"}`}>{result.ok ? "ok" : "error"}</span>{" "}
                <strong>{result.label}</strong>
              </div>
              <pre>{JSON.stringify(result.body, null, 2)}</pre>
            </div>
          ))}
        </div>
      )}

      <div className="panel">
        <h2>Provider quotas</h2>
        <table>
          <thead>
            <tr>
              <th>Provider</th>
              <th>Used</th>
              <th>Quota</th>
              <th>Remaining</th>
            </tr>
          </thead>
          <tbody>
            {(state?.quotas ?? []).map((row) => (
              <tr key={row.code}>
                <td>{row.name}</td>
                <td>{row.used}</td>
                <td>{row.monthly_quota}</td>
                <td>{Math.max(0, row.monthly_quota - row.used)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="panel">
        <h2>Pending allocations</h2>
        {(state?.pendingAllocations ?? []).length === 0 ? (
          <p className="muted small">Nothing is waiting.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Lead</th>
                <th>Customer</th>
                <th>City</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {state?.pendingAllocations.map((row) => (
                <tr key={row.id}>
                  <td>#{row.id}</td>
                  <td>{row.customer_name}</td>
                  <td>{row.city}</td>
                  <td className="small">{row.pending_reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Failed notifications</h2>
        {(state?.failedNotifications ?? []).length === 0 ? (
          <p className="muted small">No failed notifications.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Provider</th>
                <th>Lead</th>
                <th>Attempts</th>
                <th>Last error</th>
              </tr>
            </thead>
            <tbody>
              {state?.failedNotifications.map((row) => (
                <tr key={row.id}>
                  <td>{row.provider}</td>
                  <td>{row.customer_name}</td>
                  <td>{row.attempts}</td>
                  <td className="small">{row.last_error}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2>Webhook event log</h2>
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
              {(state?.webhookEvents ?? []).map((row) => (
                <tr key={row.event_id}>
                  <td className="small">{row.event_id}</td>
                  <td className="small">{row.event_type}</td>
                  <td>
                    <span className={`tag ${row.signature_valid ? "ok" : "bad"}`}>{row.signature_valid ? "valid" : "invalid"}</span>
                  </td>
                  <td className="small">{row.outcome ?? (row.processed ? "processed" : "recorded")}</td>
                  <td className="small muted">{new Date(row.received_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
