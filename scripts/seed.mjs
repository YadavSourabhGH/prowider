// Seeds Prowider.
//
// Reference data (services, providers, accounts, allocation rules) is inserted
// directly. The sample leads are then created through the running application's
// own API, so every seeded lead went through the real allocator, the real quota
// checks and the real webhook path.
//
// Usage:
//   BASE_URL=https://your-app.vercel.app node scripts/seed.mjs
//   node scripts/seed.mjs --reference-only      (just the master data)

import pg from "pg";
import bcrypt from "bcryptjs";
import { loadEnvLocal } from "./env.mjs";

loadEnvLocal();

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const referenceOnly = process.argv.includes("--reference-only");

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const client = new pg.Client({
  connectionString,
  ssl: connectionString.includes("sslmode=disable") ? undefined : { rejectUnauthorized: false },
});

const SERVICES = [
  { code: "S1", name: "Service 1" },
  { code: "S2", name: "Service 2" },
  { code: "S3", name: "Service 3" },
];

// Services offered, exactly as the brief lists them.
const PROVIDERS = [
  { code: "P1", name: "Provider 1", services: ["S1", "S3"] },
  { code: "P2", name: "Provider 2", services: ["S1", "S3"] },
  { code: "P3", name: "Provider 3", services: ["S1", "S3"] },
  { code: "P4", name: "Provider 4", services: ["S1", "S3"] },
  { code: "P5", name: "Provider 5", services: ["S2", "S3"] },
  { code: "P6", name: "Provider 6", services: ["S2", "S3"] },
  { code: "P7", name: "Provider 7", services: ["S2", "S3"] },
  { code: "P8", name: "Provider 8", services: ["S2", "S3"] },
];

// The address the sign-in page documents for each provider.
const demoEmail = (code) => `provider${code.slice(1)}@prowider.test`;

const RULES = [
  { service: "S1", mandatory: ["P1"], optional: ["P2", "P3", "P4"] },
  { service: "S2", mandatory: ["P5"], optional: ["P6", "P7", "P8"] },
  { service: "S3", mandatory: ["P1", "P4"], optional: ["P2", "P3", "P5", "P6", "P7", "P8"] },
];

const PEOPLE = [
  ["Rahul Sharma", "Mumbai", "Andheri"],
  ["Sneha Patil", "Thane", "Ghodbunder Road"],
  ["Imran Khan", "Navi Mumbai", "Kharghar"],
  ["Priya Iyer", "Pune", "Kothrud"],
  ["Karan Mehta", "Mumbai", "Bandra"],
  ["Meera Desai", "Nashik", "College Road"],
  ["Aditya Rao", "Mumbai", "Dadar"],
  ["Fatima Shaikh", "Navi Mumbai", "Vashi"],
  ["Rohit Nair", "Thane", "Majiwada"],
  ["Anjali Joshi", "Pune", "Baner"],
  ["Vikram Gupta", "Mumbai", "Powai"],
  ["Neha Kulkarni", "Navi Mumbai", "Airoli"],
  ["Sameer Kadam", "Mumbai", "Kurla"],
  ["Divya Menon", "Pune", "Wakad"],
  ["Arjun Sawant", "Thane", "Kalwa"],
  ["Pooja Bhatt", "Navi Mumbai", "Nerul"],
  ["Suresh Pawar", "Mumbai", "Ghatkopar"],
  ["Kavita Singh", "Nashik", "Panchavati"],
  ["Manish Verma", "Mumbai", "Malad"],
  ["Shruti Kamble", "Thane", "Kolshet"],
  ["Deepak Rathod", "Navi Mumbai", "Belapur"],
  ["Nisha Pillai", "Pune", "Hinjewadi"],
  ["Gaurav Yadav", "Mumbai", "Chembur"],
  ["Ritu Agarwal", "Thane", "Wagle Estate"],
];

