import { StepId, validate } from "@aemeth/core";
import { describe, expect, it } from "@effect/vitest";
import { Schema } from "effect";
import {
  drillHolding,
  drillLeavingTemp,
  drillUnknownInput,
  drillWithCheck,
} from "../testing/editorPages";
import { catalog } from "../testing/logs";
import { checkedRowsOf, culpritOf, faultNotesOf, pathWords } from "./checks";
import { checksWords } from "./editor";

const step = Schema.decodeUnknownSync(StepId);
const checkedOf = (recipe: ReturnType<typeof drillHolding>) =>
  checkedRowsOf(validate(recipe, catalog), recipe);

describe("the checks' rows", () => {
  it("the culprit is the first step a message names as a step, whatever other words it has", () => {
    // Steps named as words of the messages themselves.
    const steps = [step("createTemp"), step("restore"), step("step"), step("output")];
    expect(
      culpritOf(
        "step createTemp creates temporary output database, which is not destroyed afterwards",
        steps,
      ),
    ).toBe("createTemp");
    expect(culpritOf("output database of step createTemp is not destroyed", steps)).toBe(
      "createTemp",
    );
    expect(culpritOf("the undo of restore writes recipe input production", steps)).toBe("restore");
    expect(
      culpritOf("finally step step cannot be undone and runs before any approval", steps),
    ).toBe("step");
    expect(culpritOf("the main path succeeds without step verify having succeeded", steps)).toBe(
      undefined,
    );
  });

  it("a failing rule is a row with its count of paths, its shortest path and the step at fault", () => {
    const checked = checkedOf(drillLeavingTemp());
    expect(checked._tag).toBe("Fails");
    if (checked._tag !== "Fails") {
      return;
    }
    expect(checked.rows.map((row) => [row.rule, row.alwaysOn, row.count, row.culprit])).toEqual([
      ["TemporaryCleanedUp", true, 10, "createTemp"],
      ["CleanedUp", false, 10, "createTemp"],
    ]);
    expect(
      pathWords(
        checked.rows[0]?.path ?? {
          entries: [],
          main: { result: "Cancelled" },
          result: "Cancelled",
        },
      ),
    ).toBe("export → createTemp → canceled → Finally · ends as canceled");
    expect(checked.holding.map((check) => check.rule)).not.toContain("CleanedUp");
  });

  it("a problem before the invariants goes to its step, and its card says what it is", () => {
    const wiring = checkedOf(drillWithCheck());
    expect(wiring).toMatchObject({ _tag: "NotRun", stage: "Wiring" });
    expect([...faultNotesOf(wiring)]).toEqual([["checkArchive", "archive: not set"]]);
    const structure = checkedOf(drillUnknownInput());
    expect(structure).toMatchObject({
      _tag: "NotRun",
      stage: "Structure",
      rows: [{ title: "No such input", at: { step: "export", input: "database" } }],
    });
    expect(checkedOf(drillHolding())._tag).toBe("Holds");
  });

  it("a path in words: its steps, where it stops, Undo and Finally, and how it ends", () => {
    expect(
      pathWords({
        entries: [
          { phase: "Main", step: step("export"), outcome: "Succeeded" },
          { phase: "Main", step: step("createTemp"), outcome: "Succeeded" },
          { phase: "Main", step: step("restore"), outcome: "Failed" },
          { phase: "Undo", step: step("createTemp"), outcome: "Succeeded" },
          { phase: "Finally", step: step("record"), outcome: "Failed" },
        ],
        main: { result: "Failed", undo: "Run" },
        result: "NeedsAttention",
      }),
    ).toBe("export → createTemp → restore fails → Undo → Finally · ends needing attention");
    expect(pathWords({ entries: [], main: { result: "Cancelled" }, result: "Cancelled" })).toBe(
      "canceled before any step · ends as canceled",
    );
  });

  it("count a rule that fails with two messages as one check that fails", () => {
    const drill = drillLeavingTemp();
    const temp = drill.nodes.find((node) => node.id === "createTemp");
    // A second temporary database, made in Finally and never destroyed.
    const twice =
      temp === undefined
        ? drill
        : {
            ...drill,
            nodes: [...drill.nodes, { ...temp, id: step("createTemp2") }],
            finally: [...drill.finally, step("createTemp2")],
          };
    const result = validate(twice, catalog);
    const checked = checkedRowsOf(result, twice);
    expect(checked._tag === "Fails" ? checked.rows.map((row) => row.rule) : []).toEqual([
      "TemporaryCleanedUp",
      "TemporaryCleanedUp",
      "CleanedUp",
    ]);
    expect(checksWords(result, twice, 0).says).toBe("2 checks fail");
  });
});
