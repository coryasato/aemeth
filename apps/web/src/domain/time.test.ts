import { describe, expect, it } from "@effect/vitest";
import { ago, clock, clockSeconds, dayLabel, dayOf, duration } from "./time";

const at = Date.UTC(2026, 11, 1, 14, 2, 9);

describe("duration", () => {
  it.each([
    [0, "0 s"],
    [-5000, "0 s"],
    [38_000, "38 s"],
    [242_000, "4 min 2 s"],
    [720_000, "12 min"],
    [8_040_000, "2 h 14 min"],
    [3_600_000, "1 h"],
    [100_800_000, "1 d 4 h"],
  ])("writes %i ms as %s", (ms, text) => {
    expect(duration(ms)).toBe(text);
  });
});

describe("days and times", () => {
  it("writes the time of day in the zone it is given", () => {
    expect(clock(at, "UTC")).toBe("14:02");
    expect(clockSeconds(at, "UTC")).toBe("14:02:09");
    expect(clock(at, "Asia/Tokyo")).toBe("23:02");
  });

  it("names today, yesterday, and other days by their date", () => {
    expect(dayLabel(dayOf(at, "UTC"), at, "UTC")).toBe("Today");
    expect(dayLabel("2026-11-30", at, "UTC")).toBe("Yesterday");
    expect(dayLabel("2026-11-26", at, "UTC")).toBe("Nov 26");
    expect(dayLabel("2025-11-26", at, "UTC")).toBe("Nov 26, 2025");
    // Just after midnight in Tokyo it is already the next day there.
    expect(dayLabel("2026-12-01", Date.UTC(2026, 10, 30, 15, 30), "Asia/Tokyo")).toBe("Today");
  });

  it("counts yesterday by the calendar, across a change of clocks", () => {
    // Clocks went back in New York on 2026-11-01.
    const morning = Date.parse("2026-11-02T09:00:00-05:00");
    expect(dayLabel("2026-11-01", morning, "America/New_York")).toBe("Yesterday");
  });
});

describe("ago", () => {
  it("says an age in words, and past an hour the time", () => {
    expect(ago(at, at + 3000, "UTC")).toBe("just now");
    expect(ago(at, at - 3000, "UTC")).toBe("just now");
    expect(ago(at, at + 12_000, "UTC")).toBe("12 s ago");
    expect(ago(at, at + 7 * 60_000, "UTC")).toBe("7 min ago");
    expect(ago(at, at + 2 * 3_600_000, "UTC")).toBe("at 14:02");
  });
});