const NEEDS = {
  S1: [
    "Wants a two bedroom flat deep cleaned before shifting this weekend.",
    "Needs the sofa and mattress shampooed in a one bedroom flat.",
    "Post renovation cleaning for a 700 sq ft flat, paint marks on the floor.",
    "Wants monthly deep cleaning for a rented flat in Andheri.",
  ],
  S2: [
    "Split AC not cooling, wants a service visit this week.",
    "Washing machine leaking water, needs a technician.",
    "Wants an annual maintenance visit for two window ACs.",
    "Refrigerator making noise, needs a check.",
  ],
  S3: [
    "Looking for a plumber for a leaking kitchen tap and a blocked drain.",
    "Wants an electrician to fix two fans and a switchboard.",
    "Needs a carpenter to repair a wardrobe door and a bed frame.",
    "Wants a quote for repainting a one bedroom hall.",
  ],
};

let mobileSeed = 9_700_000_000;
function nextMobile() {
  mobileSeed += 137;
  return String(mobileSeed);
}

async function post(path, body, cookie) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  return { status: response.status, data };
}

async function login(email, password) {
  const response = await fetch(`${BASE_URL}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error(`login failed for ${email}`);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error("no session cookie returned");
  return cookie;
}

async function main() {
  await client.connect();

  console.log("inserting reference data");
  for (const service of SERVICES) {
    await client.query(
      `INSERT INTO services (code, name) VALUES ($1, $2)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name`,
      [service.code, service.name],
    );
  }

  const serviceRows = await client.query("SELECT id, code FROM services");
  const serviceId = new Map(serviceRows.rows.map((row) => [row.code, row.id]));

  const providerHash = await bcrypt.hash("provider123", 10);
  const adminHash = await bcrypt.hash("admin123", 10);

  for (const provider of PROVIDERS) {
    await client.query(
      `INSERT INTO providers (code, name, email, is_active, monthly_quota)
       VALUES ($1, $2, $3, true, 10)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, email = EXCLUDED.email`,
      [provider.code, provider.name, demoEmail(provider.code)],
    );
  }

  const providerRows = await client.query("SELECT id, code FROM providers");
  const providerId = new Map(providerRows.rows.map((row) => [row.code, row.id]));

  for (const provider of PROVIDERS) {
    for (const code of provider.services) {
      await client.query(
        `INSERT INTO provider_services (provider_id, service_id) VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [providerId.get(provider.code), serviceId.get(code)],
      );
    }
  }

  for (const rule of RULES) {
    await client.query(
      `INSERT INTO allocation_rules (service_id, mandatory_codes, optional_codes, rotation_cursor)
       VALUES ($1, $2, $3, 0)
       ON CONFLICT (service_id) DO UPDATE
         SET mandatory_codes = EXCLUDED.mandatory_codes, optional_codes = EXCLUDED.optional_codes`,
      [serviceId.get(rule.service), rule.mandatory, rule.optional],
    );
  }

  // The sign-in page, README and assessment notes all document
  // provider1@prowider.test ... provider8@prowider.test. Earlier runs of this
  // script created the shorter p1@prowider.test form, which is why the
  // documented logins did not exist on the live database. Rename any such row
  // first so a provider never ends up with two accounts.
  for (const provider of PROVIDERS) {
    const legacyEmail = `${provider.code.toLowerCase()}@prowider.test`;
    const documentedEmail = demoEmail(provider.code);
    await client.query(
      `UPDATE accounts SET email = $1
        WHERE lower(email) = $2
          AND NOT EXISTS (SELECT 1 FROM accounts WHERE lower(email) = $1)`,
      [documentedEmail, legacyEmail],
    );
  }

  for (const provider of PROVIDERS) {
    await client.query(
      `INSERT INTO accounts (email, password_hash, display_name, role, provider_id)
       VALUES ($1, $2, $3, 'provider', $4)
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
      [demoEmail(provider.code), providerHash, provider.name, providerId.get(provider.code)],
    );
  }

  await client.query(
    `INSERT INTO accounts (email, password_hash, display_name, role, provider_id)
     VALUES ($1, $2, 'Prowider admin', 'admin', NULL)
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
    ["admin@prowider.test", adminHash],
  );

  await client.query(
    `INSERT INTO app_settings (key, value) VALUES ('simulate_email_failure', 'off')
     ON CONFLICT (key) DO UPDATE SET value = 'off'`,
  );

  console.log("reference data ready");
  if (referenceOnly) {
    await client.end();
    return;
  }

  const existing = await client.query("SELECT count(*)::int AS count FROM leads");
  if (existing.rows[0].count > 0) {
    console.log(`database already has ${existing.rows[0].count} leads; skipping sample leads`);
    await client.end();
    return;
  }

  const admin = await login("admin@prowider.test", "admin123");
  let created = 0;

  const lead = async (serviceCode) => {
    const [name, city, area] = PEOPLE[created % PEOPLE.length];
    const needs = NEEDS[serviceCode];
    const result = await post(
      "/api/leads",
      {
        customerName: name,
        mobile: nextMobile(),
        city: `${area}, ${city}`,
        serviceId: serviceId.get(serviceCode),
        description: needs[created % needs.length],
      },
      null,
    );
    created += 1;
    if (result.status !== 201) console.warn("lead rejected", result.status, result.data);
    return result.data;
  };

  // Phase 1: Provider 1 has already used its ten leads this month. The next
  // Service 1 enquiry cannot follow the rule, so it is parked with a reason.
  console.log("phase 1: Provider 1 is at quota, one lead has to wait");
  const period = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" })
    .formatToParts(new Date())
    .reduce((acc, part) => (part.type === "year" ? { ...acc, y: part.value } : part.type === "month" ? { ...acc, m: part.value } : acc), { y: "", m: "" });
  await client.query(
    `INSERT INTO provider_usage (provider_id, period, used) VALUES ($1, $2, 10)
     ON CONFLICT (provider_id, period) DO UPDATE SET used = 10`,
    [providerId.get("P1"), `${period.y}-${period.m}`],
  );
  const parked = await lead("S1");
  console.log("parked lead:", parked.status, parked.pendingReason ?? "");

  // Phase 2: Provider 1 pays for a subscription, which resets the counter.
  console.log("phase 2: Provider 1 subscribes");
  const payment = await post("/api/test", { action: "payment_success", providerId: providerId.get("P1") }, admin);
  console.log("payment:", payment.status, payment.data?.webhook?.status ?? payment.data?.error ?? "");

  // Phase 3: a normal week of enquiries across all three services.
  console.log("phase 3: everyday traffic");
  for (let i = 0; i < 4; i += 1) await lead("S1");
  for (let i = 0; i < 3; i += 1) await lead("S2");
  for (let i = 0; i < 2; i += 1) await lead("S3");

  // Phase 4: one lead whose provider emails fail, so the retry path has
  // something real to fix.
  console.log("phase 4: a lead with failed notifications");
  await post("/api/test", { action: "toggle_email_failure", enabled: true }, admin);
  await lead("S2");
  await post("/api/test", { action: "toggle_email_failure", enabled: false }, admin);

  // Spread the seeded leads over the last ten days so the dashboard reads like
  // a system that has been running, not one filled in a single second.
  await client.query(
    `UPDATE leads
        SET created_at = now() - (interval '1 hour' * (35 - id * 1.4))
      WHERE id > 0`,
  );
  await client.query(
    `UPDATE lead_assignments a
        SET created_at = l.created_at
       FROM leads l
      WHERE l.id = a.lead_id`,
  );

  const summary = await client.query(
    `SELECT
       (SELECT count(*)::int FROM leads) AS leads,
       (SELECT count(*)::int FROM leads WHERE status = 'pending_allocation') AS pending,
       (SELECT count(*)::int FROM lead_assignments) AS assignments,
       (SELECT count(*)::int FROM notification_jobs WHERE status = 'failed') AS failed,
       (SELECT count(*)::int FROM payments WHERE status = 'success') AS paid`,
  );
  console.log("seeded:", summary.rows[0]);

  await client.end();
}

main().catch(async (error) => {
  console.error(error);
  try {
    await client.end();
  } catch {
    // already closed
  }
  process.exit(1);
});
