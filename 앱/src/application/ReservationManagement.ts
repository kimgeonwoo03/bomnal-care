import type {
  BookingState,
  PaymentMethod,
  PaymentRecord,
  ReservationUpdate,
  ReversalKind,
  SplitPayment,
} from "../domain/models.ts";
import type { SalonRepository, UnitOfWork } from "../domain/repositories.ts";
import { duration, money, reasonText } from "./validation.ts";
import { postRevenue, unrecognizeRevenue } from "./financialPosting.ts";
import { executeOnce } from "./executeOnce.ts";
import {
  itemSubtotal,
  netPaymentTotal,
  settlementOutstanding,
} from "../domain/settlementAmounts.ts";

export type SettleInTransaction = (
  repo: SalonRepository,
  id: string,
  method: PaymentMethod | "UNPAID",
  memo: string,
  extraIds: string[],
  split: SplitPayment | undefined,
  override: number | undefined,
  now: string,
  eventId: string,
) => Promise<void>;
async function snapshot(r: SalonRepository, id: string) {
  const reservation = await r.reservation(id);
  if (!reservation) throw new Error("예약을 찾을 수 없습니다.");
  const settlement = await r.settlement(id);
  const payments = settlement ? await r.payments(settlement.id) : [];
  return {
    reservation,
    items: await r.items(id),
    settlement,
    payments,
    customer: await r.customer(reservation.customer_id),
  };
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>;

export class ReservationManagement {
  private uow: UnitOfWork;
  private uuid: () => string;
  private clock: () => string;
  private settleIn: SettleInTransaction;
  constructor(
    uow: UnitOfWork,
    uuid: () => string,
    clock: () => string,
    settleIn: SettleInTransaction,
  ) {
    this.uow = uow;
    this.uuid = uuid;
    this.clock = clock;
    this.settleIn = settleIn;
  }
  private base(now: string) {
    return { id: this.uuid(), created_at: now, updated_at: now, is_deleted: 0 };
  }
  async event<T>(
    r: SalonRepository,
    id: string,
    type: string,
    reason: string,
    work: (before: Snapshot, eventId: string, now: string) => Promise<T>,
  ) {
    const before = await snapshot(r, id);
    const now = this.clock();
    const event = {
      ...this.base(now),
      reservation_id: id,
      event_type: type,
      reason: reasonText(reason),
      before_json: JSON.stringify(before),
      after_json: "{}",
    };
    // Finalized before the same transaction commits; no partial audit is visible.
    await r.insertEvent(event);
    const result = await work(before, event.id, now);
    await r.completeEvent(event.id, JSON.stringify(await snapshot(r, id)), now);
    return result;
  }
  settle(
    id: string,
    method: PaymentMethod | "UNPAID",
    memo: string,
    extras: string[],
    split?: SplitPayment,
    requestId?: string,
  ) {
    return this.uow.transaction((r) =>
      executeOnce(
        r,
        requestId,
        "SETTLE",
        { id, method, memo, extras, split },
        this.clock,
        () =>
          this.event(
            r,
            id,
            "SETTLED",
            "시술 정산",
            async (_before, eventId, now) =>
              this.settleIn(
                r,
                id,
                method,
                memo,
                extras,
                split,
                undefined,
                now,
                eventId,
              ),
          ),
      ),
    );
  }
  update(id: string, input: ReservationUpdate) {
    reasonText(input.reason);
    const start = new Date(input.startsAt);
    const end = new Date(input.endsAt);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()))
      throw new Error("예약 날짜와 시간을 확인해 주세요.");
    duration((end.getTime() - start.getTime()) / 60000);
    if (new Set(input.menuIds).size !== input.menuIds.length)
      throw new Error("시술을 중복 없이 선택해 주세요.");
    return this.uow.transaction((r) =>
      this.event(
        r,
        id,
        "UPDATED",
        input.reason,
        async (before, _eventId, now) => {
          if (before.reservation.booking_state !== "BOOKED")
            throw new Error("취소·노쇼 예약은 복구한 뒤 수정해 주세요.");
          if (input.expectedVersion !== before.reservation.version)
            throw new Error(
              "예약이 변경되었습니다. 상세창을 다시 열어 주세요.",
            );
          if (!(await r.customer(input.customerId)))
            throw new Error("고객을 찾을 수 없습니다.");
          const oldIds = [
            ...new Set(before.items.map((i) => i.treatment_menu_id)),
          ];
          if (
            before.settlement &&
            (input.customerId !== before.reservation.customer_id ||
              input.menuIds.length !== oldIds.length ||
              input.menuIds.some((id) => !oldIds.includes(id)))
          )
            throw new Error(
              "정산된 예약의 고객·시술은 정산 전체 취소 후 변경해 주세요.",
            );
          if (await r.hasOverlap(start.toISOString(), end.toISOString(), id))
            throw new Error("다른 예약과 시간이 겹칩니다.");
          await r.updateReservation(
            id,
            {
              ...input,
              startsAt: start.toISOString(),
              endsAt: end.toISOString(),
              memo: input.memo.trim(),
            },
            now,
          );
          await r.retainItems(id, input.menuIds, now);
          for (const menuId of input.menuIds.filter(
            (key) => !oldIds.includes(key),
          )) {
            const m = await r.menu(menuId);
            if (!m) throw new Error("추가할 시술을 찾을 수 없습니다.");
            await r.insertItem({
              ...this.base(now),
              reservation_id: id,
              treatment_menu_id: m.id,
              treatment_name_snapshot: m.name,
              unit_price_snapshot: m.price,
              duration_minutes_snapshot: m.duration_minutes,
              category_snapshot: m.category,
              quantity: 1,
            });
          }
          if (!before.settlement) money(itemSubtotal(await r.items(id)));
        },
      ),
    );
  }
  private async reverse(
    r: SalonRepository,
    before: Snapshot,
    payment: PaymentRecord,
    amount: number,
    kind: ReversalKind,
    reason: string,
    eventId: string,
    now: string,
  ) {
    const reversal = {
      ...this.base(now),
      payment_id: payment.id,
      event_id: eventId,
      amount,
      kind,
      reason,
      occurred_at: now,
    };
    await r.insertReversal(reversal);
    if (payment.payment_method === "VOUCHER") {
      const customer = await r.customer(before.reservation.customer_id);
      if (!customer) throw new Error("고객을 찾을 수 없습니다.");
      money(customer.voucher_balance + amount);
      await r.changeBalances(customer.id, amount, 0, now);
      await r.insertLedger({
        ...this.base(now),
        customer_id: customer.id,
        payment_id: null,
        reversal_id: reversal.id,
        entry_type: "REFUND",
        amount,
        balance_after: customer.voucher_balance + amount,
        top_up_payment_method: null,
        occurred_at: now,
        memo: `금액권 복원 · ${reason}`,
      });
    }
  }
  private async undoSettlement(
    r: SalonRepository,
    before: Snapshot,
    kind: ReversalKind,
    reason: string,
    eventId: string,
    now: string,
  ) {
    const settlement = before.settlement;
    if (!settlement) throw new Error("현재 유효한 정산이 없습니다.");
    const due = settlementOutstanding(
      settlement,
      netPaymentTotal(before.payments),
    );
    if (due < 0) throw new Error("정산 금액과 결제 기록을 확인해 주세요.");
    if (settlement.fully_paid_at)
      await unrecognizeRevenue(
        r,
        this.uuid,
        settlement.id,
        before.payments,
        now,
        eventId,
      );
    for (const payment of before.payments)
      if (payment.refundable_amount > 0)
        await this.reverse(
          r,
          before,
          payment,
          payment.refundable_amount,
          kind,
          reason,
          eventId,
          now,
        );
    if (due > 0)
      await r.changeBalances(before.reservation.customer_id, 0, -due, now);
    await r.voidSettlement(settlement.id, reason, now);
    await r.setStatus(
      before.reservation.id,
      before.reservation.status,
      "PENDING",
      now,
    );
  }
  voidSettlement(id: string, expectedSettlementId: string, reason: string) {
    return this.uow.transaction((r) =>
      this.event(
        r,
        id,
        "SETTLEMENT_VOIDED",
        reason,
        async (before, eventId, now) => {
          if (before.settlement?.id !== expectedSettlementId)
            throw new Error("정산 내역이 변경되었습니다. 다시 확인해 주세요.");
          await this.undoSettlement(
            r,
            before,
            "SETTLEMENT_VOID",
            reason.trim(),
            eventId,
            now,
          );
        },
      ),
    );
  }
  lifecycle(
    id: string,
    state: BookingState,
    reason: string,
    expectedVersion: number,
  ) {
    if (!["BOOKED", "CANCELLED", "NO_SHOW"].includes(state))
      throw new Error("예약 상태를 확인해 주세요.");
    return this.uow.transaction((r) =>
      this.event(
        r,
        id,
        state === "BOOKED" ? "RESTORED" : state,
        reason,
        async (before, eventId, now) => {
          if (before.reservation.version !== expectedVersion)
            throw new Error(
              "예약이 변경되었습니다. 상세창을 다시 열어 주세요.",
            );
          if (before.reservation.booking_state === state)
            throw new Error("이미 처리된 예약입니다.");
          if (state === "BOOKED") {
            if (
              await r.hasOverlap(
                before.reservation.starts_at,
                before.reservation.ends_at,
                id,
              )
            )
              throw new Error("다른 예약과 시간이 겹쳐 복구할 수 없습니다.");
          } else {
            if (before.reservation.booking_state !== "BOOKED")
              throw new Error("예약을 복구한 뒤 상태를 변경해 주세요.");
            if (state === "NO_SHOW" && before.reservation.starts_at > now)
              throw new Error("예약 시작 시간 이후에 노쇼 처리할 수 있습니다.");
            if (before.settlement)
              await this.undoSettlement(
                r,
                before,
                "RESERVATION_CANCEL",
                reason.trim(),
                eventId,
                now,
              );
          }
          await r.setBookingState(id, state, reason.trim(), now);
        },
      ),
    );
  }
  reversePayment(
    id: string,
    paymentId: string,
    kind: "PAYMENT_VOID" | "REFUND",
    amount: number,
    reason: string,
    expectedSettlementId: string,
  ) {
    money(amount, false);
    if (!["PAYMENT_VOID", "REFUND"].includes(kind))
      throw new Error("처리 종류를 확인해 주세요.");
    return this.uow.transaction((r) =>
      this.event(r, id, kind, reason, async (before, eventId, now) => {
        const settlement = before.settlement;
        const payment = before.payments.find((p) => p.id === paymentId);
        if (!settlement || settlement.id !== expectedSettlementId || !payment)
          throw new Error("현재 유효한 결제 내역을 선택해 주세요.");
        if (amount > payment.refundable_amount)
          throw new Error("취소·환불할 수 있는 남은 결제액을 초과했습니다.");
        if (kind === "PAYMENT_VOID" && amount !== payment.refundable_amount)
          throw new Error(
            "결제 취소는 선택한 결제의 남은 전액을 처리합니다. 부분 환불을 이용해 주세요.",
          );
        if (kind === "PAYMENT_VOID") {
          const customer = await r.customer(before.reservation.customer_id);
          if (!customer) throw new Error("고객을 찾을 수 없습니다.");
          money(customer.unpaid_balance + amount);
          if (settlement.fully_paid_at)
            await unrecognizeRevenue(
              r,
              this.uuid,
              settlement.id,
              before.payments,
              now,
              eventId,
            );
          await r.changeBalances(customer.id, 0, amount, now);
          await r.clearFullyPaid(settlement.id, now);
          await r.setStatus(id, before.reservation.status, "UNPAID", now);
        } else {
          await r.addRefundAdjustment(settlement.id, amount, now);
          if (settlement.fully_paid_at)
            await postRevenue(
              r,
              this.uuid,
              settlement.id,
              "REFUND",
              [{ method: payment.payment_method, amount: -amount }],
              now,
              eventId,
            );
          await r.setStatus(
            id,
            before.reservation.status,
            before.reservation.status,
            now,
          );
        }
        await this.reverse(
          r,
          before,
          payment,
          amount,
          kind,
          reason.trim(),
          eventId,
          now,
        );
      }),
    );
  }
  correct(
    id: string,
    expectedSettlementId: string,
    input: {
      amount: number;
      method: PaymentMethod | "UNPAID";
      memo: string;
      reason: string;
      split?: SplitPayment;
    },
  ) {
    money(input.amount);
    reasonText(input.reason);
    return this.uow.transaction((r) =>
      this.event(
        r,
        id,
        "SETTLEMENT_CORRECTED",
        input.reason,
        async (before, eventId, now) => {
          if (
            before.reservation.booking_state !== "BOOKED" ||
            before.settlement?.id !== expectedSettlementId
          )
            throw new Error("정정할 정산 내역을 다시 확인해 주세요.");
          await this.undoSettlement(
            r,
            before,
            "SETTLEMENT_CORRECTION",
            input.reason.trim(),
            eventId,
            now,
          );
          await this.settleIn(
            r,
            id,
            input.method,
            input.memo,
            [],
            input.split,
            input.amount,
            now,
            eventId,
          );
        },
      ),
    );
  }
}
