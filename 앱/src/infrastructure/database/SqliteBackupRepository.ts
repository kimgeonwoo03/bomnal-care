import {
  BACKUP_TABLES,
  type BackupRepository,
  type BackupRow,
  type BackupTables,
} from "../../domain/backup.ts";
import { voucherLots } from "../../application/voucherLots.ts";
import { isUuid } from "../../domain/identifiers.ts";
import type {
  LedgerEntry,
  PaymentReversal,
  VoucherReturn,
} from "../../domain/models.ts";
import { migrateDatabase } from "./migrateDatabase.ts";
import {
  SerializedUnitOfWork,
  type Connection,
} from "./SqliteSalonRepository.ts";

type Staging = Connection & { closeAsync(): Promise<void> };
async function readTables(db: Connection): Promise<BackupTables> {
  const tables = {} as BackupTables;
  for (const name of BACKUP_TABLES)
    tables[name] = await db.getAllAsync<BackupRow>(
      `SELECT * FROM ${name} ORDER BY id`,
    );
  return tables;
}
async function insertTables(db: Connection, tables: BackupTables) {
  for (const name of BACKUP_TABLES) {
    const columns = await db.getAllAsync<{
      name: string;
      type: string;
      notnull: number;
    }>(`PRAGMA table_info(${name})`);
    if (!Array.isArray(tables[name]))
      throw new Error("백업 테이블이 누락되었습니다.");
    for (const row of tables[name]) {
      if (
        !row ||
        Array.isArray(row) ||
        typeof row !== "object" ||
        Object.keys(row).length !== columns.length
      )
        throw new Error(`백업 항목 형식이 다릅니다: ${name}`);
      for (const col of columns) {
        const value = row[col.name];
        if (value === null && !col.notnull) continue;
        if (
          col.type.includes("INT")
            ? typeof value !== "number" || !Number.isSafeInteger(value)
            : typeof value !== "string"
        )
          throw new Error(
            `백업 항목 값이 올바르지 않습니다: ${name}.${col.name}`,
          );
        if (
          (col.name === "id" || col.name.endsWith("_id")) &&
          !isUuid(String(value))
        )
          throw new Error("백업의 고유 식별자가 올바르지 않습니다.");
        if (
          col.name.endsWith("_at") &&
          !Number.isFinite(Date.parse(String(value)))
        )
          throw new Error("백업의 날짜 정보가 올바르지 않습니다.");
        if (col.name.endsWith("_json")) {
          let parsed;
          try {
            parsed = JSON.parse(String(value));
          } catch {
            throw new Error("백업의 메모·태그 형식이 손상되었습니다.");
          }
          if (
            ["tags_json", "categories_json"].includes(col.name) &&
            (!Array.isArray(parsed) ||
              parsed.some((v) => typeof v !== "string"))
          )
            throw new Error("백업의 태그 형식을 확인해 주세요.");
        }
      }
      // Identifiers come only from our local schema, never from the file.
      await db.runAsync(
        `INSERT INTO ${name} (${columns.map((v) => v.name).join(",")}) VALUES (${columns.map(() => "?").join(",")})`,
        ...columns.map((column) => {
          const value = row[column.name];
          // SQL range comparisons use the same UTC representation as live writes.
          return column.name.endsWith("_at") && typeof value === "string"
            ? new Date(value).toISOString()
            : value;
        }),
      );
    }
  }
}

