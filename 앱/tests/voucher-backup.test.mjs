import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, createHash } from "node:crypto";
import { SalonService } from "../src/application/SalonService.ts";
import { BackupService } from "../src/application/BackupService.ts";
import { voucherLots } from "../src/application/voucherLots.ts";
import { BACKUP_TABLES } from "../src/domain/backup.ts";
import { SerializedUnitOfWork } from "../src/infrastructure/database/SqliteSalonRepository.ts";
import { SqliteBackupRepository } from "../src/infrastructure/database/SqliteBackupRepository.ts";
import {
  migrateDatabase,
  DATABASE_VERSION,
  upgradeToV2,
} from "../src/infrastructure/database/migrateDatabase.ts";
import { upgradeToV3 } from "../src/infrastructure/database/migrationV3.ts";
import { schema } from "../src/infrastructure/database/schema.ts";

function connection() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys=ON");
  return {
    raw,
    async execAsync(sql) {
      raw.exec(sql);
    },
    async runAsync(sql, ...args) {
      return { changes: Number(raw.prepare(sql).run(...args).changes) };
    },
    async getFirstAsync(sql, ...args) {
      return raw.prepare(sql).get(...args) ?? null;
    },
    async getAllAsync(sql, ...args) {
      return raw.prepare(sql).all(...args);
    },
    async withTransactionAsync(work) {
      raw.exec("BEGIN IMMEDIATE");
      try {
        await work();
        raw.exec("COMMIT");
      } catch (error) {
        raw.exec("ROLLBACK");
        throw error;
      }
    },
    async closeAsync() {
      raw.close();
    },
  };
}
const digest = async (value) =>
  createHash("sha256").update(value).digest("hex");

test("기존 v4 백업은 거래 완료 기록 없이도 v5 앱에서 검증·복원한다", async (t) => {
  const f = await fixture(t),
    g = await fixture(t);
  await f.topUp(80000);
  const legacy = structuredClone((await f.backup.create()).snapshot);
  legacy.schemaVersion = 4;
  delete legacy.tables.operation_receipts;
  const text = await encode(legacy);
  assert.equal((await g.backup.inspect(text)).voucherBalance, 80000);
  await g.backup.restore(text, async () => "recovery.json");
  assert.equal(
    (await g.service.customerDetail(f.customerId)).customer.voucher_balance,
    80000,
  );
  assert.equal(
    (await g.backup.create()).snapshot.tables.operation_receipts.length,
    0,
  );
});

test("백업·복원 후에도 동일 충전 요청 번호는 다시 수납하지 않는다", async (t) => {
  const f = await fixture(t),
    g = await fixture(t),
    request = randomUUID();
  await f.service.topUp(f.customerId, 80000, "CARD", request);
  const backup = await f.backup.create();
  await g.backup.restore(backup.text, async () => "recovery.json");
  await g.service.topUp(f.customerId, 80000, "CARD", request);
  assert.equal(
    (await g.service.customerDetail(f.customerId)).customer.voucher_balance,
    80000,
  );
});

test("v4 데이터는 잔액·기록을 보존하며 v5 거래 완료 테이블을 추가한다", async (t) => {
  const f = await fixture(t);
  await f.topUp(50000);
  f.db.raw.exec("DROP TABLE operation_receipts; PRAGMA user_version=4");
  await migrateDatabase(f.db);
  assert.equal((await f.detail()).customer.voucher_balance, 50000);
  assert.equal(
    f.db.raw.prepare("PRAGMA user_version").get().user_version,
    DATABASE_VERSION,
  );
  assert.equal(
    f.db.raw.prepare("SELECT COUNT(*) n FROM operation_receipts").get().n,
    0,
  );
});
async function encode(snapshot) {
  const payload = JSON.stringify(snapshot);
  return JSON.stringify({ payload, sha256: await digest(payload) });
}
async function fixture(t) {
  const db = connection();
  await migrateDatabase(db);
  t.after(() => db.raw.close());
  const uow = new SerializedUnitOfWork(db);
  let now = "2026-11-16T03:00:00.000Z";
  const service = new SalonService(uow, randomUUID, () => now);
  const repo = new SqliteBackupRepository(
    uow,
    async () => connection(),
    randomUUID,
  );
  const backup = new BackupService(
    repo,
    DATABASE_VERSION,
    randomUUID,
    () => now,
    digest,
  );
  const customerId = await service.saveCustomer({
    name: "김민지",
    phone: "01012345678",
    memo: "한글 메모",
    tags: ["단골"],
  });
  const menuId = await service.saveMenu({
    name: "보습",
    category: "BASIC",
    price: 60000,
    duration_minutes: 60,
  });
  const book = (hour = 10) =>
    service.createReservation({
      customerId,
      menuIds: [menuId],
      startsAt: `2026-11-16T${hour}:00:00.000Z`,
      memo: "",
    });
  const detail = () => service.customerDetail(customerId);
  const lots = async () => voucherLots(await detail());
  const topUp = async (amount = 100000, method = "CARD") => {
    await service.topUp(customerId, amount, method);
    return (await lots()).at(-1).topUp.id;
  };
  const returns = (id, kind, amount, method = "CARD", expected = amount) =>
    service.returnVoucher(
      customerId,
      id,
      kind,
      amount,
      method,
      "고객 요청",
      expected,
    );
  return {
    db,
    uow,
    service,
    repo,
    backup,
    customerId,
    menuId,
    book,
    detail,
    lots,
    topUp,
    returns,
    setNow: (value) => {
      now = value;
    },
  };
}

