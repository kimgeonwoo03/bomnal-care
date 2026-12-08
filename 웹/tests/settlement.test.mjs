import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SalonService } from "../src/application/SalonService.ts";
import { schema } from "../src/infrastructure/database/schema.ts";
import {
  migrateDatabase,
  DATABASE_VERSION,
  upgradeToV2,
} from "../src/infrastructure/database/migrateDatabase.ts";
import {
  calendarCells,
  shiftMonth,
  calendarWindow,
} from "../src/presentation/calendar.ts";
import { SerializedUnitOfWork } from "../src/infrastructure/database/SqliteSalonRepository.ts";
import { validateMenuRows } from "../src/application/menuImport.ts";
import { readMenuWorkbook } from "../src/infrastructure/import/readMenuWorkbook.ts";
import { reservationTiming } from "../src/presentation/reservationTiming.ts";
import {
  spinnerTime,
  spinnerTimeLabel,
  suggestedSpinnerDuration,
  TimeSpinnerDraft,
} from "../src/presentation/timeSpinner.ts";
import {
  bookingsByDay,
  remainingBookingTotal,
  bookingTimeRange,
  dayScheduleRange,
} from "../src/presentation/bookingCalendar.ts";
import {
  matchesCustomer,
  DuplicatePhoneError,
  formatPhone,
} from "../src/domain/customerContact.ts";
import { categoryForLabels } from "../src/domain/menuCategory.ts";

