// How the UI writes a moment and a length of time. Every function takes the time zone it writes
// in, so a test gives "UTC" and the browser gives its own: nothing here reads a clock or the
// machine's settings.

const formatters = new Map<string, Intl.DateTimeFormat>();

/** One formatter per options and zone, since building one is slow and a list builds many rows. */
const formatter = (
  zone: string,
  key: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat => {
  const id = `${zone}|${key}`;
  const found = formatters.get(id);
  if (found !== undefined) {
    return found;
  }
  const made = new Intl.DateTimeFormat("en-US", { ...options, timeZone: zone });
  formatters.set(id, made);
  return made;
};

const part = (parts: ReadonlyArray<Intl.DateTimeFormatPart>, type: Intl.DateTimeFormatPartTypes) =>
  parts.find((p) => p.type === type)?.value ?? "";

/** The calendar day a moment falls on in the zone, as `2026-12-01`. */
export const dayOf = (at: number, zone: string): string => {
  const parts = formatter(zone, "day", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  return `${part(parts, "year")}-${part(parts, "month")}-${part(parts, "day")}`;
};

/** The day before a day written by `dayOf`. Calendar arithmetic, so a change of clocks is no matter. */
const dayBefore = (day: string): string =>
  new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** A day's heading in a list: "Today", "Yesterday", "Nov 26", or "Nov 26, 2025" in another year. */
export const dayLabel = (day: string, now: number, zone: string): string => {
  const today = dayOf(now, zone);
  if (day === today) {
    return "Today";
  }
  if (day === dayBefore(today)) {
    return "Yesterday";
  }
  const noon = Date.parse(`${day}T12:00:00Z`);
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return formatter("UTC", sameYear ? "md" : "ymd", {
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  }).format(noon);
};

/** The time of day, as `14:02`. */
export const clock = (at: number, zone: string): string =>
  formatter(zone, "hm", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);

/** The time of day to the second, as `14:02:09`. */
export const clockSeconds = (at: number, zone: string): string =>
  formatter(zone, "hms", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(at);

/**
 * A length of time as a person reads it: `38 s`, `4 min 2 s`, `12 min`, `2 h 14 min`, `3 d 4 h`.
 * The two largest units, the second left out when it is zero. A negative length, from clocks
 * that disagree, is written as none.
 */
export const duration = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const units: ReadonlyArray<readonly [number, string]> = [
    [86_400, "d"],
    [3600, "h"],
    [60, "min"],
    [1, "s"],
  ];
  for (const [i, [size, name]] of units.entries()) {
    if (seconds >= size) {
      const whole = Math.floor(seconds / size);
      const next = units[i + 1];
      const rest = next === undefined ? 0 : Math.floor((seconds % size) / next[0]);
      return next === undefined || rest === 0
        ? `${whole} ${name}`
        : `${whole} ${name} ${rest} ${next[1]}`;
    }
  }
  return "0 s";
};

/**
 * How long ago a moment was, as a person says it: "just now", "12 s ago", "4 min ago", or, past
 * an hour, the time of day. A moment ahead of `now`, from clocks that disagree, is just now.
 */
export const ago = (at: number, now: number, zone: string): string => {
  const seconds = Math.floor((now - at) / 1000);
  if (seconds < 5) {
    return "just now";
  }
  if (seconds < 60) {
    return `${seconds} s ago`;
  }
  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)} min ago`;
  }
  return `at ${clock(at, zone)}`;
};