for (const scenario of [
  { name: "카드", method: "CARD", wallet: 100000 },
  { name: "현금", method: "CASH", wallet: 0 },
  { name: "이체", method: "TRANSFER", wallet: 20000 },
  { name: "금액권", method: "VOUCHER", wallet: 100000 },
  {
    name: "금액권+카드",
    method: "VOUCHER",
    wallet: 20000,
    split: { remainderMethod: "CARD" },
  },
  { name: "미수", method: "UNPAID", wallet: 20000 },
  {
    name: "금액권+미수",
    method: "VOUCHER",
    wallet: 20000,
    split: { remainderMethod: "UNPAID" },
  },
]) {
  test(`${scenario.name}: 부분환불→결제취소→다음 달 회수→정산정정→전체취소→복원의 잔액·매출 일치`, async (t) => {
    const f = await fixture(t);
    if (scenario.wallet) await f.topUp(scenario.wallet);
    const id = await f.book();
    await f.service.settle(
      id,
      scenario.method,
      "연속 거래 검증",
      [],
      scenario.split,
    );
    let d = await f.service.settlementDetail(id);
    const initialDue =
      scenario.method === "UNPAID"
        ? 60000
        : scenario.split?.remainderMethod === "UNPAID"
          ? 60000 - Math.min(60000, scenario.wallet)
          : 0;
    assert.equal(d.outstanding, initialDue);
    assert.equal(
      d.customer.voucher_balance,
      scenario.method === "VOUCHER"
        ? Math.max(0, scenario.wallet - 60000)
        : scenario.wallet,
    );
    assert.equal(
      (await f.service.monthlyReport(2026, 11)).total,
      initialDue ? 0 : 60000,
    );
    await f.backup.create();
    if (d.outstanding > 0) {
      await f.service.payReceivable(id, 10000, "CARD");
      d = await f.service.settlementDetail(id);
      const receipt = d.payments.find((p) => p.payment_method === "CARD");
      await f.service.reversePayment(
        id,
        receipt.id,
        "REFUND",
        5000,
        "일부 수납액 반환",
        d.settlement.id,
      );
      d = await f.service.settlementDetail(id);
      assert.equal(d.outstanding, initialDue - 10000);
      await f.backup.create();
      await f.service.payReceivable(id, d.outstanding, "CASH");
    }
    d = await f.service.settlementDetail(id);
    const payment =
      d.payments.find(
        (p) => p.payment_method === "VOUCHER" && p.refundable_amount > 0,
      ) ?? d.payments.find((p) => p.refundable_amount > 0);
    const refunded = Math.min(payment.refundable_amount, 10000);
    const oldCharge =
      d.settlement.total_amount - d.settlement.refund_adjustment_amount;
    await f.service.reversePayment(
      id,
      payment.id,
      "REFUND",
      refunded,
      "부분 환불",
      d.settlement.id,
    );
    assert.equal(
      (await f.service.monthlyReport(2026, 11)).total,
      oldCharge - refunded,
    );
    await f.backup.create();
    d = await f.service.settlementDetail(id);
    const toVoid =
      d.payments.find(
        (p) => p.payment_method === "VOUCHER" && p.refundable_amount > 0,
      ) ?? d.payments.find((p) => p.refundable_amount > 0);
    await f.service.reversePayment(
      id,
      toVoid.id,
      "PAYMENT_VOID",
      toVoid.refundable_amount,
      "수단 변경",
      d.settlement.id,
    );
    d = await f.service.settlementDetail(id);
    assert.equal(d.outstanding, toVoid.refundable_amount);
    assert.equal((await f.service.monthlyReport(2026, 11)).total, 0);
    await f.backup.create();
    f.setNow("2026-12-01T03:00:00.000Z");
    await f.service.payReceivable(id, d.outstanding, "TRANSFER");
    d = await f.service.settlementDetail(id);
    assert.equal(d.customer.voucher_balance, scenario.wallet);
    await f.backup.create();
    await f.service.correctSettlement(id, d.settlement.id, {
      amount: 45000,
      method: "VOUCHER",
      split: { remainderMethod: "UNPAID" },
      memo: "정정",
      reason: "금액 변경",
    });
    d = await f.service.settlementDetail(id);
    assert.equal(
      d.customer.voucher_balance,
      Math.max(0, scenario.wallet - 45000),
    );
    assert.equal(d.outstanding, Math.max(0, 45000 - scenario.wallet));
    await f.backup.create();
    if (d.outstanding) await f.service.payReceivable(id, d.outstanding, "CARD");
    assert.equal((await f.service.monthlyReport(2026, 12)).total, 45000);
    await f.service.voidSettlement(id, d.settlement.id, "최종 취소");
    const final = await f.detail();
    assert.equal(final.customer.voucher_balance, scenario.wallet);
    assert.equal(final.customer.unpaid_balance, 0);
    assert.equal((await f.service.monthlyReport(2026, 11)).total, 0);
    assert.equal((await f.service.monthlyReport(2026, 12)).total, 0);
    const methodTotals = f.db.raw
      .prepare(
        "SELECT payment_method,SUM(amount) amount FROM revenue_events GROUP BY payment_method",
      )
      .all();
    assert.ok(methodTotals.every((row) => row.amount === 0));
    const backup = await f.backup.create();
    const g = await fixture(t);
    await g.backup.restore(backup.text, async () => "recovery.json");
    assert.deepEqual(await g.service.customerDetail(f.customerId), final);
  });
}

