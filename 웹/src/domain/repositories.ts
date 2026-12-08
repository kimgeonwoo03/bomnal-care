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
} from "./models.ts";

export interface CustomerRepository {
  customers(): Promise<Customer[]>;
  customer(id: string): Promise<Customer | null>;
  saveCustomer(row: Customer): Promise<void>;
  changeBalances(
    id: string,
    voucherDelta: number,
    unpaidDelta: number,
    now: string,
  ): Promise<void>;
  customerDetail(id: string): Promise<CustomerDetail>;
}
export interface MenuRepository {
  menus(): Promise<TreatmentMenu[]>;
  menu(id: string): Promise<TreatmentMenu | null>;
  saveMenu(row: TreatmentMenu): Promise<void>;
  replaceMenuOptions(
    menuId: string,
    links: MenuOptionLink[],
    now: string,
  ): Promise<void>;
  archiveMenu(id: string, now: string): Promise<void>;
}
export interface ReservationRepository {
  bookings(
    from?: string,
    until?: string,
    customerId?: string,
  ): Promise<Booking[]>;
  reservation(id: string): Promise<Reservation | null>;
  items(id: string): Promise<ReservationItem[]>;
  hasOverlap(from: string, until: string, excludeId?: string): Promise<boolean>;
  updateReservation(
    id: string,
    input: ReservationUpdate,
    now: string,
  ): Promise<void>;
  setBookingState(
    id: string,
    state: BookingState,
    reason: string,
    now: string,
  ): Promise<void>;
  retainItems(id: string, ids: string[], now: string): Promise<void>;
  insertEvent(event: ReservationEvent): Promise<void>;
  completeEvent(id: string, after: string, now: string): Promise<void>;
  events(id: string): Promise<ReservationEvent[]>;
  insertReservation(row: Reservation): Promise<void>;
  insertItem(row: ReservationItem): Promise<void>;
  setStatus(id: string, from: string, to: string, now: string): Promise<void>;
}
export interface SettlementRepository {
  operationReceipt(id: string): Promise<OperationReceipt | null>;
  insertOperationReceipt(row: OperationReceipt): Promise<void>;
  settlement(reservationId: string): Promise<Settlement | null>;
  insertSettlement(row: Settlement): Promise<void>;
  completeSettlement(id: string, now: string): Promise<void>;
  insertPayment(row: Payment): Promise<void>;
  paymentTotal(settlementId: string): Promise<number>;
  insertLedger(row: LedgerEntry): Promise<void>;
  insertVoucherReturn(row: VoucherReturn): Promise<void>;
  settlements(reservationId: string): Promise<Settlement[]>;
  payments(settlementId: string): Promise<PaymentRecord[]>;
  reversals(settlementId: string): Promise<PaymentReversal[]>;
  insertReversal(row: PaymentReversal): Promise<void>;
  voidSettlement(id: string, reason: string, now: string): Promise<void>;
  addRefundAdjustment(id: string, amount: number, now: string): Promise<void>;
  clearFullyPaid(id: string, now: string): Promise<void>;
  insertRevenue(row: RevenueEvent): Promise<void>;
}
export interface ReportRepository {
  report(
    from: string,
    until: string,
    weekBoundaries: string[],
  ): Promise<Report>;
}
export type SalonRepository = CustomerRepository &
  MenuRepository &
  ReservationRepository &
  SettlementRepository &
  ReportRepository;
export interface UnitOfWork {
  read<T>(work: (repo: SalonRepository) => Promise<T>): Promise<T>;
  transaction<T>(work: (repo: SalonRepository) => Promise<T>): Promise<T>;
}
