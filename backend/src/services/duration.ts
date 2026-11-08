const DURATION_PART = /(\d+)\s*(s|m|h|d|w)/gi;
const UNIT_SECONDS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };

export function parseDuration(input: string): number {
  const source = input.trim();
  let total = 0;
  let consumed = "";
  for (const match of source.matchAll(DURATION_PART)) {
    const amount = Number(match[1]);
    const unit = match[2]?.toLowerCase();
    if (!Number.isSafeInteger(amount) || !unit) throw new Error("Invalid duration.");
    total += amount * UNIT_SECONDS[unit]!;
    consumed += match[0];
  }
  if (!total || consumed.toLowerCase().replace(/\s/g, "") !== source.toLowerCase().replace(/\s/g, "") || total > 2_419_200) {
    throw new Error("Duration must use s, m, h, d, or w and cannot exceed 28 days.");
  }
  return total;
}
