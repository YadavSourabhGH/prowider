"use client";

import { useEffect, useState } from "react";

type Service = { id: number; name: string };

type SubmitState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "done"; message: string; providers: string[]; status: string; reason: string | null }
  | { kind: "error"; message: string; fields?: Record<string, string> };

export default function RequestServicePage() {
  const [services, setServices] = useState<Service[]>([]);
  const [form, setForm] = useState({
    customerName: "",
    mobile: "",
    city: "",
    serviceId: "",
    description: "",
  });
  const [state, setState] = useState<SubmitState>({ kind: "idle" });

  useEffect(() => {
    fetch("/api/services")
      .then((response) => response.json())
      .then((data) => setServices(data.services ?? []))
      .catch(() => setServices([]));
  }, []);

  const update = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
  };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setState({ kind: "sending" });

    const response = await fetch("/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerName: form.customerName,
        mobile: form.mobile,
        city: form.city,
        serviceId: Number(form.serviceId),
        description: form.description,
      }),
    });

    const data = await response.json();

    if (response.status === 201) {
      setState({
        kind: "done",
        status: data.status,
        reason: data.pendingReason,
        providers: (data.providers ?? []).map((provider: { name: string }) => provider.name),
        message:
          data.status === "allocated"
            ? "Enquiry saved and distributed."
            : "Enquiry saved, but it could not be distributed yet.",
      });
      setForm({ customerName: "", mobile: "", city: "", serviceId: "", description: "" });
      return;
    }

    if (response.status === 409) {
      setState({ kind: "error", message: data.message ?? "This enquiry already exists." });
      return;
    }

    if (response.status === 422) {
      setState({ kind: "error", message: "Please fix the highlighted fields.", fields: data.errors ?? {} });
      return;
    }

    setState({ kind: "error", message: "Something went wrong while saving the enquiry. Please try again." });
  }

  const fieldErrors = state.kind === "error" ? state.fields ?? {} : {};

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Request a service</h1>
          <p className="lede">
            Send an enquiry and it is distributed to three eligible providers straight away. No account
            needed.
          </p>
        </div>
      </div>

      <div className="split">
        <div>
          {state.kind === "done" && (
            <div className={`notice ${state.status === "allocated" ? "ok" : ""}`}>
              <strong>{state.message}</strong>
              {state.status === "allocated" ? (
                <p className="small" style={{ margin: "6px 0 0" }}>
                  Sent to <span className="mono">{state.providers.join(", ")}</span>.
                </p>
              ) : (
                <p className="small" style={{ margin: "6px 0 0" }}>
                  Reason recorded: {state.reason}
                </p>
              )}
            </div>
          )}

          {state.kind === "error" && <div className="notice error">{state.message}</div>}

          <form className="sheet" onSubmit={submit}>
            <div className="sheet-title">
              <h2>New enquiry</h2>
              <span className="note">one enquiry per mobile, per service</span>
            </div>

            <div className="field">
              <label htmlFor="customerName">Customer name</label>
              <input id="customerName" value={form.customerName} onChange={update("customerName")} required />
              {fieldErrors.customerName && <div className="error">{fieldErrors.customerName}</div>}
            </div>

            <div className="field">
              <label htmlFor="mobile">Mobile number</label>
              <input id="mobile" value={form.mobile} onChange={update("mobile")} inputMode="numeric" placeholder="10 digits" required />
              <div className="hint">One enquiry per mobile number per service.</div>
              {fieldErrors.mobile && <div className="error">{fieldErrors.mobile}</div>}
            </div>

            <div className="field">
              <label htmlFor="city">City</label>
              <input id="city" value={form.city} onChange={update("city")} required />
              {fieldErrors.city && <div className="error">{fieldErrors.city}</div>}
            </div>

            <div className="field">
              <label htmlFor="serviceId">Service type</label>
              <select id="serviceId" value={form.serviceId} onChange={update("serviceId")} required>
                <option value="">Select a service</option>
                {services.map((service) => (
                  <option key={service.id} value={service.id}>
                    {service.name}
                  </option>
                ))}
              </select>
              {fieldErrors.serviceId && <div className="error">{fieldErrors.serviceId}</div>}
            </div>

            <div className="field">
              <label htmlFor="description">What do you need?</label>
              <textarea id="description" value={form.description} onChange={update("description")} required />
              {fieldErrors.description && <div className="error">{fieldErrors.description}</div>}
            </div>

            <div className="form-foot">
              <span className="note">The enquiry is saved before anything is sent, so a failed email never loses a lead.</span>
              <button type="submit" disabled={state.kind === "sending"}>
                {state.kind === "sending" ? "Sending..." : "Submit enquiry"}
              </button>
            </div>
          </form>
        </div>

        <aside className="rail">
          <h2>What happens next</h2>
          <ol className="steps">
            <li>
              <span>
                <b>The enquiry is saved once</b>
                The database itself rejects a second enquiry from the same mobile for the same service,
                so two submissions at the same moment cannot both succeed.
              </span>
            </li>
            <li>
              <span>
                <b>The rule for the service picks three providers</b>
                One or two are always included; the rest come from a rotation that is stored in the
                database, so a restart does not change who is next.
              </span>
            </li>
            <li>
              <span>
                <b>Quotas are checked inside the same transaction</b>
                Each provider takes ten leads a month. If a mandatory provider is at ten, the enquiry is
                parked with the reason rather than passed to someone else.
              </span>
            </li>
          </ol>
        </aside>
      </div>
    </>
  );
}