function connection(path = ":memory:") {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys=ON");
  return {
    raw: db,
    async execAsync(sql) {
      db.exec(sql);
    },
    async runAsync(sql, ...args) {
      const r = db.prepare(sql).run(...args);
      return { changes: Number(r.changes) };
    },
    async getFirstAsync(sql, ...args) {
      return db.prepare(sql).get(...args) ?? null;
    },
    async getAllAsync(sql, ...args) {
      return db.prepare(sql).all(...args);
    },
    async withTransactionAsync(work) {
      db.exec("BEGIN IMMEDIATE");
      try {
        await work();
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
async function fixture(t) {
  const db = connection();
  await migrateDatabase(db);
  t.after(() => db.raw.close());
  let now = new Date(2026, 10, 16, 12).toISOString();
  const service = new SalonService(
    new SerializedUnitOfWork(db),
    randomUUID,
    () => now,
  );
  const customerId = await service.saveCustomer({
    name: "김민지",
    phone: "01012345678",
    memo: "민감성",
    tags: ["단골"],
  });
  const menuId = await service.saveMenu({
    name: "보습 케어",
    category: "BASIC",
    price: 60000,
    duration_minutes: 60,
  });
  const book = (hour = 10, day = 16) =>
    service.createReservation({
      customerId,
      menuIds: [menuId],
      startsAt: new Date(2026, 10, day, hour).toISOString(),
      memo: "",
    });
  return {
    db,
    service,
    customerId,
    menuId,
    book,
    setNow: (value) => {
      now = value;
    },
  };
}
test("전화번호는 저장·수정할 때 하이픈 형식으로 맞추고 중복 번호를 계속 감지한다", async (t) => {
  const f = await fixture(t);
  assert.equal(
    (await f.service.customerDetail(f.customerId)).customer.phone,
    "010-1234-5678",
  );
  for (const [input, expected] of [
    ["021234567", "02-123-4567"],
    ["0212345678", "02-1234-5678"],
    ["0311234567", "031-123-4567"],
    ["15881234", "1588-1234"],
    ["", ""],
    ["+82 10 1234 5678", "+82 10 1234 5678"],
  ])
    assert.equal(formatPhone(input), expected);
  const input = { name: "고객 수정", phone: "01099998888", memo: "", tags: [] };
  await f.service.saveCustomer({ ...input, id: f.customerId });
  assert.equal(
    (await f.service.customerDetail(f.customerId)).customer.phone,
    "010-9999-8888",
  );
  await assert.rejects(
    f.service.saveCustomer({ ...input, name: "중복", phone: "010-9999-8888" }),
    DuplicatePhoneError,
  );
});

test("시술 없이 고객·시간만 예약하고 수정하거나 정산 중 시술을 추가할 수 있다", async (t) => {
  const f = await fixture(t);
  const id = await f.service.createReservation({
    customerId: f.customerId,
    menuIds: [],
    startsAt: new Date(2026, 10, 16, 10).toISOString(),
    endsAt: new Date(2026, 10, 16, 11, 30).toISOString(),
    memo: "상담 후 결정",
  });
  let d = await f.service.settlementDetail(id);
  assert.equal(d.items.length, 0);
  assert.equal(d.reservation.status, "PENDING");
  await assert.rejects(f.service.settle(id, "CARD", ""), /시술을 하나 이상/);
  assert.deepEqual(await f.service.settlementDetail(id), d);
  await f.service.updateReservation(id, {
    customerId: f.customerId,
    menuIds: [],
    startsAt: d.reservation.starts_at,
    endsAt: d.reservation.ends_at,
    memo: "시간 확보",
    reason: "메모 수정",
    expectedVersion: d.reservation.version,
  });
  await assert.rejects(f.book(), /겹칩니다/);
  await f.service.settle(id, "CARD", "현장 선택", [f.menuId]);
  d = await f.service.settlementDetail(id);
  assert.equal(d.items.length, 1);
  assert.equal(d.reservation.status, "PAID");
  assert.equal(d.receivedAmount, 60000);
});

test("복수 카테고리는 입력 순서와 직접·엑셀 경로에 관계없이 같은 우선순위로 저장한다", async (t) => {
  const f = await fixture(t);
  const labels = ["기본 케어", "프리미엄 관리"];
  const rows = validateMenuRows([
    ["시술명", "카테고리", "가격"],
    ["엑셀 정순", labels.join("|"), 30000],
    ["엑셀 역순", [...labels].reverse().join("|"), 30000],
    ["옵션 우선", "프리미엄|추가 옵션|기본 케어", 10000],
  ]);
  assert.ok(rows.every((row) => !row.errors.length));
  await f.service.importMenus(rows);
  const direct = await f.service.saveMenu({
    name: "직접",
    category: categoryForLabels(labels),
    categories: labels,
    price: 30000,
    duration_minutes: 60,
  });
  const conflicting = await f.service.saveMenu({
    name: "중복 정의",
    category: "BASIC",
    categories: labels,
    price: 30000,
    duration_minutes: 60,
  });
  const menus = await f.service.menus();
  for (const name of ["엑셀 정순", "엑셀 역순", "직접", "중복 정의"])
    assert.equal(menus.find((m) => m.name === name).category, "PREMIUM");
  assert.equal(menus.find((m) => m.name === "옵션 우선").category, "ADD_ON");
  assert.equal(
    menus.find((m) => m.id === direct).category,
    menus.find((m) => m.id === conflicting).category,
  );
});

test("사용자 카테고리는 기존 분류를 보존하고 엑셀의 알 수 없는 분류명은 오류로 표시한다", async (t) => {
  const f = await fixture(t);
  const id = await f.service.saveMenu({
    name: "웨딩",
    category: "PREMIUM",
    categories: ["웨딩 패키지"],
    price: 30000,
    duration_minutes: 60,
  });
  const old = (await f.service.menus()).find((m) => m.id === id);
  await f.service.saveMenu({
    id,
    name: "웨딩 수정",
    category: categoryForLabels(JSON.parse(old.categories_json), old.category),
    categories: JSON.parse(old.categories_json),
    price: 40000,
    duration_minutes: 60,
  });
  assert.equal(
    (await f.service.menus()).find((m) => m.id === id).category,
    "PREMIUM",
  );
  for (const label of ["toString", "constructor", "없는 분류"]) {
    const row = validateMenuRows([
      ["시술명", "카테고리", "가격"],
      ["잘못된 행", label, 10000],
    ])[0];
    assert.ok(row.errors.includes("카테고리 오류"));
  }
});

test("예약 상세의 원 시술 합계·환불 후 청구·실수납·미수는 정정·부분 회수 뒤에도 일치한다", async (t) => {
  const f = await fixture(t),
    id = await f.book();
  let d = await f.service.settlementDetail(id);
  assert.deepEqual(
    [d.subtotal, d.chargeAmount, d.receivedAmount, d.outstanding],
    [60000, 60000, 0, 0],
  );
  await f.service.settle(id, "CARD", "");
  d = await f.service.settlementDetail(id);
  await f.service.reversePayment(
    id,
    d.payments[0].id,
    "REFUND",
    10000,
    "부분 환불",
    d.settlement.id,
  );
  d = await f.service.settlementDetail(id);
  assert.deepEqual(
    [d.subtotal, d.chargeAmount, d.receivedAmount, d.outstanding],
    [60000, 50000, 50000, 0],
  );
  await f.service.reversePayment(
    id,
    d.payments[0].id,
    "PAYMENT_VOID",
    50000,
    "결제 취소",
    d.settlement.id,
  );
  await f.service.payReceivable(id, 20000, "CASH");
  d = await f.service.settlementDetail(id);
  assert.deepEqual(
    [d.subtotal, d.chargeAmount, d.receivedAmount, d.outstanding],
    [60000, 50000, 20000, 30000],
  );
  const list = await f.service.bookings(
    new Date(2026, 10, 1).toISOString(),
    new Date(2026, 11, 1).toISOString(),
  );
  assert.equal(list[0].total_amount, d.chargeAmount);
  assert.equal(list[0].outstanding, d.outstanding);
  await f.service.correctSettlement(id, d.settlement.id, {
    amount: 45000,
    method: "CARD",
    memo: "",
    reason: "금액 정정",
  });
  d = await f.service.settlementDetail(id);
  assert.deepEqual(
    [d.subtotal, d.chargeAmount, d.receivedAmount, d.outstanding],
    [60000, 45000, 45000, 0],
  );
});

test("예약 가능 시간은 서로 다른 시간대 표기도 실제 시각으로 비교한다", async (t) => {
  const f = await fixture(t);
  await f.service.createReservation({
    customerId: f.customerId,
    menuIds: [f.menuId],
    startsAt: "2026-11-16T03:00:00.000Z",
    durationMinutes: 60,
    memo: "",
  });
  assert.equal(
    await f.service.availability(
      "2026-11-16T10:00:00+09:00",
      "2026-11-16T02:00:00Z",
    ),
    true,
  );
  assert.equal(
    await f.service.availability(
      "2026-11-16T11:30:00+09:00",
      "2026-11-16T13:00:00+09:00",
    ),
    false,
  );
  assert.equal(
    await f.service.availability(
      "2026-11-16T13:00:00+09:00",
      "2026-11-16T05:00:00Z",
    ),
    true,
  );
  assert.equal(
    await f.service.availability("invalid", "2026-11-16T05:00:00Z"),
    false,
  );
});

test("엑셀 가격에서 통화기호·구분자만 입력한 값은 거부하고 명시적인 0원은 허용한다", () => {
  const header = ["시술명", "카테고리", "가격"];
  for (const price of ["", "원", "₩", ",", "₩ 원", "1e4", "0x10"]) {
    const row = validateMenuRows([header, ["관리", "기본 케어", price]])[0];
    assert.ok(
      row.errors.some((error) => error.includes("가격")),
      price,
    );
  }
  for (const [price, expected] of [
    ["0", 0],
    ["0원", 0],
    ["₩ 60,000 원", 60000],
    [60000, 60000],
  ]) {
    const row = validateMenuRows([header, ["관리", "기본 케어", price]])[0];
    assert.deepEqual(row.errors, []);
    assert.equal(row.price, expected);
  }
});

test("실제 CSV 파일에서 원문·행 번호를 보존하고 잘못된 가격과 잘린 시트를 거부한다", () => {
  const csv =
    '시술명,카테고리,가격\n001,기본 케어,1e3\n\n002,기본 케어,"₩ 60,000 원"';
  const rows = readMenuWorkbook(csv);
  assert.deepEqual(
    rows.map((r) => [r.name, r.row]),
    [
      ["001", 2],
      ["002", 4],
    ],
  );
  assert.ok(rows[0].errors.some((e) => e.includes("가격")));
  assert.equal(rows[1].price, 60000);
  assert.deepEqual(rows[1].errors, []);
  assert.throws(
    () => readMenuWorkbook(csv + "\n".repeat(1100) + "끝,기본 케어,100"),
    /1,000/,
  );
  const xlsx = XLSX.write(XLSX.read(csv, { type: "string", raw: true }), {
    type: "array",
    bookType: "xlsx",
  });
  assert.deepEqual(readMenuWorkbook(xlsx), rows);
});

test("정산 한도를 넘는 예약 등록·시술 추가는 예약과 변경 이력까지 되돌린다", async (t) => {
  const f = await fixture(t);
  const high = await f.service.saveMenu({
    name: "패키지",
    category: "BASIC",
    duration_minutes: 5,
    price: 1_000_000_000_000,
  });
  const startsAt = new Date(2026, 10, 16, 10).toISOString();
  const menuIds = [f.menuId, high];
  await assert.rejects(
    f.service.createReservation({
      customerId: f.customerId,
      startsAt,
      menuIds,
      memo: "",
    }),
    /1조/,
  );
  const id = await f.book();
  const d = await f.service.settlementDetail(id);
  await assert.rejects(
    f.service.updateReservation(id, {
      customerId: f.customerId,
      startsAt,
      endsAt: d.reservation.ends_at,
      menuIds,
      memo: "",
      reason: "시술 추가",
      expectedVersion: d.reservation.version,
    }),
    /1조/,
  );
  const after = await f.service.settlementDetail(id);
  assert.deepEqual(after, d);
});

test("무료 시술의 금액권 정산은 차액 미수 예정이어도 미수가 아닌 결제완료로 기록한다", async (t) => {
  const f = await fixture(t);
  const free = await f.service.saveMenu({
    name: "무료 상담",
    category: "BASIC",
    price: 0,
    duration_minutes: 30,
  });
  const id = await f.service.createReservation({
    customerId: f.customerId,
    menuIds: [free],
    startsAt: new Date(2026, 10, 16, 10).toISOString(),
    voucherFirst: true,
    remainderMethod: "UNPAID",
    memo: "",
  });
  await f.service.settle(id, "VOUCHER", "", [], { remainderMethod: "UNPAID" });
  const d = await f.service.settlementDetail(id);
  assert.equal(d.reservation.status, "PAID");
  assert.equal(d.settlement.initial_payment_method, "VOUCHER");
  assert.equal(d.outstanding, 0);
  assert.equal(d.customer.unpaid_balance, 0);
  assert.equal(d.payments.length, 0);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 0);
});

test("금액권 충전과 결제: 잔액·원장·예약·시술 메모가 함께 반영된다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 100000, "CARD");
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "진정 앰플 사용");
  const detail = await f.service.customerDetail(f.customerId);
  assert.equal(detail.customer.voucher_balance, 40000);
  assert.equal(detail.bookings[0].status, "PAID");
  assert.equal(detail.bookings[0].treatment_memo, "진정 앰플 사용");
  assert.equal(detail.ledger.length, 2);
  const report = await f.service.monthlyReport(2026, 11);
  assert.equal(report.total, 60000);
  assert.equal(report.methods[0].amount, 60000);
  assert.equal(report.methods[0].method, "VOUCHER");
});
test("잔액 부족 시 정산·예약·고객 잔액·원장을 모두 롤백한다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 10000, "CASH");
  const id = await f.book();
  await assert.rejects(() => f.service.settle(id, "VOUCHER", ""), /잔액/);
  const detail = await f.service.customerDetail(f.customerId);
  assert.equal(detail.customer.voucher_balance, 10000);
  assert.equal(detail.bookings[0].status, "PENDING");
  assert.equal(detail.ledger.length, 1);
  assert.equal(
    f.db.raw.prepare("SELECT COUNT(*) n FROM settlements").get().n,
    0,
  );
  assert.equal(f.db.raw.prepare("SELECT COUNT(*) n FROM payments").get().n, 0);
});
test("원장 INSERT가 실패해도 앞서 변경한 금액권 잔액과 결제가 롤백된다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 100000, "CARD");
  const id = await f.book();
  f.db.raw.exec(
    "CREATE TRIGGER fail_ledger BEFORE INSERT ON voucher_ledger BEGIN SELECT RAISE(ABORT, 'forced failure'); END",
  );
  await assert.rejects(
    () => f.service.settle(id, "VOUCHER", ""),
    /forced failure/,
  );
  const detail = await f.service.customerDetail(f.customerId);
  assert.equal(detail.customer.voucher_balance, 100000);
  assert.equal(detail.bookings[0].status, "PENDING");
  assert.equal(f.db.raw.prepare("SELECT COUNT(*) n FROM payments").get().n, 0);
});
test("동시에 두 번 누른 정산은 한 번만 성공한다", async (t) => {
  const f = await fixture(t);
  const id = await f.book();
  const results = await Promise.allSettled([
    f.service.settle(id, "CARD", ""),
    f.service.settle(id, "CASH", ""),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(f.db.raw.prepare("SELECT COUNT(*) n FROM payments").get().n, 1);
});
test("미수 부분 결제·초과 결제 방지·다음 달 완납과 월별 집계", async (t) => {
  const f = await fixture(t);
  const id = await f.book();
  await f.service.settle(id, "UNPAID", "다음 달 결제");
  await f.service.payReceivable(id, 20000, "CASH");
  assert.equal(
    (await f.service.customerDetail(f.customerId)).customer.unpaid_balance,
    40000,
  );
  await assert.rejects(
    () => f.service.payReceivable(id, 40001, "CARD"),
    /남은 미수금/,
  );
  const nov = await f.service.monthlyReport(2026, 11);
  assert.equal(nov.total, 0);
  assert.equal(nov.incurred, 60000);
  f.setNow(new Date(2026, 11, 2, 12).toISOString());
  await f.service.payReceivable(id, 40000, "CARD");
  const detail = await f.service.customerDetail(f.customerId);
  assert.equal(detail.customer.unpaid_balance, 0);
  assert.equal(detail.bookings[0].status, "PAID");
  const dec = await f.service.monthlyReport(2026, 12);
  assert.equal(dec.total, 60000);
  assert.equal(dec.count, 1);
  assert.equal(
    dec.methods.reduce((n, m) => n + m.amount, 0),
    dec.total,
  );
  assert.equal(
    dec.weeks.reduce((n, w) => n + w.amount, 0),
    dec.total,
  );
  assert.equal(dec.incurred, 0);
  assert.equal(dec.debtors.length, 0);
  assert.equal((await f.service.monthlyReport(2026, 11)).incurred, 60000);
});
test("미수금을 금액권으로 회수할 때 두 잔액과 원장을 함께 변경한다", async (t) => {
  const f = await fixture(t);
  const id = await f.book();
  await f.service.settle(id, "UNPAID", "");
  await f.service.topUp(f.customerId, 100000, "TRANSFER");
  await f.service.payReceivable(id, 60000, "VOUCHER");
  const d = await f.service.customerDetail(f.customerId);
  assert.equal(d.customer.voucher_balance, 40000);
  assert.equal(d.customer.unpaid_balance, 0);
  assert.equal(d.ledger.length, 2);
});
test("메뉴 가격 변경·소프트 삭제 후에도 예약 스냅샷을 유지한다", async (t) => {
  const f = await fixture(t);
  const id = await f.book();
  await f.service.saveMenu({
    id: f.menuId,
    name: "새 시술명",
    category: "PREMIUM",
    price: 90000,
    duration_minutes: 90,
  });
  await f.service.archiveMenu(f.menuId);
  await f.service.settle(id, "CARD", "");
  const d = await f.service.customerDetail(f.customerId);
  assert.equal(d.bookings[0].total_amount, 60000);
  assert.equal(d.bookings[0].treatment_names, "보습 케어");
  assert.equal((await f.service.menus()).length, 0);
});
test("현장 옵션도 스냅샷 저장하며 실패 시 옵션 추가까지 롤백한다", async (t) => {
  const f = await fixture(t);
  const option = await f.service.saveMenu({
    name: "앰플",
    category: "ADD_ON",
    price: 20000,
    duration_minutes: 10,
  });
  const id = await f.book();
  await assert.rejects(() => f.service.settle(id, "VOUCHER", "", [option]));
  assert.equal((await f.service.settlementDetail(id)).items.length, 1);
  await f.service.settle(id, "CARD", "옵션 추가", [option]);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 80000);
});
test("예약 겹침을 막고 맞닿은 시간은 허용한다", async (t) => {
  const f = await fixture(t);
  await f.book(10);
  await assert.rejects(() => f.book(10), /겹칩니다/);
  await f.book(11);
  assert.equal(
    (await f.service.customerDetail(f.customerId)).bookings.length,
    2,
  );
});
test("유효하지 않은 금액·빈 고객명은 DB에 쓰지 않는다", async (t) => {
  const f = await fixture(t);
  await assert.rejects(async () => f.service.topUp(f.customerId, -1, "CASH"));
  await assert.rejects(async () => f.service.topUp(f.customerId, 0.5, "CARD"));
  await assert.rejects(() =>
    f.service.saveCustomer({ name: " ", phone: "", memo: "", tags: [] }),
  );
  assert.equal(
    (await f.service.customerDetail(f.customerId)).customer.voucher_balance,
    0,
  );
});
test("무료 시술은 결제 없이 PAID로 기록되며 매출은 0원이다", async (t) => {
  const f = await fixture(t);
  const free = await f.service.saveMenu({
    name: "무료 상담",
    category: "BASIC",
    price: 0,
    duration_minutes: 10,
  });
  const id = await f.service.createReservation({
    customerId: f.customerId,
    menuIds: [free],
    startsAt: new Date(2026, 10, 16, 15).toISOString(),
    memo: "",
  });
  await f.service.settle(id, "CASH", "");
  assert.equal(
    (await f.service.customerDetail(f.customerId)).bookings[0].status,
    "PAID",
  );
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 0);
});
test("일괄 등록은 전부 성공하거나 전부 롤백한다", async (t) => {
  const f = await fixture(t);
  f.db.raw.exec(
    "CREATE TRIGGER fail_menu BEFORE INSERT ON treatment_menus WHEN NEW.name='실패' BEGIN SELECT RAISE(ABORT, 'import failure'); END",
  );
  await assert.rejects(
    () =>
      f.service.importMenus([
        { name: "성공", category: "BASIC", price: 10000, duration_minutes: 30 },
        { name: "실패", category: "BASIC", price: 20000, duration_minutes: 30 },
      ]),
    /import failure/,
  );
  assert.equal((await f.service.menus()).length, 1);
});
test("엑셀 미리보기 검증: 열 누락·중복·가격·카테고리 오류를 표시한다", () => {
  assert.throws(() => validateMenuRows([["시술명"], ["테스트"]]), /필수 열/);
  const rows = validateMenuRows(
    [
      ["시술명", "카테고리", "소요시간(분)", "가격(원)"],
      ["케어", "기본 케어", 60, "60,000"],
      ["케어", "잘못된 값", 0, -1],
      ["기존", "추가 옵션", 10, 0],
    ],
    ["기존"],
  );
  assert.equal(rows[0].price, 60000);
  assert.ok(rows[0].errors.includes("파일 안의 시술명 중복"));
  assert.equal(rows[1].errors.length, 4);
  assert.ok(rows[2].errors.includes("기존 시술명과 중복"));
});
test("DB 외래키를 유지하고 파일 재개방 후 기록을 보존한다", async () => {
  const folder = mkdtempSync(join(tmpdir(), "salon-db-"));
  let first;
  try {
    const file = join(folder, "salon.db");
    first = connection(file);
    await migrateDatabase(first);
    const service = new SalonService(
      new SerializedUnitOfWork(first),
      randomUUID,
      () => new Date().toISOString(),
    );
    const id = await service.saveCustomer({
      name: "저장 확인",
      phone: "",
      memo: "",
      tags: [],
    });
    await assert.rejects(
      () =>
        first.runAsync(
          "INSERT INTO reservations (id,customer_id,starts_at,ends_at,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
          randomUUID(),
          "missing",
          "2026-11-16T00:00:00.000Z",
          "2026-11-16T01:00:00.000Z",
          "PENDING",
          "now",
          "now",
        ),
      /FOREIGN KEY/,
    );
    first.raw.close();
    first = undefined;
    const reopened = connection(file);
    try {
      assert.equal(
        reopened.raw.prepare("SELECT name FROM customers WHERE id=?").get(id)
          .name,
        "저장 확인",
      );
    } finally {
      reopened.raw.close();
    }
  } finally {
    first?.raw.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test("한글 엑셀과 UTF-8 CSV를 실제 파서로 읽고 등록용 행으로 검증한다", () => {
  const csv = readFileSync(
    new URL("../examples/시술메뉴_샘플.csv", import.meta.url),
    "utf8",
  );
  const fromCSV = XLSX.read(csv, { type: "string" });
  const csvRows = XLSX.utils.sheet_to_json(
    fromCSV.Sheets[fromCSV.SheetNames[0]],
    { header: 1, defval: "", blankrows: false },
  );
  const result = validateMenuRows(csvRows);
  assert.equal(result.length, 3);
  assert.ok(result.every((r) => r.errors.length === 0));
  assert.equal(result[0].name, "기본 보습 진정 케어");
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet(csvRows),
    "시술메뉴",
  );
  const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "buffer" });
  const parsed = XLSX.read(bytes, { type: "array" });
  const rows = XLSX.utils.sheet_to_json(parsed.Sheets[parsed.SheetNames[0]], {
    header: 1,
    defval: "",
    blankrows: false,
  });
  assert.deepEqual(validateMenuRows(rows), result);
});

