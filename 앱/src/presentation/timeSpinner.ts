export const SPINNER_HOURS = Array.from({ length: 24 }, (_, i) => i);
export const SPINNER_MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
export function spinnerTime(value: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return { hour: 10, minute: 0 };
  const [hour, minute] = value.split(":").map(Number);
  return { hour, minute: Math.floor(minute / 5) * 5 };
}
export function spinnerTimeLabel(hour: number, minute: number) {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
export function suggestedSpinnerDuration(minutes: number) {
  return Math.ceil(minutes / 5) * 5;
}
export type SpinnerUnit = "hour" | "minute";
export class TimeSpinnerDraft {
  private value: { hour: number; minute: number };
  private moving = { hour: false, minute: false };
  constructor(value: string) {
    this.value = spinnerTime(value);
  }
  update(unit: SpinnerUnit, value: number) {
    this.value[unit] = value;
  }
  setMoving(unit: SpinnerUnit, moving: boolean) {
    this.moving[unit] = moving;
  }
  confirm() {
    return this.moving.hour || this.moving.minute
      ? null
      : spinnerTimeLabel(this.value.hour, this.value.minute);
  }
}
