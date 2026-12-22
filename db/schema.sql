-- Prowider - lead generation and automatic distribution
-- Schema for PostgreSQL. Applied by scripts/init-db.mjs (safe to re-run).

CREATE TABLE IF NOT EXISTS services (
  id            serial PRIMARY KEY,
  code          text NOT NULL UNIQUE,
  name          text NOT NULL
);

CREATE TABLE IF NOT EXISTS providers (
  id            serial PRIMARY KEY,
  code          text NOT NULL UNIQUE,
  name          text NOT NULL,
  email         text NOT NULL,
  phone         text,
  is_active     boolean NOT NULL DEFAULT true,
  monthly_quota integer NOT NULL DEFAULT 10,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS provider_services (
  provider_id integer NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  service_id  integer NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  PRIMARY KEY (provider_id, service_id)
);

-- Allocation rules live in the database so a restart cannot change them.
-- mandatory_codes: every lead for the service must go to these providers.
-- optional_codes: rotation order for the remaining seats.
CREATE TABLE IF NOT EXISTS allocation_rules (
  service_id       integer PRIMARY KEY REFERENCES services(id) ON DELETE CASCADE,
  mandatory_codes  text[] NOT NULL,
  optional_codes   text[] NOT NULL,
  rotation_cursor  integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS accounts (
  id            serial PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  display_name  text NOT NULL,
  role          text NOT NULL DEFAULT 'provider' CHECK (role IN ('admin', 'provider')),
  provider_id   integer REFERENCES providers(id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS leads (
  id             bigserial PRIMARY KEY,
  customer_name  text NOT NULL,
  mobile         text NOT NULL,
  city           text NOT NULL,
  service_id     integer NOT NULL REFERENCES services(id),
  description    text NOT NULL,
  status         text NOT NULL DEFAULT 'allocated' CHECK (status IN ('allocated', 'pending_allocation')),
  pending_reason text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  -- The duplicate rule is enforced by the database, not by the API:
  -- one enquiry per (mobile number, service).
  CONSTRAINT leads_mobile_service_key UNIQUE (mobile, service_id)
);

CREATE TABLE IF NOT EXISTS lead_assignments (
  id          bigserial PRIMARY KEY,
  lead_id     bigint NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  provider_id integer NOT NULL REFERENCES providers(id),
  period      text NOT NULL,           -- YYYY-MM in Asia/Kolkata
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lead_assignments_lead_provider_key UNIQUE (lead_id, provider_id)
);
CREATE INDEX IF NOT EXISTS lead_assignments_provider_period_idx ON lead_assignments (provider_id, period);
CREATE INDEX IF NOT EXISTS lead_assignments_lead_idx ON lead_assignments (lead_id);

-- Monthly counter per provider, incremented inside the allocation transaction.
CREATE TABLE IF NOT EXISTS provider_usage (
  provider_id integer NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  period      text NOT NULL,
  used        integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  PRIMARY KEY (provider_id, period)
);

CREATE TABLE IF NOT EXISTS notification_jobs (
  id            bigserial PRIMARY KEY,
  assignment_id bigint NOT NULL UNIQUE REFERENCES lead_assignments(id) ON DELETE CASCADE,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts      integer NOT NULL DEFAULT 0,
  last_error    text,
  sent_at       timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payments (
  id           bigserial PRIMARY KEY,
  provider_id  integer NOT NULL REFERENCES providers(id),
  reference    text NOT NULL UNIQUE,
  amount_paise integer NOT NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id                bigserial PRIMARY KEY,
  event_id          text NOT NULL UNIQUE,
  event_type        text NOT NULL,
  payment_reference text,
  signature_valid   boolean NOT NULL,
  processed         boolean NOT NULL DEFAULT false,
  outcome           text,
  payload           jsonb,
  received_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  provider_id  integer PRIMARY KEY REFERENCES providers(id) ON DELETE CASCADE,
  status       text NOT NULL DEFAULT 'inactive' CHECK (status IN ('inactive', 'active')),
  payment_id   bigint REFERENCES payments(id),
  activated_at timestamptz,
  expires_at   timestamptz
);

CREATE TABLE IF NOT EXISTS app_settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);