test("기기 현지 시간 월 경계와 5주차 매출을 정확히 구분한다", async (t) => {
  const f = await fixture(t);
  const first = await f.book(10, 29);
  const second = await f.book(11, 29);
  f.setNow(new Date(2026, 10, 30, 23, 59, 59).toISOString());
  await f.service.settle(first, "CARD", "");
  f.setNow(new Date(2026, 11, 1, 0, 0, 0).toISOString());
  await f.service.settle(second, "TRANSFER", "");
  const nov = await f.service.monthlyReport(2026, 11);
  const dec = await f.service.monthlyReport(2026, 12);
  assert.equal(nov.total, 60000);
  assert.equal(nov.weeks[4].amount, 60000);
  assert.equal(dec.total, 60000);
  assert.equal(dec.weeks[0].amount, 60000);
});

test("거래 중간에 요청한 조회는 롤백이 끝난 뒤의 잔액을 읽는다", async (t) => {
  const f = await fixture(t);
  const uow = new SerializedUnitOfWork(f.db);
  const write = uow.transaction(async (r) => {
    await r.changeBalances(f.customerId, 50000, 0, new Date().toISOString());
    await new Promise((resolve) => setTimeout(resolve, 10));
    throw new Error("rollback");
  });
  const read = uow.read((r) => r.customer(f.customerId));
  await assert.rejects(() => write, /rollback/);
  assert.equal((await read).voucher_balance, 0);
});

