import type { RunSummary } from "@aemeth/core";
import { afterAll, describe, expect, it } from "@effect/vitest";
import { Schema } from "effect";
import { summary } from "../testing/runs";
import { foldRuns, shownRuns } from "./fold";
import type { Day } from "./fold";

const day = 86_400_000;
const noon = Date.UTC(2026, 11, 1, 12);
const zone = "UTC";

/** Each row as picks: its day back, recipe, version, who started it, its state. */
const Picks = Schema.Array(
  Schema.Tuple([
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 2 })),
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2 })),
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 4 })),
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 })),
  ]),
).check(Schema.isMinLength(20), Schema.isMaxLength(60));

const actors: ReadonlyArray<string | null> = [
  "service:aa",
  "service:aa",
  "service:bb",
  "ana@example.com",
  null,
];
const states = [
  "Succeeded",
  "Succeeded",
  "Succeeded",
  "Failed",
  "Cancelled",
  "Running",
  "WaitingForApproval",
] as const;

/** A page as the engine gives it: newest first, each run a minute before the one above it. */
const pageOf = (picks: typeof Picks.Type): ReadonlyArray<RunSummary> =>
  picks
    .toSorted((a, b) => a[0] - b[0])
    .map(([back, recipe, version, by, state], i) => {
      const startedAt = noon - back * day - i * 60_000;
      const base = {
        runId: `run${String(i).padStart(3, "0")}`,
        recipe: { id: recipe === 0 ? "restore-drill" : "environment-cleanup", version },
        startedAt,
        startedBy: actors[by] ?? null,
      };
      const s = states[state] ?? "Succeeded";
      return summary(
        s === "Running"
          ? { ...base, state: s }
          : s === "WaitingForApproval"
            ? { ...base, state: s, waitingSince: startedAt + 1000 }
            : { ...base, state: s, endedAt: startedAt + 30_000 },
      );
    });

const foldKeys = (days: ReadonlyArray<Day>) =>
  days.flatMap(({ lines }) => lines.flatMap((line) => (line._tag === "Fold" ? [line.key] : [])));

const runs = { arbitrary: { runs: 400 } };

describe("foldRuns", () => {
  let pages = 0;
  let folds = 0;
  let pagesWithAFold = 0;
  let personSuccesses = 0;

  afterAll(() => {
    // The generator reaches what the property is about, not only pages with nothing to fold.
    expect(pages).toBe(400);
    expect(folds).toBeGreaterThan(200);
    expect(pagesWithAFold).toBeGreaterThan(150);
    expect(personSuccesses).toBeGreaterThan(150);
  });

  it.prop(
    "unfolding every fold gives back exactly the rows that were loaded (design decision 60)",
    [Picks],
    ([picks]) => {
      const rows = pageOf(picks);
      const closed = foldRuns(rows, zone, new Set());
      const open = foldRuns(rows, zone, new Set(foldKeys(closed)));
      expect(shownRuns(open)).toEqual(rows);
      // Folded or not, each day counts every run loaded on it.
      expect(closed.map(({ count }) => count)).toEqual(open.map(({ count }) => count));
      expect(closed.reduce((n, { count }) => n + count, 0)).toBe(rows.length);
    },
    runs,
  );

  it.prop(
    "folds only a day's successes of one recipe at one version by one service token, at the place of the latest",
    [Picks],
    ([picks]) => {
      const rows = pageOf(picks);
      const days = foldRuns(rows, zone, new Set());
      // What the lines stand for, folded: every run once.
      const standsFor = days.flatMap(({ lines }) =>
        lines.flatMap((line) => (line._tag === "Run" ? [line.run] : line.runs)),
      );
      expect(standsFor.map(({ runId }) => runId).toSorted()).toEqual(
        rows.map(({ runId }) => runId).toSorted(),
      );
      // Each line sits where its first run sat.
      const firsts = days.flatMap(({ lines }) =>
        lines.map((line) => (line._tag === "Run" ? line.run : line.latest)),
      );
      const positions = firsts.map((run) => rows.indexOf(run));
      expect(positions).toEqual(positions.toSorted((a, b) => a - b));
      let sawFold = false;
      for (const { lines } of days) {
        const folded = new Set<string>();
        for (const line of lines) {
          if (line._tag === "Fold") {
            sawFold = true;
            folds += 1;
            folded.add(line.key);
            const [first] = line.runs;
            expect(line.runs.length).toBeGreaterThanOrEqual(2);
            for (const run of line.runs) {
              expect(run.state).toBe("Succeeded");
              expect(run.startedBy?.startsWith("service:")).toBe(true);
              expect([run.startedBy, run.recipe]).toEqual([first?.startedBy, first?.recipe]);
            }
          } else if (
            line.run.state === "Succeeded" &&
            line.run.startedBy !== null &&
            !line.run.startedBy.startsWith("service:")
          ) {
            personSuccesses += 1;
          }
        }
        // A run left on its own line had nothing of its kind to fold with.
        for (const line of lines) {
          if (
            line._tag === "Run" &&
            line.run.state === "Succeeded" &&
            line.run.startedBy?.startsWith("service:") === true
          ) {
            const twins = lines.filter(
              (other) =>
                other._tag === "Run" &&
                other !== line &&
                other.run.state === "Succeeded" &&
                other.run.startedBy === line.run.startedBy &&
                other.run.recipe.id === line.run.recipe.id &&
                other.run.recipe.version === line.run.recipe.version,
            );
            expect(twins).toEqual([]);
          }
        }
      }
      pages += 1;
      pagesWithAFold += sawFold ? 1 : 0;
    },
    runs,
  );

  it("never folds a run a person started, a failure, or a run that has not ended", () => {
    const rows = pageOf([
      [0, 0, 1, 3, 0],
      [0, 0, 1, 3, 0],
      [0, 0, 1, 0, 3],
      [0, 0, 1, 0, 3],
      [0, 0, 1, 0, 5],
      [0, 0, 1, 0, 5],
    ]);
    const [today] = foldRuns(rows, zone, new Set());
    expect(today?.lines.map((line) => line._tag)).toEqual([
      "Run",
      "Run",
      "Run",
      "Run",
      "Run",
      "Run",
    ]);
  });

  it("groups by the calendar day in the zone it is given", () => {
    // 23:30 UTC on Nov 30 is Dec 1 in Tokyo.
    const late = pageOf([[0, 0, 1, 0, 0]]).map((run) => ({
      ...run,
      startedAt: Date.UTC(2026, 10, 30, 23, 30),
    }));
    expect(foldRuns(late, "UTC", new Set())[0]?.day).toBe("2026-11-30");
    expect(foldRuns(late, "Asia/Tokyo", new Set())[0]?.day).toBe("2026-12-01");
  });

  it("puts an open fold's line before its runs, each in its own place", () => {
    const rows = pageOf([
      [0, 0, 1, 0, 0],
      [0, 1, 1, 3, 3],
      [0, 0, 1, 0, 0],
    ]);
    const closed = foldRuns(rows, zone, new Set());
    expect(closed[0]?.lines.map((line) => line._tag)).toEqual(["Fold", "Run"]);
    const open = foldRuns(rows, zone, new Set(foldKeys(closed)));
    expect(open[0]?.lines.map((line) => (line._tag === "Fold" ? "Fold" : line.run.runId))).toEqual([
      "Fold",
      "run000",
      "run001",
      "run002",
    ]);
  });
});
