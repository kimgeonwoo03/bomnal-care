import type { Category } from "./models.ts";

export const CATEGORY_LABELS: Record<Category, string> = {
  BASIC: "기본 케어",
  PREMIUM: "프리미엄 관리",
  ADD_ON: "추가 옵션",
};
export const DEFAULT_MENU_CATEGORIES = [
  "기본 케어",
  "프리미엄 관리",
  "스페셜 윤곽",
  "추가 옵션",
];
const aliases: Record<string, Category> = {
  기본케어: "BASIC",
  BASIC: "BASIC",
  프리미엄: "PREMIUM",
  프리미엄관리: "PREMIUM",
  스페셜윤곽: "PREMIUM",
  "스페셜/패키지": "PREMIUM",
  PREMIUM: "PREMIUM",
  추가옵션: "ADD_ON",
  "추가/옵션": "ADD_ON",
  ADD_ON: "ADD_ON",
};
export function categoryForLabel(label: string): Category | undefined {
  const key = label.trim().replace(/\s/g, "");
  return Object.prototype.hasOwnProperty.call(aliases, key)
    ? aliases[key]
    : undefined;
}
export function categoryForLabels(
  labels: readonly string[],
  fallback: Category = "BASIC",
): Category {
  const types = new Set(labels.map(categoryForLabel));
  return types.has("ADD_ON")
    ? "ADD_ON"
    : types.has("PREMIUM")
      ? "PREMIUM"
      : types.has("BASIC")
        ? "BASIC"
        : fallback;
}
export function canonicalCategoryLabel(label: string) {
  const trimmed = label.trim();
  if (trimmed === "스페셜 윤곽" || trimmed === "스페셜/패키지") return trimmed;
  const type = categoryForLabel(trimmed);
  return type ? CATEGORY_LABELS[type] : trimmed;
}
