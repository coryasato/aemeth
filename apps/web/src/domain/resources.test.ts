import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import { ends, pathWhere, playPath, upTo, validOf } from "../testing/logs";
import { resourcesOf, touchedLines } from "./resources";
import { timelineOf } from "./timeline";

const recipes = [
  "restore-drill",
  "environment-cleanup",
  "gradual-release",
  "aemeth-restore-drill",
  "schema-migration",
  "secret-rotation",
  "artifacts-pipeline",
];

const drawn = (id: string, log: Parameters<typeof timelineOf>[1]) => {
  const valid = validOf(id);
  const timeline = Result.getOrThrow(timelineOf(valid, log));
  return { timeline, resources: resourcesOf(valid, timeline, log) };
};

describe("a run's resources", () => {
  it("leave a line open exactly on the paths where a cleanup's destroy failed, over every path of the recipe files", () => {
    let paths = 0;
    let open = 0;
    for (const id of recipes) {
      const valid = validOf(id);
      for (const [index, path] of valid.paths.entries()) {
        paths += 1;
        const { resources } = drawn(id, playPath(valid, path));
        // Said of the path alone, from the validator's own view of it.
        const view = valid.views[index];
        const leavesBehind =
          path.result === "NeedsAttention" &&
          (view?.entries ?? []).some(
            (entry) =>
              entry.entry.phase !== "Main" &&
              entry.entry.outcome === "Failed" &&
              entry.touches.some((touch) => touch.effect === "Destroys"),
          );
        const left = resources.columns.filter((column) => column.leftOpen);
        assert.strictEqual(left.length > 0, leavesBehind, `${id}, path ${index}`);
        for (const column of left) {
          assert.strictEqual(column.left, "may still exist");
        }
        open += left.length > 0 ? 1 : 0;
        // Every row on the path has a cell for every column.
        for (const cells of resources.cells.values()) {
          assert.lengthOf(cells, resources.columns.length);
        }
      }
    }
    assert.strictEqual(paths, 269);
    assert.isAbove(open, 10);
  });

  it("draws the drill's four: its input, the export, the temporary database and the run's record", () => {
    const valid = validOf("restore-drill");
    const log = playPath(
      valid,
      pathWhere(
        valid,
        (path) =>
          ends(path, "Main", "verify", "Failed") && ends(path, "Finally", "destroyTemp", "Failed"),
      ),
    );
    const { resources } = drawn("restore-drill", log);
    assert.deepStrictEqual(
      resources.columns.map((column) => [column.label, column.source, column.left]),
      [
        ["production", "RecipeInput", "only read"],
        ["export", "Created", "expires by itself"],
        ["database", "Created", "may still exist"],
        ["this run's record", "Record", "result recorded"],
      ],
    );
    const temporary = resources.columns[2];
    assert.deepStrictEqual(
      temporary?.touched.map((each) => `${each.step}:${each.op}${each.failed ? "!" : ""}`),
      ["createTemp:create", "restore:write", "verify:read!", "destroyTemp:destroy!"],
    );
    // Its line starts at the step that made it and never closes.
    const cellsOf = (row: string) => resources.cells.get(row)?.[2];
    assert.deepStrictEqual(cellsOf("Main/export")?.live, false);
    assert.isTrue(cellsOf("Main/createTemp")?.starts);
    assert.isTrue(cellsOf("Finally/record")?.live);
    assert.isFalse(cellsOf("Finally/destroyTemp")?.ends);
  });

  it("closes a line at the destroy that succeeded, and says nothing of what is left while the run goes on", () => {
    const valid = validOf("restore-drill");
    const whole = playPath(
      valid,
      pathWhere(valid, (path) => path.result === "Succeeded"),
    );
    const done = drawn("restore-drill", whole).resources;
    assert.strictEqual(done.columns[2]?.left, "destroyed");
    assert.isTrue(done.cells.get("Finally/destroyTemp")?.[2]?.ends);
    assert.isFalse(done.cells.get("Finally/record")?.[2]?.live);
    const partway = drawn(
      "restore-drill",
      upTo(whole, (event) => event._tag === "StepStarted" && event.step === "restore"),
    ).resources;
    assert.isUndefined(partway.columns[2]?.left);
    // What is ahead is drawn as planned, not as done.
    assert.deepStrictEqual(
      partway.columns[2]?.touched.map((each) => each.done),
      [true, true, false, false],
    );
  });

  it("does not say a failed step did nothing: what it was doing may have happened", () => {
    // The step that creates the temporary database fails, and Finally destroys it all the same:
    // the create is said as failed, not left out, and the destroy that worked is what is left.
    const drill = validOf("restore-drill");
    const created = drawn(
      "restore-drill",
      playPath(
        drill,
        pathWhere(
          drill,
          (path) => ends(path, "Main", "createTemp", "Failed") && path.result === "Failed",
        ),
      ),
    ).resources;
    const line = touchedLines(created).find((each) => each.label === "database");
    assert.strictEqual(line?.says, "+ create failed, − destroy · destroyed");
    assert.isFalse(line?.open);
    // A for-each that destroys fails on one item: the others may be gone.
    const cleanup = validOf("environment-cleanup");
    const destroyed = drawn(
      "environment-cleanup",
      playPath(
        cleanup,
        pathWhere(cleanup, (path) => ends(path, "Main", "destroyStacks", "Failed")),
      ),
    ).resources;
    const lefts = destroyed.columns.map((column) => column.left);
    assert.include(lefts, "may have been destroyed");
    // A destroy on the main path that failed leaves no line open: the run did not make it.
    assert.isFalse(destroyed.columns.some((column) => column.leftOpen));
  });
});
