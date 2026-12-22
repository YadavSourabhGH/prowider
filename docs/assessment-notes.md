# Prowider - setup, allocation algorithm, concurrency and webhook idempotency

**Candidate:** Sourabh Yadav
**Live demo:** https://prowider-yadavsourabhghs-projects.vercel.app
**Repository:** https://github.com/YadavSourabhGH/prowider
**Stack:** Next.js 15 (App Router, TypeScript), PostgreSQL, `pg` with hand written SQL, server-sent events, Vercel.

---

## 1. How to run it

The demo is already deployed and seeded, so it can be tested without any setup.

To run it locally:

1. `npm install`
2. Create `.env.local` with three values:
   - `DATABASE_URL` - a PostgreSQL connection string
   - `WEBHOOK_SECRET` - shared secret for the payment webhook
   - `SESSION_SECRET` - signs the session cookie
3. `npm run db:init` - applies `db/schema.sql`
4. `node scripts/seed.mjs --reference-only` - inserts services, providers, logins and allocation rules
5. `npm run dev` - http://localhost:3000

With the app running, `BASE_URL=http://localhost:3000 node scripts/seed.mjs` also creates the sample
leads through the real API.

Seeded logins: `provider1@prowider.test` ... `provider8@prowider.test` with password `provider123`;
`admin@prowider.test` with password `admin123` for the admin-only test tools page.

Pages: `/request-service` (public enquiry form), `/dashboard` (all eight providers, live),
`/test-tools` (testing panel).

---

## 2. Database design

| Table | Purpose |
| --- | --- |
| `services` | The three services. |
| `providers` | Eight providers, `is_active`, `monthly_quota` = 10. |
| `provider_services` | Which provider offers which service. |
| `allocation_rules` | Per service: mandatory provider codes, optional pool, `rotation_cursor`. |
| `accounts` | Provider and admin logins, bcrypt hashes. |
| `leads` | One row per enquiry. `UNIQUE (mobile, service_id)` is the duplicate rule. `status` is `allocated` or `pending_allocation` with `pending_reason`. |
| `lead_assignments` | Lead to provider. `UNIQUE (lead_id, provider_id)` and a `period` column (`YYYY-MM` in IST). |
| `provider_usage` | Monthly counter per provider, primary key `(provider_id, period)`. |
| `notification_jobs` | One row per assignment: `pending`, `sent`, `failed`, attempts, last error. Keyed by `assignment_id`. |
| `payments`, `webhook_events`, `subscriptions` | Payment lifecycle, webhook log with `UNIQUE (event_id)`, subscription state. |

Two decisions worth calling out:

- The duplicate rule and the "no provider twice for one lead" rule are **database constraints**, not
  API checks, so they hold under any amount of concurrency.
- The monthly count lives in `provider_usage` instead of being derived with `count(*)`, so it can be
  incremented atomically in the same transaction that inserts the assignment.

---

## 3. Allocation algorithm

Rules are stored as data in `allocation_rules`:

| Service | Mandatory | Optional seats |
| --- | --- | --- |
| Service 1 | Provider 1 | two of Providers 2, 3, 4 |
| Service 2 | Provider 5 | two of Providers 6, 7, 8 |
| Service 3 | Providers 1 and 4 | one of Providers 2, 3, 5, 6, 7, 8 |

For every enquiry, inside a single transaction:

1. Insert the lead with `ON CONFLICT (mobile, service_id) DO NOTHING`. If no row comes back, it is a
   duplicate and the API answers 409.
2. Lock the service's rule row `FOR UPDATE`, then lock every candidate provider row in id order
   (`ORDER BY id FOR UPDATE`).
3. Read this month's counters for those providers.
4. Check the mandatory providers. If one is missing, inactive or at quota, the lead is **not** given
   to a substitute: it is saved as `pending_allocation` with the reason recorded, and that state is
   committed.
