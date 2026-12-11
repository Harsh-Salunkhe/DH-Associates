export function parseDateOnly(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  if (isNaN(d.getTime())) return null;
  if (d.toISOString().slice(0, 10) !== value) return null;
  return d;
}
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function currentMonthIST() {
  const d = new Date(Date.now() + IST_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function monthRanges(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [y, m] = month.split("-").map(Number);
  const dateStart = new Date(Date.UTC(y, m - 1, 1));
  const dateEnd = new Date(Date.UTC(y, m, 1));
  return {
    dateStart,
    dateEnd,
    instantStart: new Date(dateStart.getTime() - IST_OFFSET_MS),
    instantEnd: new Date(dateEnd.getTime() - IST_OFFSET_MS),
  };
}

export function istDay(instant: Date) {
  return Math.floor((instant.getTime() + IST_OFFSET_MS) / DAY_MS);
}

export function dateDay(date: Date) {
  return Math.floor(date.getTime() / DAY_MS);
}