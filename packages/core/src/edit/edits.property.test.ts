import { describe, expect, it } from "@effect/vitest";
import { Result, Schema } from "effect";
import { BlockId, Name, StepId, Version } from "../ids";
import type { Recipe } from "../Recipe";
import { decodeRecipe } from "../Recipe";
import { generatedCatalog as blocks, Picks } from "../testing/generate";
import { generateList } from "../testing/lists";
import type { FailureTarget, StepPlace } from "./edits";
import {
  addCheck,
  addInput,
  addStep,
  clearBinding,
  clearForEach,
  moveStep,
  nextStepId,
  removeCheck,
  removeInput,
  removeStep,
  renameInput,
  renameStep,
  setBinding,
  setBlock,
  setDescription,
  setFailurePathEnd,
  setFailureTarget,
  setForEach,
  setInputType,
  setTitle,
} from "./edits";
import { listShape } from "./shape";

/**
 * M4 decision 8: every edit keeps a list a list. A list-shaped recipe is generated, and edits
 * are applied to it one after another, each with any arguments: steps and places that are there
 * and that are not. After each: the recipe is still a list, it decodes as a `Recipe` with
 * unknown fields rejected, and an edit that named a step that is not there gave back the recipe
 * it was given. Whether the result passes the validator is not asked: an edit never refuses.
 */

const stepId = Schema.decodeSync(StepId);
const name = Schema.decodeSync(Name);
const blockId = Schema.decodeSync(BlockId);
const version = Schema.decodeSync(Version)(1);
/** A step no generated recipe has, and no edit makes. */
const ghost = stepId("ghost");

type Applied = {
  readonly kind: string;
  readonly recipe: Recipe;
  /** The step the edit adds, removes, moves or renames, if it does one of those. */
  readonly placing: StepId | undefined;
  /** What the step is renamed to. */
  readonly to: StepId | undefined;
  /** Whether the edit named the step that is not there as the step it changes. */
  readonly namedGhost: boolean;
};

const editOf = (recipe: Recipe, next: (choices: number) => number): Applied => {
  const ids = [...recipe.nodes.map((node) => node.id), ghost];
  const any = (): StepId => ids[next(ids.length)] ?? ghost;
  // Half the time the first step of a failure path, so that the edits that ask for one meet one.
  const heads = Result.getOrThrow(listShape(recipe)).failurePaths.map((path) => path.steps[0]);
  const head = (): StepId => (next(2) === 0 ? heads[next(heads.length || 1)] : undefined) ?? any();
  const block = () => blockId(blocks[next(blocks.length)]?.id ?? "t.act");
  const place = (): StepPlace => {
    const places: ReadonlyArray<StepPlace> = [
      { _tag: "After", step: any() },
      { _tag: "FirstInMain" },
      { _tag: "FirstInFailurePath", head: head() },
      { _tag: "NewFailurePath", from: any() },
      { _tag: "FirstInFinally" },
    ];
    return places[next(places.length)] ?? { _tag: "FirstInMain" };
  };
  const target = (): FailureTarget => {
    const targets: ReadonlyArray<FailureTarget> = [
      { _tag: "Default" },
      { _tag: "EndFailed", undo: "Run" },
      { _tag: "EndFailed", undo: "Skip" },
      { _tag: "EndSucceeded" },
      { _tag: "Path", head: head() },
    ];
    return targets[next(targets.length)] ?? { _tag: "Default" };
  };
  const input = () => name(["things", "target", "note", "missing"][next(4)] ?? "note");
  const check = () => {
    const checks = [
      { rule: "RequiredForSuccess", step: any() },
      { rule: "AfterFailure", step: any(), then: any() },
      { rule: "OnlyAfter", step: any(), requires: [any(), any()] },
      { rule: "NeverWritten", input: input() },
    ] as const;
    return checks[next(checks.length)] ?? checks[0];
  };
  const step = any();
  const renamed = stepId(["renamed", "step1", "m1", "f0"][next(4)] ?? "x");
  const still = { placing: undefined, to: undefined };
  const on = (kind: string, edited: Recipe, placing: StepId | undefined = undefined): Applied => ({
    ...still,
    kind,
    recipe: edited,
    placing,
    namedGhost: step === ghost,
  });
  const off = (kind: string, edited: Recipe): Applied => ({
    ...still,
    kind,
    recipe: edited,
    namedGhost: false,
  });
  const edits: ReadonlyArray<() => Applied> = [
    () => ({
      ...off("addStep", addStep(recipe, blocks, place(), block(), version)),
      placing: nextStepId(recipe),
    }),
    () => on("removeStep", removeStep(recipe, step), step),
    () => on("moveStep", moveStep(recipe, blocks, step, place()), step),
    () => ({ ...on("renameStep", renameStep(recipe, step, renamed), step), to: renamed }),
    () => on("setBlock", setBlock(recipe, blocks, step, block(), version)),
    () => on("setFailureTarget", setFailureTarget(recipe, blocks, step, target())),
    () => {
      const first = head();
      return {
        ...on(
          "setFailurePathEnd",
          setFailurePathEnd(recipe, blocks, first, next(2) === 0 ? "Run" : "Skip"),
        ),
        namedGhost: first === ghost,
      };
    },
    () =>
      on(
        "setBinding",
        setBinding(recipe, step, input(), {
          _tag: "StepOutput",
          step: any(),
          output: name("database"),
        }),
      ),
    () => on("clearBinding", clearBinding(recipe, step, input())),
    () =>
      on(
        "setForEach",
        setForEach(recipe, step, {
          over: { _tag: "RecipeInput", name: input() },
          onItemFailure: "Stop",
        }),
      ),
    () => on("clearForEach", clearForEach(recipe, step)),
    () => off("setTitle", setTitle(recipe, "Another title")),
    () => off("setDescription", setDescription(recipe, "Another description.")),
    () => off("addInput", addInput(recipe, input(), { _tag: "Text" })),
    () => off("renameInput", renameInput(recipe, input(), input())),
    () => off("removeInput", removeInput(recipe, input())),
    () => off("setInputType", setInputType(recipe, input(), { _tag: "Text" })),
    () => off("addCheck", addCheck(recipe, recipe.invariants[next(4)] ?? check())),
    () => off("removeCheck", removeCheck(recipe, recipe.invariants[next(4)] ?? check())),
  ];
  return (edits[next(edits.length)] ?? (() => off("none", recipe)))();
};

