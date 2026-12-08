export const upgradeToV4 = `
CREATE TABLE voucher_returns (
 id TEXT PRIMARY KEY NOT NULL, customer_id TEXT NOT NULL REFERENCES customers(id), original_ledger_id TEXT NOT NULL REFERENCES voucher_ledger(id),
 kind TEXT NOT NULL CHECK(kind IN ('TOP_UP_VOID','TOP_UP_REFUND')), amount BIGINT NOT NULL CHECK(amount>0),
 refund_payment_method TEXT NOT NULL CHECK(refund_payment_method IN ('CARD','CASH','TRANSFER')), reason TEXT NOT NULL, occurred_at TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1))
);
CREATE INDEX idx_voucher_return_origin ON voucher_returns(original_ledger_id) WHERE is_deleted=0;
CREATE UNIQUE INDEX uq_voucher_void ON voucher_returns(original_ledger_id) WHERE kind='TOP_UP_VOID' AND is_deleted=0;
CREATE TABLE voucher_ledger_v4 (
 id TEXT PRIMARY KEY NOT NULL, customer_id TEXT NOT NULL REFERENCES customers(id), payment_id TEXT UNIQUE REFERENCES payments(id),
 entry_type TEXT NOT NULL CHECK(entry_type IN ('TOP_UP','DEDUCT','REFUND','TOP_UP_VOID','TOP_UP_REFUND')), amount BIGINT NOT NULL CHECK(amount>0), balance_after BIGINT NOT NULL CHECK(balance_after>=0),
 top_up_payment_method TEXT CHECK(top_up_payment_method IN ('CARD','CASH','TRANSFER')), occurred_at TEXT NOT NULL, memo TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1)),
 reversal_id TEXT UNIQUE REFERENCES payment_reversals(id), return_id TEXT UNIQUE REFERENCES voucher_returns(id), sequence INTEGER NOT NULL UNIQUE CHECK(sequence>0),
 CHECK((entry_type='TOP_UP' AND payment_id IS NULL AND top_up_payment_method IS NOT NULL AND reversal_id IS NULL AND return_id IS NULL) OR
       (entry_type='DEDUCT' AND payment_id IS NOT NULL AND top_up_payment_method IS NULL AND reversal_id IS NULL AND return_id IS NULL) OR
       (entry_type='REFUND' AND payment_id IS NULL AND top_up_payment_method IS NULL AND reversal_id IS NOT NULL AND return_id IS NULL) OR
       (entry_type IN ('TOP_UP_VOID','TOP_UP_REFUND') AND payment_id IS NULL AND top_up_payment_method IS NULL AND reversal_id IS NULL AND return_id IS NOT NULL))
);
INSERT INTO voucher_ledger_v4 SELECT *, NULL, rowid FROM voucher_ledger;
DROP TABLE voucher_ledger;
ALTER TABLE voucher_ledger_v4 RENAME TO voucher_ledger;
CREATE INDEX idx_ledger_customer ON voucher_ledger(customer_id,sequence) WHERE is_deleted=0;
CREATE TABLE app_settings (
 id TEXT PRIMARY KEY NOT NULL, setting_key TEXT NOT NULL UNIQUE, value TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1))
);
`;