test("빈 데이터 백업도 안전하게 복원하고 복원 전 자동백업으로 기존 기록을 되돌린다", async (t) => {
  const f = await fixture(t);
  await f.topUp(100000);
  const empty = structuredClone((await f.backup.create()).snapshot);
  for (const table of BACKUP_TABLES) empty.tables[table] = [];
  let recovery;
  await f.backup.restore(await encode(empty), async (text) => {
    recovery = text;
    return "before-empty.json";
  });
  assert.equal((await f.service.customers()).length, 0);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 0);
  assert.equal((await f.backup.create()).snapshot.tables.customers.length, 0);
  await f.backup.restore(recovery, async () => "before-recover.json");
  assert.equal((await f.detail()).customer.voucher_balance, 100000);
});

test("미사용 충전 전액 취소는 원 거래를 남기고 잔액·반환 원장을 함께 기록한다", async (t) => {
  const f = await fixture(t);
  const id = await f.topUp();
  await f.returns(id, "TOP_UP_VOID", 100000);
  const d = await f.detail();
  assert.equal(d.customer.voucher_balance, 0);
  assert.equal(d.ledger.length, 2);
  assert.equal(d.voucherReturns[0].original_ledger_id, id);
  assert.equal(d.ledger[0].entry_type, "TOP_UP_VOID");
  assert.equal((await f.lots())[0].remaining, 0);
  await assert.rejects(() => f.returns(id, "TOP_UP_VOID", 100000), /변경|초과/);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 0);
});

