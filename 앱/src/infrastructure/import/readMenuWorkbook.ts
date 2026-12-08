import * as XLSX from "xlsx";
import { validateMenuRows } from "../../application/menuImport.ts";

export function readMenuWorkbook(
  contents: string | ArrayBuffer,
  existingNames: string[] = [],
) {
  const workbook = XLSX.read(contents, {
    type: typeof contents === "string" ? "string" : "array",
    raw: true,
    sheetRows: 1002,
  });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error("읽을 수 있는 시트가 없습니다.");
  const range = XLSX.utils.decode_range(
    sheet["!fullref"] ?? sheet["!ref"] ?? "A1",
  );
  if (range.e.r > 1000)
    throw new Error(
      "제목 다음 1,000행까지 가져올 수 있습니다. 빈 행을 제거하거나 파일을 나눠 주세요.",
    );
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    blankrows: true,
    range: 0,
  });
  return validateMenuRows(rows, existingNames);
}
