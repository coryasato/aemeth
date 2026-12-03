import { describe, expect, it } from "@effect/vitest";
import { Result, Schema } from "effect";
import { Name, StepId } from "../ids";
import { chain, edge, recipe, step } from "../testing/build";
import { generatedCatalog as blocks } from "../testing/generate";
import { release } from "../testing/lists";
import type { DecodeFailure, Path, ValidationFailure } from "../validate/index";
import { limits, validate, validateDocument } from "../validate/index";
import type { CheckRow } from "./checks";
import { rowsOf, stages } from "./checks";
import { clearBinding, removeStep } from "./edits";

const id = Schema.decodeSync(StepId);

const failureOf = (
  result: Result.Result<unknown, DecodeFailure | ValidationFailure>,
): DecodeFailure | ValidationFailure => {
  if (Result.isSuccess(result)) {
    throw new Error("The recipe was meant to fail the validator.");
  }
  return result.failure;
};

/** A failure's rows, with the stage the failure is of. */
const rows = (result: Result.Result<unknown, DecodeFailure | ValidationFailure>) => {
  const failure = failureOf(result);
  return { stage: failure._tag, rows: rowsOf(failure) };
};

const invariantRows = (found: ReadonlyArray<CheckRow>) =>
  found.flatMap((row) => (row._tag === "Invariant" ? [row] : []));

