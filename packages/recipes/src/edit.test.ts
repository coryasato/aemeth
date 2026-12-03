import { blockSpecs } from "@aemeth/blocks";
import type { Recipe, StepId, StepPlace } from "@aemeth/core";
import {
  changesOf,
  decodeRecipe,
  failureTargetOf,
  hasChanges,
  listShape,
  moveStep,
  removeCheck,
  removeStep,
  renameStep,
  rowsOf,
  setFailureTarget,
  StepId as StepIdSchema,
  validate,
} from "@aemeth/core";
import { describe, expect, it } from "@effect/vitest";
import { Result, Schema } from "effect";
import { recipeFiles } from "./index";

// The builder's functions of `packages/core` (M4 B2 and B3), held against the recipe files: the
// recipes the editor will open first.

const blocks = Result.getOrThrow(blockSpecs);
const recipes = recipeFiles.map((file) => Result.getOrThrow(decodeRecipe(file)));
const named = (id: string): Recipe => {
  const found = recipes.find((recipe) => recipe.id === id);
  if (found === undefined) {
    throw new Error(`No recipe file has the id ${id}.`);
  }
  return found;
};
const id = Schema.decodeSync(StepIdSchema);
/** The document as JSON text gives it back: what a save and a load make of it. */
const reread = (recipe: Recipe) => {
  const text = JSON.stringify(recipe);
  return decodeRecipe(JSON.parse(text));
};

const shapeOf = (recipe: Recipe) => Result.getOrThrow(listShape(recipe));
const reasonOf = (recipe: Recipe): string =>
  Result.match(listShape(recipe), {
    onSuccess: () => "a list",
    onFailure: (reason) => JSON.stringify(reason),
  });

/** Every place a step can be put in a recipe. */
const placesOf = (recipe: Recipe): ReadonlyArray<StepPlace> => {
  const shape = shapeOf(recipe);
  return [
    { _tag: "FirstInMain" },
    { _tag: "FirstInFinally" },
    ...recipe.nodes.map((node): StepPlace => ({ _tag: "After", step: node.id })),
    ...shape.main.map((from): StepPlace => ({ _tag: "NewFailurePath", from })),
    ...shape.failurePaths.map((path): StepPlace => ({
      _tag: "FirstInFailurePath",
      head: path.steps[0],
    })),
  ];
};

const stepsOfCheck = (check: Recipe["invariants"][number]): ReadonlyArray<StepId> => {
  switch (check.rule) {
    case "NeverWritten":
    case "NoWriteBeforeApproval": {
      return [];
    }
    case "CleanedUp":
    case "RequiredForSuccess": {
      return [check.step];
    }
    case "AfterFailure": {
      return [check.step, check.then];
    }
    case "DestroysOnlyApproved": {
      return [check.gate];
    }
    case "OnlyAfter": {
      return [check.step, ...check.requires];
    }
  }
};

/** Every step id a document names, wherever it names one. */
const stepsNamed = (recipe: Recipe): ReadonlyArray<StepId> => [
  recipe.start,
  ...recipe.nodes.flatMap((node) => [
    node.id,
    ...[
      ...Object.values(node.inputs),
      ...(node.forEach === undefined ? [] : [node.forEach.over]),
    ].flatMap((binding) =>
      binding._tag === "StepOutput" || binding._tag === "OptionalStepOutput" ? [binding.step] : [],
    ),
  ]),
  ...recipe.edges.flatMap((edge) => [edge.from, ...(edge.to._tag === "Step" ? [edge.to.id] : [])]),
  ...recipe.finally,
  ...recipe.invariants.flatMap((check) => stepsOfCheck(check)),
];

