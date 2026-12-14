function dateParts(date: Date, timeZone: string) {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  return Object.fromEntries(formatted.map((part) => [part.type, part.value]));
}

export function parseDateTimeInTimezone(input: string, timeZone: string) {
  const match = input.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) throw new Error("Use local time as `YYYY-MM-DD HH:mm`, or provide ISO time with an explicit timezone offset.");
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText ?? "0");
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    throw new Error("The scheduled local date/time is invalid.");
  }
  const requestedUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const normalized = new Date(requestedUtc);
  if (normalized.getUTCFullYear() !== year || normalized.getUTCMonth() !== month - 1 || normalized.getUTCDate() !== day) {
    throw new Error("The scheduled local date/time is invalid.");
  }
  try {
    new Intl.DateTimeFormat("en", { timeZone }).format(normalized);
  } catch {
    throw new Error(`Unknown timezone: ${timeZone}.`);
  }
  let candidate = requestedUtc;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = dateParts(new Date(candidate), timeZone);
    const representedUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second)
    );
    const correction = requestedUtc - representedUtc;
    if (correction === 0) return new Date(candidate);
    candidate += correction;
  }
  throw new Error(`That local time does not exist in ${timeZone} because of a timezone transition.`);
}

export function parseScheduledDate(input: string, timeZone: string, now = Date.now()) {
  const date = /(?:Z|[+-]\d{2}:\d{2})$/i.test(input)
    ? new Date(input)
    : parseDateTimeInTimezone(input, timeZone);
  if (Number.isNaN(date.getTime())) throw new Error("Scheduled date/time is invalid.");
  if (date.getTime() < now + 60_000) throw new Error("Scheduled broadcasts must be at least one minute in the future.");
  return date;
}
