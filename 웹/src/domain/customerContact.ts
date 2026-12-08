import type { Customer } from "./models.ts";
export function normalizePhone(value: string) {
  return value.normalize("NFKC").replace(/\D/g, "");
}
export function formatPhone(value: string) {
  const digits = normalizePhone(value);
  if (!/^[\d\s().-]*$/.test(value.normalize("NFKC"))) return value.trim();
  if (/^02\d{7,8}$/.test(digits))
    return `${digits.slice(0, 2)}-${digits.slice(2, -4)}-${digits.slice(-4)}`;
  if (/^0\d{9,10}$/.test(digits))
    return `${digits.slice(0, 3)}-${digits.slice(3, -4)}-${digits.slice(-4)}`;
  if (/^(15|16|18)\d{6}$/.test(digits))
    return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return value.trim();
}
export function matchesCustomer(
  customer: Pick<Customer, "name" | "phone" | "memo" | "tags_json">,
  query: string,
  includeNotes = true,
) {
  const text = query.normalize("NFKC").trim().toLowerCase();
  if (!text) return true;
  const fields =
    `${customer.name} ${customer.phone}${includeNotes ? ` ${customer.memo} ${customer.tags_json}` : ""}`
      .normalize("NFKC")
      .toLowerCase();
  if (fields.includes(text)) return true;
  const digits = normalizePhone(text);
  return (
    !!digits &&
    /^[+\d\s().-]+$/.test(text) &&
    normalizePhone(customer.phone).includes(digits)
  );
}
export class DuplicatePhoneError extends Error {
  customers: Customer[];
  constructor(customers: Customer[]) {
    super("같은 연락처를 사용하는 고객이 있습니다.");
    this.name = "DuplicatePhoneError";
    this.customers = customers;
  }
}
