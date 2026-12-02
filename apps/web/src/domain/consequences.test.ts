import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import { catalog, pathWhere, playPath, stepId, upTo, validOf } from "../testing/logs";
import { approvalWords, cancelWords, declares, denialWords } from "./consequences";
import type { Line } from "./consequences";
import { gateListsOf } from "./gate";
import { timelineOf } from "./timeline";

const said = (line: Line) => line.map((part) => ("code" in part ? part.code : part.text)).join("");

const valid = validOf("environment-cleanup");
const approve = stepId("approve");
const log = upTo(
  playPath(
    valid,
    pathWhere(valid, (path) => path.result === "Succeeded"),
  ),
  (event) => event._tag === "GateOpened",
);
const lists = gateListsOf(valid, log, approve);
const preview = (answer: "Approved" | "Denied") =>
  Result.getOrThrow(timelineOf(valid, log, { _tag: "Answer", gate: approve, answer }));

describe("what a block declares", () => {
  it("is a sentence for every block of the catalog, from its effects and its undo", () => {
    for (const block of catalog) {
      assert.match(declares(block), /^[A-Z].*\.$/u, block.id);
    }
    const destroy = catalog.find((block) => block.id === "alchemy.destroyStack");
    assert.strictEqual(
      destroy === undefined ? "" : declares(destroy),
      "Destroys its stack. It cannot be undone. A destroyed stack's resources and their data cannot be brought back.",
    );
    const gate = catalog.find((block) => block.id === "gate.approveDestruction");
    assert.strictEqual(
      gate === undefined ? "" : declares(gate),
      "A gate. Changes nothing: it shows its inputs to a person and waits.",
    );
  });
});

describe("what an answer to a gate would do", () => {
  it("counts what is checked under each list, and says a destroy cannot be undone", () => {
    const words = approvalWords(valid, preview("Approved"), approve, lists, [
      "approvedStacks/0",
      "approvedStacks/2",
      "approvedStacks/3",
    ]);
    const lines = words.lines.map(said);
    assert.match(
      lines[0] ?? "",
      /^destroyStacks destroys its stack, once for each of the 3 checked under stacks\. It cannot be undone\./u,
    );
    assert.strictEqual(
      lines[1],
      "destroyOrphans has nothing to do: nothing is checked under orphans.",
    );
    assert.match(lines[2] ?? "", /^record writes this run's record in Aemeth\./u);
    assert.strictEqual(lines.at(-1), "Then the run ends as succeeded.");
    assert.isTrue(words.choice);
    assert.isTrue(words.irreversible);
  });

  it("says nothing is destroyed when nothing is checked", () => {
    const words = approvalWords(valid, preview("Approved"), approve, lists, []);
    assert.isFalse(words.irreversible);
    assert.match(said(words.lines[0] ?? []), /has nothing to do/u);
  });

  it("says what a denial stops, what still runs, and that the run ends as failed", () => {
    assert.deepStrictEqual(denialWords(preview("Denied")).lines.map(said), [
      "destroyStacks and destroyOrphans do not run, and the run ends as failed.",
      "record still runs.",
    ]);
  });
});

describe("what a cancel would do", () => {
  it("at a gate, says how it differs from a denial", () => {
    const lines = cancelWords(Result.getOrThrow(timelineOf(valid, log, { _tag: "Cancel" }))).map(
      said,
    );
    assert.match(lines[0] ?? "", /^The run is waiting at approve\. Canceling stops the whole run/u);
    assert.match(lines[1] ?? "", /go back and deny it/u);
    assert.strictEqual(lines[2], "Nothing is undone: no step that has succeeded has an undo.");
    assert.strictEqual(lines[3], "In Finally, record still runs.");
  });

  it("while a step runs, says it finishes and what the cleanups do: the drill undoes nothing", () => {
    const drill = validOf("restore-drill");
    const running = upTo(
      playPath(
        drill,
        pathWhere(drill, (path) => path.result === "Succeeded"),
      ),
      (event) => event._tag === "StepStarted" && event.step === "restore",
    );
    assert.deepStrictEqual(
      cancelWords(Result.getOrThrow(timelineOf(drill, running, { _tag: "Cancel" }))).map(said),
      [
        "restore is running and will finish. No step after it starts.",
        "Nothing is undone: no step that has succeeded has an undo.",
        "In Finally, destroyTemp and record still run.",
      ],
    );
  });

  it("names the steps a cancel undoes, in the order they are undone", () => {
    const release = validOf("gradual-release");
    const running = upTo(
      playPath(
        release,
        pathWhere(release, (path) => path.result === "Succeeded"),
      ),
      (event) => event._tag === "StepStarted" && event.step === "check50",
    );
    const lines = cancelWords(
      Result.getOrThrow(timelineOf(release, running, { _tag: "Cancel" })),
    ).map(said);
    assert.strictEqual(lines[1], "2 steps are undone, in reverse order: shift50 and shift10.");
  });
});
