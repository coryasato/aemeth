import { Option, Result } from "effect";
import type { Path, RunEvent, ValidRecipe } from "../index";
import { progressOf } from "../index";
import { showLog } from "./events";

// The check of `progressOf` at every prefix of a finished run's log (M3 B2), for the property
// test in core and for the recipe files' own test. `followsRecipe` and `progressOf` are one
// walk, so neither can judge the other: the second opinion here reads the events alone, for
// which entries have begun and whether anything starts again for one that was called over.

const keyOf = (entry: { readonly phase: string; readonly step: string }): string =>
  `${entry.phase} ${entry.step}`;

/** The entry an event begins work for, if it begins any. */
const begunBy = (event: RunEvent): string | undefined => {
  switch (event._tag) {
    case "StepStarted": {
      return keyOf(event);
    }
    case "GateOpened": {
      return keyOf({ phase: "Main", step: event.step });
    }
    case "UndoStarted": {
      return keyOf({ phase: "Undo", step: event.step });
    }
    default: {
      return undefined;
    }
  }
};

export type PrefixReport = {
  /** Every way a prefix's progress disagrees with the path the run took. Empty when none does. */
  readonly problems: ReadonlyArray<string>;
  /** What came up at some prefix, for a coverage test. */
  readonly reached: ReadonlySet<string>;
  readonly prefixes: number;
};

/**
 * Holds `progressOf` at every prefix of a finished run's log to the path the run took: what is
 * over is the start of that path and never shrinks, nothing starts again for an entry that is
 * over, the entry in progress has begun and is the path's next, and the whole log gives the path.
 */
export const checkPrefixes = (
  valid: ValidRecipe,
  log: ReadonlyArray<RunEvent>,
  path: Path,
): PrefixReport => {
  const problems: Array<string> = [];
  const reached = new Set<string>();
  const inPath = new Set(path.entries.map(keyOf));
  const begun = new Set<string>();
  let before = 0;
  /** What the prefix before this one called over. */
  let overBefore: ReadonlySet<string> = new Set();
  for (let length = 0; length <= log.length; length += 1) {
    const hold = (holds: boolean, what: string): void => {
      if (!holds) {
        problems.push(`${what}, after ${length} of ${showLog(log)}`);
      }
    };
    const event = log[length - 1];
    const began = event === undefined ? undefined : begunBy(event);
    const result = progressOf(valid, log.slice(0, length));
    if (Result.isFailure(result)) {
      hold(false, `left the recipe: ${result.failure.departure}`);
      break;
    }
    const { current, done, main } = result.success;
    const doneKeys = new Set(done.map(keyOf));
    const open = Option.getOrUndefined(current);
    const openKey = open === undefined ? undefined : keyOf(open);

    hold(began === undefined || !overBefore.has(began), `${began} started again after it was over`);
    overBefore = doneKeys;
    if (began !== undefined) {
      begun.add(began);
    }

    hold(
      JSON.stringify(done) === JSON.stringify(path.entries.slice(0, done.length)),
      `what is over is not the start of the path: ${JSON.stringify(done)}`,
    );
    hold(done.length >= before, "what is over shrank");
    before = done.length;

    // The one entry in progress that the path may not hold is a step whose retry a cancel
    // forestalled: it did nothing.
    if (openKey !== undefined) {
      const next = path.entries[done.length];
      hold(begun.has(openKey), `${openKey} is in progress and never began`);
      hold(!doneKeys.has(openKey), `${openKey} is in progress and over`);
      hold(
        (next !== undefined && keyOf(next) === openKey) || !inPath.has(openKey),
        `${openKey} is in progress and is not the path's next entry`,
      );
    }
    for (const key of begun) {
      hold(
        doneKeys.has(key) || openKey === key || !inPath.has(key),
        `${key} began and is neither over nor in progress`,
      );
    }

    const ended = log.slice(0, length).some((one) => one._tag === "MainPhaseEnded");
    hold(
      JSON.stringify(Option.getOrNull(main)) === JSON.stringify(ended ? path.main : null),
      `the main phase's end is ${JSON.stringify(Option.getOrNull(main))}`,
    );
    if (length === 0) {
      hold(done.length === 0 && open === undefined, "an empty log has progress");
    }
    if (length === log.length) {
      hold(
        done.length === path.entries.length && open === undefined,
        "the whole log is not the path",
      );
    }

    if (open !== undefined) {
      reached.add(`in progress: ${open.phase}`);
    } else if (length > 0 && length < log.length) {
      reached.add("between two entries");
    }
    if (done.some((entry) => !begun.has(keyOf(entry)))) {
      reached.add("over with no event: nothing to run or undo");
    }
  }
  return { problems, reached, prefixes: log.length + 1 };
};
