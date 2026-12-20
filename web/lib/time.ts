const units = [
  ["month", 30 * 86_400],
  ["week", 7 * 86_400],
  ["day", 86_400],
  ["hour", 3600],
  ["minute", 60],
] as const;

/** "3 days ago" for a moment, both in Unix seconds. */
export function timeAgo(then: number, now: number, language: string): string {
  const format = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  const passed = now - then;
  const [unit, size] = units.find(([, size]) => passed >= size) ?? ["second", 0];
  return format.format(size ? -Math.floor(passed / size) : 0, unit);
}
