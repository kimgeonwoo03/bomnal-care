// Shared SQL types and CHECK constraints also work in PostgreSQL.
export const schema = `
CREATE TABLE customers (
 id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', memo TEXT NOT NULL DEFAULT '', tags_json TEXT NOT NULL DEFAULT '[]',
 voucher_balance BIGINT NOT NULL DEFAULT 0 CHECK(voucher_balance >= 0), unpaid_balance BIGINT NOT NULL DEFAULT 0 CHECK(unpaid_balance >= 0),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1))
);
CREATE TABLE treatment_menus (
 id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('BASIC','PREMIUM','ADD_ON')),
 duration_minutes INTEGER NOT NULL CHECK(duration_minutes > 0), price BIGINT NOT NULL CHECK(price >= 0),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1))
);
CREATE TABLE reservations (
 id TEXT PRIMARY KEY NOT NULL, customer_id TEXT NOT NULL REFERENCES customers(id), starts_at TEXT NOT NULL, ends_at TEXT NOT NULL CHECK(ends_at > starts_at),
 status TEXT NOT NULL CHECK(status IN ('PENDING','PAID','UNPAID')), memo TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1))
);
CREATE TABLE reservation_items (
 id TEXT PRIMARY KEY NOT NULL, reservation_id TEXT NOT NULL REFERENCES reservations(id), treatment_menu_id TEXT NOT NULL REFERENCES treatment_menus(id),
 treatment_name_snapshot TEXT NOT NULL, unit_price_snapshot BIGINT NOT NULL CHECK(unit_price_snapshot >= 0),
 duration_minutes_snapshot INTEGER NOT NULL CHECK(duration_minutes_snapshot > 0), category_snapshot TEXT NOT NULL CHECK(category_snapshot IN ('BASIC','PREMIUM','ADD_ON')),
 quantity INTEGER NOT NULL CHECK(quantity > 0), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1))
);
CREATE TABLE settlements (
 id TEXT PRIMARY KEY NOT NULL, reservation_id TEXT NOT NULL UNIQUE REFERENCES reservations(id), total_amount BIGINT NOT NULL CHECK(total_amount >= 0),
 initial_payment_method TEXT NOT NULL CHECK(initial_payment_method IN ('CARD','CASH','TRANSFER','VOUCHER','UNPAID')),
 unpaid_incurred_amount BIGINT NOT NULL CHECK(unpaid_incurred_amount >= 0), treatment_memo TEXT NOT NULL DEFAULT '', settled_at TEXT NOT NULL, fully_paid_at TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1)),
 CHECK((initial_payment_method = 'UNPAID' AND unpaid_incurred_amount = total_amount) OR (initial_payment_method <> 'UNPAID' AND unpaid_incurred_amount = 0))
);
CREATE TABLE payments (
 id TEXT PRIMARY KEY NOT NULL, settlement_id TEXT NOT NULL REFERENCES settlements(id), payment_method TEXT NOT NULL CHECK(payment_method IN ('CARD','CASH','TRANSFER','VOUCHER')),
 payment_purpose TEXT NOT NULL CHECK(payment_purpose IN ('INITIAL','RECEIVABLE')), amount BIGINT NOT NULL CHECK(amount > 0), paid_at TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1))
);
CREATE TABLE voucher_ledger (
 id TEXT PRIMARY KEY NOT NULL, customer_id TEXT NOT NULL REFERENCES customers(id), payment_id TEXT UNIQUE REFERENCES payments(id),
 entry_type TEXT NOT NULL CHECK(entry_type IN ('TOP_UP','DEDUCT')), amount BIGINT NOT NULL CHECK(amount > 0), balance_after BIGINT NOT NULL CHECK(balance_after >= 0),
 top_up_payment_method TEXT CHECK(top_up_payment_method IN ('CARD','CASH','TRANSFER')), occurred_at TEXT NOT NULL, memo TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1)),
 CHECK((entry_type = 'TOP_UP' AND payment_id IS NULL AND top_up_payment_method IS NOT NULL) OR (entry_type = 'DEDUCT' AND payment_id IS NOT NULL AND top_up_payment_method IS NULL))
);
CREATE INDEX idx_customer_name ON customers(name) WHERE is_deleted = 0;
CREATE INDEX idx_reservation_date ON reservations(starts_at) WHERE is_deleted = 0;
CREATE INDEX idx_reservation_customer ON reservations(customer_id, starts_at) WHERE is_deleted = 0;
CREATE INDEX idx_items_reservation ON reservation_items(reservation_id) WHERE is_deleted = 0;
CREATE INDEX idx_settlement_paid ON settlements(fully_paid_at) WHERE is_deleted = 0;
CREATE INDEX idx_payment_settlement ON payments(settlement_id) WHERE is_deleted = 0;
CREATE UNIQUE INDEX uq_payment_initial ON payments(settlement_id) WHERE payment_purpose = 'INITIAL' AND is_deleted = 0;
CREATE INDEX idx_ledger_customer ON voucher_ledger(customer_id, occurred_at) WHERE is_deleted = 0;
`;
