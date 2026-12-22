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
      <h1>Sign in</h1>
      <p className="lede">Provider accounts and the admin account both sign in here.</p>

      <form className="panel" onSubmit={submit} style={{ maxWidth: 420 }}>
        {error && <div className="notice error">{error}</div>}

        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" required />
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

        <button type="submit" disabled={busy}>
          {busy ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <div className="panel">
        <h2>Demo accounts</h2>
        <p className="muted small">
          Seeded for the reviewer. Providers are <code>provider1@prowider.test</code> to{" "}
          <code>provider8@prowider.test</code> with the password <code>provider123</code>. The admin
          account is <code>admin@prowider.test</code> with <code>admin123</code>; it is the only one that
          can open the test tools.
        </p>
      </div>
    </>
  );
}
