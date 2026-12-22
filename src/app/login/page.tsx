"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    if (response.ok) {
      router.push("/dashboard");
      router.refresh();
      return;
    }

    setBusy(false);
    setError("Those details did not match an account.");
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Sign in</h1>
          <p className="lede">Provider accounts and the admin account both sign in here.</p>
        </div>
      </div>

      <div className="split">
        <form className="sheet" onSubmit={submit}>
          {error && <div className="notice error">{error}</div>}

          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          <div className="form-foot">
            <span className="note">No password reset: this is a demo build with seeded accounts.</span>
            <button type="submit" disabled={busy}>
              {busy ? "Signing in..." : "Sign in"}
            </button>
          </div>
        </form>

        <aside className="rail">
          <h2>Demo accounts</h2>
          <ul className="accounts">
            <li>
              <span className="addr">provider1@prowider.test</span>
              <span className="pw">provider123</span>
              <span className="who">Providers 1 through 8 all use this password. Provider role: dashboard only.</span>
            </li>
            <li>
              <span className="addr">admin@prowider.test</span>
              <span className="pw">admin123</span>
              <span className="who">Admin role. The only account that opens the test tools.</span>
            </li>
          </ul>
          <p className="small muted" style={{ marginTop: 14 }}>
            Seeded for the reviewer. Providers see the dashboard; the admin sees the dashboard and the
            test tools.
          </p>
        </aside>
      </div>
    </>
  );
}
