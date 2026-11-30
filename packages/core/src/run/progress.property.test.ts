import { describe, expect, it } from "@effect/vitest";
import { Option, Result } from "effect";
import type { Path, RunEvent, ValidRecipe } from "../index";
import { progressOf } from "../index";
import { generate, generatedCatalog, Picks } from "../testing/generate";
import { planOf, play, scriptFrom, scriptOf } from "../testing/play";
import { checkPrefixes } from "../testing/progress";
import { picker, ValuePicks } from "../testing/values";

/**
 * `progressOf` at every prefix of a played log (M3 B2). What it calls over must be the start of
 * the path the run ends up taking, whatever happens after: a timeline drawn from it never has to
 * take a row back. The check itself is `checkPrefixes`, which the recipe files' test uses too.
 */

const pathCap = 1000;

/** In how many runs each situation came up at some prefix. */
const situations = new Map<string, number>();
let prefixes = 0;

const check = (valid: ValidRecipe, log: ReadonlyArray<RunEvent>, path: Path): void => {
  const report = checkPrefixes(valid, log, path);
  expect(report.problems).toEqual([]);
  prefixes += report.prefixes;
  for (const situation of report.reached) {
    situations.set(situation, (situations.get(situation) ?? 0) + 1);
  }
};

describe("progressOf, at every prefix of a played log", () => {
  it.prop(
    "gives the start of each of the validator's paths, then the path",
    [Picks],
    ([picks]) => {
      const valid = planOf(
        generate(picks, { cycle: false, maxNodes: 5 }).recipe,
        generatedCatalog,
        pathCap,
      );
      for (const path of valid.paths) {
        const played = play(valid, scriptOf(valid, path));
        expect(played._tag).toBe("Finished");
        check(valid, played.log, path);
      }
    },
    { arbitrary: { runs: 12, maxShrinks: 0 } },
  );

  it.prop(
    "gives the start of the path the run takes, whatever the script does",
    [Picks, ValuePicks],
    ([picks, scriptPicks]) => {
      const valid = planOf(generate(picks).recipe, generatedCatalog, pathCap);
      const played = play(valid, scriptFrom(valid, picker(scriptPicks)));
      expect(played._tag).toBe("Finished");
      const progress = Result.getOrThrow(progressOf(valid, played.log));
      const main = Option.getOrThrow(progress.main);
      const failed = progress.done.some(
        (entry) => entry.phase !== "Main" && entry.outcome === "Failed",
      );
      const path: Path = {
        entries: progress.done,
        main,
        result: failed ? "NeedsAttention" : main.result,
      };
      expect(played._tag === "Finished" && played.state._tag).toBe(path.result);
      check(valid, played.log, path);
    },
    { arbitrary: { runs: 120, maxShrinks: 0 } },
  );

  it("reached an entry in progress in each phase, and the moments between two", () => {
    // The rarest of the four, an undo in progress, came up in 43 to 146 of the runs when this
    // was written. The cases too rare to count here (an entry over with no event, in about ten
    // runs; a retry a cancel forestalled; an undo of nothing ahead of other undos) are written
    // out in follows.test.ts. The runs are few because every mutant of the files this covers
    // runs them: at 340 runs the mutation run took twice as long.
    expect(prefixes).toBeGreaterThan(2000);
    expect([...situations.keys()].toSorted()).toEqual(
      expect.arrayContaining([
        "between two entries",
        "in progress: Finally",
        "in progress: Main",
        "in progress: Undo",
      ]),
    );
  });
});
