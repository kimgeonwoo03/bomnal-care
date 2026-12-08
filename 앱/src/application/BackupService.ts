import {
  BACKUP_TABLES,
  type BackupPreview,
  type BackupRepository,
  type BackupSnapshot,
  type BackupTables,
} from "../domain/backup.ts";

export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
function byteLength(text: string) {
  let size = 0;
  for (const character of text) {
    const point = character.codePointAt(0)!;
    size += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
  }
  return size;
}
export class BackupService {
  private repo: BackupRepository;
  private schemaVersion: number;
  private uuid: () => string;
  private clock: () => string;
  private digest: (value: string) => Promise<string>;
  constructor(
    repo: BackupRepository,
    schemaVersion: number,
    uuid: () => string,
    clock: () => string,
    digest: (value: string) => Promise<string>,
  ) {
    this.repo = repo;
    this.schemaVersion = schemaVersion;
    this.uuid = uuid;
    this.clock = clock;
    this.digest = digest;
  }
  settings() {
    return this.repo.settings();
  }
  private async encode(tables: BackupTables) {
    const snapshot: BackupSnapshot = {
      app: "salon-pos",
      format: 1,
      schemaVersion: this.schemaVersion,
      id: this.uuid(),
      createdAt: this.clock(),
      tables,
    };
    const payload = JSON.stringify(snapshot);
    const text = JSON.stringify({
      payload,
      sha256: await this.digest(payload),
    });
    if (byteLength(text) > MAX_BACKUP_BYTES)
      throw new Error("백업 크기가 50MB를 초과했습니다.");
    return { text, snapshot };
  }
  async create() {
    const tables = await this.repo.snapshot();
    await this.repo.validate(tables);
    return this.encode(tables);
  }
  async recordCreated(createdAt: string, fileName: string) {
    await this.repo.setSetting(
      "last_backup",
      JSON.stringify({ createdAt, fileName }),
      this.clock(),
    );
  }
  async inspect(text: string): Promise<BackupPreview> {
    if (byteLength(text) > MAX_BACKUP_BYTES)
      throw new Error("50MB 이하의 백업 파일을 선택해 주세요.");
    let envelope;
    try {
      envelope = JSON.parse(text);
    } catch {
      throw new Error("읽을 수 없는 백업 파일입니다.");
    }
    if (
      !envelope ||
      typeof envelope.payload !== "string" ||
      typeof envelope.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/i.test(envelope.sha256)
    )
      throw new Error("이 앱에서 생성한 백업 파일을 선택해 주세요.");
    if ((await this.digest(envelope.payload)) !== envelope.sha256)
      throw new Error("백업 파일이 손상되었거나 내용이 변경되었습니다.");
    let value;
    try {
      value = JSON.parse(envelope.payload);
    } catch {
      throw new Error("백업 데이터 형식을 확인해 주세요.");
    }
    if (
      !value ||
      value.app !== "salon-pos" ||
      value.format !== 1 ||
      (value.schemaVersion !== this.schemaVersion &&
        !(value.schemaVersion === 4 && this.schemaVersion === 5))
    )
      throw new Error(
        "지원하지 않는 백업 버전입니다. 백업을 만든 앱과 같은 버전을 사용해 주세요.",
      );
    if (value.schemaVersion === 4 && this.schemaVersion === 5) {
      if (
        !value.tables ||
        typeof value.tables !== "object" ||
        Array.isArray(value.tables) ||
        Object.keys(value.tables).length !== BACKUP_TABLES.length - 1 ||
        Object.hasOwn(value.tables, "operation_receipts")
      )
        throw new Error("기존 백업의 테이블 정보를 확인해 주세요.");
      value.tables = { ...value.tables, operation_receipts: [] };
      value.schemaVersion = 5;
    }
    if (
      typeof value.id !== "string" ||
      typeof value.createdAt !== "string" ||
      !Number.isFinite(Date.parse(value.createdAt)) ||
      !value.tables ||
      typeof value.tables !== "object" ||
      Array.isArray(value.tables) ||
      Object.keys(value.tables).length !== BACKUP_TABLES.length ||
      BACKUP_TABLES.some((name) => !Array.isArray(value.tables[name]))
    )
      throw new Error("백업에 필요한 정보가 누락되었습니다.");
    await this.repo.validate(value.tables);
    const snapshot = value as BackupSnapshot;
    const customers = snapshot.tables.customers.filter(
      (v) => v.is_deleted === 0,
    );
    return {
      snapshot,
      customers: customers.length,
      reservations: snapshot.tables.reservations.filter(
        (v) => v.is_deleted === 0,
      ).length,
      voucherBalance: customers.reduce(
        (n, v) => n + Number(v.voucher_balance),
        0,
      ),
      unpaidBalance: customers.reduce(
        (n, v) => n + Number(v.unpaid_balance),
        0,
      ),
    };
  }
  async restore(
    text: string,
    saveRecovery: (text: string, snapshot: BackupSnapshot) => Promise<string>,
  ) {
    // Revalidate the exact selected content immediately before replacement.
    const preview = await this.inspect(text);
    await this.repo.replace(
      preview.snapshot.tables,
      async (tables) => {
        const recovery = await this.encode(tables);
        return saveRecovery(recovery.text, recovery.snapshot);
      },
      this.clock(),
    );
  }
}
