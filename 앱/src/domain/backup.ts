export const BACKUP_TABLES = [
  "customers",
  "treatment_menus",
  "treatment_menu_options",
  "reservations",
  "reservation_items",
  "settlements",
  "payments",
  "reservation_events",
  "payment_reversals",
  "voucher_returns",
  "voucher_ledger",
  "revenue_events",
  "app_settings",
  "operation_receipts",
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];
export type BackupRow = Record<string, string | number | null>;
export type BackupTables = Record<BackupTable, BackupRow[]>;
export interface BackupSnapshot {
  app: "salon-pos";
  format: 1;
  schemaVersion: number;
  id: string;
  createdAt: string;
  tables: BackupTables;
}
export interface BackupPreview {
  snapshot: BackupSnapshot;
  customers: number;
  reservations: number;
  voucherBalance: number;
  unpaidBalance: number;
}
export interface BackupRepository {
  snapshot(): Promise<BackupTables>;
  validate(tables: BackupTables): Promise<void>;
  replace(
    tables: BackupTables,
    beforeReplace: (current: BackupTables) => Promise<string>,
    restoredAt: string,
  ): Promise<void>;
  settings(): Promise<Record<string, string>>;
  setSetting(key: string, value: string, now: string): Promise<void>;
}
