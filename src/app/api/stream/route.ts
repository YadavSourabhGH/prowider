import { pool } from "@/lib/db";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Fingerprint = { leads: number; assignments: number; pending: number; failed: number };

async function fingerprint(): Promise<Fingerprint> {
  const result = await pool.query<{
    leads: string;
    assignments: string;
    pending: string;
    failed: string;
  }>(
    `SELECT (SELECT COALESCE(max(id), 0) FROM leads) AS leads,
            (SELECT COALESCE(max(id), 0) FROM lead_assignments) AS assignments,
            (SELECT count(*) FROM leads WHERE status = 'pending_allocation') AS pending,
            (SELECT count(*) FROM notification_jobs WHERE status = 'failed') AS failed`,
  );
  const row = result.rows[0];
  return {
    leads: Number(row.leads),
    assignments: Number(row.assignments),
    pending: Number(row.pending),
    failed: Number(row.failed),
  };
}

/**
 * Server-sent events for the dashboard. The browser holds one connection; the
 * server compares a cheap fingerprint of the lead tables every two seconds and
 * pushes an "update" only when something actually changed. EventSource
 * reconnects on its own when the function's 60s window ends.
 */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return new Response("unauthorised", { status: 401 });
  }

  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  let lifetime: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      let last = await fingerprint();
      send("ready", last);

      timer = setInterval(async () => {
        if (closed) return;
        try {
          const next = await fingerprint();
          if (
            next.leads !== last.leads ||
            next.assignments !== last.assignments ||
            next.pending !== last.pending ||
            next.failed !== last.failed
          ) {
            last = next;
            send("update", next);
          } else {
            controller.enqueue(encoder.encode(": ping\n\n"));
          }
        } catch (error) {
          console.error("stream tick failed", error);
        }
      }, 2000);

      const close = () => {
        if (closed) return;
        closed = true;
        if (timer) clearInterval(timer);
        if (lifetime) clearTimeout(lifetime);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      lifetime = setTimeout(close, 55_000);
      request.signal.addEventListener("abort", close);
    },
    cancel() {
      closed = true;
      if (timer) clearInterval(timer);
      if (lifetime) clearTimeout(lifetime);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
