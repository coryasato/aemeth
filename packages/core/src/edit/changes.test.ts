import { describe, expect, it } from "@effect/vitest";
import { Option, Result, Schema } from "effect";
import type { BlockSpec } from "../BlockSpec";
import { BlockId, Name, ResourceKind, StepId, Version } from "../ids";
import type { Recipe } from "../Recipe";
import { decodeRecipe } from "../Recipe";
import {
  block,
  database,
  edge,
  fromRecipe,
  list,
  noUndo,
  reads,
  recipe,
  required,
  resource,
  step,
  struct,
  text,
  writes,
} from "../testing/build";
import { generatedCatalog } from "../testing/generate";
import { release } from "../testing/lists";
import { validate } from "../validate/index";
import type { Changes, RunTouch } from "./changes";
import { changesOf, hasChanges, touchesOf } from "./changes";
import {
  addCheck,
  addInput,
  addStep,
  clearForEach,
  moveStep,
  removeCheck,
  removeInput,
  removeStep,
  renameStep,
  setBinding,
  setBlock,
  setDescription,
  setFailurePathEnd,
  setFailureTarget,
  setTitle,
} from "./edits";

const id = Schema.decodeSync(StepId);
const name = Schema.decodeSync(Name);
const blockId = Schema.decodeSync(BlockId);
const version = Schema.decodeSync(Version);
const v1 = version(1);

const zone = resource("test.zone");
/** The generated catalog, a block that changes another kind of resource, and one that reads a list of structs. */
const blocks: ReadonlyArray<BlockSpec> = [
  ...generatedCatalog,
  block("t.page", { inputs: { zone: required(zone) }, effects: [writes("zone")], undo: noUndo }),
  block("t.survey", {
    inputs: { all: required(list(struct({ label: text, at: zone, of: list(database) }))) },
    effects: [reads("all")],
  }),
];

/** The recipe as JSON text gives it back: another object, with the same document. */
const reread = (written: Recipe): Recipe => {
  const text = JSON.stringify(written);
  return Result.getOrThrow(decodeRecipe(JSON.parse(text)));
};

const none: Changes = {
  steps: { added: [], removed: [], changed: [] },
  checks: { added: [], removed: [] },
  inputs: { added: [], removed: [], changed: [] },
  details: [],
  newlyTouched: { _tag: "Compared", touches: [] },
};
const notCompared = { _tag: "NotCompared" } as const;

const changes = (draft: Recipe, published = release) => changesOf(published, draft, blocks);
const changed = (draft: Recipe, published = release) => changes(draft, published).steps.changed;

const touch = (effect: RunTouch["effect"], kind: string, input?: string) => ({
  effect,
  kind,
  input: input === undefined ? Option.none() : Option.some(input),
});
const sorted = (touches: ReadonlyArray<RunTouch>) =>
  touches
    .map((each) => `${each.effect} ${each.kind} ${Option.getOrElse(each.input, () => "-")}`)
    .toSorted();

