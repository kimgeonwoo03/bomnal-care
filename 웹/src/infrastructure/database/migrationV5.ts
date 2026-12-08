export const upgradeToV5 = `
CREATE TABLE operation_receipts (
 id TEXT PRIMARY KEY NOT NULL, operation_type TEXT NOT NULL, payload_json TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1))
);
`;