export async function checkFinancialIntegrity(db: Connection) {
  if ((await db.getAllAsync("PRAGMA foreign_key_check")).length)
    throw new Error("백업의 고객·예약·결제 연결이 손상되었습니다.");
  const customers = await db.getAllAsync<{
    id: string;
    voucher_balance: number;
    unpaid_balance: number;
  }>("SELECT * FROM customers");
  for (const customer of customers) {
    const ledger = await db.getAllAsync<LedgerEntry>(
      "SELECT * FROM voucher_ledger WHERE customer_id=? AND is_deleted=0",
      customer.id,
    );
    const voucherReturns = await db.getAllAsync<VoucherReturn>(
      "SELECT * FROM voucher_returns WHERE customer_id=? AND is_deleted=0",
      customer.id,
    );
    const voucherReversals = await db.getAllAsync<PaymentReversal>(
      "SELECT v.* FROM payment_reversals v JOIN voucher_ledger l ON l.reversal_id=v.id WHERE l.customer_id=? AND l.is_deleted=0 AND v.is_deleted=0",
      customer.id,
    );
    if (
      voucherLots({ ledger, voucherReturns, voucherReversals }).reduce(
        (n, l) => n + l.remaining,
        0,
      ) !== customer.voucher_balance
    )
      throw new Error("백업의 금액권 잔액과 원장이 일치하지 않습니다.");
    const debt = await db.getFirstAsync<{ n: number }>(
      "SELECT COALESCE(SUM(s.total_amount-s.refund_adjustment_amount-COALESCE((SELECT SUM(p.amount-COALESCE((SELECT SUM(v.amount) FROM payment_reversals v WHERE v.payment_id=p.id AND v.is_deleted=0),0)) FROM payments p WHERE p.settlement_id=s.id AND p.is_deleted=0),0)),0) n FROM settlements s JOIN reservations r ON r.id=s.reservation_id WHERE r.customer_id=? AND s.state='ACTIVE' AND s.is_deleted=0",
      customer.id,
    );
    if (debt!.n !== customer.unpaid_balance)
      throw new Error("백업의 미수금과 정산 내역이 일치하지 않습니다.");
  }
  const invalid = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) n FROM reservations r LEFT JOIN settlements s ON s.reservation_id=r.id AND s.state='ACTIVE' AND s.is_deleted=0 WHERE r.is_deleted=0 AND ((r.status='PENDING' AND s.id IS NOT NULL) OR (r.status<>'PENDING' AND s.id IS NULL) OR (r.booking_state<>'BOOKED' AND s.id IS NOT NULL) OR (r.status='PAID' AND s.fully_paid_at IS NULL) OR (r.status='UNPAID' AND s.fully_paid_at IS NOT NULL))`,
  );
  if (invalid!.n) throw new Error("백업의 예약·정산 상태가 일치하지 않습니다.");
  const snapshotMismatch = await db.getFirstAsync(`
    SELECT 1 FROM settlements s
    WHERE s.is_deleted=0 AND s.state='ACTIVE'
      AND s.total_amount <> s.price_adjustment_amount + COALESCE(
        (SELECT SUM(i.unit_price_snapshot*i.quantity) FROM reservation_items i
         WHERE i.reservation_id=s.reservation_id AND i.is_deleted=0),0)
    LIMIT 1`);
  if (snapshotMismatch)
    throw new Error("백업의 시술 스냅샷과 청구 금액이 일치하지 않습니다.");
  const payments = await db.getAllAsync<{
    id: string;
    amount: number;
    payment_method: string;
    reversed: number;
  }>(
    "SELECT p.*,COALESCE((SELECT SUM(v.amount) FROM payment_reversals v WHERE v.payment_id=p.id AND v.is_deleted=0),0) reversed FROM payments p WHERE p.is_deleted=0",
  );
  for (const p of payments) {
    if (p.reversed > p.amount)
      throw new Error("백업의 환불액이 원 결제액을 초과합니다.");
    const ledger = await db.getFirstAsync<{ n: number; amount: number }>(
      "SELECT COUNT(*) n,COALESCE(SUM(amount),0) amount FROM voucher_ledger WHERE payment_id=? AND entry_type='DEDUCT' AND is_deleted=0",
      p.id,
    );
    if (
      p.payment_method === "VOUCHER"
        ? ledger!.n !== 1 || ledger!.amount !== p.amount
        : ledger!.n !== 0
    )
      throw new Error("백업의 금액권 결제 연결이 올바르지 않습니다.");
  }
  const settlements = await db.getAllAsync<{
    id: string;
    state: string;
    total_amount: number;
    refund_adjustment_amount: number;
    fully_paid_at: string | null;
    net: number;
    revenue: number;
  }>(
    "SELECT s.*,COALESCE((SELECT SUM(p.amount-COALESCE((SELECT SUM(v.amount) FROM payment_reversals v WHERE v.payment_id=p.id AND v.is_deleted=0),0)) FROM payments p WHERE p.settlement_id=s.id AND p.is_deleted=0),0) net,COALESCE((SELECT SUM(e.amount) FROM revenue_events e WHERE e.settlement_id=s.id AND e.is_deleted=0),0) revenue FROM settlements s WHERE s.is_deleted=0",
  );
  for (const s of settlements) {
    const charge = s.total_amount - s.refund_adjustment_amount;
    if (
      s.net > charge ||
      s.net < 0 ||
      (s.state === "VOIDED" && s.net !== 0) ||
      (s.state === "ACTIVE" &&
        (s.fully_paid_at ? s.net !== charge : s.net >= charge)) ||
      s.revenue !== (s.state === "ACTIVE" && s.fully_paid_at ? s.net : 0)
    )
      throw new Error("백업의 청구·수납·확정 매출이 일치하지 않습니다.");
  }
  // An equal grand total can still hide an incorrect payment method in reports.
  const methodMismatch = await db.getFirstAsync(`
    WITH method_amounts AS (
      SELECT e.settlement_id, e.payment_method, e.amount AS difference
      FROM revenue_events e WHERE e.is_deleted=0
      UNION ALL
      SELECT p.settlement_id, p.payment_method,
             -p.amount + COALESCE((SELECT SUM(v.amount) FROM payment_reversals v
                                   WHERE v.payment_id=p.id AND v.is_deleted=0),0)
      FROM payments p JOIN settlements s ON s.id=p.settlement_id
      WHERE p.is_deleted=0 AND s.is_deleted=0 AND s.state='ACTIVE' AND s.fully_paid_at IS NOT NULL
    )
    SELECT 1 FROM method_amounts GROUP BY settlement_id, payment_method
    HAVING SUM(difference)<>0 LIMIT 1`);
  if (methodMismatch)
    throw new Error("백업의 결제수단별 수납과 확정 매출이 일치하지 않습니다.");
  const returnMismatch = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) n FROM voucher_returns v LEFT JOIN voucher_ledger l ON l.return_id=v.id AND l.is_deleted=0 LEFT JOIN voucher_ledger o ON o.id=v.original_ledger_id WHERE v.is_deleted=0 AND (l.id IS NULL OR l.customer_id<>v.customer_id OR l.amount<>v.amount OR l.entry_type<>v.kind OR o.entry_type<>'TOP_UP' OR o.customer_id<>v.customer_id)",
  );
  const reversalMismatch = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) n FROM payment_reversals v JOIN payments p ON p.id=v.payment_id LEFT JOIN voucher_ledger l ON l.reversal_id=v.id AND l.is_deleted=0 WHERE v.is_deleted=0 AND ((p.payment_method='VOUCHER' AND (l.id IS NULL OR l.amount<>v.amount)) OR (p.payment_method<>'VOUCHER' AND l.id IS NOT NULL))",
  );
  if (returnMismatch!.n || reversalMismatch!.n)
    throw new Error("백업의 금액권 반환 연결이 손상되었습니다.");
}

export class SqliteBackupRepository implements BackupRepository {
  private uow: SerializedUnitOfWork;
  private staging: () => Promise<Staging>;
  private uuid: () => string;
  constructor(
    uow: SerializedUnitOfWork,
    staging: () => Promise<Staging>,
    uuid: () => string,
  ) {
    this.uow = uow;
    this.staging = staging;
    this.uuid = uuid;
  }
  snapshot() {
    return this.uow.exclusive(async (db) => {
      let result!: BackupTables;
      await db.withTransactionAsync(async () => {
        result = await readTables(db);
      });
      return result;
    });
  }
  async validate(tables: BackupTables) {
    const db = await this.staging();
    try {
      await db.execAsync("PRAGMA foreign_keys=ON");
      await migrateDatabase(db);
      await db.withTransactionAsync(async () => {
        await db.execAsync("PRAGMA defer_foreign_keys=ON");
        await insertTables(db, tables);
        await checkFinancialIntegrity(db);
      });
    } finally {
      await db.closeAsync();
    }
  }
  settings() {
    return this.uow.exclusive(async (db) =>
      Object.fromEntries(
        (
          await db.getAllAsync<{ setting_key: string; value: string }>(
            "SELECT * FROM app_settings WHERE is_deleted=0",
          )
        ).map((r) => [r.setting_key, r.value]),
      ),
    );
  }
  private async writeSetting(
    db: Connection,
    key: string,
    value: string,
    now: string,
  ) {
    await db.runAsync(
      "INSERT INTO app_settings(id,setting_key,value,created_at,updated_at,is_deleted) VALUES (?,?,?,?,?,0) ON CONFLICT(setting_key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,is_deleted=0",
      this.uuid(),
      key,
      value,
      now,
      now,
    );
  }
  setSetting(key: string, value: string, now: string) {
    return this.uow.exclusive((db) => this.writeSetting(db, key, value, now));
  }
  replace(
    tables: BackupTables,
    beforeReplace: (current: BackupTables) => Promise<string>,
    restoredAt: string,
  ) {
    return this.uow.exclusive(async (db) => {
      let current!: BackupTables;
      await db.withTransactionAsync(async () => {
        current = await readTables(db);
      });
      // A durable, verified recovery file is mandatory before touching live rows.
      const recoveryFile = await beforeReplace(current);
      const backup = current.app_settings.find(
        (v) => v.setting_key === "last_backup" && v.is_deleted === 0,
      );
      await db.withTransactionAsync(async () => {
        await db.execAsync("PRAGMA defer_foreign_keys=ON");
        for (const name of [...BACKUP_TABLES].reverse())
          await db.execAsync(`DELETE FROM ${name}`);
        await insertTables(db, tables);
        await checkFinancialIntegrity(db);
        if (backup)
          await this.writeSetting(
            db,
            "last_backup",
            String(backup.value),
            restoredAt,
          );
        else
          await db.runAsync(
            "DELETE FROM app_settings WHERE setting_key='last_backup'",
          );
        await this.writeSetting(db, "last_restore", restoredAt, restoredAt);
        await this.writeSetting(db, "recovery_file", recoveryFile, restoredAt);
      });
    });
  }
}
