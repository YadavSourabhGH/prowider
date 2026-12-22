import { NextResponse } from "next/server";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const result = await pool.query<{ id: number; name: string }>("SELECT id, name FROM services ORDER BY id");
  return NextResponse.json({ services: result.rows });
}
