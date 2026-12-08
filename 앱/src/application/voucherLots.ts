import type { CustomerDetail, LedgerEntry } from "../domain/models.ts";

export interface VoucherLot {
  topUp: LedgerEntry;
  remaining: number;
  used: number;
  returned: number;
  canVoid: boolean;
}

// FIFO allocation is replayed in a persisted insertion sequence, independent of
// device clock changes and equal timestamps. Reversals restore the original lots.
export function voucherLots(
  detail: Pick<
    CustomerDetail,
    "ledger" | "voucherReturns" | "voucherReversals"
  >,
): VoucherLot[] {
  const lots: VoucherLot[] = [];
  const deductions = new Map<
    string,
    { lot: VoucherLot; remaining: number }[]
  >();
  const returns = new Map(detail.voucherReturns.map((v) => [v.id, v]));
  const reversals = new Map(detail.voucherReversals.map((v) => [v.id, v]));
  let balance = 0;
  for (const row of [...detail.ledger].sort(
    (a, b) => a.sequence! - b.sequence!,
  )) {
    if (row.entry_type === "TOP_UP") {
      lots.push({
        topUp: row,
        remaining: row.amount,
        used: 0,
        returned: 0,
        canVoid: false,
      });
      balance += row.amount;
    } else if (row.entry_type === "DEDUCT") {
      let remaining = row.amount;
      const allocations: { lot: VoucherLot; remaining: number }[] = [];
      for (const lot of lots) {
        const taken = Math.min(lot.remaining, remaining);
        if (!taken) continue;
        lot.remaining -= taken;
        lot.used += taken;
        allocations.push({ lot, remaining: taken });
        remaining -= taken;
      }
      if (remaining || !row.payment_id || deductions.has(row.payment_id))
        throw new Error("금액권 차감 원장을 확인해 주세요.");
      deductions.set(row.payment_id, allocations);
      balance -= row.amount;
    } else if (row.entry_type === "REFUND") {
      const reversal = reversals.get(row.reversal_id ?? "");
      const allocations = reversal
        ? deductions.get(reversal.payment_id)
        : undefined;
      if (!allocations || reversal!.amount !== row.amount)
        throw new Error("금액권 복원 연결을 확인해 주세요.");
      let remaining = row.amount;
      for (const allocation of allocations) {
        const restored = Math.min(remaining, allocation.remaining);
        allocation.lot.remaining += restored;
        allocation.remaining -= restored;
        remaining -= restored;
      }
      if (remaining) throw new Error("금액권 복원액을 확인해 주세요.");
      balance += row.amount;
    } else {
      const returned = returns.get(row.return_id ?? "");
      const lot = lots.find((l) => l.topUp.id === returned?.original_ledger_id);
      if (
        !lot ||
        returned!.kind !== row.entry_type ||
        returned!.amount !== row.amount ||
        lot.remaining < row.amount
      )
        throw new Error("금액권 충전 반환 원장을 확인해 주세요.");
      if (
        row.entry_type === "TOP_UP_VOID" &&
        (lot.used !== 0 ||
          lot.returned !== 0 ||
          row.amount !== lot.topUp.amount ||
          returned!.refund_payment_method !== lot.topUp.top_up_payment_method)
      )
        throw new Error("미사용 충전 취소 내역을 확인해 주세요.");
      lot.remaining -= row.amount;
      lot.returned += row.amount;
      balance -= row.amount;
    }
    if (balance !== row.balance_after)
      throw new Error("금액권 거래 후 잔액이 일치하지 않습니다.");
  }
  return lots.map((lot) => ({
    ...lot,
    canVoid:
      lot.used === 0 &&
      lot.returned === 0 &&
      lot.remaining === lot.topUp.amount,
  }));
}
