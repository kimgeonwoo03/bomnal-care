import { openDatabaseAsync } from "expo-sqlite";
import {
  randomUUID,
  digestStringAsync,
  CryptoDigestAlgorithm,
} from "expo-crypto";
import { SalonService } from "../../application/SalonService.ts";
import { BackupService } from "../../application/BackupService.ts";
import { migrateDatabase, DATABASE_VERSION } from "./migrateDatabase.ts";
import { SerializedUnitOfWork } from "./SqliteSalonRepository.ts";
import { SqliteBackupRepository } from "./SqliteBackupRepository.ts";
import { prepareDatabase, releaseDatabase } from "./databaseEnvironment";

let instance:
  | Promise<{ service: SalonService; backup: BackupService }>
  | undefined;
export type InitializationPhase = "opening" | "migrating" | "ready";
let phase: InitializationPhase = "opening";
const listeners = new Set<(phase: InitializationPhase) => void>();

function reportPhase(next: InitializationPhase) {
  phase = next;
  for (const listener of listeners) listener(next);
}

export async function openSalon(
  onPhase?: (phase: InitializationPhase) => void,
) {
  if (onPhase) listeners.add(onPhase);
  try {
    if (!instance) {
      reportPhase("opening");
      instance = initialize().catch((error) => {
        instance = undefined;
        throw error;
      });
    }
    onPhase?.(phase);
    return await instance;
  } finally {
    if (onPhase) listeners.delete(onPhase);
  }
}
async function initialize() {
  await prepareDatabase();
  let db;
  try {
    db = await openDatabaseAsync("salon-pos.db");
    await db.execAsync(
      "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
    );
    reportPhase("migrating");
    await migrateDatabase(db);
    const uow = new SerializedUnitOfWork(db);
    const clock = () => new Date().toISOString();
    const services = {
      service: new SalonService(uow, randomUUID, clock),
      backup: new BackupService(
        new SqliteBackupRepository(
          uow,
          () => openDatabaseAsync(":memory:", { useNewConnection: true }),
          randomUUID,
        ),
        DATABASE_VERSION,
        randomUUID,
        clock,
        (value) => digestStringAsync(CryptoDigestAlgorithm.SHA256, value),
      ),
    };
    reportPhase("ready");
    return services;
  } catch (error) {
    try {
      await db?.closeAsync();
    } finally {
      releaseDatabase();
    }
    throw error;
  }
}
