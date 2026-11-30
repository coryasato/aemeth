import { describe, expect, it } from "@effect/vitest";
import { Result, Schema } from "effect";
import { limits, Recipe, validate, validateDocument } from "../index";
import { enumeratePaths } from "./paths";
import { checkStructure } from "./structure";
import { viewOf } from "./view";
import {
  block,
  chain,
  creates,
  database,
  destroys,
  edge,
  fromOutput,
  fromRecipe,
  fromStep,
  literal,
  noUndo,
  reads,
  recipe,
  records,
  required,
  step,
  undoWith,
  writes,
} from "../testing/build";

const catalog = [
  block("t.act"),
  block("t.write", {
    inputs: { target: required(database) },
    effects: [writes("target")],
    undo: noUndo,
  }),
];

/** A catalog with a block that creates, one that writes, a gate, and blocks that record. */
const viewCatalog = [
  ...catalog,
  block("t.gate", { kind: "Gate" }),
  block("t.make", {
    outputs: { database },
    effects: [creates("database", "Durable")],
    undo: undoWith("t.drop", { database: fromOutput("database") }),
  }),
  block("t.drop", {
    inputs: { database: required(database) },
    effects: [destroys("database")],
    undo: noUndo,
  }),
  block("t.record", { effects: [records], undo: noUndo }),
  block("t.recordOf", {
    inputs: { target: required(database) },
    effects: [reads("target"), records],
    undo: noUndo,
  }),
  block("t.recordAndWrite", {
    inputs: { target: required(database) },
    effects: [records, writes("target")],
    undo: noUndo,
  }),
];

const encode = Schema.encodeSync(Recipe);
const tagOf = (result: ReturnType<typeof validate>) =>
  Result.isFailure(result) ? result.failure._tag : "Valid";

