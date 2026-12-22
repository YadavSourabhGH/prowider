import { Pool, type PoolClient } from "pg";

// One pool per process. In serverless each instance keeps its own small pool;
// on a long-lived server the same pool is reused across requests.
const globalForPg = globalThis as unknown as { prowiderPool?: Pool };

export const pool =
  globalForPg.prowiderPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    ssl: process.env.DATABASE_URL?.includes("sslmode=disable")
      ? undefined
      : { rejectUnauthorized: false },
  });

if (!globalForPg.prowiderPool) {
  globalForPg.prowiderPool = pool;
}

export type Tx = PoolClient;

/**
 * Runs fn inside a single transaction. Any throw rolls everything back, so a
 * lead is never saved with half of its assignments.
 */
export async function withTransaction<T>(fn: (client: Tx) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // the connection is already gone; nothing left to roll back
    }
    throw error;
  } finally {
    client.release();
  }
}