5. Fill the remaining seats from the optional pool in rotation order, starting at
   `rotation_cursor`. Providers that are inactive, already picked for this lead, or at quota are
   skipped. The cursor is advanced past the last pick, so the next lead starts with the next
   provider. That cursor is a database column, so the rotation survives a restart or a deploy.
6. Insert the three assignments, increment `provider_usage` with an upsert, create the notification
   jobs, set the lead to `allocated`, commit.

If anything fails, the whole transaction rolls back, so a lead is never stored with one or two
assignments. Parked leads can be re-run later from the test panel (`retry_allocations`), which uses
the same routine.

---

## 4. Concurrency

The assignment tests 20 simultaneous submissions, so this was designed for it:

- **Duplicate prevention** is the unique index on `(mobile, service_id)`. Two simultaneous inserts
  race on that index and exactly one wins; the loser gets a 409. No read-then-write window exists.
- **Quota safety** comes from locking the provider rows inside the transaction, in a fixed id order
  so concurrent requests cannot deadlock. A second request for the same provider waits, then reads
  the counter the first one committed, so it sees "10 of 10" and parks the lead instead of
  over-allocating.
- **Counter updates** are `INSERT ... ON CONFLICT DO UPDATE SET used = used + 1` inside the same
  transaction as the assignment insert.
- **No partial allocation**: the three assignments and the counter updates are one transaction.
- **Second line of defence**: `UNIQUE (lead_id, provider_id)` on assignments.

The test panel's "Generate 20 leads simultaneously" button fires 20 requests with `Promise.all` and
reports how many were allocated, parked or rejected. Quotas in the same panel confirm that no
provider goes past 10.

---

## 5. Webhook security and idempotency

`POST /api/webhook/payment-success` reads the raw body and the `x-prowider-signature` header, which
carries the hex HMAC-SHA256 of that exact body keyed with `WEBHOOK_SECRET`.

Three guards:

1. **Signature check.** Compared with `crypto.timingSafeEqual`. A bad signature is logged to
   `webhook_events` with `signature_valid = false` and answered 401; nothing is processed. A
   subscription never activates because a browser said the payment succeeded.
2. **Event id uniqueness.** `webhook_events.event_id` is unique, and the insert uses
   `ON CONFLICT DO NOTHING`. A replayed event inserts nothing and is answered
   `200 duplicate_ignored`. This holds when two identical callbacks arrive at the same instant,
   because the database decides, not the application.
3. **Payment transition.** The payment row is locked and can only move out of `pending` once. A
   different success event for the same payment finds `status = 'success'` and is answered
   `already_processed`, so the monthly quota is not reset twice.

On a valid success event the subscription becomes active and `provider_usage` for the current period
is reset to 0 (a full quota of 10). A `payment.failed` event marks the payment failed and leaves the
subscription alone. The test panel can fire a success, a failure, a duplicate event and an invalid
signature, and the webhook log at the bottom of the page shows every event with its signature result
and outcome.

---

## 6. Notifications and retries

Every assignment gets a `notification_jobs` row. The mailer is a single function
(`src/lib/mailer.ts`); this build simulates delivery because the seeded provider addresses are not
real inboxes, but the failure path is real. A failed send records `failed`, the attempt count and
the error. "Retry failed notifications" in the test panel re-sends exactly those jobs. Because the
job is keyed by `assignment_id`, a retry can never create a second assignment or a duplicate lead.

To see it end to end: press "Force next notifications to fail", generate a lead, then press "Retry
failed notifications".

---

## 7. Seeded demo state

The seed data was created by calling the running application's own API, so it went through the same
allocator as a real enquiry:

- Provider 1 starts the month at 10/10, so the first Service 1 enquiry is parked as
  `pending_allocation` with the reason "Provider 1 has used the full monthly quota of 10".
- Provider 1 then pays for a subscription, which resets the counter, and the rest of the week's
  enquiries are distributed normally.
- One lead is left with failed notifications so the retry button has something to fix.
