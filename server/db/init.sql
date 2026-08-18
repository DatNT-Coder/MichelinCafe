-- CaféLink: PostgreSQL schema + development seed.
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

DROP TABLE IF EXISTS audit_logs, wallet_transactions, reconciliations, invoices, candidates,
  attendance, hr_assignments, wallets, partner_tiers, cafes, users CASCADE;

CREATE TYPE user_role AS ENUM ('admin', 'partner', 'hr');
CREATE TYPE cafe_status AS ENUM ('active', 'paused', 'ended');
CREATE TYPE invoice_status AS ENUM ('pending', 'approved', 'rejected');
CREATE TYPE reconciliation_status AS ENUM ('draft', 'pending_confirmation', 'confirmed', 'paid');

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role user_role NOT NULL,
  cafe_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE partner_tiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(40) UNIQUE NOT NULL,
  default_commission_rate NUMERIC(5,2) NOT NULL DEFAULT 20 CHECK (default_commission_rate BETWEEN 0 AND 100),
  min_monthly_revenue NUMERIC(15,2) NOT NULL DEFAULT 0
);

CREATE TABLE cafes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(160) NOT NULL,
  address TEXT NOT NULL,
  phone VARCHAR(30),
  representative_name VARCHAR(120),
  bank_account TEXT,
  status cafe_status NOT NULL DEFAULT 'active',
  tier_id UUID REFERENCES partner_tiers(id),
  commission_rate NUMERIC(5,2) NOT NULL DEFAULT 20 CHECK (commission_rate BETWEEN 0 AND 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE users ADD CONSTRAINT users_cafe_id_fkey FOREIGN KEY (cafe_id) REFERENCES cafes(id);

CREATE TABLE hr_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hr_user_id UUID NOT NULL REFERENCES users(id),
  cafe_id UUID NOT NULL REFERENCES cafes(id),
  starts_on DATE NOT NULL DEFAULT CURRENT_DATE,
  ends_on DATE
);

CREATE TABLE attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hr_user_id UUID NOT NULL REFERENCES users(id),
  cafe_id UUID NOT NULL REFERENCES cafes(id),
  check_in_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  check_out_at TIMESTAMPTZ,
  note TEXT
);

CREATE TABLE candidates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(120) NOT NULL,
  position VARCHAR(120),
  result VARCHAR(120),
  hr_user_id UUID NOT NULL REFERENCES users(id),
  cafe_id UUID NOT NULL REFERENCES cafes(id),
  interviewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id UUID NOT NULL REFERENCES candidates(id),
  cafe_id UUID NOT NULL REFERENCES cafes(id),
  amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
  commission_rate NUMERIC(5,2) NOT NULL CHECK (commission_rate BETWEEN 0 AND 100),
  commission_amount NUMERIC(15,2) NOT NULL CHECK (commission_amount >= 0),
  image_url TEXT,
  status invoice_status NOT NULL DEFAULT 'pending',
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at TIMESTAMPTZ
);