test("사용한 충전은 취소 불가, FIFO로 구분한 남은 잔액만 부분 환불한다", async (t) => {
  const f = await fixture(t);
  const first = await f.topUp();
  await f.service.settle(await f.book(), "VOUCHER", "");
  const second = await f.topUp(50000, "CASH");
  await assert.rejects(
    () => f.returns(first, "TOP_UP_VOID", 100000, "CARD", 40000),
    /초과|사용/,
  );
  await assert.rejects(
    () => f.returns(first, "TOP_UP_REFUND", 50000, "CASH", 40000),
    /초과/,
  );
  await f.returns(first, "TOP_UP_REFUND", 15000, "TRANSFER", 40000);
  await f.returns(first, "TOP_UP_REFUND", 25000);
  await f.returns(second, "TOP_UP_VOID", 50000, "CASH");
  assert.equal((await f.detail()).customer.voucher_balance, 0);
  assert.equal((await f.detail()).voucherReturns.length, 3);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 60000);
});

test("여러 충전을 걸친 시술 환불은 원 충전 건에 복원하며 이미 반환한 금액을 중복 반환하지 않는다", async (t) => {
  const f = await fixture(t);
  const first = await f.topUp(30000);
  const second = await f.topUp(50000);
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "");
  await f.returns(second, "TOP_UP_REFUND", 20000);
  const d = await f.service.settlementDetail(id);
  await f.service.reversePayment(
    id,
    d.payments[0].id,
    "REFUND",
    40000,
    "시술 환불",
    d.settlement.id,
  );
  let lots = await f.lots();
  assert.equal(lots.find((v) => v.topUp.id === first).remaining, 30000);
  assert.equal(lots.find((v) => v.topUp.id === second).remaining, 10000);
  assert.equal(lots[0].canVoid, false);
  await f.returns(first, "TOP_UP_REFUND", 30000);
  await f.returns(second, "TOP_UP_REFUND", 10000);
  await f.service.voidSettlement(id, d.settlement.id, "남은 시술 취소");
  lots = await f.lots();
  assert.equal(lots[1].remaining, 20000);
  assert.equal(lots[1].returned, 30000);
  await f.returns(second, "TOP_UP_REFUND", 20000);
  assert.equal((await f.detail()).customer.voucher_balance, 0);
  await f.backup.create();
});

test("같은 시각·기기 시계 변경에도 삽입 순서로 사용 내역을 계산한다", async (t) => {
  const f = await fixture(t);
  const first = await f.topUp(30000);
  f.setNow("2026-10-01T00:00:00.000Z");
  const second = await f.topUp(100000);
  await f.service.settle(await f.book(), "VOUCHER", "");
  const lots = await f.lots();
  assert.equal(lots.find((v) => v.topUp.id === first).remaining, 0);
  assert.equal(lots.find((v) => v.topUp.id === second).remaining, 70000);
});

test("충전 반환 원장 저장 실패는 반환 내역과 잔액도 롤백한다", async (t) => {
  const f = await fixture(t);
  const id = await f.topUp();
  f.db.raw.exec(
    "CREATE TRIGGER fail_return BEFORE INSERT ON voucher_ledger WHEN NEW.entry_type='TOP_UP_REFUND' BEGIN SELECT RAISE(ABORT,'return failure'); END",
  );
  await assert.rejects(
    () => f.returns(id, "TOP_UP_REFUND", 50000, "CARD", 100000),
    /return failure/,
  );
  const d = await f.detail();
  assert.equal(d.customer.voucher_balance, 100000);
  assert.equal(d.voucherReturns.length, 0);
  assert.equal(d.ledger.length, 1);
});

test("동시 잔액 환불은 한 번만 성공하고 원 결제수단 취소 규칙을 지킨다", async (t) => {
  const f = await fixture(t);
  const id = await f.topUp();
  await assert.rejects(
    () => f.returns(id, "TOP_UP_VOID", 100000, "CASH"),
    /원 결제수단/,
  );
  const results = await Promise.allSettled([
    f.returns(id, "TOP_UP_REFUND", 60000, "CARD", 100000),
    f.returns(id, "TOP_UP_REFUND", 60000, "CARD", 100000),
  ]);
  assert.equal(results.filter((v) => v.status === "fulfilled").length, 1);
  assert.equal((await f.detail()).customer.voucher_balance, 40000);
});

