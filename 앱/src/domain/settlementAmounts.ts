import type { PaymentRecord, ReservationItem, Settlement } from "./models.ts";

export function itemSubtotal(
  items: readonly Pick<ReservationItem, "unit_price_snapshot" | "quantity">[],
) {
  return items.reduce(
    (total, item) => total + item.unit_price_snapshot * item.quantity,
    0,
  );
}
export function settlementCharge(
  settlement: Pick<Settlement, "total_amount" | "refund_adjustment_amount">,
) {
  return settlement.total_amount - settlement.refund_adjustment_amount;
}
export function netPaymentTotal(
  payments: readonly Pick<PaymentRecord, "refundable_amount">[],
) {
  return payments.reduce(
    (total, payment) => total + payment.refundable_amount,
    0,
  );
}
export function settlementOutstanding(
  settlement: Pick<Settlement, "total_amount" | "refund_adjustment_amount">,
  received: number,
) {
  // A negative result is an inconsistency for the caller to reject, not a value
  // to silently clamp. Refunds and cancelled receipts have already been applied.
  return settlementCharge(settlement) - received;
}
