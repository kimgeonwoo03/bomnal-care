export const won = (value: number) => `${value.toLocaleString("ko-KR")}원`;
export const methodLabel = {
  CARD: "카드",
  CASH: "현금",
  TRANSFER: "이체",
  VOUCHER: "금액권",
  UNPAID: "미수",
};
export function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export const timeLabel = (value: string) =>
  new Date(value).toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export const dayLabel = (value: string) =>
  new Date(value).toLocaleDateString("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "short",
  });
export function parseLocalDateTime(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time))
    throw new Error("날짜는 YYYY-MM-DD, 시간은 HH:mm 형식으로 입력해 주세요.");
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  const result = new Date(y, m - 1, d, h, min);
  if (
    result.getFullYear() !== y ||
    result.getMonth() !== m - 1 ||
    result.getDate() !== d ||
    h > 23 ||
    min > 59
  )
    throw new Error("유효한 날짜와 시간을 입력해 주세요.");
  return result.toISOString();
}