test("금액권과 카드 차액을 두 결제로 원자적으로 정산하고 매출을 합산한다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 40000, "CARD");
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "복합 결제", [], {
    remainderMethod: "CARD",
  });
  const detail = await f.service.customerDetail(f.customerId);
  assert.equal(detail.customer.voucher_balance, 0);
  assert.equal(detail.bookings[0].status, "PAID");
  const report = await f.service.monthlyReport(2026, 11);
  assert.equal(report.total, 60000);
  assert.equal(
    report.methods.find((m) => m.method === "VOUCHER").amount,
    40000,
  );
  assert.equal(report.methods.find((m) => m.method === "CARD").amount, 20000);
  assert.equal(
    (await f.service.settlementDetail(id)).settlement.initial_payment_method,
    "MIXED",
  );
  assert.equal(f.db.raw.prepare("SELECT COUNT(*) n FROM payments").get().n, 2);
});
test("금액권을 사용하고 차액만 미수로 남겼다가 다음 달 회수한다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 40000, "CASH");
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "차액 미수", [], {
    remainderMethod: "UNPAID",
  });
  const detail = await f.service.customerDetail(f.customerId);
  assert.equal(detail.customer.voucher_balance, 0);
  assert.equal(detail.customer.unpaid_balance, 20000);
  assert.equal(detail.bookings[0].outstanding, 20000);
  assert.equal(detail.bookings[0].status, "UNPAID");
  const nov = await f.service.monthlyReport(2026, 11);
  assert.equal(nov.incurred, 20000);
  assert.equal(nov.total, 0);
  f.setNow(new Date(2026, 11, 1, 12).toISOString());
  await f.service.payReceivable(id, 20000, "TRANSFER");
  const dec = await f.service.monthlyReport(2026, 12);
  assert.equal(dec.total, 60000);
  assert.equal(
    dec.methods.reduce((n, m) => n + m.amount, 0),
    60000,
  );
  assert.equal(
    (await f.service.customerDetail(f.customerId)).customer.unpaid_balance,
    0,
  );
});
test("차액 결제 실패 시 앞선 금액권 차감과 원장까지 롤백한다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 40000, "CASH");
  const id = await f.book();
  f.db.raw.exec(
    "CREATE TRIGGER fail_card BEFORE INSERT ON payments WHEN NEW.payment_method='CARD' BEGIN SELECT RAISE(ABORT, 'card failure'); END",
  );
  await assert.rejects(
    () => f.service.settle(id, "VOUCHER", "", [], { remainderMethod: "CARD" }),
    /card failure/,
  );
  const detail = await f.service.customerDetail(f.customerId);
  assert.equal(detail.customer.voucher_balance, 40000);
  assert.equal(detail.ledger.length, 1);
  assert.equal(detail.bookings[0].status, "PENDING");
  assert.equal(f.db.raw.prepare("SELECT COUNT(*) n FROM payments").get().n, 0);
});
test("예약에서 지정한 종료 시간과 결제 예정만 저장하고 잔액은 차감하지 않는다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 40000, "CASH");
  const startsAt = new Date(2026, 10, 17, 16).toISOString();
  const endsAt = new Date(2026, 10, 17, 17, 30).toISOString();
  await f.service.createReservation({
    customerId: f.customerId,
    menuIds: [f.menuId],
    startsAt,
    endsAt,
    voucherFirst: true,
    remainderMethod: "CARD",
    memo: "",
  });
  const detail = await f.service.customerDetail(f.customerId);
  assert.equal(detail.customer.voucher_balance, 40000);
  assert.equal(detail.ledger.length, 1);
  assert.equal(detail.bookings[0].ends_at, endsAt);
  assert.equal(detail.bookings[0].voucher_first, 1);
  assert.equal(detail.bookings[0].remainder_payment_method, "CARD");
  assert.equal(detail.bookings[0].status, "PENDING");
  await assert.rejects(
    () =>
      f.service.createReservation({
        customerId: f.customerId,
        menuIds: [f.menuId],
        startsAt,
        endsAt: startsAt,
        memo: "",
      }),
    /소요시간/,
  );
});
test("메뉴의 다중 카테고리·설명·태그·노출·시그니처·추천 옵션을 보존한다", async (t) => {
  const f = await fixture(t);
  const option = await f.service.saveMenu({
    name: "추천 앰플",
    category: "ADD_ON",
    price: 20000,
    duration_minutes: 10,
  });
  await f.service.saveMenu({
    id: f.menuId,
    name: "보습 케어",
    category: "PREMIUM",
    price: 60000,
    duration_minutes: 90,
    categories: ["프리미엄 관리", "스페셜 윤곽"],
    description: "피부 상태에 맞춘 케어",
    tags: ["탄력", "수분"],
    visible: false,
    signature: true,
    recommendedOptionIds: [option],
  });
  const menu = (await f.service.menus()).find((m) => m.id === f.menuId);
  assert.deepEqual(JSON.parse(menu.categories_json), [
    "프리미엄 관리",
    "스페셜 윤곽",
  ]);
  assert.equal(menu.description, "피부 상태에 맞춘 케어");
  assert.equal(menu.is_visible, 0);
  assert.equal(menu.is_signature, 1);
  assert.deepEqual(menu.recommended_option_ids, [option]);
  const id = await f.book();
  assert.equal(
    (await f.service.settlementDetail(id)).items[0].duration_minutes_snapshot,
    90,
  );
  await assert.rejects(
    async () =>
      f.service.saveMenu({
        id: f.menuId,
        name: "보습",
        category: "BASIC",
        price: 60000,
        duration_minutes: 90,
        recommendedOptionIds: [f.menuId],
      }),
    /추천 옵션/,
  );
  await f.service.archiveMenu(option);
  assert.deepEqual(
    (await f.service.menus()).find((m) => m.id === f.menuId)
      .recommended_option_ids,
    [],
  );
});
test("월간 달력은 윤년·월 경계·6주 달력을 처리한다", () => {
  const leap = calendarCells("2028-02-01");
  assert.ok(leap.includes("2028-02-29"));
  assert.equal(leap.length % 7, 0);
  assert.equal(new Date(`${leap[0]}T00:00:00`).getDay(), 0);
  assert.equal(calendarCells("2026-08-01").length, 42);
  assert.equal(shiftMonth("2026-01-31", 1), "2026-02-28");
  assert.equal(shiftMonth("2026-12-31", 1), "2027-01-31");
  const range = calendarWindow("2026-11");
  assert.ok(range.from < new Date(2026, 10, 1).toISOString());
  assert.ok(range.until > new Date(2026, 11, 1).toISOString());
});
test("시술명·가격 두 열만으로 파일을 가져와 저장하고 예약·정산에 사용한다", async (t) => {
  const f = await fixture(t);
  const rows = readMenuWorkbook("시술명,가격(원)\n간편 관리,45000");
  assert.deepEqual(rows[0].errors, []);
  await f.service.importMenus(rows);
  const menu = (await f.service.menus()).find((m) => m.name === "간편 관리");
  const id = await f.service.createReservation({
    customerId: f.customerId,
    menuIds: [menu.id],
    startsAt: new Date(2026, 10, 16, 10).toISOString(),
    endsAt: new Date(2026, 10, 16, 11).toISOString(),
    memo: "",
  });
  await f.service.settle(id, "CARD", "");
  await f.service.saveMenu({
    id: menu.id,
    name: "간편 관리 수정",
    category: menu.category,
    duration_minutes: menu.duration_minutes,
    price: 50000,
    description: "원장 메모",
  });
  const detail = await f.service.settlementDetail(id);
  assert.equal(detail.items[0].treatment_name_snapshot, "간편 관리");
  assert.equal(detail.receivedAmount, 45000);
});

