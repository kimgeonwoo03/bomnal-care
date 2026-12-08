import type { SalonRepository } from "../domain/repositories.ts";
import { isUuid } from "../domain/identifiers.ts";
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)]),
    );
  return value;
}
// Called inside the same financial transaction. Failed work leaves no receipt;
// a committed request can be retried with its original UUID without a new charge.
export async function executeOnce(
  repo: SalonRepository,
  id: string | undefined,
  operation: string,
  payload: object,
  clock: () => string,
  work: () => Promise<void>,
) {
  if (!id) return work();
  if (!isUuid(id)) throw new Error("거래 요청 번호를 확인해 주세요.");
  const json = JSON.stringify(canonical(payload));
  const old = await repo.operationReceipt(id);
  if (old) {
    if (old.operation_type !== operation || old.payload_json !== json)
      throw new Error(
        "이미 처리된 요청 번호입니다. 새 거래로 다시 열어 주세요.",
      );
    return;
  }
  await work();
  const now = clock();
  await repo.insertOperationReceipt({
    id,
    operation_type: operation,
    payload_json: json,
    created_at: now,
    updated_at: now,
    is_deleted: 0,
  });
}
