import type { Category, PaymentMethod } from "../domain/models.ts";
export const MAX_MONEY = 1_000_000_000_000;
export function money(value: number, allowZero = true) {
  if (
    !Number.isSafeInteger(value) ||
    value < (allowZero ? 0 : 1) ||
    value > MAX_MONEY
  )
    throw new Error(
      `금액은 ${allowZero ? "0" : "1"}~1조 원 범위의 정수로 입력해 주세요.`,
    );
  return value;
}
export function duration(value: number) {
  if (!Number.isInteger(value) || value < 1 || value > 1440)
    throw new Error("소요시간은 1~1,440분으로 입력해 주세요.");
  return value;
}
export function category(value: string): asserts value is Category {
  if (!["BASIC", "PREMIUM", "ADD_ON"].includes(value))
    throw new Error("시술 카테고리를 선택해 주세요.");
}
export function method(value: string): asserts value is PaymentMethod {
  if (!["CARD", "CASH", "TRANSFER", "VOUCHER"].includes(value))
    throw new Error("결제수단을 선택해 주세요.");
}
export function reasonText(reason: string) {
  if (!reason.trim()) throw new Error("처리 사유를 입력해 주세요.");
  return reason.trim();
}
