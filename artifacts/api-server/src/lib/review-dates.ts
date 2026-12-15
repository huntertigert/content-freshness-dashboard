const calendarDatePattern = /^\d{4}-\d{2}-\d{2}$/;

export function parseCalendarDate(value: unknown): Date | null {
  if (typeof value !== "string" || !calendarDatePattern.test(value)) {
    return null;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(0);
  date.setUTCHours(12, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);

  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
}

export function parseReviewedOnDate(value: unknown, today = new Date()): Date | null {
  const date = parseCalendarDate(value);
  if (!date || typeof value !== "string" || value > today.toISOString().slice(0, 10)) {
    return null;
  }

  return date;
}

export function addSixMonthsClamped(date: Date): Date {
  const result = new Date(date);
  const dayOfMonth = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + 6);

  const lastDayOfTargetMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(dayOfMonth, lastDayOfTargetMonth));

  return result;
}