test("추천시간 없는 CSV와 다중 카테고리도 미리보기에서 검증한다", () => {
  const rows = validateMenuRows([
    ["시술명", "카테고리", "가격(원)"],
    ["리프팅", "프리미엄 관리|스페셜 윤곽", 90000],
  ]);
  assert.equal(rows[0].duration_minutes, 60);
  assert.equal(rows[0].errors.length, 0);
  assert.deepEqual(rows[0].categories, ["프리미엄 관리", "스페셜 윤곽"]);
});

function legacyFixture() {
  const db = connection();
  db.raw.exec(schema);
  db.raw.exec("PRAGMA user_version=1");
  const customer = randomUUID(),
    menu = randomUUID(),
    booking = randomUUID(),
    settlement = randomUUID(),
    payment = randomUUID();
  const now = new Date(2026, 10, 16, 12).toISOString();
  db.raw
    .prepare(
      "INSERT INTO customers(id,name,voucher_balance,created_at,updated_at) VALUES (?,?,?,?,?)",
    )
    .run(customer, "이전 고객", 40000, now, now);
  db.raw
    .prepare(
      "INSERT INTO treatment_menus(id,name,category,duration_minutes,price,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
    )
    .run(menu, "이전 시술", "BASIC", 60, 60000, now, now);
  db.raw
    .prepare(
      "INSERT INTO reservations(id,customer_id,starts_at,ends_at,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
    )
    .run(
      booking,
      customer,
      new Date(2026, 10, 16, 10).toISOString(),
      new Date(2026, 10, 16, 11).toISOString(),
      "PAID",
      now,
      now,
    );
  db.raw
    .prepare(
      "INSERT INTO reservation_items(id,reservation_id,treatment_menu_id,treatment_name_snapshot,unit_price_snapshot,duration_minutes_snapshot,category_snapshot,quantity,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    )
    .run(
      randomUUID(),
      booking,
      menu,
      "이전 시술",
      60000,
      60,
      "BASIC",
      1,
      now,
      now,
    );
  db.raw
    .prepare(
      "INSERT INTO settlements(id,reservation_id,total_amount,initial_payment_method,unpaid_incurred_amount,settled_at,fully_paid_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
    )
    .run(settlement, booking, 60000, "VOUCHER", 0, now, now, now, now);
  db.raw
    .prepare(
      "INSERT INTO payments(id,settlement_id,payment_method,payment_purpose,amount,paid_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)",
    )
    .run(payment, settlement, "VOUCHER", "INITIAL", 60000, now, now, now);
  db.raw
    .prepare(
      "INSERT INTO voucher_ledger(id,customer_id,payment_id,entry_type,amount,balance_after,occurred_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
    )
    .run(
      randomUUID(),
      customer,
      payment,
      "DEDUCT",
      60000,
      40000,
      now,
      now,
      now,
    );
  return { db, customer, menu, booking, settlement };
}
test("v1 데이터·잔액·결제·원장·FK를 보존해 최신 버전으로 업데이트하고 재실행도 안전하다", async (t) => {
  const f = legacyFixture();
  t.after(() => f.db.raw.close());
  const before = { ...f.db.raw.prepare("SELECT * FROM settlements").get() };
  await migrateDatabase(f.db);
  await migrateDatabase(f.db);
  const after = f.db.raw.prepare("SELECT * FROM settlements").get();
  for (const key of Object.keys(before)) assert.equal(after[key], before[key]);
  assert.equal(after.state, "ACTIVE");
  assert.equal(
    f.db.raw.prepare("PRAGMA user_version").get().user_version,
    DATABASE_VERSION,
  );
  assert.equal(f.db.raw.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
  assert.equal(f.db.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  const service = new SalonService(
    new SerializedUnitOfWork(f.db),
    randomUUID,
    () => new Date(2026, 10, 16, 12).toISOString(),
  );
  const detail = await service.customerDetail(f.customer);
  assert.equal(detail.customer.voucher_balance, 40000);
  assert.equal(detail.ledger.length, 1);
  assert.equal(detail.bookings[0].total_amount, 60000);
  assert.equal((await service.monthlyReport(2026, 11)).total, 60000);
  assert.deepEqual(JSON.parse((await service.menus())[0].categories_json), [
    "기본 케어",
  ]);
});
test("v1 마이그레이션 중 데이터 오류가 나면 DDL과 버전도 롤백한다", async (t) => {
  const f = legacyFixture();
  t.after(() => f.db.raw.close());
  f.db.raw.exec("PRAGMA foreign_keys=OFF");
  f.db.raw.prepare("UPDATE payments SET settlement_id=?").run("missing");
  f.db.raw.exec("PRAGMA foreign_keys=ON");
  await assert.rejects(() => migrateDatabase(f.db), /기존 데이터/);
  assert.equal(f.db.raw.prepare("PRAGMA user_version").get().user_version, 1);
  assert.equal(f.db.raw.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
  assert.ok(
    !f.db.raw
      .prepare("PRAGMA table_info(treatment_menus)")
      .all()
      .some((c) => c.name === "description"),
  );
  assert.equal(
    f.db.raw.prepare("SELECT COUNT(*) n FROM settlements").get().n,
    1,
  );
});

test("예약 시간 미리보기는 직접 종료 시각·추천 시간·자정 경계를 처리한다", () => {
  const suggested = reservationTiming("2026-11-16", "16:00", 90, null, null);
  assert.equal(suggested.end, "17:30");
  assert.equal(suggested.duration, 90);
  const custom = reservationTiming("2026-11-16", "16:00", 60, "18:00", false);
  assert.equal(custom.duration, 120);
  const overnight = reservationTiming("2026-11-16", "23:30", 90, null, null);
  assert.equal(overnight.end, "01:00");
  assert.equal(overnight.nextDay, true);
  assert.equal(overnight.duration, 90);
  const invalid = reservationTiming("2026-02-30", "10:00", 60, null, null);
  assert.equal(invalid.startAt, "");
  assert.equal(invalid.duration, 0);
});

test("5분 단위 추천 종료는 자정 경계에서도 날짜와 배정 시간을 함께 맞춘다", () => {
  const result = reservationTiming(
    "2026-11-16",
    "23:55",
    suggestedSpinnerDuration(7),
    null,
    null,
  );
  assert.equal(result.end, "00:05");
  assert.equal(result.nextDay, true);
  assert.equal(result.duration, 10);
  const selected = reservationTiming(
    "2026-11-16",
    spinnerTimeLabel(23, 55),
    60,
    spinnerTimeLabel(0, 0),
    true,
  );
  assert.equal(selected.duration, 5);
});

test("기존 분 단위 시간은 스피너 초깃값만 맞추고 원 저장 시각을 보존한다", () => {
  const original = "10:03";
  const draft = spinnerTime(original);
  assert.equal(spinnerTimeLabel(draft.hour, draft.minute), "10:00");
  const unchanged = reservationTiming(
    "2026-11-16",
    original,
    60,
    "11:03",
    false,
  );
  assert.equal(unchanged.duration, 60);
  assert.equal(unchanged.end, "11:03");
  assert.deepEqual(spinnerTime("23:59"), { hour: 23, minute: 55 });
});

const updateInput = (f, d, overrides = {}) => ({
  customerId: f.customerId,
  menuIds: [f.menuId],
  startsAt: d.reservation.starts_at,
  endsAt: d.reservation.ends_at,
  memo: "변경 메모",
  reason: "고객 요청",
  expectedVersion: d.reservation.version,
  ...overrides,
});
test("예약 시간·메모 수정은 기존 스냅샷을 보존하고 자기 자신과 겹치지 않는다", async (t) => {
  const f = await fixture(t),
    id = await f.book();
  const old = await f.service.settlementDetail(id);
  await f.service.saveMenu({
    id: f.menuId,
    name: "새 메뉴",
    category: "BASIC",
    price: 90000,
    duration_minutes: 90,
  });
  await f.service.updateReservation(
    id,
    updateInput(f, old, {
      startsAt: new Date(2026, 10, 16, 12).toISOString(),
      endsAt: new Date(2026, 10, 16, 13, 30).toISOString(),
    }),
  );
  const d = await f.service.settlementDetail(id);
  assert.equal(d.items[0].unit_price_snapshot, 60000);
  assert.equal(d.items[0].treatment_name_snapshot, "보습 케어");
  assert.equal(d.reservation.memo, "변경 메모");
  assert.ok(d.events.some((e) => e.event_type === "UPDATED"));
  await assert.rejects(
    () => f.service.updateReservation(id, updateInput(f, old)),
    /변경되었습니다/,
  );
});
test("예약 수정 중 시간 겹침은 버전·메모·시술 변경까지 롤백한다", async (t) => {
  const f = await fixture(t),
    id = await f.book(10);
  await f.book(11);
  const before = await f.service.settlementDetail(id);
  await assert.rejects(
    () =>
      f.service.updateReservation(
        id,
        updateInput(f, before, {
          startsAt: new Date(2026, 10, 16, 10, 30).toISOString(),
          endsAt: new Date(2026, 10, 16, 11, 30).toISOString(),
        }),
      ),
    /겹칩니다/,
  );
  const after = await f.service.settlementDetail(id);
  assert.equal(after.reservation.version, before.reservation.version);
  assert.equal(after.reservation.memo, "");
  assert.equal(after.events.length, before.events.length);
});
test("정산된 예약은 시각·메모를 변경할 수 있고 고객·시술 변경은 차단한다", async (t) => {
  const f = await fixture(t),
    id = await f.book();
  await f.service.settle(id, "CARD", "");
  const d = await f.service.settlementDetail(id);
  await f.service.updateReservation(
    id,
    updateInput(f, d, {
      startsAt: new Date(2026, 10, 16, 14).toISOString(),
      endsAt: new Date(2026, 10, 16, 15).toISOString(),
    }),
  );
  const other = await f.service.saveMenu({
    name: "다른 시술",
    category: "BASIC",
    price: 10000,
    duration_minutes: 20,
  });
  const next = await f.service.settlementDetail(id);
  await assert.rejects(
    () =>
      f.service.updateReservation(
        id,
        updateInput(f, next, { menuIds: [other] }),
      ),
    /정산 전체 취소/,
  );
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 60000);
});
test("예약 취소는 시간을 해제하고 다른 예약과 겹치는 복구는 막는다", async (t) => {
  const f = await fixture(t),
    id = await f.book();
  const d = await f.service.settlementDetail(id);
  await f.service.setReservationState(
    id,
    "CANCELLED",
    "일정 변경",
    d.reservation.version,
  );
  const cancelled = await f.service.settlementDetail(id);
  assert.equal(cancelled.reservation.booking_state, "CANCELLED");
  await f.book();
  await assert.rejects(
    () =>
      f.service.setReservationState(
        id,
        "BOOKED",
        "복구 요청",
        cancelled.reservation.version,
      ),
    /겹쳐/,
  );
  assert.equal(
    (await f.service.settlementDetail(id)).reservation.booking_state,
    "CANCELLED",
  );
});
test("금액권+카드 예약 취소 시 결제·원장을 보존하고 잔액과 매출을 되돌린다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 40000, "CASH");
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "", [], { remainderMethod: "CARD" });
  const d = await f.service.settlementDetail(id);
  await f.service.setReservationState(
    id,
    "CANCELLED",
    "고객 취소",
    d.reservation.version,
  );
  const c = await f.service.customerDetail(f.customerId);
  assert.equal(c.customer.voucher_balance, 40000);
  assert.equal(c.customer.unpaid_balance, 0);
  assert.equal(c.ledger.filter((l) => l.entry_type === "REFUND").length, 1);
  const next = await f.service.settlementDetail(id);
  assert.equal(next.settlement, null);
  assert.equal(next.settlementHistory[0].payments.length, 2);
  assert.equal(next.settlementHistory[0].reversals.length, 2);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 0);
  assert.equal(f.db.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
  await f.service.setReservationState(
    id,
    "BOOKED",
    "예약 복구",
    next.reservation.version,
  );
  await f.service.settle(id, "CASH", "재정산");
  assert.equal(
    (await f.service.settlementDetail(id)).settlementHistory.length,
    2,
  );
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 60000);
});
test("미수 일부 회수 후 예약 취소는 남은 미수를 해제하고 받은 금액을 반환 기록한다", async (t) => {
  const f = await fixture(t),
    id = await f.book();
  await f.service.settle(id, "UNPAID", "");
  await f.service.payReceivable(id, 20000, "CASH");
  const d = await f.service.settlementDetail(id);
  await f.service.setReservationState(
    id,
    "CANCELLED",
    "시술 취소",
    d.reservation.version,
  );
  const next = await f.service.settlementDetail(id);
  assert.equal(next.customer.unpaid_balance, 0);
  assert.equal(next.settlementHistory[0].reversals[0].amount, 20000);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 0);
});
test("노쇼는 시작 이후에만 처리하며 정산을 되돌리고 시간대를 해제한다", async (t) => {
  const f = await fixture(t),
    future = await f.book(15);
  const d = await f.service.settlementDetail(future);
  await assert.rejects(
    () =>
      f.service.setReservationState(
        future,
        "NO_SHOW",
        "미방문",
        d.reservation.version,
      ),
    /시작 시간/,
  );
  const past = await f.book(10);
  await f.service.settle(past, "CARD", "");
  const p = await f.service.settlementDetail(past);
  await f.service.setReservationState(
    past,
    "NO_SHOW",
    "잘못 정산한 미방문",
    p.reservation.version,
  );
  assert.equal(
    (await f.service.settlementDetail(past)).reservation.booking_state,
    "NO_SHOW",
  );
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 0);
  await f.book(10);
});
test("금액권 부분·전액 환불은 차감액을 복원하고 환불 초과를 막는다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 100000, "CASH");
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "");
  const d = await f.service.settlementDetail(id),
    p = d.payments[0];
  await f.service.reversePayment(
    id,
    p.id,
    "REFUND",
    15000,
    "부분 환불",
    d.settlement.id,
  );
  let next = await f.service.settlementDetail(id);
  assert.equal(next.customer.voucher_balance, 55000);
  assert.equal(next.outstanding, 0);
  assert.equal(next.settlement.refund_adjustment_amount, 15000);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 45000);
  await f.service.reversePayment(
    id,
    p.id,
    "REFUND",
    45000,
    "남은 전액 환불",
    d.settlement.id,
  );
  next = await f.service.settlementDetail(id);
  assert.equal(next.customer.voucher_balance, 100000);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 0);
  await assert.rejects(
    () =>
      f.service.reversePayment(
        id,
        p.id,
        "REFUND",
        1,
        "중복 환불",
        d.settlement.id,
      ),
    /초과/,
  );
});
test("복합 결제 카드 부분 환불은 해당 결제수단과 청구액만 감액한다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 40000, "CASH");
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "", [], { remainderMethod: "CARD" });
  const d = await f.service.settlementDetail(id);
  const card = d.payments.find((p) => p.payment_method === "CARD");
  await f.service.reversePayment(
    id,
    card.id,
    "REFUND",
    10000,
    "카드 부분 환불",
    d.settlement.id,
  );
  const r = await f.service.monthlyReport(2026, 11);
  assert.equal(r.total, 50000);
  assert.equal(r.methods.find((v) => v.method === "CARD").amount, 10000);
  assert.equal(r.methods.find((v) => v.method === "VOUCHER").amount, 40000);
  assert.equal(
    (await f.service.settlementDetail(id)).customer.unpaid_balance,
    0,
  );
});
test("개별 카드 결제 취소는 미수 전환 후 재수납 시 새 수단으로 집계한다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 40000, "CASH");
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "", [], { remainderMethod: "CARD" });
  const d = await f.service.settlementDetail(id),
    card = d.payments.find((p) => p.payment_method === "CARD");
  await f.service.reversePayment(
    id,
    card.id,
    "PAYMENT_VOID",
    20000,
    "결제 수단 변경",
    d.settlement.id,
  );
  const next = await f.service.settlementDetail(id);
  assert.equal(next.reservation.status, "UNPAID");
  assert.equal(next.customer.unpaid_balance, 20000);
  assert.equal(next.settlement.fully_paid_at, null);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 0);
  await f.service.payReceivable(id, 20000, "CASH");
  const report = await f.service.monthlyReport(2026, 11);
  assert.equal(report.total, 60000);
  assert.equal(report.methods.find((v) => v.method === "CASH").amount, 20000);
  assert.equal(
    report.methods.find((v) => v.method === "VOUCHER").amount,
    40000,
  );
  assert.equal(report.count, 1);
});
test("개별 금액권 결제 취소는 잔액을 복원하고 다시 금액권으로 수납할 수 있다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 100000, "CARD");
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "");
  const d = await f.service.settlementDetail(id);
  await f.service.reversePayment(
    id,
    d.payments[0].id,
    "PAYMENT_VOID",
    60000,
    "차감 취소",
    d.settlement.id,
  );
  const next = await f.service.settlementDetail(id);
  assert.equal(next.customer.voucher_balance, 100000);
  assert.equal(next.customer.unpaid_balance, 60000);
  await f.service.payReceivable(id, 60000, "VOUCHER");
  assert.equal(
    (await f.service.settlementDetail(id)).customer.voucher_balance,
    40000,
  );
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 60000);
});
test("미수 일부 회수액 환불은 기존 미수를 늘리지 않고 최종 청구액을 낮춘다", async (t) => {
  const f = await fixture(t),
    id = await f.book();
  await f.service.settle(id, "UNPAID", "");
  await f.service.payReceivable(id, 30000, "CASH");
  const d = await f.service.settlementDetail(id);
  await f.service.reversePayment(
    id,
    d.payments[0].id,
    "REFUND",
    10000,
    "시술 감액",
    d.settlement.id,
  );
  const next = await f.service.settlementDetail(id);
  assert.equal(next.outstanding, 30000);
  assert.equal(next.customer.unpaid_balance, 30000);
  await f.service.payReceivable(id, 30000, "CARD");
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 50000);
});
test("정산 전체 취소는 중복 처리되지 않고 재정산을 허용한다", async (t) => {
  const f = await fixture(t),
    id = await f.book();
  await f.service.settle(id, "CARD", "");
  const d = await f.service.settlementDetail(id);
  await f.service.voidSettlement(id, d.settlement.id, "정산 입력 오류");
  await assert.rejects(
    () => f.service.voidSettlement(id, d.settlement.id, "중복 처리"),
    /변경되었습니다/,
  );
  await f.service.settle(id, "TRANSFER", "재정산");
  const next = await f.service.settlementDetail(id);
  assert.equal(next.settlementHistory.length, 2);
  assert.equal(
    next.settlementHistory.filter((s) => s.settlement.state === "ACTIVE")
      .length,
    1,
  );
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 60000);
});
test("금액·수단 정정은 기존 금액권을 복원하고 새 금액으로 원자적으로 재정산한다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 100000, "CASH");
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "원 메모");
  const d = await f.service.settlementDetail(id);
  await f.service.correctSettlement(id, d.settlement.id, {
    amount: 50000,
    method: "CARD",
    memo: "정정 메모",
    reason: "할인 누락",
  });
  const next = await f.service.settlementDetail(id);
  assert.equal(next.customer.voucher_balance, 100000);
  assert.equal(next.settlement.total_amount, 50000);
  assert.equal(next.settlement.price_adjustment_amount, -10000);
  assert.equal(next.items[0].unit_price_snapshot, 60000);
  assert.equal(next.settlementHistory.length, 2);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 50000);
  assert.equal((await f.service.monthlyReport(2026, 11)).count, 1);
});
test("재정산 실패는 원 정산·원장·잔액·매출·감사 이력까지 되돌린다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 100000, "CASH");
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "");
  const d = await f.service.settlementDetail(id);
  await assert.rejects(
    () =>
      f.service.correctSettlement(id, d.settlement.id, {
        amount: 120000,
        method: "VOUCHER",
        memo: "",
        reason: "금액 오류",
      }),
    /잔액/,
  );
  const next = await f.service.settlementDetail(id);
  assert.equal(next.settlement.id, d.settlement.id);
  assert.equal(next.customer.voucher_balance, 40000);
  assert.equal(next.settlementHistory.length, 1);
  assert.equal(next.events.length, d.events.length);
  assert.equal(next.payments[0].reversed_amount, 0);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 60000);
});
test("다음 달 환불·전체 취소는 원래 달을 유지하고 처리 월에 음수로 반영한다", async (t) => {
  const f = await fixture(t),
    id = await f.book();
  await f.service.settle(id, "CARD", "");
  const d = await f.service.settlementDetail(id);
  f.setNow(new Date(2026, 11, 2, 12).toISOString());
  await f.service.reversePayment(
    id,
    d.payments[0].id,
    "REFUND",
    20000,
    "다음 달 환불",
    d.settlement.id,
  );
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 60000);
  assert.equal((await f.service.monthlyReport(2026, 12)).total, -20000);
  await f.service.voidSettlement(id, d.settlement.id, "잔여 전액 취소");
  const dec = await f.service.monthlyReport(2026, 12);
  assert.equal(dec.total, -60000);
  assert.equal(dec.deductions, 60000);
  assert.equal(
    dec.weeks.reduce((n, w) => n + w.amount, 0),
    dec.total,
  );
});
test("동시에 요청한 전액 환불은 한 번만 반영된다", async (t) => {
  const f = await fixture(t),
    id = await f.book();
  await f.service.settle(id, "CARD", "");
  const d = await f.service.settlementDetail(id);
  const results = await Promise.allSettled([
    f.service.reversePayment(
      id,
      d.payments[0].id,
      "REFUND",
      60000,
      "전액 환불",
      d.settlement.id,
    ),
    f.service.reversePayment(
      id,
      d.payments[0].id,
      "REFUND",
      60000,
      "중복 환불",
      d.settlement.id,
    ),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 0);
});
test("금액권 복원 원장 저장 실패는 환불과 매출 차감도 롤백한다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 100000, "CASH");
  const id = await f.book();
  await f.service.settle(id, "VOUCHER", "");
  const d = await f.service.settlementDetail(id);
  f.db.raw.exec(
    "CREATE TRIGGER fail_restore BEFORE INSERT ON voucher_ledger WHEN NEW.entry_type='REFUND' BEGIN SELECT RAISE(ABORT, 'restore failure'); END",
  );
  await assert.rejects(
    () =>
      f.service.reversePayment(
        id,
        d.payments[0].id,
        "REFUND",
        10000,
        "테스트 환불",
        d.settlement.id,
      ),
    /restore failure/,
  );
  const next = await f.service.settlementDetail(id);
  assert.equal(next.customer.voucher_balance, 40000);
  assert.equal(next.settlement.refund_adjustment_amount, 0);
  assert.equal(next.payments[0].reversed_amount, 0);
  assert.equal(next.events.length, d.events.length);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 60000);
});
test("v2 기존 결제는 v3 확정 매출 원장으로 이관되고 환불할 수 있다", async (t) => {
  const f = legacyFixture();
  t.after(() => f.db.raw.close());
  f.db.raw.exec("PRAGMA foreign_keys=OFF;BEGIN");
  f.db.raw.exec(upgradeToV2);
  f.db.raw.exec("PRAGMA user_version=2;COMMIT;PRAGMA foreign_keys=ON");
  await migrateDatabase(f.db);
  const service = new SalonService(
    new SerializedUnitOfWork(f.db),
    randomUUID,
    () => new Date(2026, 10, 16, 12).toISOString(),
  );
  const d = await service.settlementDetail(f.booking);
  assert.equal((await service.monthlyReport(2026, 11)).total, 60000);
  await service.reversePayment(
    f.booking,
    d.payments[0].id,
    "REFUND",
    10000,
    "이관 후 환불",
    d.settlement.id,
  );
  assert.equal((await service.monthlyReport(2026, 11)).total, 50000);
  assert.equal(
    (await service.settlementDetail(f.booking)).customer.voucher_balance,
    50000,
  );
  assert.equal(f.db.raw.prepare("PRAGMA foreign_key_check").all().length, 0);
});

