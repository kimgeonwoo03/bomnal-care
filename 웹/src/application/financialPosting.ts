import type { PaymentMethod, PaymentRecord } from "../domain/models.ts";
import type { SalonRepository } from "../domain/repositories.ts";
export async function postRevenue(
  repo: SalonRepository,
  uuid: () => string,
  settlementId: string,
  kind: "CONFIRMED" | "REFUND" | "VOID",
  rows: { method: PaymentMethod; amount: number }[],
  now: string,
  eventId: string | null,
) {
  for (const row of rows)
    await repo.insertRevenue({
      id: uuid(),
      settlement_id: settlementId,
      payment_method: row.method,
      amount: row.amount,
      kind,
      occurred_at: now,
      event_id: eventId,
      created_at: now,
      updated_at: now,
      is_deleted: 0,
    });
}
export async function confirmRevenue(
  repo: SalonRepository,
  uuid: () => string,
  id: string,
  now: string,
  eventId: string | null,
) {
  const payments = await repo.payments(id);
  const rows = payments
    .filter((p) => p.refundable_amount > 0)
    .map((p) => ({ method: p.payment_method, amount: p.refundable_amount }));
  await postRevenue(
    repo,
    uuid,
    id,
    "CONFIRMED",
    rows.length ? rows : [{ method: "CASH", amount: 0 }],
    now,
    eventId,
  );
}
export async function unrecognizeRevenue(
  repo: SalonRepository,
  uuid: () => string,
  id: string,
  payments: PaymentRecord[],
  now: string,
  eventId: string,
) {
  await postRevenue(
    repo,
    uuid,
    id,
    "VOID",
    payments
      .filter((p) => p.refundable_amount > 0)
      .map((p) => ({ method: p.payment_method, amount: -p.refundable_amount })),
    now,
    eventId,
  );
}
