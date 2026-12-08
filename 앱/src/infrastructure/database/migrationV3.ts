export const upgradeToV3 = `
ALTER TABLE reservations ADD COLUMN booking_state TEXT NOT NULL DEFAULT 'BOOKED' CHECK(booking_state IN ('BOOKED','CANCELLED','NO_SHOW'));
ALTER TABLE reservations ADD COLUMN state_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE reservations ADD COLUMN version INTEGER NOT NULL DEFAULT 0;
CREATE TABLE reservation_events (
 id TEXT PRIMARY KEY NOT NULL, reservation_id TEXT NOT NULL REFERENCES reservations(id), event_type TEXT NOT NULL, reason TEXT NOT NULL,
 before_json TEXT NOT NULL, after_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1))
);
CREATE TABLE settlements_v3 (
 id TEXT PRIMARY KEY NOT NULL, reservation_id TEXT NOT NULL REFERENCES reservations(id), total_amount BIGINT NOT NULL CHECK(total_amount>=0),
 initial_payment_method TEXT NOT NULL CHECK(initial_payment_method IN ('CARD','CASH','TRANSFER','VOUCHER','UNPAID','MIXED')),
 unpaid_incurred_amount BIGINT NOT NULL CHECK(unpaid_incurred_amount>=0 AND unpaid_incurred_amount<=total_amount),
 treatment_memo TEXT NOT NULL DEFAULT '', settled_at TEXT NOT NULL, fully_paid_at TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1)),
 state TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(state IN ('ACTIVE','VOIDED')), voided_at TEXT, void_reason TEXT NOT NULL DEFAULT '',
 refund_adjustment_amount BIGINT NOT NULL DEFAULT 0 CHECK(refund_adjustment_amount>=0 AND refund_adjustment_amount<=total_amount),
 price_adjustment_amount BIGINT NOT NULL DEFAULT 0,
 CHECK((initial_payment_method='UNPAID' AND unpaid_incurred_amount=total_amount) OR initial_payment_method='MIXED' OR (initial_payment_method NOT IN ('UNPAID','MIXED') AND unpaid_incurred_amount=0))
);
INSERT INTO settlements_v3 SELECT *, 'ACTIVE', NULL, '', 0, 0 FROM settlements;
DROP TABLE settlements;
ALTER TABLE settlements_v3 RENAME TO settlements;
CREATE UNIQUE INDEX uq_settlement_active ON settlements(reservation_id) WHERE state='ACTIVE' AND is_deleted=0;
CREATE INDEX idx_settlement_paid ON settlements(fully_paid_at) WHERE is_deleted=0;
CREATE TABLE payment_reversals (
 id TEXT PRIMARY KEY NOT NULL, payment_id TEXT NOT NULL REFERENCES payments(id), event_id TEXT NOT NULL REFERENCES reservation_events(id),
 amount BIGINT NOT NULL CHECK(amount>0), kind TEXT NOT NULL CHECK(kind IN ('PAYMENT_VOID','REFUND','SETTLEMENT_VOID','SETTLEMENT_CORRECTION','RESERVATION_CANCEL')),
 reason TEXT NOT NULL, occurred_at TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1))
);
CREATE INDEX idx_reversal_payment ON payment_reversals(payment_id) WHERE is_deleted=0;
CREATE TABLE voucher_ledger_v3 (
 id TEXT PRIMARY KEY NOT NULL, customer_id TEXT NOT NULL REFERENCES customers(id), payment_id TEXT UNIQUE REFERENCES payments(id),
 entry_type TEXT NOT NULL CHECK(entry_type IN ('TOP_UP','DEDUCT','REFUND')), amount BIGINT NOT NULL CHECK(amount>0), balance_after BIGINT NOT NULL CHECK(balance_after>=0),
 top_up_payment_method TEXT CHECK(top_up_payment_method IN ('CARD','CASH','TRANSFER')), occurred_at TEXT NOT NULL, memo TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1)),
 reversal_id TEXT UNIQUE REFERENCES payment_reversals(id),
 CHECK((entry_type='TOP_UP' AND payment_id IS NULL AND top_up_payment_method IS NOT NULL AND reversal_id IS NULL) OR
       (entry_type='DEDUCT' AND payment_id IS NOT NULL AND top_up_payment_method IS NULL AND reversal_id IS NULL) OR
       (entry_type='REFUND' AND payment_id IS NULL AND top_up_payment_method IS NULL AND reversal_id IS NOT NULL))
);
INSERT INTO voucher_ledger_v3 SELECT *, NULL FROM voucher_ledger;
DROP TABLE voucher_ledger;
ALTER TABLE voucher_ledger_v3 RENAME TO voucher_ledger;
CREATE INDEX idx_ledger_customer ON voucher_ledger(customer_id,occurred_at) WHERE is_deleted=0;
CREATE TABLE revenue_events (
 id TEXT PRIMARY KEY NOT NULL, settlement_id TEXT NOT NULL REFERENCES settlements(id), payment_method TEXT NOT NULL CHECK(payment_method IN ('CARD','CASH','TRANSFER','VOUCHER')),
 amount BIGINT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('CONFIRMED','REFUND','VOID')), occurred_at TEXT NOT NULL, event_id TEXT REFERENCES reservation_events(id),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1)),
 CHECK((kind='CONFIRMED' AND amount>=0) OR (kind IN ('REFUND','VOID') AND amount<=0))
);
CREATE INDEX idx_revenue_date ON revenue_events(occurred_at) WHERE is_deleted=0;
INSERT INTO revenue_events(id,settlement_id,payment_method,amount,kind,occurred_at,created_at,updated_at)
 SELECT p.id,s.id,p.payment_method,p.amount,'CONFIRMED',s.fully_paid_at,s.created_at,s.updated_at FROM payments p JOIN settlements s ON s.id=p.settlement_id
 WHERE p.is_deleted=0 AND s.is_deleted=0 AND s.fully_paid_at IS NOT NULL;
INSERT INTO revenue_events(id,settlement_id,payment_method,amount,kind,occurred_at,created_at,updated_at)
 SELECT s.id,s.id,'CASH',0,'CONFIRMED',s.fully_paid_at,s.created_at,s.updated_at FROM settlements s
 WHERE s.is_deleted=0 AND s.fully_paid_at IS NOT NULL AND s.total_amount=0 AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.settlement_id=s.id AND p.is_deleted=0);
`;
