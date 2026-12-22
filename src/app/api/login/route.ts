import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { pool } from "@/lib/db";
import { SESSION_COOKIE, createSession, sessionCookieOptions } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: { email?: string; password?: string };
  try {
    body = (await request.json()) as { email?: string; password?: string };
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");

  if (!email || !password) {
    return NextResponse.json({ error: "missing_credentials" }, { status: 422 });
  }

  const account = await pool.query<{
    id: number;
    password_hash: string;
    display_name: string;
    role: "admin" | "provider";
    provider_id: number | null;
  }>(
    `SELECT id, password_hash, display_name, role, provider_id FROM accounts WHERE lower(email) = $1`,
    [email],
  );

  if (account.rowCount === 0) {
    return NextResponse.json({ error: "invalid_credentials" }, { status: 401 });
  }

  const row = account.rows[0];
  const matches = await bcrypt.compare(password, row.password_hash);
  if (!matches) {
    return NextResponse.json({ error: "invalid_credentials" }, { status: 401 });
  }

  const { token, maxAge } = createSession({
    accountId: row.id,
    providerId: row.provider_id,
    role: row.role,
    name: row.display_name,
  });

  const response = NextResponse.json({
    ok: true,
    role: row.role,
    name: row.display_name,
    providerId: row.provider_id,
  });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(maxAge));
  return response;
}