test("월 경계를 넘는 예약을 양쪽 날짜에 표시하고 다음 날 중복 예약도 차단한다", async (t) => {
  const f = await fixture(t);
  const startsAt = new Date(2026, 9, 31, 23, 30).toISOString();
  const id = await f.service.createReservation({
    customerId: f.customerId,
    menuIds: [f.menuId],
    startsAt,
    durationMinutes: 90,
    memo: "",
  });
  const range = calendarWindow("2026-11");
  const rows = await f.service.bookings(range.from, range.until);
  const grouped = bookingsByDay(rows, range.from, range.until);
  assert.equal(grouped.get("2026-10-31")[0].id, id);
  assert.equal(grouped.get("2026-11-01")[0].id, id);
  assert.equal(
    dayScheduleRange(grouped.get("2026-11-01"), "2026-11-01"),
    "00:00부터 01:00까지",
  );
  const nextDay = await f.service.bookings(
    new Date(2026, 10, 1).toISOString(),
    new Date(2026, 10, 2).toISOString(),
  );
  assert.equal(nextDay[0].id, id);
  assert.equal(
    await f.service.availability(
      new Date(2026, 10, 1, 0, 15).toISOString(),
      new Date(2026, 10, 1, 0, 45).toISOString(),
    ),
    false,
  );
  assert.match(bookingTimeRange(nextDay[0]), /10월.*31일.*11월.*1일/);
});

