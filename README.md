# Prowider - lead generation and automatic distribution

A small but complete build of the Prowider lead distribution system for the Full Stack Developer
internship assignment: customers submit enquiries, each enquiry is stored once and distributed
automatically to three eligible providers, providers see their leads on a live dashboard, and
subscriptions are activated only by a signed payment webhook.

- **Live demo:** https://prowider-yadavsourabhghs-projects.vercel.app
- **Stack:** Next.js 15 (App Router, TypeScript, React 19), PostgreSQL (Neon), `pg` with hand-written
  SQL, server-sent events for the live dashboard, HMAC-SHA256 signed webhooks, Vercel for hosting.
- No ORM and no in-memory state: every rule, counter and rotation cursor lives in Postgres, so a
  restart changes nothing.

## Pages

| Path | What it does |
| --- | --- |
| `/request-service` | Public customer enquiry form. Validates, saves, distributes. |
| `/login` | Provider and admin sign in (seeded accounts listed on the page). |
| `/dashboard` | All eight providers with quota, leads received and search/filter/pagination. Live over SSE. |
| `/test-tools` | Admin-only testing panel: lead generation, batch concurrency test, payment webhooks, duplicate and invalid signatures, quota view, pending allocations, retries. |

## Seeded logins

| Account | Password | Role |
| --- | --- | --- |
| `provider1@prowider.test` ... `provider8@prowider.test` | `provider123` | Provider (dashboard only) |
| `admin@prowider.test` | `admin123` | Admin (dashboard + test tools) |

## Running it locally

```bash
npm install
cp .env.example .env.local          # then fill in DATABASE_URL, WEBHOOK_SECRET, SESSION_SECRET
npm run db:init                     # applies db/schema.sql
node scripts/seed.mjs --reference-only
npm run dev                         # http://localhost:3000
```

To get the sample leads as well, with the app already running:

```bash
BASE_URL=http://localhost:3000 node scripts/seed.mjs
```

`scripts/reset-data.mjs` clears the transactional tables (leads, assignments, usage, payments,
webhook log) and keeps the master data.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (Neon, Supabase, RDS or a local server). |
| `WEBHOOK_SECRET` | Shared secret used to sign and verify the payment webhook. |
| `SESSION_SECRET` | Signs the provider session cookie (HMAC, 12 hour lifetime). |

## Database design

```
services            three services (Service 1, 2, 3)
providers           eight providers, is_active, monthly_quota (10)
provider_services   which provider offers which service
allocation_rules    per service: mandatory provider codes, optional pool, rotation_cursor
accounts            login for providers and the admin, bcrypt password hash
leads               one row per enquiry, UNIQUE (mobile, service_id), status allocated|pending_allocation
lead_assignments    lead -> provider, UNIQUE (lead_id, provider_id), period (YYYY-MM, IST)
provider_usage      per provider per period counter, primary key (provider_id, period)
notification_jobs   one row per assignment: pending|sent|failed, attempts, last_error
payments            one row per subscription request: pending|success|failed
webhook_events      every callback, UNIQUE (event_id), signature_valid, outcome, raw payload
subscriptions       provider subscription state
app_settings        small key/value switches (the email-failure simulator)
```

Why it looks like this:

- `UNIQUE (mobile, service_id)` on `leads` is the duplicate rule. The API never has to check first,
  so two simultaneous submissions cannot both succeed.
- `UNIQUE (lead_id, provider_id)` on `lead_assignments` makes "the same provider twice for one lead"
  impossible even if the allocation code were wrong.
- `provider_usage` keeps the monthly count in its own row, so the count can be incremented atomically
  inside the same transaction that inserts the assignment. Counting assignments with `count(*)` on
  every request would be both slower and racy.
- `allocation_rules` holds the business rules as data. Restarting the app cannot lose them, and the
  `rotation_cursor` column is what makes the rotation survive a deploy.
- `notification_jobs` is keyed by `assignment_id` (unique). A retry updates the existing job, so
  retrying can never create a second assignment.
- `webhook_events.event_id` is the idempotency key, and the `payments` row is the guard against a
  second, different success event for the same payment.

## Allocation algorithm

Rules, stored in `allocation_rules`:

| Service | Mandatory | Optional seats |
| --- | --- | --- |
| Service 1 | Provider 1 | two of Providers 2, 3, 4 |
| Service 2 | Provider 5 | two of Providers 6, 7, 8 |
| Service 3 | Providers 1 and 4 | one of Providers 2, 3, 5, 6, 7, 8 |

For each enquiry, inside one transaction (`src/lib/leads.ts`):

1. Insert the lead. `ON CONFLICT (mobile, service_id) DO NOTHING` - if nothing was inserted, the
   enquiry is a duplicate and the API answers 409.
2. Lock the rule row for that service (`FOR UPDATE`) and lock every candidate provider row
   (`SELECT ... ORDER BY id FOR UPDATE`). Locking in a fixed order is what keeps concurrent requests
   from deadlocking.
3. Read the current month's counters for those providers.
4. Check the mandatory providers: missing, inactive or out of quota means the lead is **not** given to
   somebody else. It is saved as `pending_allocation` with the reason written into
   `pending_reason`, and the transaction commits that state.
5. Fill the remaining seats from the optional pool in rotation order, starting at
   `rotation_cursor`, skipping inactive providers, providers already picked for this lead and
   providers at quota. The cursor is moved past the last pick, so the next lead starts with the next
   provider - a fair rotation that persists across restarts.
6. Insert the three assignments, increment `provider_usage` with an upsert, create the notification
   jobs, mark the lead `allocated`, commit.

If any step fails the whole transaction rolls back: a lead is never stored with one or two
assignments.