const reasonOf = (recipe: Recipe): string =>
  Result.match(listShape(recipe), {
    onSuccess: () => "a list",
    onFailure: (reason) => JSON.stringify(reason),
  });

const ids = (recipe: Recipe) => recipe.nodes.map((node) => node.id).toSorted();

/**
 * Where every step is, but for one: the main path, each failure path and `finally`, in order.
 * An edit places one step at most, so every other step stays in its part, in its order. This is
 * what an edit that drops an edge breaks: the steps after it leave the part they were in.
 */
const partsOf = (
  recipe: Recipe,
  but: StepId | undefined,
  rename: (id: StepId) => StepId = (id) => id,
) => {
  const shape = Result.getOrThrow(listShape(recipe));
  const rest = (steps: ReadonlyArray<StepId>) =>
    steps.flatMap((id) => (id === but ? [] : [rename(id)]));
  return {
    main: rest(shape.main),
    paths: shape.failurePaths.flatMap((path) => {
      const steps = rest(path.steps);
      return steps.length > 0 ? [steps] : [];
    }),
    finally: rest(shape.finally),
  };
};

describe("the builder's edits", () => {
  const seen = {
    kinds: new Set<string>(),
    changed: new Set<string>(),
    unchanged: new Set<string>(),
  };
  const shapes = { noMain: 0, orphaned: 0, paths: 0, last: 0 };

  it.prop("the generator makes lists, of every shape a list has", [Picks], ([picks]) => {
    const recipe = generateList(picks);
    const shape = Result.getOrThrow(listShape(recipe));
    shapes.noMain += shape.main.length === 0 ? 1 : 0;
    shapes.paths += shape.failurePaths.length > 0 ? 1 : 0;
    shapes.orphaned += shape.failurePaths.some((path) => path.from.length === 0) ? 1 : 0;
    shapes.last += shape.finally.length > 0 ? 1 : 0;
  });

  it("made recipes with no main path, with failure paths, led to and not, and with `finally`", () => {
    expect(Object.entries(shapes).filter(([, count]) => count === 0)).toEqual([]);
  });

  it.prop(
    "keep a list a list, give a document that decodes, and change nothing for a step that is not there",
    [Picks, Picks],
    ([shape, choices]) => {
      let cursor = 0;
      const next = (count: number): number => {
        const pick = choices[cursor % choices.length] ?? 0;
        cursor += 1;
        return pick % count;
      };
      let recipe = generateList(shape);
      const history: Array<string> = [];
      for (let edit = 0; edit < 6; edit += 1) {
        const applied = editOf(recipe, next);
        history.push(applied.kind);
        const told = `after ${history.join(", ")}`;
        seen.kinds.add(applied.kind);
        (applied.recipe === recipe ? seen.unchanged : seen.changed).add(applied.kind);

        expect(reasonOf(applied.recipe), told).toBe("a list");
        const text = JSON.stringify(applied.recipe);
        const decoded = decodeRecipe(JSON.parse(text));
        expect(Result.isSuccess(decoded) ? "decodes" : String(decoded.failure), told).toBe(
          "decodes",
        );
        expect(Result.getOrThrow(decoded), told).toEqual(applied.recipe);
        if (applied.namedGhost) {
          expect(applied.recipe, told).toBe(recipe);
        }
        // Only adding and removing change which steps there are, and by one.
        const [before, now] = [ids(recipe), ids(applied.recipe)];
        if (applied.recipe !== recipe && applied.kind === "addStep") {
          expect(now.length, told).toBe(before.length + 1);
        } else if (applied.recipe !== recipe && applied.kind === "removeStep") {
          expect(now.length, told).toBe(before.length - 1);
        } else if (applied.kind !== "renameStep") {
          expect(now, told).toEqual(before);
        }
        expect(new Set(now).size, told).toBe(now.length);
        if (applied.recipe !== recipe) {
          const { placing, to } = applied;
          const was =
            to === undefined
              ? partsOf(recipe, placing)
              : partsOf(recipe, undefined, (id) => (id === placing ? to : id));
          expect(partsOf(applied.recipe, to === undefined ? placing : undefined), told).toEqual(
            was,
          );
        }
        recipe = applied.recipe;
      }
    },
  );

  it("tried every edit, each both where it applies and where it does not", () => {
    const every = [
      "addStep",
      "removeStep",
      "moveStep",
      "renameStep",
      "setBlock",
      "setFailureTarget",
      "setFailurePathEnd",
      "setBinding",
      "clearBinding",
      "setForEach",
      "clearForEach",
      "setTitle",
      "setDescription",
      "addInput",
      "renameInput",
      "removeInput",
      "setInputType",
      "addCheck",
      "removeCheck",
    ];
    expect([...seen.kinds].toSorted()).toEqual(every.toSorted());
    expect(every.filter((kind) => !seen.changed.has(kind))).toEqual([]);
    const always = new Set(["setTitle", "setDescription"]);
    expect(every.filter((kind) => !seen.unchanged.has(kind) && !always.has(kind))).toEqual([]);
  });
});