CREATE TABLE wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id),
  coin_balance NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (coin_balance >= 0),
  point_balance INTEGER NOT NULL DEFAULT 0 CHECK (point_balance >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE wallet_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id UUID NOT NULL REFERENCES wallets(id),
  kind VARCHAR(40) NOT NULL CHECK (kind IN ('top_up', 'commission', 'refund', 'point_reward', 'point_spend')),
  coin_amount NUMERIC(15,2) NOT NULL DEFAULT 0,
  point_amount INTEGER NOT NULL DEFAULT 0,
  balance_after NUMERIC(15,2) NOT NULL,
  invoice_id UUID REFERENCES invoices(id),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE reconciliations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cafe_id UUID NOT NULL REFERENCES cafes(id),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  total_revenue NUMERIC(15,2) NOT NULL DEFAULT 0,
  total_commission NUMERIC(15,2) NOT NULL DEFAULT 0,
  status reconciliation_status NOT NULL DEFAULT 'draft',
  partner_note TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES users(id),
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(50) NOT NULL,
  entity_id UUID,
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX invoices_cafe_created_idx ON invoices(cafe_id, created_at DESC);
CREATE INDEX candidates_cafe_created_idx ON candidates(cafe_id, interviewed_at DESC);
CREATE INDEX audit_logs_entity_idx ON audit_logs(entity_type, entity_id, created_at DESC);

INSERT INTO partner_tiers (name, default_commission_rate, min_monthly_revenue) VALUES
  ('Bạc', 20, 0), ('Vàng', 20, 8000000), ('Kim cương', 18, 20000000);

INSERT INTO cafes (id, name, address, phone, representative_name, status, tier_id, commission_rate) VALUES
  ('11111111-1111-1111-1111-111111111111', 'Mộc Miên Coffee', 'Quận 1, TP. HCM', '0901234567', 'Lê Minh', 'active', (SELECT id FROM partner_tiers WHERE name='Vàng'), 20),
  ('22222222-2222-2222-2222-222222222222', 'Cộng Cà Phê - Hàng Xanh', 'Bình Thạnh, TP. HCM', '0907654321', 'Nguyễn Hùng', 'active', (SELECT id FROM partner_tiers WHERE name='Kim cương'), 20);

INSERT INTO wallets (cafe_id, coin_balance, point_balance) VALUES
  ('11111111-1111-1111-1111-111111111111', 4260000, 380),
  ('22222222-2222-2222-2222-222222222222', 9840000, 650);

-- Password for all development accounts: CafeLink@2026
INSERT INTO users (id, full_name, email, password_hash, role, cafe_id) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Anna Nguyễn', 'admin@cafelink.local', crypt('CafeLink@2026', gen_salt('bf')), 'admin', NULL),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Lê Minh', 'partner@cafelink.local', crypt('CafeLink@2026', gen_salt('bf')), 'partner', '11111111-1111-1111-1111-111111111111'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Ngọc Anh', 'hr@cafelink.local', crypt('CafeLink@2026', gen_salt('bf')), 'hr', NULL);

INSERT INTO hr_assignments (hr_user_id, cafe_id) VALUES ('cccccccc-cccc-cccc-cccc-cccccccccccc', '11111111-1111-1111-1111-111111111111');

INSERT INTO candidates (id, full_name, position, result, hr_user_id, cafe_id, interviewed_at) VALUES
  ('dddddddd-dddd-dddd-dddd-dddddddddd01', 'Dang Minh Khoa', 'Barista', 'passed', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '11111111-1111-1111-1111-111111111111', now() - interval '4 hours'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd02', 'Tran Thu Trang', 'Cashier', 'passed', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '22222222-2222-2222-2222-222222222222', now() - interval '3 hours'),
  ('dddddddd-dddd-dddd-dddd-dddddddddd03', 'Le Anh Duc', 'Shift Lead', 'pending', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '11111111-1111-1111-1111-111111111111', now() - interval '1 hour');

INSERT INTO invoices (id, candidate_id, cafe_id, amount, commission_rate, commission_amount, status, created_by, created_at, approved_at) VALUES
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'dddddddd-dddd-dddd-dddd-dddddddddd01', '11111111-1111-1111-1111-111111111111', 245000, 20, 49000, 'approved', 'cccccccc-cccc-cccc-cccc-cccccccccccc', now() - interval '4 hours', now() - interval '3 hours'),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee02', 'dddddddd-dddd-dddd-dddd-dddddddddd02', '22222222-2222-2222-2222-222222222222', 180000, 20, 36000, 'approved', 'cccccccc-cccc-cccc-cccc-cccccccccccc', now() - interval '3 hours', now() - interval '2 hours'),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeee03', 'dddddddd-dddd-dddd-dddd-dddddddddd03', '11111111-1111-1111-1111-111111111111', 320000, 20, 64000, 'pending', 'cccccccc-cccc-cccc-cccc-cccccccccccc', now() - interval '1 hour', NULL);

INSERT INTO wallet_transactions (wallet_id, kind, coin_amount, balance_after, invoice_id, note, created_at) VALUES
  ((SELECT id FROM wallets WHERE cafe_id = '11111111-1111-1111-1111-111111111111'), 'commission', -49000, 4211000, 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee01', 'Seed commission invoice', now() - interval '3 hours'),
  ((SELECT id FROM wallets WHERE cafe_id = '22222222-2222-2222-2222-222222222222'), 'commission', -36000, 9804000, 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee02', 'Seed commission invoice', now() - interval '2 hours');

INSERT INTO reconciliations (id, cafe_id, period_start, period_end, total_revenue, total_commission, status, created_by, created_at) VALUES
  ('ffffffff-ffff-ffff-ffff-ffffffffff01', '11111111-1111-1111-1111-111111111111', '2026-08-01', '2026-08-31', 245000, 49000, 'pending_confirmation', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', now() - interval '1 hour');
