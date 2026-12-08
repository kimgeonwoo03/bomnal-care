import * as DocumentPicker from "expo-document-picker";
import { MAX_BACKUP_BYTES } from "../../application/BackupService";
import type { BackupSnapshot } from "../../domain/backup";

// Recovery files live in IndexedDB so full SQLite restoration cannot remove them.
function backupStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open("bomnal-backup-files", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("files");
    open.onerror = () =>
      reject(new Error("브라우저 백업 저장소를 열지 못했습니다."));
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction("files", mode);
      const request = work(transaction.objectStore("files"));
      transaction.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      transaction.onabort = transaction.onerror = () => {
        db.close();
        reject(
          new Error(
            "브라우저 백업 파일 처리에 실패했습니다. 저장 공간을 확인해 주세요.",
          ),
        );
      };
    };
  });
}
export async function saveBackupFile(
  text: string,
  snapshot: BackupSnapshot,
  recovery = false,
) {
  const name = `${recovery ? "before-restore" : "salon-backup"}-${snapshot.createdAt.replace(/[:.]/g, "-")}-${snapshot.id.slice(0, 8)}.json`;
  await backupStore("readwrite", (store) => store.put(text, name));
  if ((await readLocalBackup(name)).text !== text)
    throw new Error("백업 저장을 확인하지 못했습니다.");
  return name;
}
export async function readLocalBackup(name: string) {
  if (!/^[a-zA-Z0-9._-]+\.json$/.test(name))
    throw new Error("백업 파일 이름을 확인해 주세요.");
  const text = await backupStore<unknown>("readonly", (store) =>
    store.get(name),
  );
  if (typeof text !== "string")
    throw new Error("이 브라우저의 백업 파일을 찾을 수 없습니다.");
  if (new Blob([text]).size > MAX_BACKUP_BYTES)
    throw new Error("50MB 이하의 백업 파일을 선택해 주세요.");
  return { name, text };
}
export async function shareBackupFile(name: string) {
  const { text } = await readLocalBackup(name);
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export async function pickBackupFile() {
  const result = await DocumentPicker.getDocumentAsync({
    type: "*/*",
    multiple: false,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!/\.json$/i.test(asset.name))
    throw new Error("앱에서 내보낸 .json 백업 파일을 선택해 주세요.");
  if (!asset.file)
    throw new Error("파일을 읽지 못했습니다. 다시 선택해 주세요.");
  if (asset.file.size > MAX_BACKUP_BYTES)
    throw new Error("50MB 이하의 백업 파일을 선택해 주세요.");
  return { name: asset.name, text: await asset.file.text() };
}