`POST /api/test {action: "retry_allocations"}` re-runs steps 2-6 for parked leads, so a quota reset
or a provider coming back online releases them.

## Concurrency

- The duplicate rule is a database constraint, not application logic.
- Providers are locked in id order inside the allocation transaction, so two simultaneous enquiries
  that need the same provider queue behind each other instead of both reading "9 of 10 used" and both
  taking the last seat.
- `provider_usage` is incremented with `INSERT ... ON CONFLICT DO UPDATE SET used = used + 1` inside
  that same transaction, and the database rejects `used < 0` and any over-count because the quota is
  checked while the row is locked.
- `UNIQUE (lead_id, provider_id)` is the second line of defence.
- The test panel fires 10 or 20 submissions at once (`Promise.all`) and reports how many were
  allocated, parked or rejected, so the behaviour can be checked by hand.

## Payment webhook security and idempotency

`POST /api/webhook/payment-success` expects the raw JSON body and an `x-prowider-signature` header
containing the hex HMAC-SHA256 of that exact body, keyed with `WEBHOOK_SECRET`.

1. **Signature.** Compared with `crypto.timingSafeEqual`. A bad signature is written to
   `webhook_events` with `signature_valid = false` and answered 401; nothing is processed.
2. **Duplicate events.** `webhook_events.event_id` is unique, so a replay is rejected by the
   database (`ON CONFLICT DO NOTHING` returns no row) and answered `200 duplicate_ignored`. This
   holds even if two identical callbacks arrive at the same moment.
3. **Duplicate payment transitions.** The payment row is locked and only moves out of `pending`
   once. A second, different success event for the same payment finds `status = 'success'` and is
   answered `already_processed`; the quota is not reset twice.

A successful payment sets the subscription active and resets `provider_usage` for the current period
to 0, which is the "quota reset to 10" from the brief.

## Email notifications and failure recovery

`src/lib/mailer.ts` is a single seam. This build does not send real mail - the seeded provider
addresses are not real inboxes - so delivery is simulated, but the failure path is real. Every
assignment gets a `notification_jobs` row; a send attempt records `sent`, or `failed` with
`attempts` and `last_error`. `POST /api/test {action: "retry_notifications"}` retries exactly the
failed jobs. Because the job is keyed by `assignment_id`, a retry can never duplicate an assignment.
Swapping `sendLeadEmail` for Resend, SES or SMTP is the only change needed to send real mail.

To see the whole path in the test panel: press **Force next notifications to fail**, generate a lead,
then **Retry failed notifications**.

## API

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/services` | public | The three services for the enquiry form. |
| `POST` | `/api/leads` | public | Submit an enquiry. 201 allocated/pending, 409 duplicate, 422 validation. |
| `POST` | `/api/login` | public | Sign in, sets the session cookie. |
| `POST` | `/api/logout` | public | Clears the session cookie. |
| `GET` | `/api/dashboard?q=&service=&page=` | session | Providers, quotas and the enquiry table. |
| `GET` | `/api/stream` | session | Server-sent events; pushes `update` when lead data changes. |
| `POST` | `/api/subscribe` | session | Creates a pending payment for a subscription. |
| `POST` | `/api/webhook/payment-success` | HMAC signature | Payment gateway callback. |
| `GET` | `/api/test` | admin | Quotas, pending allocations, failed notifications, webhook log. |
| `POST` | `/api/test` | admin | Test actions (see below). |

Test actions: `generate_lead`, `generate_batch` (`count: 10 | 20`), `payment_success`,
`payment_failed`, `duplicate_webhook`, `invalid_signature`, `retry_notifications`,
`retry_allocations`, `toggle_email_failure`.

Example webhook call:

```bash
BODY='{"event_id":"evt_1","event_type":"payment.success","payment_reference":"pay_abc"}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$WEBHOOK_SECRET" -hex | awk '{print $2}')
curl -X POST https://your-app/api/webhook/payment-success \
  -H "Content-Type: application/json" -H "x-prowider-signature: $SIG" -d "$BODY"
```

## Seeded demo state

The seed runs real requests against the running app, so the sample data went through the same
allocator as a live enquiry:

- Provider 1 starts the month at 10/10 used, so the first Service 1 enquiry is parked as
  `pending_allocation` with the reason "Provider 1 has used the full monthly quota of 10".
- Provider 1 then "pays" for a subscription, which resets its counter, and the rest of the week's
  enquiries are distributed normally.
- One lead is left with failed notifications so the retry button has something to fix.

Press **Retry pending allocations** on the test tools page after simulating a payment to watch the
parked lead go out.

## Layout

```
db/schema.sql              tables and indexes
scripts/init-db.mjs        applies the schema
scripts/seed.mjs           master data + sample leads through the live API
scripts/reset-data.mjs     clears transactional data
src/lib/db.ts              pg pool, transaction helper
src/lib/leads.ts           submission, allocation, notifications, retries
src/lib/payments.ts        subscriptions, signatures, webhook handling
src/lib/dashboard.ts       dashboard queries
src/lib/auth.ts            signed session cookie
src/lib/mailer.ts          notification seam + failure simulator
src/app/...                pages and API routes
```

## Notes and limits

- Quota window is the Asia/Kolkata calendar month.
- The session cookie is HMAC-signed and HttpOnly; there is no password reset, since this is a demo
  build with seeded accounts.
- The dashboard shows all eight providers on one page, as the brief asks; a real deployment would
  scope it to the signed-in provider.
- Vercel functions cap an SSE connection at 60 seconds; the browser reconnects automatically, and the
  client falls back to polling if the stream cannot be established.
