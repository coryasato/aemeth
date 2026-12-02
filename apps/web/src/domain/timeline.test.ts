import type { PathEntry, RunEvent, ValidRecipe } from "@aemeth/core";
import { followsRecipe } from "@aemeth/core";
import { assert, describe, it } from "@effect/vitest";
import { Option, Result } from "effect";
import { ends, pathWhere, playPath, stepId, upTo, validOf } from "../testing/logs";
import { timelineOf } from "./timeline";
import type { TimelineRow } from "./timeline";

// The timeline is held to core's own account of a run (M3 decision 5): every path of the recipe
// files is played by core's scripted player, and at every prefix of every log the rows that are
// over are the start of the path `followsRecipe` gives for the whole log.

const rowsOf = (valid: ValidRecipe, log: ReadonlyArray<RunEvent>) =>
  Result.getOrThrow(timelineOf(valid, log)).rows;

/** An entry of a path as one word, to compare a row with. */
const written = (entry: PathEntry): string => `${entry.phase}/${entry.step}/${entry.outcome}`;

const overOf = (rows: ReadonlyArray<TimelineRow>): ReadonlyArray<string> =>
  rows.flatMap((row) =>
    row.standing._tag === "Over" ? [`${row.phase}/${row.step}/${row.standing.outcome}`] : [],
  );

const standings = (rows: ReadonlyArray<TimelineRow>) =>
  rows.map((row) => `${row.step}:${row.standing._tag}`);

const step = stepId;

describe.each([
  "restore-drill",
  "environment-cleanup",
  "gradual-release",
  "aemeth-restore-drill",
  "schema-migration",
  "secret-rotation",
  "artifacts-pipeline",
])("the timeline of %s", (id) => {
  it("is the path the run took, at every prefix of every path's log", () => {
    const valid = validOf(id);
    const seen = new Set<string>();
    let prefixes = 0;
    for (const path of valid.paths) {
      const log = playPath(valid, path);
      const taken = Option.getOrThrow(Result.getOrThrow(followsRecipe(valid, log)));
      for (let length = 0; length <= log.length; length += 1) {
        prefixes += 1;
        const timeline = Result.getOrThrow(timelineOf(valid, log.slice(0, length)));
        const over = overOf(timeline.rows);
        // What is over is the start of the path the run ends up taking, in order.
        assert.deepStrictEqual(over, taken.entries.slice(0, over.length).map(written));
        // Rows are over, then at most one in progress, then ahead: never mixed.
        const tags = timeline.rows.map((row) => row.standing._tag);
        assert.match(tags.join(" "), /^(Over ?)*(Current ?)?(Ahead ?)*$/u);
        for (const tag of tags) {
          seen.add(tag);
        }
        // Nothing is recorded on a row that has not begun.
        for (const row of timeline.rows) {
          if (row.standing._tag === "Ahead") {
            assert.deepStrictEqual(row.attempts, []);
            assert.isUndefined(row.gate);
          }
        }
        // The path's view is the rows' own: one entry a row, in order.
        assert.deepStrictEqual(
          timeline.view.entries.map((entry) => `${entry.entry.phase}/${entry.entry.step}`),
          timeline.rows.map((row) => row.key),
        );
      }
      const whole = Result.getOrThrow(timelineOf(valid, log));
      assert.deepStrictEqual(overOf(whole.rows), taken.entries.map(written));
      assert.deepStrictEqual(whole.ending, { result: taken.result, reached: true });
      assert.deepStrictEqual(whole.main, taken.main);
    }
    assert.deepStrictEqual([...seen].toSorted(), ["Ahead", "Current", "Over"]);
    assert.isAbove(prefixes, valid.paths.length * 3);
  });
});

