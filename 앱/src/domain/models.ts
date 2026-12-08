export type Category = "BASIC" | "PREMIUM" | "ADD_ON";
export type Status = "PENDING" | "PAID" | "UNPAID";
export type BookingState = "BOOKED" | "CANCELLED" | "NO_SHOW";
export type ReversalKind =
  | "PAYMENT_VOID"
  | "REFUND"
  | "SETTLEMENT_VOID"
  | "SETTLEMENT_CORRECTION"
  | "RESERVATION_CANCEL";
export type PaymentMethod = "CARD" | "CASH" | "TRANSFER" | "VOUCHER";
export type RemainderMethod = Exclude<PaymentMethod, "VOUCHER"> | "UNPAID";
export interface SplitPayment {
  remainderMethod: RemainderMethod;
  voucherAmount?: number;
}
export interface RecordBase {
  id: string;
  created_at: string;
  updated_at: string;
  is_deleted: number;
}
export interface Customer extends RecordBase {
  name: string;
  phone: string;
  memo: string;
  tags_json: string;
  voucher_balance: number;
  unpaid_balance: number;
}
export interface TreatmentMenu extends RecordBase {
  name: string;
  category: Category;
  duration_minutes: number;
  price: number;
  description: string;
  tags_json: string;
  categories_json: string;
  is_visible: number;
  is_signature: number;
  recommended_option_ids: string[];
}
export interface MenuOptionLink extends RecordBase {
  menu_id: string;
  option_menu_id: string;
}
export interface Reservation extends RecordBase {
  booking_state: BookingState;
  state_reason: string;
  version: number;
  customer_id: string;
  starts_at: string;
  ends_at: string;
  status: Status;
  memo: string;
  voucher_first: number;
  remainder_payment_method: RemainderMethod | null;
}
export interface ReservationItem extends RecordBase {
  reservation_id: string;
  treatment_menu_id: string;
  treatment_name_snapshot: string;
  unit_price_snapshot: number;
  duration_minutes_snapshot: number;
  category_snapshot: Category;
  quantity: number;
}
export interface Booking extends Reservation {
  customer_name: string;
  customer_phone: string;
  total_amount: number;
  treatment_names: string;
  voucher_balance: number;
  outstanding: number;
  treatment_memo: string | null;
}
export interface Settlement extends RecordBase {
  state: "ACTIVE" | "VOIDED";
  voided_at: string | null;
  void_reason: string;
  refund_adjustment_amount: number;
  price_adjustment_amount: number;
  reservation_id: string;
  total_amount: number;
  initial_payment_method: PaymentMethod | "UNPAID" | "MIXED";
  unpaid_incurred_amount: number;
  treatment_memo: string;
  settled_at: string;
  fully_paid_at: string | null;
}
export interface Payment extends RecordBase {
  settlement_id: string;
  payment_method: PaymentMethod;
  payment_purpose: "INITIAL" | "RECEIVABLE";
  amount: number;
  paid_at: string;
}
export interface LedgerEntry extends RecordBase {
  customer_id: string;
  payment_id: string | null;
  entry_type: "TOP_UP" | "DEDUCT" | "REFUND" | "TOP_UP_VOID" | "TOP_UP_REFUND";
  reversal_id?: string | null;
  return_id?: string | null;
  sequence?: number;
  amount: number;
  balance_after: number;
  top_up_payment_method: PaymentMethod | null;
  occurred_at: string;
  memo: string;
}
export interface CustomerDetail {
  customer: Customer;
  bookings: Booking[];
  ledger: LedgerEntry[];
  voucherReturns: VoucherReturn[];
  voucherReversals: PaymentReversal[];
}
export interface VoucherReturn extends RecordBase {
  customer_id: string;
  original_ledger_id: string;
  kind: "TOP_UP_VOID" | "TOP_UP_REFUND";
  amount: number;
  refund_payment_method: Exclude<PaymentMethod, "VOUCHER">;
  reason: string;
  occurred_at: string;
}
export interface Report {
  deductions: number;
  total: number;
  count: number;
  incurred: number;
  methods: { method: PaymentMethod; amount: number }[];
  weeks: { week: number; amount: number }[];
  debtors: Customer[];
}
export interface PaymentRecord extends Payment {
  reversed_amount: number;
  refundable_amount: number;
}
export interface PaymentReversal extends RecordBase {
  payment_id: string;
  event_id: string;
  amount: number;
  kind: ReversalKind;
  reason: string;
  occurred_at: string;
}
export interface ReservationEvent extends RecordBase {
  reservation_id: string;
  event_type: string;
  reason: string;
  before_json: string;
  after_json: string;
}
export interface RevenueEvent extends RecordBase {
  settlement_id: string;
  payment_method: PaymentMethod;
  amount: number;
  kind: "CONFIRMED" | "REFUND" | "VOID";
  occurred_at: string;
  event_id: string | null;
}
export interface ReservationUpdate {
  startsAt: string;
  endsAt: string;
  memo: string;
  customerId: string;
  menuIds: string[];
  reason: string;
  expectedVersion: number;
}
export interface MenuInput {
  id?: string;
  name: string;
  category: Category;
  duration_minutes: number;
  price: number;
  description?: string;
  tags?: string[];
  categories?: string[];
  visible?: boolean;
  signature?: boolean;
  recommendedOptionIds?: string[];
}
export interface CustomerInput {
  id?: string;
  name: string;
  phone: string;
  memo: string;
  tags: string[];
  allowDuplicatePhone?: boolean;
}
export interface OperationReceipt extends RecordBase {
  operation_type: string;
  payload_json: string;
}
