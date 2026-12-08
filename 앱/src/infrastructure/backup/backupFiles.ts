import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { MAX_BACKUP_BYTES } from "../../application/BackupService";
import type { BackupSnapshot } from "../../domain/backup";

export async function saveBackupFile(
  text: string,
  snapshot: BackupSnapshot,
  recovery = false,
) {
  const folder = new Directory(Paths.document, "backups");
  folder.create({ idempotent: true, intermediates: true });
  const name = `${recovery ? "before-restore" : "salon-backup"}-${snapshot.createdAt.replace(/[:.]/g, "-")}-${snapshot.id.slice(0, 8)}.json`;
  const file = new File(folder, name);
  await file.write(text);
  if ((await file.text()) !== text)
    throw new Error("백업 파일 저장을 확인하지 못했습니다.");
  return file.name;
}
function localFile(name: string) {
  if (!/^[a-zA-Z0-9._-]+\.json$/.test(name))
    throw new Error("백업 파일 이름을 확인해 주세요.");
  return new File(new Directory(Paths.document, "backups"), name);
}
export async function shareBackupFile(name: string) {
  if (!(await Sharing.isAvailableAsync()))
    throw new Error("이 기기에서 파일 내보내기를 사용할 수 없습니다.");
  await Sharing.shareAsync(localFile(name).uri, {
    mimeType: "application/json",
    UTI: "public.json",
    dialogTitle: "백업 파일을 안전한 위치에 저장",
  });
}
export async function pickBackupFile() {
  const result = await DocumentPicker.getDocumentAsync({
    type: "*/*",
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!/\.json$/i.test(asset.name))
    throw new Error("앱에서 내보낸 .json 백업 파일을 선택해 주세요.");
  const file = new File(asset.uri);
  if ((asset.size ?? file.size) > MAX_BACKUP_BYTES)
    throw new Error("50MB 이하의 백업 파일을 선택해 주세요.");
  return { name: asset.name, text: await file.text() };
}
export async function readLocalBackup(name: string) {
  // Settings are included in backups; never trust imported arbitrary file paths.
  const file = localFile(name);
  if (!file.exists || file.size > MAX_BACKUP_BYTES)
    throw new Error("이 기기의 백업 파일을 찾을 수 없습니다.");
  return { name: file.name, text: await file.text() };
}