describe("changesOf", () => {
  it("finds nothing between a recipe and itself", () => {
    expect(changes(release)).toEqual(none);
    expect(hasChanges(changes(release))).toBe(false);
    expect(changes(reread(release))).toEqual(none);
  });

  // M4 B3: the restore drill without `destroyTemp` and without its `CleanedUp` check.
  it("names a removed step and a removed check, and compares no touches when the draft does not hold", () => {
    const cleanedUp = release.invariants[2] ?? { rule: "NeverWritten", input: name("x") };
    const draft = removeCheck(removeStep(release, id("drop")), cleanedUp);
    expect(changes(draft)).toEqual({
      ...none,
      steps: { added: [], removed: ["drop"], changed: [] },
      checks: { added: [], removed: [{ rule: "CleanedUp", step: "plan", output: "database" }] },
      newlyTouched: notCompared,
    });
    expect(hasChanges(changes(draft))).toBe(true);
    // And the other way round: the published version is the one that does not hold.
    expect(changes(release, draft)).toEqual({
      ...none,
      steps: { added: ["drop"], removed: [], changed: [] },
      checks: { added: [{ rule: "CleanedUp", step: "plan", output: "database" }], removed: [] },
      newlyTouched: notCompared,
    });
  });

  it("names what a run would newly touch: a kind of resource, what is done to it, and the input it is", () => {
    const paged = setBinding(
      addStep(
        addInput(release, name("site"), {
          _tag: "Resource",
          kind: Schema.decodeSync(ResourceKind)("test.zone"),
        }),
        blocks,
        { _tag: "After", step: id("check") },
        blockId("t.page"),
        v1,
      ),
      id("step1"),
      name("zone"),
      { _tag: "RecipeInput", name: name("site") },
    );
    expect(Result.isSuccess(validate(paged, blocks))).toBe(true);
    expect(changes(paged)).toEqual({
      ...none,
      steps: { added: ["step1"], removed: [], changed: [] },
      inputs: { added: ["site"], removed: [], changed: [] },
      newlyTouched: { _tag: "Compared", touches: [touch("Writes", "test.zone", "site")] },
    });
    // The other way round nothing is new: the published version touched all the draft does.
    expect(changes(release, paged).newlyTouched).toEqual({ _tag: "Compared", touches: [] });
  });

  it("tells a touch from another by what is done, by the kind and by the input", () => {
    const dropping = setBinding(
      addStep(release, blocks, { _tag: "After", step: id("check") }, blockId("t.drop"), v1),
      id("step1"),
      name("database"),
      { _tag: "RecipeInput", name: name("target") },
    );
    expect(Result.isSuccess(validate(dropping, blocks))).toBe(true);
    // The release writes `target` and destroys a database it made: destroying `target` is new.
    expect(changes(dropping).newlyTouched).toEqual({
      _tag: "Compared",
      touches: [touch("Destroys", "test.database", "target")],
    });
    const writing = setBinding(
      addStep(release, blocks, { _tag: "After", step: id("check") }, blockId("t.each"), v1),
      id("step1"),
      name("thing"),
      { _tag: "RecipeInput", name: name("target") },
    );
    // Writing `target` is what the release does already.
    expect(Result.isSuccess(validate(writing, blocks))).toBe(true);
    expect(changes(writing).newlyTouched).toEqual({ _tag: "Compared", touches: [] });
  });

  it("says what of a step is different, in a fixed order", () => {
    expect(changed(setBlock(release, blocks, id("shift"), blockId("t.undoable"), v1))).toEqual([
      { step: "shift", differences: ["Block", "Inputs"] },
    ]);
    expect(changed(setBlock(release, blocks, id("check"), blockId("t.act"), v1))).toEqual([
      { step: "check", differences: ["Block"] },
    ]);
    expect(changed(setBlock(release, blocks, id("check"), blockId("t.check"), version(2)))).toEqual(
      [{ step: "check", differences: ["Block"] }],
    );
    expect(
      changed(
        setBinding(release, id("tidy"), name("target"), {
          _tag: "RecipeInput",
          name: name("target"),
        }),
      ),
    ).toEqual([{ step: "tidy", differences: ["Inputs"] }]);
    expect(changed(clearForEach(release, id("look")))).toEqual([
      { step: "look", differences: ["ForEach"] },
    ]);
    expect(
      changed(setFailureTarget(release, blocks, id("plan"), { _tag: "EndFailed", undo: "Run" })),
    ).toEqual([{ step: "plan", differences: ["Failure"] }]);
    expect(
      changed(
        setFailureTarget(release, blocks, id("approve"), { _tag: "EndFailed", undo: "Skip" }),
      ),
    ).toEqual([{ step: "approve", differences: ["Failure"] }]);
    expect(changed(setFailurePathEnd(release, blocks, id("rollBack"), "Run"))).toEqual([
      { step: "tidy", differences: ["End"] },
    ]);
  });

  it("marks a step that moved, and not the steps it moved past", () => {
    const earlier = moveStep(release, blocks, id("check"), { _tag: "After", step: id("plan") });
    expect(changed(earlier)).toEqual([{ step: "check", differences: ["Moved"] }]);
    const later = moveStep(release, blocks, id("plan"), { _tag: "After", step: id("shift") });
    expect(changed(later)).toEqual([{ step: "plan", differences: ["Moved"] }]);
    // Of two steps that change places, the one that was first is the one that moved.
    const swapped = moveStep(release, blocks, id("drop"), { _tag: "After", step: id("look") });
    expect(changed(swapped)).toEqual([{ step: "drop", differences: ["Moved"] }]);
    expect(changed(release, swapped)).toEqual([{ step: "look", differences: ["Moved"] }]);
  });

  it("marks a step that is in another part of the list, though its place among the others is the same", () => {
    const last = moveStep(release, blocks, id("check"), {
      _tag: "FirstInFailurePath",
      head: id("rollBack"),
    });
    expect(changed(last)).toEqual([
      { step: "shift", differences: ["Failure"] },
      { step: "check", differences: ["Failure", "Moved"] },
    ]);
    const toFinally = moveStep(release, blocks, id("tidy"), { _tag: "FirstInFinally" });
    expect(changed(toFinally)).toEqual([
      { step: "rollBack", differences: ["End"] },
      { step: "tidy", differences: ["End", "Moved"] },
    ]);
  });

  it("marks a step that moved from one failure path to another, though the steps beside the main path keep their order", () => {
    const paths = (first: ReadonlyArray<string>, second: ReadonlyArray<string>) =>
      recipe({
        start: "a",
        nodes: ["a", "b", ...first, ...second].map((each) => step(each, "t.act")),
        edges: [
          edge("a", "Succeeded", "b"),
          edge("a", "Failed", first[0] ?? "a"),
          edge("b", "Failed", second[0] ?? "b"),
          ...[first, second].flatMap((steps) =>
            steps.slice(1).map((to, index) => edge(steps[index] ?? to, "Succeeded", to)),
          ),
        ],
      });
    // `b` led to `q1` and now leads to `p2`, the second path's new first step.
    expect(changed(paths(["p1"], ["p2", "q1"]), paths(["p1", "p2"], ["q1"]))).toEqual([
      { step: "b", differences: ["Failure"] },
      { step: "p2", differences: ["Moved"] },
    ]);
  });

  it("takes a step with another id for another step, and a moved one among added ones for moved", () => {
    const renamed = renameStep(release, id("look"), id("watch"));
    expect(changes(renamed).steps).toEqual({ added: ["watch"], removed: ["look"], changed: [] });
    const added = addStep(
      release,
      blocks,
      { _tag: "After", step: id("plan") },
      blockId("t.act"),
      v1,
    );
    expect(changes(added).steps).toEqual({ added: ["step1"], removed: [], changed: [] });
    expect(changes(moveStep(added, blocks, id("check"), { _tag: "FirstInMain" })).steps).toEqual({
      added: ["step1"],
      removed: [],
      changed: [{ step: "check", differences: ["Moved"] }],
    });
  });

  it("marks no step as moved in a recipe that is not a list", () => {
    const tangled = (first: string, second: string) =>
      recipe({
        start: "a",
        nodes: [step(first, "t.act"), step(second, "t.act")],
        edges: [edge("a", "Failed", "b"), edge("b", "Failed", "a")],
      });
    expect(changes(tangled("b", "a"), tangled("a", "b")).steps.changed).toEqual([]);
  });

  it("names the checks and the inputs added, removed and of another type, and the details", () => {
    const check = { rule: "RequiredForSuccess", step: id("shift") } as const;
    expect(changes(addCheck(release, check)).checks).toEqual({ added: [check], removed: [] });
    const retyped = addInput(removeInput(release, name("target")), name("target"), {
      _tag: "Text",
    });
    expect(changes(retyped).inputs).toEqual({ added: [], removed: [], changed: ["target"] });
    expect(changes(removeInput(release, name("things"))).inputs).toEqual({
      added: [],
      removed: ["things"],
      changed: [],
    });
    expect(changes(addInput(release, name("note"), { _tag: "Text" })).inputs).toEqual({
      added: ["note"],
      removed: [],
      changed: [],
    });
    expect(changes(setTitle(release, "Another")).details).toEqual(["Title"]);
    expect(changes(setDescription(setTitle(release, "Another"), "Other.")).details).toEqual([
      "Title",
      "Description",
    ]);
    expect(changes(setDescription(release, "Other.")).details).toEqual(["Description"]);
  });

  it("says a draft changes something for each kind of change alone", () => {
    const check = { rule: "RequiredForSuccess", step: id("shift") } as const;
    const each: ReadonlyArray<readonly [string, Recipe, Recipe]> = [
      [
        "a step added",
        release,
        addStep(release, blocks, { _tag: "FirstInFinally" }, blockId("t.act"), v1),
      ],
      ["a step removed", release, removeStep(release, id("look"))],
      ["a step changed", release, clearForEach(release, id("look"))],
      ["a check added", release, addCheck(release, check)],
      ["a check removed", addCheck(release, check), release],
      ["an input added", release, addInput(release, name("note"), { _tag: "Text" })],
      ["an input removed", addInput(release, name("note"), { _tag: "Text" }), release],
      [
        "an input of another type",
        addInput(release, name("note"), { _tag: "Text" }),
        addInput(release, name("note"), { _tag: "Integer" }),
      ],
      ["a title", release, setTitle(release, "Another")],
    ];
    for (const [what, published, draft] of each) {
      const found = changes(draft, published);
      const lists = [
        found.steps.added,
        found.steps.removed,
        found.steps.changed,
        found.checks.added,
        found.checks.removed,
        found.inputs.added,
        found.inputs.removed,
        found.inputs.changed,
        found.details,
      ];
      // One kind of change, and no other.
      expect([what, lists.filter((list) => list.length > 0).length]).toEqual([what, 1]);
      expect([what, hasChanges(found)]).toEqual([what, true]);
    }
  });
});

describe("touchesOf", () => {
  const touches = (of: Recipe) => touchesOf(Result.getOrThrow(validate(of, blocks)));

  it("lists what a run can touch over all its paths, each once", () => {
    expect(sorted(touches(release))).toEqual([
      "Creates test.database -",
      "Destroys test.database -",
      "Reads test.database things",
      "Writes test.database -",
      "Writes test.database target",
    ]);
    expect(touches(release)).toContainEqual(touch("Reads", "test.database", "things"));
  });

  it("counts no touch of an optional input left unbound", () => {
    const unbound = recipe({
      start: "ok",
      nodes: [step("ok", "t.gate"), step("drop", "t.drop")],
      edges: [edge("ok", "Approved", "drop")],
    });
    expect(touches(unbound)).toEqual([]);
  });

  it("finds every kind of resource in a list or a struct, and none in a value that is no resource", () => {
    const surveyed = recipe({
      start: "survey",
      inputs: { all: { type: list(struct({ label: text, at: zone, of: list(database) })) } },
      nodes: [step("survey", "t.survey", { all: fromRecipe("all") })],
    });
    expect(sorted(touches(surveyed))).toEqual(["Reads test.database all", "Reads test.zone all"]);
  });
});
