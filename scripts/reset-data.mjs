// Clears transactional data but keeps services, providers and accounts.
import pg from "pg";
import { loadEnvLocal } from "./env.mjs";
loadEnvLocal();
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes("sslmode=disable") ? undefined : { rejectUnauthorized: false },
});
await client.connect();
await client.query(`TRUNCATE leads, lead_assignments, notification_jobs, provider_usage, payments, webhook_events, subscriptions RESTART IDENTITY CASCADE`);
await client.query(`UPDATE allocation_rules SET rotation_cursor = 0`);
await client.query(`INSERT INTO app_settings (key, value) VALUES ('simulate_email_failure','off') ON CONFLICT (key) DO UPDATE SET value='off'`);
await client.end();
console.log("transactional data cleared");