test("정확히 자정에 끝난 예약은 다음 날짜에 표시하지 않고 빈 시간은 허용한다", async (t) => {
  const f = await fixture(t);
  await f.service.createReservation({
    customerId: f.customerId,
    menuIds: [f.menuId],
    startsAt: new Date(2026, 10, 16, 23).toISOString(),
    durationMinutes: 60,
    memo: "",
  });
  const range = calendarWindow("2026-11");
  const grouped = bookingsByDay(
    await f.service.bookings(range.from, range.until),
    range.from,
    range.until,
  );
  assert.equal(grouped.has("2026-11-17"), false);
  assert.equal(
    dayScheduleRange(grouped.get("2026-11-16"), "2026-11-16"),
    "23:00부터 24:00까지",
  );
  assert.equal(
    (
      await f.service.bookings(
        new Date(2026, 10, 17).toISOString(),
        new Date(2026, 10, 18).toISOString(),
      )
    ).length,
    0,
  );
  assert.equal(
    await f.service.availability(
      new Date(2026, 10, 17).toISOString(),
      new Date(2026, 10, 17, 1).toISOString(),
    ),
    true,
  );
});

test("남은 수납 합계는 금액권 일부 결제·미수 회수·완납·취소를 반영하고 중복 예약은 한 번만 센다", async (t) => {
  const f = await fixture(t);
  await f.service.topUp(f.customerId, 20000, "CARD");
  const mixed = await f.book();
  await f.service.settle(mixed, "VOUCHER", "", [], {
    remainderMethod: "UNPAID",
  });
  await f.book(12);
  const paid = await f.book(14);
  await f.service.settle(paid, "CARD", "");
  const cancelled = await f.book(16);
  await f.service.setReservationState(cancelled, "CANCELLED", "취소", 0);
  const range = calendarWindow("2026-11");
  let rows = await f.service.bookings(range.from, range.until);
  assert.equal(remainingBookingTotal([...rows, ...rows]), 100000);
  await f.service.payReceivable(mixed, 10000, "CASH");
  rows = await f.service.bookings(range.from, range.until);
  assert.equal(remainingBookingTotal(rows), 90000);
  await f.service.payReceivable(mixed, 30000, "TRANSFER");
  assert.equal(
    remainingBookingTotal(await f.service.bookings(range.from, range.until)),
    60000,
  );
});