describe("rowsOf", () => {
  it("names the stages in the order the validator runs them", () => {
    expect(stages).toEqual([
      "Decode",
      "Size",
      "Structure",
      "Cycle",
      "Wiring",
      "TooManyPaths",
      "Invariants",
    ]);
  });

  it("gives a document that is no recipe one row, with what the decoder says", () => {
    const { rows: found, stage } = rows(validateDocument({ format: 9 }, blocks));
    expect(stage).toBe("Decode");
    expect(found).toEqual([{ _tag: "Decode", message: expect.stringContaining("format") }]);
  });

  it("gives a recipe over a cap one row per cap", () => {
    const tight = { ...limits, nodes: 2, edgesIntoNode: 1 };
    expect(rows(validate(release, blocks, tight))).toEqual({
      stage: "Size",
      rows: [
        { _tag: "Size", error: { _tag: "TooManyNodes", count: 8, cap: 2 } },
        { _tag: "Size", error: { _tag: "TooManyEdgesInto", step: "rollBack", count: 2, cap: 1 } },
      ],
    });
  });

  it("gives a recipe whose names do not resolve one row per error, with its place", () => {
    // Without `plan`, an input of `tidy`, one of `drop` and a check name a step that is not there.
    expect(rows(validate(removeStep(release, id("plan")), blocks))).toEqual({
      stage: "Structure",
      rows: [
        {
          _tag: "Structure",
          error: {
            _tag: "UnknownStep",
            step: "plan",
            at: { _tag: "Input", step: "tidy", input: "target" },
          },
        },
        {
          _tag: "Structure",
          error: {
            _tag: "UnknownStep",
            step: "plan",
            at: { _tag: "Input", step: "drop", input: "database" },
          },
        },
        {
          _tag: "Structure",
          error: {
            _tag: "UnknownStep",
            step: "plan",
            at: { _tag: "Invariant", index: 2, rule: "CleanedUp" },
          },
        },
      ],
    });
  });

  it("gives a cycle one row, with its steps", () => {
    const looping = recipe({
      start: "a",
      nodes: [step("a", "t.act"), step("b", "t.act")],
      edges: [...chain("a", "b"), edge("b", "Succeeded", "a")],
    });
    expect(rows(validate(looping, blocks))).toEqual({
      stage: "Cycle",
      rows: [{ _tag: "Cycle", steps: ["a", "b"] }],
    });
  });

  it("gives wrong wiring one row per error", () => {
    const unbound = clearBinding(
      clearBinding(release, id("shift"), Schema.decodeSync(Name)("target")),
      id("rollBack"),
      Schema.decodeSync(Name)("target"),
    );
    expect(rows(validate(unbound, blocks))).toEqual({
      stage: "Wiring",
      rows: [
        {
          _tag: "Wiring",
          error: { _tag: "RequiredInputNotBound", step: "shift", input: "target" },
        },
        {
          _tag: "Wiring",
          error: { _tag: "RequiredInputNotBound", step: "rollBack", input: "target" },
        },
      ],
    });
  });

  it("gives a recipe with more paths than can be walked one row, with the cap", () => {
    expect(rows(validate(release, blocks, { ...limits, paths: 3 }))).toEqual({
      stage: "TooManyPaths",
      rows: [{ _tag: "TooManyPaths", cap: 3 }],
    });
  });

  // What M4's Part A ran on the restore drill without `destroyTemp`: many violations, of an
  // always-on rule and of a declared one, and one row for each.
  it("gives the rules that fail one row per rule and message, with every path and the shortest first", () => {
    const failure = failureOf(validate(removeStep(release, id("drop")), blocks));
    const violations = failure._tag === "Invariants" ? failure.violations : [];
    const found = invariantRows(rowsOf(failure));
    expect(failure._tag).toBe("Invariants");
    expect(found.map((row) => [row.rule, row.message])).toEqual([
      ["TemporaryCleanedUp", expect.stringContaining("plan")],
      ["CleanedUp", expect.stringContaining("plan")],
    ]);
    expect(violations.length).toBeGreaterThan(10);
    expect(found.map((row) => row.paths.length)).toEqual(
      ["TemporaryCleanedUp", "CleanedUp"].map(
        (rule) => violations.filter((violation) => violation.rule === rule).length,
      ),
    );
    for (const row of found) {
      const lengths = row.paths.map((path) => path.entries.length);
      expect(lengths).toEqual(lengths.toSorted((a, b) => a - b));
      expect(lengths[0]).toBeLessThan(lengths.at(-1) ?? 0);
      expect(new Set(row.paths).size).toBe(row.paths.length);
    }
    expect(rowsOf(failure)).toHaveLength(2);
  });

  it("groups by the rule and by what it says, and keeps paths of one length in the validator's order", () => {
    const path = (length: number, mark: string): Path => ({
      entries: Array.from({ length }, () => ({
        phase: "Main",
        step: id(mark),
        outcome: "Succeeded",
      })),
      main: { result: "Succeeded" },
      result: "Succeeded",
    });
    const paths = {
      long: path(3, "long"),
      first: path(1, "first"),
      second: path(1, "second"),
      middle: path(2, "middle"),
      other: path(2, "other"),
      none: path(0, "none"),
    };
    const found = rowsOf({
      _tag: "Invariants",
      violations: [
        { rule: "NeverWritten", message: "x", path: paths.long },
        { rule: "NeverWritten", message: "x", path: paths.first },
        { rule: "NeverWritten", message: "y", path: paths.middle },
        { rule: "CleanedUp", message: "x", path: paths.other },
        { rule: "NeverWritten", message: "x", path: paths.second },
        { rule: "NeverWritten", message: "x", path: paths.middle },
        { rule: "CleanedUp", message: "x", path: paths.none },
      ],
    });
    expect(found).toEqual([
      {
        _tag: "Invariant",
        rule: "NeverWritten",
        message: "x",
        paths: [paths.first, paths.second, paths.middle, paths.long],
      },
      { _tag: "Invariant", rule: "NeverWritten", message: "y", paths: [paths.middle] },
      { _tag: "Invariant", rule: "CleanedUp", message: "x", paths: [paths.none, paths.other] },
    ]);
  });

  it("has no row for a failure that found nothing", () => {
    expect(rowsOf({ _tag: "Invariants", violations: [] })).toEqual([]);
    expect(rowsOf({ _tag: "Structure", errors: [] })).toEqual([]);
  });
});
