/**
 * Утилиты для работы с датами концертов (таймзона Москвы).
 */

const MOSCOW_TZ = "Europe/Moscow";

/** Начало календарного дня в Москве */
export function startOfDayMoscow(date: Date = new Date()): Date {
  const parts = getMoscowDateParts(date);
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day, -3, 0, 0));
}

/** Конец календарного дня в Москве */
export function endOfDayMoscow(date: Date = new Date()): Date {
  const start = startOfDayMoscow(date);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

export function parseIsoDate(value: string): Date {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Некорректная дата: ${value}`);
  }
  return parsed;
}

export function toIsoDateOnly(date: Date): string {
  const parts = getMoscowDateParts(date);
  const y = parts.year;
  const m = String(parts.month).padStart(2, "0");
  const d = String(parts.day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isSameMoscowDay(a: Date, b: Date): boolean {
  return toIsoDateOnly(a) === toIsoDateOnly(b);
}

export function isWeekendMoscow(date: Date): boolean {
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: MOSCOW_TZ,
    weekday: "short",
  }).format(date);
  return weekday === "Sat" || weekday === "Sun";
}

export function formatConcertDateTime(date: Date, time: string): string {
  const parts = getMoscowDateParts(date);
  const dateStr = `${parts.day}.${String(parts.month).padStart(2, "0")}.${parts.year}`;
  return `${dateStr} ${time} (МСК)`;
}

function getMoscowDateParts(date: Date): {
  year: number;
  month: number;
  day: number;
} {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: MOSCOW_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const [year, month, day] = formatter.format(date).split("-").map(Number);
  return { year, month, day };
}

/** Смещение от «сегодня» в mock-данных → абсолютная дата */
export function resolveDayOffset(dayOffset: number, base: Date = new Date()): Date {
  const start = startOfDayMoscow(base);
  return addDays(start, dayOffset);
}