describe("the recipe files, as the builder sees them", () => {
  it("are lists: a main path, two with a failure path that steps share, and `finally`", () => {
    expect(
      Object.fromEntries(
        recipes.map((recipe) => {
          const shape = shapeOf(recipe);
          return [
            recipe.id,
            [
              shape.main.length,
              shape.failurePaths.map((path) => `${path.steps.join(" ")} from ${path.from.length}`),
              shape.finally.length,
            ],
          ];
        }),
      ),
    ).toEqual({
      "aemeth-restore-drill": [5, [], 2],
      "artifacts-pipeline": [6, [], 2],
      "environment-cleanup": [4, [], 1],
      "gradual-release": [8, ["rollBack from 6"], 1],
      "restore-drill": [4, [], 2],
      "schema-migration": [9, ["revert from 2"], 1],
      "secret-rotation": [5, [], 0],
    });
  });

  it("refuses the gradual release with its failure path led back to the main path", () => {
    const release = named("gradual-release");
    const rejoined: Recipe = {
      ...release,
      edges: release.edges.map((edge) =>
        edge.from === "rollBack" ? { ...edge, to: { _tag: "Step", id: release.start } } : edge,
      ),
    };
    expect(reasonOf(rejoined)).toBe(
      JSON.stringify({ _tag: "FailurePathRejoins", step: "rollBack", into: "plan" }),
    );
  });

  describe.each(recipes)("$id", (recipe) => {
    it("is written as the edits write a list: an edit that changes nothing gives the same document", () => {
      const first = recipe.start;
      expect(setFailureTarget(recipe, blocks, first, failureTargetOf(recipe, first))).toEqual(
        recipe,
      );
    });

    it("stays a list, with every other step where it was, when any one step is removed", () => {
      const shape = shapeOf(recipe);
      for (const { id: step } of recipe.nodes) {
        const removed = removeStep(recipe, step);
        const less = (steps: ReadonlyArray<StepId>) => steps.filter((each) => each !== step);
        expect(reasonOf(removed), step).toBe("a list");
        expect(shapeOf(removed), step).toEqual({
          main: less(shape.main),
          failurePaths: shape.failurePaths
            .map((path) => ({ steps: less(path.steps), from: less(path.from) }))
            .filter((path) => path.steps.length > 0),
          finally: less(shape.finally),
        });
        expect(Result.isSuccess(reread(removed)), step).toBe(true);
      }
    });

    it("stays a list of the same steps when any step is moved to any place", () => {
      let moves = 0;
      for (const { id: step } of recipe.nodes) {
        for (const place of placesOf(recipe)) {
          const moved = moveStep(recipe, blocks, step, place);
          const told = `${step} to ${JSON.stringify(place)}`;
          expect(reasonOf(moved), told).toBe("a list");
          expect(moved.nodes.map((node) => node.id).toSorted(), told).toEqual(
            recipe.nodes.map((node) => node.id).toSorted(),
          );
          expect(Result.isSuccess(reread(moved)), told).toBe(true);
          moves += moved === recipe ? 0 : 1;
        }
      }
      expect(moves).toBeGreaterThan(recipe.nodes.length * recipe.nodes.length);
    });

    it("validates to the same paths under any step's new id, and names the old id nowhere", () => {
      const paths = Result.getOrThrow(validate(recipe, blocks)).paths.length;
      for (const { id: step } of recipe.nodes) {
        const renamed = renameStep(recipe, step, id("anotherName"));
        expect(stepsNamed(recipe), step).toContain(step);
        expect(stepsNamed(renamed), step).not.toContain(step);
        const valid = validate(renamed, blocks);
        expect(Result.isSuccess(valid) ? valid.success.paths.length : valid.failure, step).toBe(
          paths,
        );
      }
    });

    it("has no change from itself", () => {
      const changes = changesOf(recipe, Result.getOrThrow(reread(recipe)), blocks);
      expect(hasChanges(changes)).toBe(false);
      expect(changes.newlyTouched).toEqual({ _tag: "Compared", touches: [] });
    });
  });

  // What M4's Part A ran: the drill without `destroyTemp` fails two rules in 20 violations.
  it("give the restore drill without `destroyTemp` two rows: an always-on rule and a declared one", () => {
    const drill = named("restore-drill");
    const result = validate(removeStep(drill, id("destroyTemp")), blocks);
    const failure = Result.isFailure(result) ? result.failure : undefined;
    expect(failure?._tag).toBe("Invariants");
    expect(failure?._tag === "Invariants" ? failure.violations.length : 0).toBe(20);
    const rows = failure === undefined ? [] : rowsOf(failure);
    expect(
      rows.map((row) => (row._tag === "Invariant" ? [row.rule, row.paths.length] : [row._tag])),
    ).toEqual([
      ["TemporaryCleanedUp", 10],
      ["CleanedUp", 10],
    ]);
    for (const row of rows) {
      const lengths = row._tag === "Invariant" ? row.paths.map((path) => path.entries.length) : [];
      expect(lengths).toEqual(lengths.toSorted((a, b) => a - b));
    }
  });

  it("name the step and the check a draft of the drill removed", () => {
    const drill = named("restore-drill");
    const cleanedUp = drill.invariants.find((check) => check.rule === "CleanedUp");
    const draft = removeStep(drill, id("destroyTemp"));
    const weakened = cleanedUp === undefined ? draft : removeCheck(draft, cleanedUp);
    const changes = changesOf(drill, weakened, blocks);
    expect(changes.steps).toEqual({ added: [], removed: ["destroyTemp"], changed: [] });
    expect(changes.checks).toEqual({
      added: [],
      removed: [{ rule: "CleanedUp", step: "createTemp", output: "database" }],
    });
    // The draft does not hold: the always-on rule still asks for the database to be destroyed.
    expect(changes.newlyTouched).toEqual({ _tag: "NotCompared" });
  });
});
