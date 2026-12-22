import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getDashboard } from "@/lib/dashboard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }

  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? undefined;
  const serviceParam = url.searchParams.get("service");
  const pageParam = url.searchParams.get("page");

  const data = await getDashboard({
    q,
    serviceId: serviceParam ? Number(serviceParam) : null,
    page: pageParam ? Number(pageParam) : 1,
    perPage: 10,
  });

  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}