describe("an open gate", () => {
  const valid = validOf("environment-cleanup");
  const log = upTo(
    playPath(
      valid,
      pathWhere(valid, (path) => path.result === "Succeeded"),
    ),
    (event) => event._tag === "GateOpened",
  );

  it("is the row in progress, with what is ahead on the path where it is approved", () => {
    const timeline = Result.getOrThrow(timelineOf(valid, log));
    assert.deepStrictEqual(standings(timeline.rows), [
      "list:Over",
      "approve:Current",
      "destroyStacks:Ahead",
      "destroyOrphans:Ahead",
      "record:Ahead",
    ]);
    assert.deepStrictEqual(timeline.ending, { result: "Succeeded", reached: false });
    assert.isUndefined(timeline.rows[1]?.gate?.answeredAt);
    assert.strictEqual(timeline.state._tag, "WaitingForApproval");
  });

  it("marks what an approval would run", () => {
    const timeline = Result.getOrThrow(
      timelineOf(valid, log, { _tag: "Answer", gate: step("approve"), answer: "Approved" }),
    );
    assert.deepStrictEqual(standings(timeline.rows), [
      "list:Over",
      "approve:Current",
      "destroyStacks:WouldRun",
      "destroyOrphans:WouldRun",
      "record:WouldRun",
    ]);
    assert.strictEqual(timeline.ending.result, "Succeeded");
  });

  it("marks what a denial would run, and what it would not", () => {
    const timeline = Result.getOrThrow(
      timelineOf(valid, log, { _tag: "Answer", gate: step("approve"), answer: "Denied" }),
    );
    assert.deepStrictEqual(standings(timeline.rows), [
      "list:Over",
      "approve:Current",
      "record:WouldRun",
      "destroyStacks:WouldNotRun",
      "destroyOrphans:WouldNotRun",
    ]);
    assert.strictEqual(timeline.ending.result, "Failed");
    assert.deepStrictEqual(timeline.main, { result: "Failed", undo: "Run" });
  });

  it("marks what a cancel would run, and what it would not", () => {
    const timeline = Result.getOrThrow(timelineOf(valid, log, { _tag: "Cancel" }));
    assert.deepStrictEqual(standings(timeline.rows), [
      "list:Over",
      "approve:Current",
      "record:WouldRun",
      "destroyStacks:WouldNotRun",
      "destroyOrphans:WouldNotRun",
    ]);
    assert.strictEqual(timeline.ending.result, "Cancelled");
  });

  it("ignores a preview of a gate that is not the one open", () => {
    const timeline = Result.getOrThrow(
      timelineOf(valid, log, { _tag: "Answer", gate: step("list"), answer: "Denied" }),
    );
    assert.deepStrictEqual(
      standings(timeline.rows),
      standings(Result.getOrThrow(timelineOf(valid, log)).rows),
    );
  });
});

describe("a cancel while a step runs", () => {
  it("leaves the step to finish, and runs the cleanups of the path cut soonest", () => {
    const valid = validOf("restore-drill");
    const log = upTo(
      playPath(
        valid,
        pathWhere(valid, (path) => path.result === "Succeeded"),
      ),
      (event) => event._tag === "StepStarted" && event.step === "restore",
    );
    const timeline = Result.getOrThrow(timelineOf(valid, log, { _tag: "Cancel" }));
    assert.deepStrictEqual(standings(timeline.rows), [
      "export:Over",
      "createTemp:Over",
      "restore:Current",
      "destroyTemp:WouldRun",
      "record:WouldRun",
      "verify:WouldNotRun",
    ]);
  });
});

describe("a for-each", () => {
  it("counts its items as they go", () => {
    const valid = validOf("environment-cleanup");
    const log = playPath(
      valid,
      pathWhere(valid, (path) => path.result === "Succeeded"),
    );
    const partway = upTo(
      log,
      (event) => event._tag === "StepSucceeded" && event.step === "destroyStacks",
    );
    const row = rowsOf(valid, partway).find((each) => each.step === "destroyStacks");
    assert.isTrue(row?.forEach);
    assert.deepStrictEqual(row?.items, { total: 5, succeeded: 1, failed: 0, open: 3 });
    const whole = rowsOf(valid, log).find((each) => each.step === "destroyStacks");
    assert.deepStrictEqual(whole?.items, { total: 5, succeeded: 5, failed: 0, open: 0 });
  });
});

describe("a run with a cleanup that failed", () => {
  it("ends as needing attention, with the failed attempts on the cleanup's row", () => {
    const valid = validOf("restore-drill");
    const log = playPath(
      valid,
      pathWhere(
        valid,
        (path) =>
          ends(path, "Main", "verify", "Failed") && ends(path, "Finally", "destroyTemp", "Failed"),
      ),
    );
    const timeline = Result.getOrThrow(timelineOf(valid, log));
    assert.deepStrictEqual(timeline.ending, { result: "NeedsAttention", reached: true });
    const row = timeline.rows.find((each) => each.key === "Finally/destroyTemp");
    assert.deepStrictEqual(row?.standing, { _tag: "Over", outcome: "Failed" });
    assert.strictEqual(row?.attempts.at(-1)?.error?.name, "Broke");
  });
});

describe("a log that is no run", () => {
  it("is refused with why, not drawn", () => {
    const valid = validOf("restore-drill");
    const log = playPath(
      valid,
      pathWhere(valid, (path) => path.result === "Succeeded"),
    );
    const broken = Result.flip(timelineOf(valid, log.slice(1)));
    assert.strictEqual(Result.getOrThrow(broken)._tag, "DoesNotReplay");
    // A log of another recipe replays, and leaves this one at its first step.
    const other = validOf("environment-cleanup");
    const left = Result.flip(timelineOf(other, log));
    assert.strictEqual(Result.getOrThrow(left)._tag, "LeftRecipe");
  });
});
