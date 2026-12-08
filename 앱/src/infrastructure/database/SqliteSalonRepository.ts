import type {
  Booking,
  Customer,
  CustomerDetail,
  LedgerEntry,
  Payment,
  Report,
  Reservation,
  ReservationItem,
  Settlement,
  TreatmentMenu,
  MenuOptionLink,
  PaymentRecord,
  PaymentReversal,
  ReservationEvent,
  RevenueEvent,
  ReservationUpdate,
  BookingState,
  VoucherReturn,
  OperationReceipt,
} from "../../domain/models.ts";
import type { SalonRepository, UnitOfWork } from "../../domain/repositories.ts";

type Bind = string | number | null;
export interface Connection {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...args: Bind[]): Promise<{ changes: number }>;
  getFirstAsync<T>(sql: string, ...args: Bind[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...args: Bind[]): Promise<T[]>;
  withTransactionAsync(work: () => Promise<void>): Promise<void>;
}

export class SqliteSalonRepository implements SalonRepository {
  private db: Connection;
  constructor(db: Connection) {
    this.db = db;
  }
  operationReceipt(id: string) {
    return this.db.getFirstAsync<OperationReceipt>(
      "SELECT * FROM operation_receipts WHERE id=?",
      id,
    );
  }
  insertOperationReceipt(row: OperationReceipt) {
    return this.insert("operation_receipts", row);
  }
  private async insert(table: string, row: object) {
    const fields = Object.keys(row);
    // Both table and fields are internal constants, never user input.
    await this.db.runAsync(
      `INSERT INTO ${table} (${fields.join(",")}) VALUES (${fields.map(() => "?").join(",")})`,
      ...Object.values(row),
    );
  }
  customers() {
    return this.db.getAllAsync<Customer>(
      "SELECT * FROM customers WHERE is_deleted = 0 ORDER BY name",
    );
  }
  customer(id: string) {
    return this.db.getFirstAsync<Customer>(
      "SELECT * FROM customers WHERE id = ? AND is_deleted = 0",
      id,
    );
  }
  async saveCustomer(row: Customer) {
    if (await this.customer(row.id))
      await this.db.runAsync(
        "UPDATE customers SET name=?, phone=?, memo=?, tags_json=?, updated_at=? WHERE id=?",
        row.name,
        row.phone,
        row.memo,
        row.tags_json,
        row.updated_at,
        row.id,
      );
    else await this.insert("customers", row);
  }
  async changeBalances(id: string, v: number, u: number, now: string) {
    const result = await this.db.runAsync(
      "UPDATE customers SET voucher_balance=voucher_balance+?, unpaid_balance=unpaid_balance+?, updated_at=? WHERE id=? AND is_deleted=0 AND voucher_balance+? >= 0 AND unpaid_balance+? >= 0",
      v,
      u,
      now,
      id,
      v,
      u,
    );
    if (result.changes !== 1)
      throw new Error("잔액이 부족하거나 고객 정보를 찾을 수 없습니다.");
  }
  async customerDetail(id: string): Promise<CustomerDetail> {
    const customer = await this.customer(id);
    if (!customer) throw new Error("고객 정보를 찾을 수 없습니다.");
    return {
      customer,
      bookings: await this.bookings(undefined, undefined, id),
      ledger: await this.db.getAllAsync<LedgerEntry>(
        "SELECT * FROM voucher_ledger WHERE customer_id=? AND is_deleted=0 ORDER BY sequence DESC",
        id,
      ),
      voucherReturns: await this.db.getAllAsync<VoucherReturn>(
        "SELECT * FROM voucher_returns WHERE customer_id=? AND is_deleted=0 ORDER BY occurred_at DESC,id",
        id,
      ),
      voucherReversals: await this.db.getAllAsync<PaymentReversal>(
        "SELECT v.* FROM payment_reversals v JOIN voucher_ledger l ON l.reversal_id=v.id WHERE l.customer_id=? AND v.is_deleted=0 AND l.is_deleted=0",
        id,
      ),
    };
  }
  async menus() {
    const rows = await this.db.getAllAsync<TreatmentMenu>(
      "SELECT * FROM treatment_menus WHERE is_deleted=0 ORDER BY name",
    );
    const links = await this.db.getAllAsync<{
      menu_id: string;
      option_menu_id: string;
    }>(
      "SELECT l.menu_id,l.option_menu_id FROM treatment_menu_options l JOIN treatment_menus m ON m.id=l.option_menu_id WHERE l.is_deleted=0 AND m.is_deleted=0 AND m.category='ADD_ON'",
    );
    return rows.map((row) => ({
      ...row,
      recommended_option_ids: links
        .filter((l) => l.menu_id === row.id)
        .map((l) => l.option_menu_id),
    }));
  }
  async menu(id: string) {
    const row = await this.db.getFirstAsync<TreatmentMenu>(
      "SELECT * FROM treatment_menus WHERE id=? AND is_deleted=0",
      id,
    );
    if (!row) return null;
    const links = await this.db.getAllAsync<{ option_menu_id: string }>(
      "SELECT l.option_menu_id FROM treatment_menu_options l JOIN treatment_menus m ON m.id=l.option_menu_id WHERE l.menu_id=? AND l.is_deleted=0 AND m.is_deleted=0 AND m.category='ADD_ON'",
      id,
    );
    return {
      ...row,
      recommended_option_ids: links.map((l) => l.option_menu_id),
    };
  }
  async saveMenu(row: TreatmentMenu) {
    const { recommended_option_ids: _ids, ...stored } = row;
    if (await this.menu(row.id))
      await this.db.runAsync(
        "UPDATE treatment_menus SET name=?, category=?, duration_minutes=?, price=?, description=?, tags_json=?, categories_json=?, is_visible=?, is_signature=?, updated_at=? WHERE id=?",
        row.name,
        row.category,
        row.duration_minutes,
        row.price,
        row.description,
        row.tags_json,
        row.categories_json,
        row.is_visible,
        row.is_signature,
        row.updated_at,
        row.id,
      );
    else await this.insert("treatment_menus", stored);
  }
  async replaceMenuOptions(
    menuId: string,
    links: MenuOptionLink[],
    now: string,
  ) {
    await this.db.runAsync(
      "UPDATE treatment_menu_options SET is_deleted=1, updated_at=? WHERE menu_id=? AND is_deleted=0",
      now,
      menuId,
    );
    for (const link of links) await this.insert("treatment_menu_options", link);
  }
  async archiveMenu(id: string, now: string) {
    await this.db.runAsync(
      "UPDATE treatment_menus SET is_deleted=1, updated_at=? WHERE id=?",
      now,
      id,
    );
  }
  bookings(from?: string, until?: string, customerId?: string) {
    const filters = ["r.is_deleted=0", "c.is_deleted=0"];
    const args: Bind[] = [];
    if (from) {
      filters.push("r.ends_at > ?");
      args.push(from);
    }
    if (until) {
      filters.push("r.starts_at < ?");
      args.push(until);
    }
    if (customerId) {
      filters.push("r.customer_id=?");
      args.push(customerId);
    }
    return this.db.getAllAsync<Booking>(
      `SELECT r.*, c.name customer_name, c.phone customer_phone, c.voucher_balance, s.treatment_memo,
      COALESCE(s.total_amount-s.refund_adjustment_amount,(SELECT SUM(i.unit_price_snapshot*i.quantity) FROM reservation_items i WHERE i.reservation_id=r.id AND i.is_deleted=0),0) total_amount,
      COALESCE((SELECT GROUP_CONCAT(i.treatment_name_snapshot, ' · ') FROM reservation_items i WHERE i.reservation_id=r.id AND i.is_deleted=0),'') treatment_names,
      COALESCE(s.total_amount-s.refund_adjustment_amount-(SELECT COALESCE(SUM(p.amount-COALESCE((SELECT SUM(v.amount) FROM payment_reversals v WHERE v.payment_id=p.id AND v.is_deleted=0),0)),0) FROM payments p WHERE p.settlement_id=s.id AND p.is_deleted=0),0) outstanding
      FROM reservations r JOIN customers c ON c.id=r.customer_id LEFT JOIN settlements s ON s.reservation_id=r.id AND s.is_deleted=0 AND s.state='ACTIVE'
      WHERE ${filters.join(" AND ")} ORDER BY r.starts_at DESC`,
      ...args,
    );
  }
  reservation(id: string) {
    return this.db.getFirstAsync<Reservation>(
      "SELECT * FROM reservations WHERE id=? AND is_deleted=0",
      id,
    );
  }
  items(id: string) {
    return this.db.getAllAsync<ReservationItem>(
      "SELECT * FROM reservation_items WHERE reservation_id=? AND is_deleted=0 ORDER BY created_at, id",
      id,
    );
  }
  async hasOverlap(from: string, until: string, excludeId?: string) {
    return !!(await this.db.getFirstAsync(
      "SELECT id FROM reservations WHERE is_deleted=0 AND booking_state='BOOKED' AND starts_at < ? AND ends_at > ? AND id<>? LIMIT 1",
      until,
      from,
      excludeId ?? "",
    ));
  }
  async updateReservation(id: string, input: ReservationUpdate, now: string) {
    const result = await this.db.runAsync(
      "UPDATE reservations SET customer_id=?,starts_at=?,ends_at=?,memo=?,updated_at=?,version=version+1 WHERE id=? AND version=? AND booking_state='BOOKED' AND is_deleted=0",
      input.customerId,
      input.startsAt,
      input.endsAt,
      input.memo,
      now,
      id,
      input.expectedVersion,
    );
    if (result.changes !== 1)
      throw new Error("예약이 변경되었습니다. 상세창을 다시 열어 주세요.");
  }
  async setBookingState(
    id: string,
    state: BookingState,
    reason: string,
    now: string,
  ) {
    await this.db.runAsync(
      "UPDATE reservations SET booking_state=?,state_reason=?,updated_at=?,version=version+1 WHERE id=? AND is_deleted=0",
      state,
      reason,
      now,
      id,
    );
  }
  async retainItems(id: string, ids: string[], now: string) {
    await this.db.runAsync(
      `UPDATE reservation_items SET is_deleted=1,updated_at=? WHERE reservation_id=? AND is_deleted=0 AND treatment_menu_id NOT IN (${ids.map(() => "?").join(",")})`,
      now,
      id,
      ...ids,
    );
  }
  insertEvent(row: ReservationEvent) {
    return this.insert("reservation_events", row);
  }
  async completeEvent(id: string, after: string, now: string) {
    await this.db.runAsync(
      "UPDATE reservation_events SET after_json=?,updated_at=? WHERE id=?",
      after,
      now,
      id,
    );
  }
  events(id: string) {
    return this.db.getAllAsync<ReservationEvent>(
      "SELECT * FROM reservation_events WHERE reservation_id=? AND is_deleted=0 ORDER BY created_at DESC,id",
      id,
    );
  }
  insertReservation(row: Reservation) {
    return this.insert("reservations", row);
  }
  insertItem(row: ReservationItem) {
    return this.insert("reservation_items", row);
  }
  async setStatus(id: string, from: string, to: string, now: string) {
    const result = await this.db.runAsync(
      "UPDATE reservations SET status=?, updated_at=?,version=version+1 WHERE id=? AND status=? AND is_deleted=0",
      to,
      now,
      id,
      from,
    );
    if (result.changes !== 1)
      throw new Error("이미 처리된 예약입니다. 새로고침해 주세요.");
  }
  settlement(reservationId: string) {
    return this.db.getFirstAsync<Settlement>(
      "SELECT * FROM settlements WHERE reservation_id=? AND is_deleted=0 AND state='ACTIVE'",
      reservationId,
    );
  }
  settlements(id: string) {
    return this.db.getAllAsync<Settlement>(
      "SELECT * FROM settlements WHERE reservation_id=? AND is_deleted=0 ORDER BY created_at DESC,id",
      id,
    );
  }
  private paymentSelect =
    "SELECT p.*,COALESCE((SELECT SUM(v.amount) FROM payment_reversals v WHERE v.payment_id=p.id AND v.is_deleted=0),0) reversed_amount,p.amount-COALESCE((SELECT SUM(v.amount) FROM payment_reversals v WHERE v.payment_id=p.id AND v.is_deleted=0),0) refundable_amount FROM payments p";
  payments(id: string) {
    return this.db.getAllAsync<PaymentRecord>(
      `${this.paymentSelect} WHERE p.settlement_id=? AND p.is_deleted=0 ORDER BY p.paid_at,p.id`,
      id,
    );
  }
  reversals(id: string) {
    return this.db.getAllAsync<PaymentReversal>(
      "SELECT v.* FROM payment_reversals v JOIN payments p ON p.id=v.payment_id WHERE p.settlement_id=? AND v.is_deleted=0 ORDER BY v.occurred_at,v.id",
      id,
    );
  }
  insertReversal(row: PaymentReversal) {
    return this.insert("payment_reversals", row);
  }
  async voidSettlement(id: string, reason: string, now: string) {
    await this.db.runAsync(
      "UPDATE settlements SET state='VOIDED',voided_at=?,void_reason=?,updated_at=? WHERE id=? AND state='ACTIVE'",
      now,
      reason,
      now,
      id,
    );
  }
  async addRefundAdjustment(id: string, amount: number, now: string) {
    await this.db.runAsync(
      "UPDATE settlements SET refund_adjustment_amount=refund_adjustment_amount+?,updated_at=? WHERE id=?",
      amount,
      now,
      id,
    );
  }
  async clearFullyPaid(id: string, now: string) {
    await this.db.runAsync(
      "UPDATE settlements SET fully_paid_at=NULL,updated_at=? WHERE id=?",
      now,
      id,
    );
  }
  insertRevenue(row: RevenueEvent) {
    return this.insert("revenue_events", row);
  }
  insertSettlement(row: Settlement) {
    return this.insert("settlements", row);
  }
  async completeSettlement(id: string, now: string) {
    await this.db.runAsync(
      "UPDATE settlements SET fully_paid_at=?, updated_at=? WHERE id=?",
      now,
      now,
      id,
    );
  }
  insertPayment(row: Payment) {
    return this.insert("payments", row);
  }
  async paymentTotal(id: string) {
    return (await this.db.getFirstAsync<{ amount: number }>(
      "SELECT COALESCE(SUM(p.amount-COALESCE((SELECT SUM(v.amount) FROM payment_reversals v WHERE v.payment_id=p.id AND v.is_deleted=0),0)),0) amount FROM payments p WHERE p.settlement_id=? AND p.is_deleted=0",
      id,
    ))!.amount;
  }
  async insertLedger(row: LedgerEntry) {
    const next = await this.db.getFirstAsync<{ n: number }>(
      "SELECT COALESCE(MAX(sequence),0)+1 n FROM voucher_ledger",
    );
    return this.insert("voucher_ledger", { ...row, sequence: next!.n });
  }
  insertVoucherReturn(row: VoucherReturn) {
    return this.insert("voucher_returns", row);
  }
  async report(
    from: string,
    until: string,
    boundaries: string[],
  ): Promise<Report> {
    const filter = `e.is_deleted=0 AND e.occurred_at >= ? AND e.occurred_at < ?`;
    const summary = await this.db.getFirstAsync<{
      total: number;
      count: number;
      deductions: number;
    }>(
      `SELECT COALESCE(SUM(e.amount),0) total, COUNT(DISTINCT CASE WHEN e.kind='CONFIRMED' THEN s.reservation_id END) count,COALESCE(SUM(CASE WHEN e.amount<0 THEN -e.amount ELSE 0 END),0) deductions FROM revenue_events e JOIN settlements s ON s.id=e.settlement_id WHERE ${filter}`,
      from,
      until,
    );
    const incurred = await this.db.getFirstAsync<{ amount: number }>(
      "SELECT (SELECT COALESCE(SUM(unpaid_incurred_amount),0) FROM settlements WHERE is_deleted=0 AND state='ACTIVE' AND settled_at>=? AND settled_at<?)+(SELECT COALESCE(SUM(v.amount),0) FROM payment_reversals v JOIN payments p ON p.id=v.payment_id JOIN settlements s ON s.id=p.settlement_id WHERE v.is_deleted=0 AND s.state='ACTIVE' AND v.kind='PAYMENT_VOID' AND v.occurred_at>=? AND v.occurred_at<?) amount",
      from,
      until,
      from,
      until,
    );
    const methods = await this.db.getAllAsync<{
      method: Payment["payment_method"];
      amount: number;
    }>(
      `SELECT e.payment_method method,SUM(e.amount) amount FROM revenue_events e WHERE ${filter} GROUP BY e.payment_method`,
      from,
      until,
    );
    const weeks = [];
    for (let i = 0; i < boundaries.length - 1; i++) {
      const row = await this.db.getFirstAsync<{ amount: number }>(
        `SELECT COALESCE(SUM(e.amount),0) amount FROM revenue_events e WHERE ${filter}`,
        boundaries[i],
        boundaries[i + 1],
      );
      weeks.push({ week: i + 1, amount: row!.amount });
    }
    const debtors = await this.db.getAllAsync<Customer>(
      "SELECT * FROM customers WHERE is_deleted=0 AND unpaid_balance>0 ORDER BY unpaid_balance DESC",
    );
    return { ...summary!, incurred: incurred!.amount, methods, weeks, debtors };
  }
}

// Every access, including reads, goes through this queue. No unrelated query can
// enter the connection while withTransactionAsync is active. Foreign keys stay ON.
export class SerializedUnitOfWork implements UnitOfWork {
  private tail: Promise<unknown> = Promise.resolve();
  private db: Connection;
  constructor(db: Connection) {
    this.db = db;
  }
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.tail.then(work);
    this.tail = next.catch(() => undefined);
    return next;
  }
  exclusive<T>(work: (db: Connection) => Promise<T>): Promise<T> {
    return this.enqueue(() => work(this.db));
  }
  read<T>(work: (repo: SalonRepository) => Promise<T>) {
    return this.enqueue(() => work(new SqliteSalonRepository(this.db)));
  }
  transaction<T>(work: (repo: SalonRepository) => Promise<T>) {
    return this.enqueue(async () => {
      let result!: T;
      await this.db.withTransactionAsync(async () => {
        result = await work(new SqliteSalonRepository(this.db));
      });
      return result;
    });
  }
}
