import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { readMenuWorkbook } from "./readMenuWorkbook";

export async function pickMenuFile(existingNames: string[]) {
  const result = await DocumentPicker.getDocumentAsync({
    type: "*/*",
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!/\.(xlsx|csv)$/i.test(asset.name))
    throw new Error(".xlsx 또는 UTF-8 .csv 파일을 선택해 주세요.");
  const file = new File(asset.uri);
  if ((asset.size ?? file.size) > 5 * 1024 * 1024)
    throw new Error("5MB 이하의 파일을 선택해 주세요.");
  const contents = /\.csv$/i.test(asset.name)
    ? await file.text()
    : await file.arrayBuffer();
  return { name: asset.name, rows: readMenuWorkbook(contents, existingNames) };
}
