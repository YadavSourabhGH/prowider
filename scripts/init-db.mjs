// Applies db/schema.sql. Safe to run more than once.
// Usage: DATABASE_URL=... node scripts/init-db.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { loadEnvLocal } from "./env.mjs";

loadEnvLocal();

const here = path.dirname(fileURLToPath(import.meta.url));
const schema = fs.readFileSync(path.join(here, "..", "db", "schema.sql"), "utf8");

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const client = new pg.Client({
  connectionString,
  ssl: connectionString.includes("sslmode=disable") ? undefined : { rejectUnauthorized: false },
});

await client.connect();
await client.query(schema);
await client.end();
console.log("schema applied");