test("취소 정산 이후 예약 고객을 바꿔도 원 고객의 금액권 복원 연결이 유지된다", async (t) => {
  const f = await fixture(t);
  await f.topUp();
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "");
  const old = await f.service.settlementDetail(id);
  await f.service.voidSettlement(id, old.settlement.id, "고객 변경");
  const another = await f.service.saveCustomer({
    name: "다른 고객",
    phone: "",
    memo: "",
    tags: [],
  });
  const d = await f.service.settlementDetail(id);
  await f.service.updateReservation(id, {
    customerId: another,
    menuIds: [f.menuId],
    startsAt: d.reservation.starts_at,
    endsAt: d.reservation.ends_at,
    memo: "",
    reason: "고객 변경",
    expectedVersion: d.reservation.version,
  });
  assert.equal((await f.lots())[0].remaining, 100000);
  await f.backup.create();
});

test("고객·시술·예약·취소·환불·미수를 새 DB로 복원한 뒤 조회·추가 수납까지 가능하다", async (t) => {
  const f = await fixture(t);
  const top = await f.topUp();
  const paid = await f.book();
  await f.service.settle(paid, "VOUCHER", "메모");
  await f.returns(top, "TOP_UP_REFUND", 10000, "TRANSFER", 40000);
  const unpaid = await f.book(12);
  await f.service.settle(unpaid, "UNPAID", "미수");
  await f.service.payReceivable(unpaid, 20000, "CASH");
  const p = await f.service.settlementDetail(paid);
  await f.service.reversePayment(
    paid,
    p.payments[0].id,
    "REFUND",
    10000,
    "일부 환불",
    p.settlement.id,
  );
  const exported = await f.backup.create();
  const g = await fixture(t);
  let recovery;
  await g.backup.restore(exported.text, async (text) => {
    recovery = text;
    return "before-restore.json";
  });
  assert.equal((await g.backup.inspect(recovery)).customers, 1);
  const after = await g.backup.create();
  for (const table of BACKUP_TABLES.filter((v) => v !== "app_settings"))
    assert.deepEqual(
      after.snapshot.tables[table],
      exported.snapshot.tables[table],
      table,
    );
  assert.deepEqual(
    await g.service.monthlyReport(2026, 11),
    await f.service.monthlyReport(2026, 11),
  );
  await g.service.payReceivable(unpaid, 40000, "CARD");
  assert.equal(
    (await g.service.customerDetail(f.customerId)).customer.unpaid_balance,
    0,
  );
  await g.service.topUp(f.customerId, 10000, "CASH");
  await g.backup.create();
  assert.equal(
    (await g.backup.settings()).recovery_file,
    "before-restore.json",
  );
});

test("체크섬 불일치·잘못된 형식·버전이 다른 백업은 현재 DB를 변경하지 않는다", async (t) => {
  const f = await fixture(t);
  const good = await f.backup.create();
  const bad = JSON.parse(good.text);
  bad.payload = bad.payload.replace("김민지", "변경됨");
  await assert.rejects(
    () => f.backup.inspect(JSON.stringify(bad)),
    /손상|변경/,
  );
  await assert.rejects(() => f.backup.inspect("not json"), /읽을 수/);
  await assert.rejects(() => f.backup.inspect("{}"), /백업 파일/);
  await assert.rejects(
    async () =>
      f.backup.inspect(await encode({ ...good.snapshot, schemaVersion: 999 })),
    /버전/,
  );
  assert.equal((await f.detail()).customer.name, "김민지");
});

test("복원 파일의 SQL 식별자 주입·누락 필드·숫자 문자열·깨진 연결을 거부한다", async (t) => {
  const f = await fixture(t);
  const good = await f.backup.create();
  for (const mutate of [
    (s) => {
      s.tables["customers; DROP TABLE payments"] = s.tables.customers;
      delete s.tables.customers;
    },
    (s) => {
      delete s.tables.customers[0].phone;
    },
    (s) => {
      s.tables.customers[0].voucher_balance = "0";
    },
    (s) => {
      s.tables.customers[0].id = "bad-id";
    },
    (s) => {
      s.tables.customers[0].tags_json = "[3]";
    },
    (s) => {
      s.tables.customers[0].name = null;
    },
    (s) => {
      s.tables.customers[0].voucher_balance = -1;
    },
  ]) {
    const value = structuredClone(good.snapshot);
    mutate(value);
    await assert.rejects(async () => f.backup.inspect(await encode(value)));
  }
  const id = await f.book();
  const data = (await f.backup.create()).snapshot;
  data.tables.reservations.find((v) => v.id === id).customer_id = randomUUID();
  await assert.rejects(
    async () => f.backup.inspect(await encode(data)),
    /연결/,
  );
  assert.equal((await f.service.customers()).length, 1);
});

