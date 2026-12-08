import type { Connection } from "./SqliteSalonRepository.ts";
import { schema } from "./schema.ts";
import { upgradeToV3 } from "./migrationV3.ts";
import { upgradeToV4 } from "./migrationV4.ts";
import { upgradeToV5 } from "./migrationV5.ts";

export const DATABASE_VERSION = 5;
export const upgradeToV2 = `
ALTER TABLE treatment_menus ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE treatment_menus ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE treatment_menus ADD COLUMN categories_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE treatment_menus ADD COLUMN is_visible INTEGER NOT NULL DEFAULT 1 CHECK(is_visible IN (0,1));
ALTER TABLE treatment_menus ADD COLUMN is_signature INTEGER NOT NULL DEFAULT 0 CHECK(is_signature IN (0,1));
UPDATE treatment_menus SET categories_json=CASE category WHEN 'BASIC' THEN '["기본 케어"]' WHEN 'PREMIUM' THEN '["프리미엄 관리"]' ELSE '["추가 옵션"]' END;
CREATE TABLE treatment_menu_options (
 id TEXT PRIMARY KEY NOT NULL, menu_id TEXT NOT NULL REFERENCES treatment_menus(id), option_menu_id TEXT NOT NULL REFERENCES treatment_menus(id),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1)), CHECK(menu_id <> option_menu_id)
);
CREATE UNIQUE INDEX uq_menu_option_active ON treatment_menu_options(menu_id,option_menu_id) WHERE is_deleted=0;
ALTER TABLE reservations ADD COLUMN voucher_first INTEGER NOT NULL DEFAULT 0 CHECK(voucher_first IN (0,1));
ALTER TABLE reservations ADD COLUMN remainder_payment_method TEXT CHECK(remainder_payment_method IN ('CARD','CASH','TRANSFER','UNPAID'));
CREATE TABLE settlements_v2 (
 id TEXT PRIMARY KEY NOT NULL, reservation_id TEXT NOT NULL UNIQUE REFERENCES reservations(id), total_amount BIGINT NOT NULL CHECK(total_amount >= 0),
 initial_payment_method TEXT NOT NULL CHECK(initial_payment_method IN ('CARD','CASH','TRANSFER','VOUCHER','UNPAID','MIXED')),
 unpaid_incurred_amount BIGINT NOT NULL CHECK(unpaid_incurred_amount >= 0 AND unpaid_incurred_amount <= total_amount),
 treatment_memo TEXT NOT NULL DEFAULT '', settled_at TEXT NOT NULL, fully_paid_at TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1)),
 CHECK((initial_payment_method='UNPAID' AND unpaid_incurred_amount=total_amount) OR initial_payment_method='MIXED' OR (initial_payment_method NOT IN ('UNPAID','MIXED') AND unpaid_incurred_amount=0))
);
INSERT INTO settlements_v2 SELECT * FROM settlements;
DROP TABLE settlements;
ALTER TABLE settlements_v2 RENAME TO settlements;
CREATE INDEX idx_settlement_paid ON settlements(fully_paid_at) WHERE is_deleted=0;
DROP INDEX uq_payment_initial;
CREATE UNIQUE INDEX uq_payment_initial_method ON payments(settlement_id,payment_method) WHERE payment_purpose='INITIAL' AND is_deleted=0;
`;

// Initialization owns the connection: no UI/service can access it yet.
// SQLite requires foreign_keys OFF outside the transaction while rebuilding a
// referenced table. Validate every FK before committing, and restore it on error.
export async function migrateDatabase(db: Connection) {
  const version = (await db.getFirstAsync<{ user_version: number }>(
    "PRAGMA user_version",
  ))!.user_version;
  if (version > DATABASE_VERSION)
    throw new Error("더 새로운 앱에서 만든 DB입니다. 앱을 업데이트해 주세요.");
  if (version === DATABASE_VERSION) return;
  await db.execAsync("PRAGMA foreign_keys=OFF");
  try {
    await db.withTransactionAsync(async () => {
      if (version === 0) await db.execAsync(schema);
      if (version < 2) await db.execAsync(upgradeToV2);
      if (version < 3) await db.execAsync(upgradeToV3);
      if (version < 4) await db.execAsync(upgradeToV4);
      if (version < 5) await db.execAsync(upgradeToV5);
      if ((await db.getAllAsync("PRAGMA foreign_key_check")).length)
        throw new Error(
          "기존 데이터의 연결을 확인할 수 없어 업데이트를 취소했습니다.",
        );
      await db.execAsync(`PRAGMA user_version=${DATABASE_VERSION}`);
    });
  } finally {
    await db.execAsync("PRAGMA foreign_keys=ON");
  }
}
