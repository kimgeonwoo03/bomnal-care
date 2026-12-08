import type {
  CustomerInput,
  MenuInput,
  PaymentMethod,
  RecordBase,
  ReservationItem,
  TreatmentMenu,
  RemainderMethod,
  SplitPayment,
  ReservationUpdate,
  BookingState,
} from "../domain/models.ts";
import type { SalonRepository, UnitOfWork } from "../domain/repositories.ts";
import { settlementPlan } from "./settlementPlan.ts";

import { money, duration, category, method, reasonText } from "./validation.ts";
import { ReservationManagement } from "./ReservationManagement.ts";
import { confirmRevenue } from "./financialPosting.ts";
import { voucherLots } from "./voucherLots.ts";
import {
  DuplicatePhoneError,
  normalizePhone,
  formatPhone,
} from "../domain/customerContact.ts";
import { executeOnce } from "./executeOnce.ts";
import {
  itemSubtotal,
  netPaymentTotal,
  settlementCharge,
  settlementOutstanding,
} from "../domain/settlementAmounts.ts";
import {
  canonicalCategoryLabel,
  CATEGORY_LABELS,
  categoryForLabels,
} from "../domain/menuCategory.ts";

export class SalonService {
  private uow: UnitOfWork;
  private uuid: () => string;
  private clock: () => string;
  private management: ReservationManagement;
  constructor(uow: UnitOfWork, uuid: () => string, clock: () => string) {
    this.uow = uow;
    this.uuid = uuid;
    this.clock = clock;
    this.management = new ReservationManagement(uow, uuid, clock, (...args) =>
      this.settleInTransaction(...args),
    );
  }
  private base(now: string): RecordBase {
    return { id: this.uuid(), created_at: now, updated_at: now, is_deleted: 0 };
  }
  customers() {
    return this.uow.read((r) => r.customers());
  }
  menus() {
    return this.uow.read((r) => r.menus());
  }
  customerDetail(id: string) {
    return this.uow.read((r) => r.customerDetail(id));
  }
  returnVoucher(
    customerId: string,
    topUpId: string,
    kind: "TOP_UP_VOID" | "TOP_UP_REFUND",
    amount: number,
    refundMethod: Exclude<PaymentMethod, "VOUCHER">,
    reason: string,
    expectedRemaining: number,
  ) {
    money(amount, false);
    method(refundMethod);
    if (
      !["CARD", "CASH", "TRANSFER"].includes(refundMethod) ||
      !["TOP_UP_VOID", "TOP_UP_REFUND"].includes(kind)
    )
      throw new Error("반환 종류와 수단을 확인해 주세요.");
    reason = reasonText(reason);
    return this.uow.transaction(async (r) => {
      const detail = await r.customerDetail(customerId);
      const lots = voucherLots(detail);
      const lot = lots.find((v) => v.topUp.id === topUpId);
      if (!lot || lot.remaining !== expectedRemaining)
        throw new Error("금액권 잔액이 변경되었습니다. 다시 확인해 주세요.");
      if (amount > lot.remaining || amount > detail.customer.voucher_balance)
        throw new Error("환불 가능한 남은 금액을 초과했습니다.");
      if (
        kind === "TOP_UP_VOID" &&
        (!lot.canVoid ||
          amount !== lot.topUp.amount ||
          refundMethod !== lot.topUp.top_up_payment_method)
      )
        throw new Error(
          "충전 취소는 사용 이력이 없는 충전의 전액을 원 결제수단으로 처리합니다.",
        );
      const now = this.clock();
      const returned = {
        ...this.base(now),
        customer_id: customerId,
        original_ledger_id: topUpId,
        kind,
        amount,
        refund_payment_method: refundMethod,
        reason,
        occurred_at: now,
      };
      await r.insertVoucherReturn(returned);
      await r.changeBalances(customerId, -amount, 0, now);
      await r.insertLedger({
        ...this.base(now),
        customer_id: customerId,
        payment_id: null,
        reversal_id: null,
        return_id: returned.id,
        entry_type: kind,
        amount,
        balance_after: detail.customer.voucher_balance - amount,
        top_up_payment_method: null,
        occurred_at: now,
        memo: `${kind === "TOP_UP_VOID" ? "충전 취소" : "잔액 환불"} · ${reason}`,
      });
    });
  }
  bookings(from: string, until: string) {
    return this.uow.read((r) => r.bookings(from, until));
  }
  availability(from: string, until: string) {
    const start = new Date(from);
    const end = new Date(until);
    if (
      !Number.isFinite(start.getTime()) ||
      !Number.isFinite(end.getTime()) ||
      end.getTime() <= start.getTime()
    )
      return Promise.resolve(false);
    return this.uow.read(
      async (r) =>
        !(await r.hasOverlap(start.toISOString(), end.toISOString())),
    );
  }
  settlementDetail(id: string) {
    return this.uow.read(async (r) => {
      const reservation = await r.reservation(id);
      if (!reservation) throw new Error("예약을 찾을 수 없습니다.");
      const customer = await r.customer(reservation.customer_id);
      if (!customer) throw new Error("고객을 찾을 수 없습니다.");
      const settlement = await r.settlement(id);
      const items = await r.items(id);
      const payments = settlement ? await r.payments(settlement.id) : [];
      const subtotal = itemSubtotal(items);
      const chargeAmount = settlement ? settlementCharge(settlement) : subtotal;
      const receivedAmount = netPaymentTotal(payments);
      const outstanding = settlement
        ? settlementOutstanding(settlement, receivedAmount)
        : 0;
      const settlementHistory = [];
      for (const past of await r.settlements(id))
        settlementHistory.push({
          settlement: past,
          payments:
            past.id === settlement?.id ? payments : await r.payments(past.id),
          reversals: await r.reversals(past.id),
        });
      return {
        reservation,
        customer,
        items,
        subtotal,
        chargeAmount,
        receivedAmount,
        settlement,
        outstanding,
        payments,
        settlementHistory,
        events: await r.events(id),
      };
    });
  }
  async saveCustomer(input: CustomerInput) {
    if (!input.name.trim()) throw new Error("고객 이름을 입력해 주세요.");
    return this.uow.transaction(async (r) => {
      const now = this.clock();
      const old = input.id ? await r.customer(input.id) : null;
      if (input.id && !old) throw new Error("고객을 찾을 수 없습니다.");
      const phone = normalizePhone(input.phone);
      if (
        phone &&
        phone !== normalizePhone(old?.phone ?? "") &&
        !input.allowDuplicatePhone
      ) {
        const duplicates = (await r.customers()).filter(
          (customer) =>
            customer.id !== input.id &&
            normalizePhone(customer.phone) === phone,
        );
        if (duplicates.length) throw new DuplicatePhoneError(duplicates);
      }
      const row = {
        ...(old ?? {
          ...this.base(now),
          voucher_balance: 0,
          unpaid_balance: 0,
        }),
        name: input.name.trim(),
        phone: formatPhone(input.phone),
        memo: input.memo.trim(),
        tags_json: JSON.stringify([
          ...new Set(input.tags.map((t) => t.trim()).filter(Boolean)),
        ]),
        updated_at: now,
      };
      await r.saveCustomer(row);
      return row.id;
    });
  }
  private validateMenu(input: MenuInput) {
    if (!input.name.trim()) throw new Error("시술명을 입력해 주세요.");
    category(input.category);
    duration(input.duration_minutes);
    money(input.price);
    if ((input.description ?? "").length > 200)
      throw new Error("시술 소개는 200자 이내로 입력해 주세요.");
    if (
      input.categories &&
      (!input.categories.length ||
        input.categories.length > 10 ||
        input.categories.some((v) => !v.trim() || v.trim().length > 20))
    )
      throw new Error("카테고리는 1~10개, 각 20자 이내로 입력해 주세요.");
  }
  private async persistMenu(
    r: SalonRepository,
    input: MenuInput,
    old: TreatmentMenu | null,
    now: string,
  ) {
    const primaryCategory = input.categories
      ? categoryForLabels(input.categories, input.category)
      : input.category;
    const options = [
      ...new Set(
        input.recommendedOptionIds ?? old?.recommended_option_ids ?? [],
      ),
    ];
    const row: TreatmentMenu = {
      ...(old ?? this.base(now)),
      name: input.name.trim(),
      category: primaryCategory,
      duration_minutes: input.duration_minutes,
      price: input.price,
      description: (input.description ?? old?.description ?? "").trim(),
      tags_json: JSON.stringify(
        input.tags
          ? [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))]
          : JSON.parse(old?.tags_json ?? "[]"),
      ),
      categories_json: JSON.stringify(
        input.categories
          ? [...new Set(input.categories.map(canonicalCategoryLabel))]
          : old && old.category === primaryCategory
            ? JSON.parse(old.categories_json)
            : [CATEGORY_LABELS[primaryCategory]],
      ),
      is_visible:
        input.visible === undefined
          ? (old?.is_visible ?? 1)
          : Number(input.visible),
      is_signature:
        input.signature === undefined
          ? (old?.is_signature ?? 0)
          : Number(input.signature),
      recommended_option_ids: options,
      updated_at: now,
    };
    for (const id of options) {
      const option = await r.menu(id);
      if (!option || option.id === row.id || option.category !== "ADD_ON")
        throw new Error("추천 옵션은 다른 추가 옵션 메뉴에서 선택해 주세요.");
    }
    await r.saveMenu(row);
    await r.replaceMenuOptions(
      row.id,
      options.map((id) => ({
        ...this.base(now),
        menu_id: row.id,
        option_menu_id: id,
      })),
      now,
    );
    return row.id;
  }
  saveMenu(input: MenuInput) {
    this.validateMenu(input);
    return this.uow.transaction(async (r) => {
      const now = this.clock();
      const old = input.id ? await r.menu(input.id) : null;
      if (input.id && !old) throw new Error("시술을 찾을 수 없습니다.");
      return this.persistMenu(r, input, old, now);
    });
  }
  importMenus(inputs: MenuInput[]) {
    if (!inputs.length || inputs.length > 1000)
      throw new Error("한 번에 1~1,000개의 시술을 등록할 수 있습니다.");
    inputs.forEach((i) => this.validateMenu(i));
    const names = inputs.map((i) => i.name.trim());
    if (new Set(names).size !== names.length)
      throw new Error("파일에 중복된 시술명이 있습니다.");
    return this.uow.transaction(async (r) => {
      const existing = await r.menus();
      if (existing.some((m) => names.includes(m.name)))
        throw new Error(
          "이미 등록된 시술명이 포함되어 있습니다. 파일을 수정해 주세요.",
        );
      const now = this.clock();
      for (const i of inputs) await this.persistMenu(r, i, null, now);
    });
  }
  archiveMenu(id: string) {
    return this.uow.transaction((r) => r.archiveMenu(id, this.clock()));
  }
  private async addItems(
    r: SalonRepository,
    reservationId: string,
    ids: string[],
    now: string,
  ) {
    for (const id of ids) {
      const menu = await r.menu(id);
      if (!menu) throw new Error("선택한 시술이 변경되거나 삭제되었습니다.");
      const item: ReservationItem = {
        ...this.base(now),
        reservation_id: reservationId,
        treatment_menu_id: id,
        treatment_name_snapshot: menu.name,
        unit_price_snapshot: menu.price,
        duration_minutes_snapshot: menu.duration_minutes,
        category_snapshot: menu.category,
        quantity: 1,
      };
      await r.insertItem(item);
    }
  }
  createReservation(input: {
    customerId: string;
    menuIds: string[];
    startsAt: string;
    durationMinutes?: number;
    endsAt?: string;
    voucherFirst?: boolean;
    remainderMethod?: RemainderMethod;
    memo: string;
  }) {
    if (new Set(input.menuIds).size !== input.menuIds.length)
      throw new Error("시술이 중복 선택되었습니다.");
    const start = new Date(input.startsAt);
    if (!Number.isFinite(start.getTime()))
      throw new Error("예약 날짜와 시간을 확인해 주세요.");
    return this.uow.transaction(async (r) => {
      if (!(await r.customer(input.customerId)))
        throw new Error("고객을 선택해 주세요.");
      const now = this.clock();
      const id = this.uuid();
      let minutes = 0;
      for (const menuId of input.menuIds) {
        const m = await r.menu(menuId);
        if (!m) throw new Error("시술을 찾을 수 없습니다.");
        minutes += m.duration_minutes;
      }
      if (input.endsAt) {
        const end = new Date(input.endsAt);
        if (!Number.isFinite(end.getTime()))
          throw new Error("종료 시간을 확인해 주세요.");
        minutes = (end.getTime() - start.getTime()) / 60000;
      } else minutes = input.durationMinutes ?? minutes;
      minutes = duration(minutes);
      if (
        input.remainderMethod &&
        !["CARD", "CASH", "TRANSFER", "UNPAID"].includes(input.remainderMethod)
      )
        throw new Error("결제 예정 수단을 확인해 주세요.");
      const from = start.toISOString();
      const until = new Date(start.getTime() + minutes * 60000).toISOString();
      if (await r.hasOverlap(from, until))
        throw new Error("다른 예약과 시간이 겹칩니다. 시간대를 변경해 주세요.");
      await r.insertReservation({
        ...this.base(now),
        id,
        customer_id: input.customerId,
        starts_at: from,
        ends_at: until,
        status: "PENDING",
        booking_state: "BOOKED",
        state_reason: "",
        version: 0,
        memo: input.memo.trim(),
        voucher_first: Number(input.voucherFirst ?? false),
        remainder_payment_method: input.remainderMethod ?? null,
      });
      await this.addItems(r, id, input.menuIds, now);
      const items = await r.items(id);
      money(itemSubtotal(items));
      await r.insertEvent({
        ...this.base(now),
        reservation_id: id,
        event_type: "CREATED",
        reason: "예약 등록",
        before_json: "null",
        after_json: JSON.stringify({
          reservation: await r.reservation(id),
          items,
        }),
      });
      return id;
    });
  }
  topUp(
    customerId: string,
    amount: number,
    paymentMethod: PaymentMethod,
    requestId?: string,
  ) {
    money(amount, false);
    method(paymentMethod);
    if (paymentMethod === "VOUCHER")
      throw new Error("충전 결제수단을 확인해 주세요.");
    return this.uow.transaction((r) =>
      executeOnce(
        r,
        requestId,
        "TOP_UP",
        { customerId, amount, paymentMethod },
        this.clock,
        async () => {
          const customer = await r.customer(customerId);
          if (!customer) throw new Error("고객을 찾을 수 없습니다.");
          const now = this.clock();
          const balance = money(customer.voucher_balance + amount);
          await r.changeBalances(customerId, amount, 0, now);
          await r.insertLedger({
            ...this.base(now),
            customer_id: customerId,
            payment_id: null,
            entry_type: "TOP_UP",
            amount,
            balance_after: balance,
            top_up_payment_method: paymentMethod,
            occurred_at: now,
            memo: "금액권 충전",
          });
        },
      ),
    );
  }
  private async recordPayment(
    r: SalonRepository,
    settlementId: string,
    customerId: string,
    amount: number,
    paymentMethod: PaymentMethod,
    purpose: "INITIAL" | "RECEIVABLE",
    now: string,
  ) {
    if (!amount) return;
    const id = this.uuid();
    await r.insertPayment({
      ...this.base(now),
      id,
      settlement_id: settlementId,
      payment_method: paymentMethod,
      payment_purpose: purpose,
      amount,
      paid_at: now,
    });
    if (paymentMethod === "VOUCHER") {
      await r.changeBalances(customerId, -amount, 0, now);
      const customer = await r.customer(customerId);
      await r.insertLedger({
        ...this.base(now),
        customer_id: customerId,
        payment_id: id,
        entry_type: "DEDUCT",
        amount,
        balance_after: customer!.voucher_balance,
        top_up_payment_method: null,
        occurred_at: now,
        memo: purpose === "INITIAL" ? "시술 정산" : "미수금 결제",
      });
    }
  }
  updateReservation(id: string, input: ReservationUpdate) {
    return this.management.update(id, input);
  }
  setReservationState(
    id: string,
    state: BookingState,
    reason: string,
    expectedVersion: number,
  ) {
    return this.management.lifecycle(id, state, reason, expectedVersion);
  }
  voidSettlement(id: string, settlementId: string, reason: string) {
    return this.management.voidSettlement(id, settlementId, reason);
  }
  reversePayment(
    id: string,
    paymentId: string,
    kind: "PAYMENT_VOID" | "REFUND",
    amount: number,
    reason: string,
    settlementId: string,
  ) {
    return this.management.reversePayment(
      id,
      paymentId,
      kind,
      amount,
      reason,
      settlementId,
    );
  }
  correctSettlement(
    id: string,
    settlementId: string,
    input: {
      amount: number;
      method: PaymentMethod | "UNPAID";
      memo: string;
      reason: string;
      split?: SplitPayment;
    },
  ) {
    return this.management.correct(id, settlementId, input);
  }
  settle(
    reservationId: string,
    paymentMethod: PaymentMethod | "UNPAID",
    memo: string,
    extraMenuIds: string[] = [],
    split?: SplitPayment,
    requestId?: string,
  ) {
    return this.management.settle(
      reservationId,
      paymentMethod,
      memo,
      extraMenuIds,
      split,
      requestId,
    );
  }
  private async settleInTransaction(
    r: SalonRepository,
    reservationId: string,
    paymentMethod: PaymentMethod | "UNPAID",
    memo: string,
    extraMenuIds: string[],
    split: SplitPayment | undefined,
    override: number | undefined,
    now: string,
    eventId: string,
  ) {
    if (paymentMethod !== "UNPAID") method(paymentMethod);
    if (new Set(extraMenuIds).size !== extraMenuIds.length)
      throw new Error("추가 시술이 중복 선택되었습니다.");
    const booking = await r.reservation(reservationId);
    if (
      !booking ||
      booking.status !== "PENDING" ||
      booking.booking_state !== "BOOKED"
    )
      throw new Error("이미 정산했거나 존재하지 않는 예약입니다.");
    const customer = await r.customer(booking.customer_id);
    if (!customer) throw new Error("고객을 찾을 수 없습니다.");
    await this.addItems(r, reservationId, extraMenuIds, now);
    const items = await r.items(reservationId);
    if (!items.length)
      throw new Error("정산할 시술을 하나 이상 추가해 주세요.");
    const subtotal = itemSubtotal(items);
    const total = money(override ?? subtotal);
    if (paymentMethod === "UNPAID" && total === 0)
      throw new Error("0원 시술은 카드·현금 등으로 정산 완료해 주세요.");
    const plan = settlementPlan(
      total,
      customer.voucher_balance,
      paymentMethod,
      split,
    );
    const unpaid = plan.unpaid > 0;
    const id = this.uuid();
    await r.insertSettlement({
      ...this.base(now),
      id,
      reservation_id: reservationId,
      total_amount: total,
      initial_payment_method: plan.initialMethod,
      unpaid_incurred_amount: plan.unpaid,
      treatment_memo: memo.trim(),
      settled_at: now,
      fully_paid_at: unpaid ? null : now,
      state: "ACTIVE",
      voided_at: null,
      void_reason: "",
      refund_adjustment_amount: 0,
      price_adjustment_amount: total - subtotal,
    });
    if (unpaid) {
      const c = await r.customer(booking.customer_id);
      money(c!.unpaid_balance + plan.unpaid);
      await r.changeBalances(booking.customer_id, 0, plan.unpaid, now);
    }
    if (plan.voucher)
      await this.recordPayment(
        r,
        id,
        booking.customer_id,
        plan.voucher,
        "VOUCHER",
        "INITIAL",
        now,
      );
    if (plan.external && plan.remainderMethod !== "UNPAID")
      await this.recordPayment(
        r,
        id,
        booking.customer_id,
        plan.external,
        plan.remainderMethod,
        "INITIAL",
        now,
      );
    await r.setStatus(
      reservationId,
      "PENDING",
      unpaid ? "UNPAID" : "PAID",
      now,
    );
    if (!unpaid) await confirmRevenue(r, this.uuid, id, now, eventId);
  }
  payReceivable(
    reservationId: string,
    amount: number,
    paymentMethod: PaymentMethod,
    requestId?: string,
  ) {
    money(amount, false);
    method(paymentMethod);
    return this.uow.transaction((r) =>
      executeOnce(
        r,
        requestId,
        "RECEIVABLE",
        { reservationId, amount, paymentMethod },
        this.clock,
        () =>
          this.management.event(
            r,
            reservationId,
            "RECEIVABLE_PAID",
            "미수금 결제",
            async (_before, eventId, now) => {
              const booking = await r.reservation(reservationId);
              const settlement = await r.settlement(reservationId);
              if (
                !booking ||
                booking.status !== "UNPAID" ||
                !settlement ||
                booking.booking_state !== "BOOKED"
              )
                throw new Error("미수 예약을 찾을 수 없습니다.");
              const remaining = settlementOutstanding(
                settlement,
                await r.paymentTotal(settlement.id),
              );
              if (amount > remaining)
                throw new Error(
                  "남은 미수금보다 큰 금액은 결제할 수 없습니다.",
                );
              await this.recordPayment(
                r,
                settlement.id,
                booking.customer_id,
                amount,
                paymentMethod,
                "RECEIVABLE",
                now,
              );
              await r.changeBalances(booking.customer_id, 0, -amount, now);
              if (amount === remaining) {
                await r.completeSettlement(settlement.id, now);
                await r.setStatus(reservationId, "UNPAID", "PAID", now);
                await confirmRevenue(r, this.uuid, settlement.id, now, eventId);
              } else await r.setStatus(reservationId, "UNPAID", "UNPAID", now);
            },
          ),
      ),
    );
  }
  monthlyReport(year: number, month: number) {
    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12 ||
      year < 2000 ||
      year > 2100
    )
      throw new Error("조회할 연월을 확인해 주세요.");
    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 1);
    const days = new Date(year, month, 0).getDate();
    const boundaries: string[] = [];
    for (let day = 1; day <= days; day += 7)
      boundaries.push(new Date(year, month - 1, day).toISOString());
    boundaries.push(end.toISOString());
    return this.uow.read((r) =>
      r.report(start.toISOString(), end.toISOString(), boundaries),
    );
  }
}