test("시간대가 포함된 백업도 복원하면 예약 겹침과 월매출이 같은 실제 시각을 사용한다", async (t) => {
  const f = await fixture(t);
  const id = await f.book();
  f.setNow("2026-11-30T11:00:00.000Z");
  await f.service.settle(id, "CARD", "");
  const before = await f.service.monthlyReport(2026, 11);
  const snapshot = structuredClone((await f.backup.create()).snapshot);
  snapshot.tables.reservations[0].starts_at = "2026-11-16T19:00:00+09:00";
  snapshot.tables.reservations[0].ends_at = "2026-11-16T20:00:00+09:00";
  snapshot.tables.revenue_events[0].occurred_at = "2026-11-30T20:00:00+09:00";
  await f.backup.restore(await encode(snapshot), async () => "recovery.json");
  assert.equal(
    await f.service.availability(
      "2026-11-16T10:30:00.000Z",
      "2026-11-16T11:30:00.000Z",
    ),
    false,
  );
  assert.deepEqual(await f.service.monthlyReport(2026, 11), before);
});

test("활성 정산의 시술 스냅샷과 청구 금액이 어긋난 백업은 거부한다", async (t) => {
  const f = await fixture(t);
  await f.service.settle(await f.book(), "CARD", "");
  const snapshot = structuredClone((await f.backup.create()).snapshot);
  snapshot.tables.reservation_items[0].unit_price_snapshot += 1;
  await assert.rejects(f.backup.inspect(await encode(snapshot)), /일치/);
});

test("시술 미지정 예약도 백업·복원 후 시술을 정해 정산한다", async (t) => {
  const f = await fixture(t);
  const id = await f.service.createReservation({
    customerId: f.customerId,
    menuIds: [],
    startsAt: "2026-11-16T10:00:00.000Z",
    endsAt: "2026-11-16T11:30:00.000Z",
    memo: "미지정",
  });
  const saved = await f.backup.create();
  await f.backup.restore(saved.text, async () => "recovery.json");
  const d = await f.service.settlementDetail(id);
  assert.equal(d.items.length, 0);
  await f.service.updateReservation(id, {
    customerId: f.customerId,
    menuIds: [f.menuId],
    startsAt: d.reservation.starts_at,
    endsAt: d.reservation.ends_at,
    memo: "시술 지정",
    reason: "선택",
    expectedVersion: d.reservation.version,
  });
  await f.service.settle(id, "CARD", "");
  assert.equal((await f.service.settlementDetail(id)).receivedAmount, 60000);
});

test("스키마 제약을 통과해도 원장 잔액·미수금·확정 매출 불일치를 거부한다", async (t) => {
  const f = await fixture(t);
  await f.topUp();
  await f.service.settle(await f.book(), "VOUCHER", "");
  for (const mutate of [
    (s) => {
      s.tables.customers[0].voucher_balance += 1;
    },
    (s) => {
      s.tables.customers[0].unpaid_balance = 10000;
    },
    (s) => {
      s.tables.revenue_events[0].amount += 1;
    },
    (s) => {
      s.tables.revenue_events[0].payment_method = "CARD";
    },
    (s) => {
      s.tables.reservations[0].status = "PENDING";
    },
    (s) => {
      s.tables.voucher_ledger.find(
        (v) => v.entry_type === "DEDUCT",
      ).balance_after += 1;
    },
  ]) {
    const data = structuredClone((await f.backup.create()).snapshot);
    mutate(data);
    await assert.rejects(
      async () => f.backup.inspect(await encode(data)),
      /일치/,
    );
  }
});

test("자동백업 저장 실패 시 현재 데이터를 건드리지 않고 복원을 중단한다", async (t) => {
  const f = await fixture(t);
  const g = await fixture(t);
  await g.topUp();
  const file = await g.backup.create();
  const before = await f.repo.snapshot();
  await assert.rejects(
    () =>
      f.backup.restore(file.text, async () => {
        throw new Error("disk full");
      }),
    /disk full/,
  );
  assert.deepEqual(await f.repo.snapshot(), before);
});