describe("validate", () => {
  it("returns the recipe and every path of a recipe that passes", () => {
    const document = recipe({ nodes: [step("first", "t.act")] });
    const result = validate(document, catalog);
    expect(result).toEqual(
      Result.succeed({
        recipe: document,
        resolved: Result.getOrThrow(checkStructure(document, catalog)),
        paths: [
          { entries: [], main: { result: "Cancelled" }, result: "Cancelled" },
          {
            entries: [{ phase: "Main", step: "first", outcome: "Succeeded" }],
            main: { result: "Succeeded" },
            result: "Succeeded",
          },
          {
            entries: [{ phase: "Main", step: "first", outcome: "Failed" }],
            main: { result: "Failed", undo: "Run" },
            result: "Failed",
          },
        ],
        views: Result.getOrThrow(
          enumeratePaths(Result.getOrThrow(checkStructure(document, catalog)), 100),
        ).map(viewOf),
      }),
    );
  });

  // What a run's plan and its resources are drawn from (M3): the block each entry ran, what it
  // touches and creates, and where each value came from.
  it("returns each path's view beside it, in the same order", () => {
    const document = recipe({
      start: "make",
      inputs: { production: { type: database } },
      nodes: [
        step("make", "t.make"),
        step("ok", "t.gate"),
        step("write", "t.write", { target: fromStep("make", "database") }),
        step("note", "t.record"),
      ],
      edges: [edge("make", "Succeeded", "ok"), edge("ok", "Approved", "write")],
      finally: ["note"],
    });
    const valid = Result.getOrThrow(validate(document, viewCatalog));
    expect(valid.views.map((view) => view.path)).toEqual(valid.paths);
    expect(valid.views.length).toBeGreaterThan(5);
    const whole = valid.views.find((view) => view.path.result === "Succeeded");
    expect(
      whole?.entries.map((entry) => ({
        entry: `${entry.entry.phase} ${entry.entry.step}`,
        block: entry.block.id,
        touches: entry.touches,
        creates: entry.creates,
      })),
    ).toEqual([
      {
        entry: "Main make",
        block: "t.make",
        touches: [],
        creates: [{ output: "database", lifetime: "Durable" }],
      },
      { entry: "Main ok", block: "t.gate", touches: [], creates: [] },
      {
        entry: "Main write",
        block: "t.write",
        touches: [
          {
            effect: "Writes",
            input: "target",
            origin: {
              _tag: "StepOutput",
              step: "make",
              output: "database",
              created: "Durable",
            },
          },
        ],
        creates: [],
      },
      // A record block writes its run's record, which is no resource: nothing is touched.
      { entry: "Finally note", block: "t.record", touches: [], creates: [] },
    ]);
    // The undo of `make` runs its undo block, on what `make` created.
    const undone = valid.views.find((view) =>
      view.entries.some((entry) => entry.entry.phase === "Undo"),
    );
    expect(undone?.entries.find((entry) => entry.entry.phase === "Undo")).toMatchObject({
      block: { id: "t.drop" },
      touches: [{ effect: "Destroys", input: "database", origin: { step: "make" } }],
    });
  });

  // M3 decision 21: `Records` is no touch, so the always-on rule about what cannot be undone
  // does not see a record block. A write of a resource beside it is seen as before.
  it("lets a block record with no approval, and still finds a write it also makes", () => {
    const recording = (blockId: string) =>
      recipe({
        inputs: { production: { type: database } },
        nodes: [step("first", blockId, { target: fromRecipe("production") })],
      });
    expect(tagOf(validate(recording("t.recordOf"), viewCatalog))).toBe("Valid");
    const result = validate(recording("t.recordAndWrite"), viewCatalog);
    expect(
      Result.isFailure(result) && result.failure._tag === "Invariants"
        ? result.failure.violations.map((violation) => `${violation.rule}: ${violation.message}`)
        : [],
    ).toEqual([
      // Once on each path that runs the step: the one where it succeeds and the one where it fails.
      "IrreversibleOnlyAfterApproval: step first cannot be undone and runs before any approval",
      "IrreversibleOnlyAfterApproval: step first cannot be undone and runs before any approval",
    ]);
  });

  // One recipe that is wrong at every stage. Repairing the earliest fault each time shows the
  // order of the stages, and that a later stage does not run until the earlier ones pass.
  const nodes = [
    // Wiring: a literal for a resource. Invariants: a write with no undo and no approval.
    step("first", "t.write", { target: literal("production") }),
    step("second", "t.act"),
    step("third", "t.act"),
  ];
  const cycle = [...chain("first", "second", "third"), edge("third", "Failed", "second")];
  const broken = {
    inputs: { production: { type: database } },
    nodes,
    // Structure: `second` is used twice as an edge's source on one outcome. Size: three steps.
    edges: [...cycle, edge("second", "Succeeded", "third")],
  };
  const tight = { nodes: 2, edgesIntoNode: 8, paths: 2 };

  it.each([
    ["Size", broken, tight],
    ["Structure", broken, { ...tight, nodes: 3 }],
    ["Cycle", { ...broken, edges: cycle }, { ...tight, nodes: 3 }],
    ["Wiring", { ...broken, edges: chain("first", "second", "third") }, { ...tight, nodes: 3 }],
  ])("stops at %s when that is the earliest stage to fail", (stage, parts, caps) => {
    expect(tagOf(validate(recipe(parts), catalog, caps))).toBe(stage);
  });

  const wired = {
    ...broken,
    nodes: [step("first", "t.write", { target: fromRecipe("production") }), ...nodes.slice(1)],
    edges: chain("first", "second", "third"),
  };

  it("stops at the path cap before any invariant is checked", () => {
    expect(tagOf(validate(recipe(wired), catalog, { ...tight, nodes: 3 }))).toBe("TooManyPaths");
  });

  it("checks the invariants last, with the default caps when none are given", () => {
    expect(tagOf(validate(recipe(wired), catalog))).toBe("Invariants");
    expect(tagOf(validate(recipe(wired), catalog, limits))).toBe("Invariants");
  });
});

describe("validateDocument", () => {
  const document = encode(recipe({ nodes: [step("first", "t.act")] }));

  it("decodes and validates a recipe document", () => {
    expect(validateDocument(document, catalog)).toEqual(
      validate(recipe({ nodes: [step("first", "t.act")] }), catalog),
    );
    expect(Result.isSuccess(validateDocument(document, catalog))).toBe(true);
  });

  it("reports a document that is not a recipe, with the decoder's message", () => {
    const result = validateDocument({ ...document, version: 0 }, catalog);
    const failure = Result.isFailure(result) ? result.failure : undefined;
    expect(failure?._tag).toBe("Decode");
    expect(failure?._tag === "Decode" ? failure.message : "").toContain('["version"]');
  });

  it("rejects a field the Schema does not have", () => {
    const result = validateDocument({ ...document, owner: "me" }, catalog);
    expect(Result.isFailure(result) && result.failure._tag).toBe("Decode");
  });

  it("goes on to the later stages, with the caps it is given", () => {
    const unknownBlock = { ...document, nodes: [step("first", "t.unknown")] };
    expect(validateDocument(unknownBlock, catalog)).toEqual(
      Result.fail({
        _tag: "Structure",
        errors: [{ _tag: "UnknownBlock", step: "first", block: "t.unknown", version: 1 }],
      }),
    );
    expect(validateDocument(document, catalog, { ...limits, paths: 2 })).toEqual(
      Result.fail({ _tag: "TooManyPaths", cap: 2 }),
    );
  });
});