test("연락처 검색은 하이픈·공백·전각 숫자를 무시하고 이름·메모·태그 검색도 유지한다", async (t) => {
  const f = await fixture(t);
  await f.service.saveCustomer({
    id: f.customerId,
    name: "김민지",
    phone: "010-1234-5678",
    memo: "민감성",
    tags: ["단골"],
  });
  const c = (await f.service.customers())[0];
  for (const query of [
    "01012345678",
    "010 1234 5678",
    "０１０１２３４５６７８",
    "1234-5678",
    "김민지",
    "민감성",
    "단골",
  ])
    assert.equal(matchesCustomer(c, query), true, query);
  assert.equal(matchesCustomer(c, "민감성", false), false);
  assert.equal(matchesCustomer(c, "다른고객 1234"), false);
});

test("중복 연락처 등록·변경은 확인 전 저장하지 않고 명시적인 공유 연락처는 허용한다", async (t) => {
  const f = await fixture(t);
  const shared = { name: "가족", phone: "010-1234-5678", memo: "", tags: [] };
  await assert.rejects(
    () => f.service.saveCustomer(shared),
    (error) =>
      error instanceof DuplicatePhoneError &&
      error.customers[0].id === f.customerId,
  );
  assert.equal((await f.service.customers()).length, 1);
  const family = await f.service.saveCustomer({
    ...shared,
    allowDuplicatePhone: true,
  });
  await f.service.saveCustomer({
    ...shared,
    id: family,
    name: "가족 이름 수정",
  });
  const another = await f.service.saveCustomer({
    name: "다른 고객",
    phone: "01099998888",
    memo: "",
    tags: [],
  });
  await assert.rejects(
    () => f.service.saveCustomer({ ...shared, id: another, name: "실수 변경" }),
    DuplicatePhoneError,
  );
  assert.equal(
    (await f.service.customerDetail(another)).customer.name,
    "다른 고객",
  );
  await f.service.saveCustomer({
    name: "연락처 없음1",
    phone: "",
    memo: "",
    tags: [],
  });
  await f.service.saveCustomer({
    name: "연락처 없음2",
    phone: "",
    memo: "",
    tags: [],
  });
});

test("동시에 같은 연락처를 신규 등록해도 둘째 요청에는 중복 확인을 요구한다", async (t) => {
  const f = await fixture(t);
  const input = { name: "새 고객", phone: "01055554444", memo: "", tags: [] };
  const result = await Promise.allSettled([
    f.service.saveCustomer(input),
    f.service.saveCustomer({ ...input, phone: "010-5555-4444" }),
  ]);
  assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(
    result.find((r) => r.status === "rejected").reason instanceof
      DuplicatePhoneError,
  );
});

test("같은 충전 요청은 동시 재실행해도 한 번만 반영하고 같은 번호의 금액 변경은 거부한다", async (t) => {
  const f = await fixture(t),
    request = randomUUID();
  await Promise.all([
    f.service.topUp(f.customerId, 100000, "CARD", request),
    f.service.topUp(f.customerId, 100000, "CARD", request),
  ]);
  assert.equal(
    (await f.service.customerDetail(f.customerId)).customer.voucher_balance,
    100000,
  );
  assert.equal((await f.service.customerDetail(f.customerId)).ledger.length, 1);
  await assert.rejects(
    () => f.service.topUp(f.customerId, 50000, "CARD", request),
    /요청 번호/,
  );
  const reopenedService = new SalonService(
    new SerializedUnitOfWork(f.db),
    randomUUID,
    () => new Date().toISOString(),
  );
  await reopenedService.topUp(f.customerId, 100000, "CARD", request);
  assert.equal(
    (await f.service.customerDetail(f.customerId)).customer.voucher_balance,
    100000,
  );
});

test("같은 부분 미수 수납 요청은 한 번만 저장하고 새 요청의 동일 금액 수납은 허용한다", async (t) => {
  const f = await fixture(t),
    id = await f.book(),
    request = randomUUID();
  await f.service.settle(id, "UNPAID", "");
  await Promise.all([
    f.service.payReceivable(id, 10000, "CASH", request),
    f.service.payReceivable(id, 10000, "CASH", request),
  ]);
  let d = await f.service.settlementDetail(id);
  assert.equal(d.outstanding, 50000);
  assert.equal(d.payments.length, 1);
  await f.service.payReceivable(id, 10000, "CASH", randomUUID());
  d = await f.service.settlementDetail(id);
  assert.equal(d.outstanding, 40000);
  assert.equal(d.payments.length, 2);
});

test("정산 재시도는 새 결제·옵션·변경 이력을 중복 생성하지 않는다", async (t) => {
  const f = await fixture(t),
    id = await f.book(),
    request = randomUUID();
  const extra = await f.service.saveMenu({
    name: "추가",
    category: "ADD_ON",
    duration_minutes: 10,
    price: 10000,
  });
  await f.service.settle(id, "CARD", "메모", [extra], undefined, request);
  const before = await f.service.settlementDetail(id);
  await f.service.settle(id, "CARD", "메모", [extra], undefined, request);
  const after = await f.service.settlementDetail(id);
  assert.equal(after.payments.length, 1);
  assert.equal(after.items.length, 2);
  assert.equal(after.events.length, before.events.length);
  assert.equal((await f.service.monthlyReport(2026, 11)).total, 70000);
});

test("거래 완료 기록 저장 실패도 금액·원장 전체를 롤백하고 같은 요청으로 다시 시도할 수 있다", async (t) => {
  const f = await fixture(t),
    request = randomUUID();
  f.db.raw.exec(
    "CREATE TRIGGER fail_receipt BEFORE INSERT ON operation_receipts BEGIN SELECT RAISE(ABORT,'receipt failure'); END",
  );
  await assert.rejects(
    () => f.service.topUp(f.customerId, 100000, "CARD", request),
    /receipt failure/,
  );
  assert.equal(
    (await f.service.customerDetail(f.customerId)).customer.voucher_balance,
    0,
  );
  assert.equal((await f.service.customerDetail(f.customerId)).ledger.length, 0);
  f.db.raw.exec("DROP TRIGGER fail_receipt");
  await f.service.topUp(f.customerId, 100000, "CARD", request);
  assert.equal(
    (await f.service.customerDetail(f.customerId)).customer.voucher_balance,
    100000,
  );
});

test("시간 스피너는 시·분 회전이 모두 멈춘 뒤 마지막 값만 확정한다", () => {
  const draft = new TimeSpinnerDraft("10:00");
  draft.setMoving("hour", true);
  draft.setMoving("minute", true);
  draft.update("hour", 11);
  draft.update("minute", 25);
  assert.equal(draft.confirm(), null);
  draft.setMoving("hour", false);
  assert.equal(draft.confirm(), null);
  draft.update("minute", 30);
  draft.setMoving("minute", false);
  assert.equal(draft.confirm(), "11:30");
  draft.setMoving("minute", true);
  assert.equal(draft.confirm(), null);
});