test("실제 교체 중 INSERT가 실패하면 삭제·삽입·설정 변경 전체를 롤백한다", async (t) => {
  const f = await fixture(t);
  const g = await fixture(t);
  const file = await g.backup.create();
  const before = await f.repo.snapshot();
  f.db.raw.exec(
    "CREATE TRIGGER fail_import BEFORE INSERT ON customers BEGIN SELECT RAISE(ABORT,'import failure'); END",
  );
  let recovered = false;
  await assert.rejects(
    () =>
      f.backup.restore(file.text, async () => {
        recovered = true;
        return "recovery.json";
      }),
    /import failure/,
  );
  assert.equal(recovered, true);
  assert.deepEqual(await f.repo.snapshot(), before);
  assert.equal(f.db.raw.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
  assert.equal(
    f.db.raw.prepare("PRAGMA defer_foreign_keys").get().defer_foreign_keys,
    0,
  );
});

test("복원 전 자동백업으로 다시 되돌릴 수 있고 기기의 마지막 백업 날짜를 유지한다", async (t) => {
  const f = await fixture(t);
  const g = await fixture(t);
  await f.topUp(80000);
  await f.backup.recordCreated("2026-11-15T03:00:00.000Z", "mine.json");
  await g.topUp(20000);
  const file = await g.backup.create();
  let recovery;
  await f.backup.restore(file.text, async (text) => {
    recovery = text;
    return "before.json";
  });
  assert.equal(
    (await f.service.customerDetail(g.customerId)).customer.voucher_balance,
    20000,
  );
  assert.equal(
    JSON.parse((await f.backup.settings()).last_backup).fileName,
    "mine.json",
  );
  await f.backup.restore(recovery, async () => "second.json");
  assert.equal((await f.detail()).customer.voucher_balance, 80000);
  assert.equal((await f.backup.settings()).recovery_file, "second.json");
});

test("거래 도중 요청한 백업은 커밋 완료 후 일관된 잔액을 저장한다", async (t) => {
  const f = await fixture(t);
  const top = await f.topUp();
  const pending = f.returns(top, "TOP_UP_REFUND", 30000, "CARD", 100000);
  const result = f.backup.create();
  await pending;
  const preview = await f.backup.inspect((await result).text);
  assert.equal(preview.voucherBalance, 70000);
});

test("v3 원장을 최신 버전으로 마이그레이션하며 동시간 거래 순서·잔액·외래키를 보존한다", async (t) => {
  const db = connection();
  t.after(() => db.raw.close());
  db.raw.exec("PRAGMA foreign_keys=OFF; BEGIN;");
  db.raw.exec(schema);
  db.raw.exec(upgradeToV2);
  db.raw.exec(upgradeToV3);
  db.raw.exec("PRAGMA user_version=3; COMMIT; PRAGMA foreign_keys=ON;");
  const c = randomUUID(),
    a = randomUUID(),
    b = randomUUID(),
    at = "2026-11-16T03:00:00.000Z";
  db.raw
    .prepare(
      "INSERT INTO customers(id,name,voucher_balance,created_at,updated_at) VALUES (?,?,?,?,?)",
    )
    .run(c, "기존", 150000, at, at);
  const insert = db.raw.prepare(
    "INSERT INTO voucher_ledger(id,customer_id,entry_type,amount,balance_after,top_up_payment_method,occurred_at,created_at,updated_at) VALUES (?,?,'TOP_UP',?,?,'CARD',?,?,?)",
  );
  insert.run(a, c, 100000, 100000, at, at, at);
  insert.run(b, c, 50000, 150000, at, at, at);
  await migrateDatabase(db);
  assert.equal(
    db.raw.prepare("PRAGMA user_version").get().user_version,
    DATABASE_VERSION,
  );
  assert.deepEqual(
    db.raw
      .prepare("SELECT id,sequence FROM voucher_ledger ORDER BY sequence")
      .all()
      .map((v) => [v.id, v.sequence]),
    [
      [a, 1],
      [b, 2],
    ],
  );
  assert.equal(db.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  const service = new SalonService(
    new SerializedUnitOfWork(db),
    randomUUID,
    () => at,
  );
  await service.returnVoucher(
    c,
    a,
    "TOP_UP_VOID",
    100000,
    "CARD",
    "입력 오류",
    100000,
  );
  assert.equal(
    (await service.customerDetail(c)).customer.voucher_balance,
    50000,
  );
});
