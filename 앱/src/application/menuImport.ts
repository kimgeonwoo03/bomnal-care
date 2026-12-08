import type { MenuInput } from "../domain/models.ts";
import {
  canonicalCategoryLabel,
  categoryForLabel,
  categoryForLabels,
} from "../domain/menuCategory.ts";
import { MAX_MONEY } from "./validation.ts";
export interface ImportRow extends MenuInput {
  row: number;
  errors: string[];
}
const aliases = {
  name: ["시술명", "name"],
  category: ["카테고리", "category"],
  duration: [
    "소요시간(분)",
    "소요시간",
    "duration_minutes",
    "추천시간(분)",
    "추천시간",
  ],
  price: ["가격(원)", "시술가격", "가격", "price"],
};
export function validateMenuRows(
  rows: unknown[][],
  existingNames: string[] = [],
): ImportRow[] {
  if (rows.length < 2)
    throw new Error(
      "첫 행에 제목, 두 번째 행부터 시술 데이터를 입력해 주세요.",
    );
  if (rows.length > 1001)
    throw new Error("한 번에 1,000행까지만 등록할 수 있습니다.");
  const header = rows[0].map((v) =>
    String(v ?? "")
      .trim()
      .replace(/\s/g, ""),
  );
  const columns = Object.fromEntries(
    Object.entries(aliases).map(([k, values]) => [
      k,
      header.findIndex((h) => values.includes(h)),
    ]),
  );
  if ([columns.name, columns.price].some((v) => v < 0))
    throw new Error("필수 열: 시술명, 가격(원).");
  const result: ImportRow[] = rows.slice(1).flatMap((row, i) => {
    if (row.every((cell) => String(cell ?? "").trim() === "")) return [];
    const name = String(row[columns.name] ?? "").trim();
    const categoryTexts = String(
      columns.category < 0 ? "기본 케어" : (row[columns.category] ?? ""),
    )
      .split(/[|;]/)
      .map((v) => v.trim());
    const categoryValues = categoryTexts.map(categoryForLabel);
    const cat = categoryForLabels(categoryTexts);
    const priceText = String(row[columns.price] ?? "").trim();
    const minutesText =
      columns.duration < 0 ? "60" : String(row[columns.duration] ?? "").trim();
    const numericPrice = priceText.match(
      /^₩?\s*(\d+|\d{1,3}(?:,\d{3})+)\s*원?$/,
    )?.[1];
    const price =
      numericPrice === undefined ? NaN : Number(numericPrice.replace(/,/g, ""));
    const minutes = /^\d+$/.test(minutesText) ? Number(minutesText) : NaN;
    const errors: string[] = [];
    if (!name) errors.push("시술명 누락");
    if (categoryValues.some((v) => !v)) errors.push("카테고리 오류");
    if (
      !minutesText ||
      !Number.isInteger(minutes) ||
      minutes < 1 ||
      minutes > 1440
    )
      errors.push("소요시간은 1~1440분");
    if (
      !priceText ||
      !Number.isSafeInteger(price) ||
      price < 0 ||
      price > MAX_MONEY
    )
      errors.push("가격은 0~1조 원 정수");
    if (existingNames.includes(name)) errors.push("기존 시술명과 중복");
    return {
      row: i + 2,
      name,
      category: cat,
      categories: categoryTexts.map(canonicalCategoryLabel),
      price,
      duration_minutes: minutes,
      errors,
    };
  });
  const counts = new Map<string, number>();
  for (const r of result) counts.set(r.name, (counts.get(r.name) ?? 0) + 1);
  for (const r of result)
    if (r.name && counts.get(r.name)! > 1)
      r.errors.push("파일 안의 시술명 중복");
  return result;
}
