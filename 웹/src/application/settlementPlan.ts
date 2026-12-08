import type {
  PaymentMethod,
  RemainderMethod,
  SplitPayment,
} from "../domain/models.ts";

export function settlementPlan(
  total: number,
  balance: number,
  paymentMethod: PaymentMethod | "UNPAID",
  split?: SplitPayment,
) {
  if (split && paymentMethod !== "VOUCHER")
    throw new Error("복합 결제는 금액권 차감과 함께 사용해 주세요.");
  if (
    split &&
    !["CARD", "CASH", "TRANSFER", "UNPAID"].includes(split.remainderMethod)
  )
    throw new Error("차액 결제수단을 확인해 주세요.");
  const voucher =
    paymentMethod === "VOUCHER"
      ? (split?.voucherAmount ?? (split ? Math.min(total, balance) : total))
      : 0;
  if (
    !Number.isSafeInteger(voucher) ||
    voucher < 0 ||
    voucher > total ||
    voucher > balance
  )
    throw new Error("금액권 잔액이 부족하거나 차감 금액이 올바르지 않습니다.");
  const remainder = total - voucher;
  const remainderMethod: RemainderMethod =
    paymentMethod === "VOUCHER"
      ? (split?.remainderMethod ?? "CARD")
      : paymentMethod;
  const unpaid = remainderMethod === "UNPAID" ? remainder : 0;
  const external = remainder - unpaid;
  const partCount =
    Number(voucher > 0) + Number(external > 0) + Number(unpaid > 0);
  const initialMethod =
    total === 0
      ? paymentMethod
      : partCount > 1
        ? ("MIXED" as const)
        : voucher > 0
          ? ("VOUCHER" as const)
          : unpaid > 0
            ? ("UNPAID" as const)
            : paymentMethod === "VOUCHER"
              ? remainderMethod
              : paymentMethod;
  return {
    voucher,
    remainder,
    remainderMethod,
    unpaid,
    external,
    initialMethod,
  };
}
