import type { RunSummary } from "@aemeth/core";
import { dayOf } from "./time";

// The run list's folding (design decision 60): within one day, the runs of one recipe at one
// version, started by one service token, that all succeeded, become one line at the place of
// the latest, with the span of their start times. A run a person started is never folded, and
// nothing but a success is. It is a pure function of the rows that were loaded, so unfolding
// every line gives back exactly those rows, in their order.

/** One line of a day: a run, or the line that stands for a fold. */
export type Line =
  | {
      readonly _tag: "Run";
      readonly run: RunSummary;
      /** The fold this run belongs to, when it is shown because its fold is open. */
      readonly fold: string | null;
    }
  | {
      readonly _tag: "Fold";
      readonly key: string;
      /** Newest first, as loaded. Two or more. */
      readonly runs: ReadonlyArray<RunSummary>;
      /** The first of `runs`, whose place the line takes, and the last. */
      readonly latest: RunSummary;
      readonly earliest: RunSummary;
      readonly open: boolean;
    };

/** One day's group: its calendar day, how many loaded runs it holds, and its lines. */
export type Day = {
  readonly day: string;
  readonly count: number;
  readonly lines: ReadonlyArray<Line>;
};

/** Whether a run may be folded, and with which others: `null` when it is never folded. */
const foldKey = (run: RunSummary, day: string): string | null =>
  run.state === "Succeeded" && run.startedBy !== null && run.startedBy.startsWith("service:")
    ? `${day}|${run.recipe.id}|${run.recipe.version}|${run.startedBy}`
    : null;

/**
 * The loaded rows, newest first, as days of lines. `open` holds the keys of the folds the person
 * opened: an open fold keeps its line, and its runs follow in their own places.
 */
export const foldRuns = (
  rows: ReadonlyArray<RunSummary>,
  zone: string,
  open: ReadonlySet<string>,
): ReadonlyArray<Day> => {
  const days: Array<{ day: string; runs: Array<RunSummary> }> = [];
  for (const run of rows) {
    const day = dayOf(run.startedAt, zone);
    const last = days.at(-1);
    if (last !== undefined && last.day === day) {
      last.runs.push(run);
    } else {
      days.push({ day, runs: [run] });
    }
  }
  return days.map(({ day, runs }) => {
    const members = new Map<string, Array<RunSummary>>();
    for (const run of runs) {
      const key = foldKey(run, day);
      if (key !== null) {
        members.set(key, [...(members.get(key) ?? []), run]);
      }
    }
    const lines: Array<Line> = [];
    for (const run of runs) {
      const key = foldKey(run, day);
      const fold = key === null ? undefined : members.get(key);
      if (key === null || fold === undefined || fold.length < 2) {
        lines.push({ _tag: "Run", run, fold: null });
        continue;
      }
      const isOpen = open.has(key);
      if (fold[0] === run) {
        lines.push({
          _tag: "Fold",
          key,
          runs: fold,
          latest: run,
          earliest: fold.at(-1) ?? run,
          open: isOpen,
        });
      }
      if (isOpen) {
        lines.push({ _tag: "Run", run, fold: key });
      }
    }
    return { day, count: runs.length, lines };
  });
};

/** The runs drawn as rows of their own, in order. With every fold open, every loaded run. */
export const shownRuns = (days: ReadonlyArray<Day>): ReadonlyArray<RunSummary> =>
  days.flatMap(({ lines }) => lines.flatMap((line) => (line._tag === "Run" ? [line.run] : [])));
