import {
  addCheck,
  addInput,
  addStep,
  BlockId,
  emptyRecipe,
  Name,
  removeStep,
  renameStep,
  ResourceKind,
  setBinding,
  setFailureTarget,
  StepId,
  Version,
} from "@aemeth/core";
import type { Draft, Recipe } from "@aemeth/core";
import { Schema } from "effect";
import type { EngineState } from "./fakeEngine";
import { catalog, recipeIdOf, validOf } from "./logs";
import { engineWithAllRecipes } from "./recipePages";

// The drafts the editor's cases and tests open (M4 Part D), each made from a recipe file with
// core's own edits, so that it is a document the engine would hold.

const step = Schema.decodeUnknownSync(StepId);
const name = Schema.decodeUnknownSync(Name);
const block = Schema.decodeUnknownSync(BlockId);
const version = Schema.decodeUnknownSync(Version);

/** A recipe file as its next draft: the file's document, numbered as the version it would be. */
const nextOf = (id: string): Recipe => {
  const { recipe } = validOf(id);
  return { ...recipe, version: version(recipe.version + 1) };
};

/**
 * The drill with `checkArchive` added after `verify`, as the board draws it: its `index` is
 * wired and its `archive` is not, so the draft has a wiring problem and its checks have not run.
 */
export const drillWithCheck = (): Recipe => {
  const drill = addInput(nextOf("restore-drill"), name("archive"), {
    _tag: "Resource",
    kind: Schema.decodeSync(ResourceKind)("cloudflare.r2.bucket"),
  });
  const added = addStep(
    drill,
    catalog,
    { _tag: "After", step: step("verify") },
    block("archive.checkReplay"),
    version(1),
  );
  const named = renameStep(added, step("step1"), step("checkArchive"));
  return setBinding(named, step("checkArchive"), name("index"), {
    _tag: "StepOutput",
    step: step("createTemp"),
    output: name("database"),
  });
};

/**
 * The drill with `checkArchive` added and both its inputs wired, and the two checks the board's
 * "changes" declares on it: the board's draft, whose checks hold, with four changes since v3.
 */
export const drillWired = (): Recipe => {
  const wired = setBinding(drillWithCheck(), step("checkArchive"), name("archive"), {
    _tag: "RecipeInput",
    name: name("archive"),
  });
  return addCheck(addCheck(wired, { rule: "NeverWritten", input: name("archive") }), {
    rule: "RequiredForSuccess",
    step: step("checkArchive"),
  });
};

/**
 * The gradual release with every step's failure led back to the default, so that nothing leads
 * to `rollBack` any more: a failure path that is kept, and that the checks call unreachable
 * (M4 decision 22).
 */
export const releaseUnreached = (): Recipe =>
  ["shift10", "check10", "shift50", "check50", "shift100", "check100"].reduce(
    (recipe, from) => setFailureTarget(recipe, catalog, step(from), { _tag: "Default" }),
    nextOf("gradual-release"),
  );

/**
 * The drill with a second export on `export`'s failure path that leads back into the main path:
 * a document the list editor cannot draw, as the board's read-only draft is.
 */
export const drillRejoining = (): Recipe => {
  const drill = nextOf("restore-drill");
  const first = drill.nodes.find((node) => node.id === "export");
  return first === undefined
    ? drill
    : {
        ...drill,
        nodes: [...drill.nodes, { ...first, id: step("exportFromReplica") }],
        edges: [
          ...drill.edges,
          {
            from: step("export"),
            on: "Failed",
            to: { _tag: "Step", id: step("exportFromReplica") },
          },
          {
            from: step("exportFromReplica"),
            on: "Succeeded",
            to: { _tag: "Step", id: step("createTemp") },
          },
        ],
      };
};

/** The drill as it is, the next version of its file: its checks hold. */
export const drillHolding = (): Recipe => nextOf("restore-drill");

/** The drill without `destroyTemp`: two rules fail, `TemporaryCleanedUp` and the declared `CleanedUp`. */
export const drillLeavingTemp = (): Recipe =>
  removeStep(nextOf("restore-drill"), step("destroyTemp"));

/** The drill with `export` given a recipe input it does not have: it fails at `Structure`. */
export const drillUnknownInput = (): Recipe =>
  setBinding(nextOf("restore-drill"), step("export"), name("database"), {
    _tag: "RecipeInput",
    name: name("replica"),
  });

/** The drill with 60 more steps in Finally, over the cap of 64: it fails at `Size`. */
export const drillTooLarge = (): Recipe => {
  const drill = nextOf("restore-drill");
  const record = drill.nodes.find((node) => node.id === "record");
  const more = Array.from({ length: 60 }, (_, index) => step(`record${index + 2}`));
  return record === undefined
    ? drill
    : {
        ...drill,
        nodes: [...drill.nodes, ...more.map((id) => ({ ...record, id }))],
        finally: [...drill.finally, ...more],
      };
};

/**
 * The drill with fourteen exports before its own, each with a second export on its failure that
 * rejoins the next: every way through those is a path, 2 to the 14th of them, too many to walk.
 * Its failure paths rejoin, so it is read-only here, and its checks still run.
 */
export const drillManyPaths = (): Recipe => {
  const drill = nextOf("restore-drill");
  const first = drill.nodes.find((node) => node.id === "export");
  const tries = Array.from({ length: 14 }, (_, index) => ({
    main: step(`try${index + 1}`),
    other: step(`retry${index + 1}`),
  }));
  const after = (index: number) => tries[index + 1]?.main ?? step("export");
  return first === undefined
    ? drill
    : {
        ...drill,
        start: step("try1"),
        nodes: [
          ...tries.flatMap((each) => [
            { ...first, id: each.main },
            { ...first, id: each.other },
          ]),
          ...drill.nodes,
        ],
        edges: [
          ...tries.flatMap((each, index) => [
            {
              from: each.main,
              on: "Succeeded" as const,
              to: { _tag: "Step" as const, id: after(index) },
            },
            {
              from: each.main,
              on: "Failed" as const,
              to: { _tag: "Step" as const, id: each.other },
            },
            {
              from: each.other,
              on: "Succeeded" as const,
              to: { _tag: "Step" as const, id: after(index) },
            },
          ]),
          ...drill.edges,
        ],
      };
};

/** The drill with `verify`'s failure led back to `export`: its steps loop, and it is read-only here. */
export const drillLooping = (): Recipe => {
  const drill = nextOf("restore-drill");
  return {
    ...drill,
    edges: [
      ...drill.edges.filter((edge) => !(edge.from === "verify" && edge.on === "Failed")),
      { from: step("verify"), on: "Failed", to: { _tag: "Step", id: step("export") } },
    ],
  };
};

/** A recipe as the draft the engine holds of it, saved a minute before `at`. */
export const draftOf = (recipe: Recipe, at: number, more: Partial<Draft> = {}): Draft => ({
  recipe,
  revision: 4,
  savedBy: "cory@example.com",
  savedAt: at - 60_000,
  basedOn: recipe.version === 1 ? null : version(recipe.version - 1),
  ...more,
});

/**
 * The published version a test's draft is based on: its recipe file at that number, or null
 * for a draft of a recipe never published.
 */
export const publishedOf = (draft: Draft): Recipe | null =>
  draft.basedOn === null ? null : { ...validOf(draft.recipe.id).recipe, version: draft.basedOn };

/**
 * The drafts by the id each is edited under. Each is a draft of its own recipe, so the ones
 * that are variations of a file take an id of their own.
 */
const editorDrafts = (at: number): Map<string, Draft> => {
  const as = (id: string, recipe: Recipe, more: Partial<Draft> = {}): [string, Draft] => [
    id,
    draftOf({ ...recipe, id: recipeIdOf(id) }, at, more),
  ];
  return new Map([
    as("restore-drill", drillWithCheck()),
    as("gradual-release", nextOf("gradual-release")),
    as("environment-cleanup", nextOf("environment-cleanup")),
    as("schema-migration", nextOf("schema-migration")),
    as("release-unreached", { ...releaseUnreached(), version: version(1) }),
    as(
      "nightly-restore",
      { ...drillRejoining(), version: version(1), title: "Nightly restore" },
      {
        savedBy: "service:9f2c41d7",
      },
    ),
    as("nightly-export", emptyRecipe(recipeIdOf("nightly-export"), "Nightly export")),
    // Part E: drafts whose checks hold, fail, and stop at the structure.
    as("drill-holding", { ...drillHolding(), version: version(1) }),
    as("drill-leaving-temp", { ...drillLeavingTemp(), version: version(1) }),
    as("drill-unknown-input", { ...drillUnknownInput(), version: version(1) }),
  ]);
};

/** The engine with all seven recipe files and the editor's drafts. */
export const engineWithDrafts = (at: number, overrides: Partial<EngineState> = {}): EngineState => {
  const drafts = editorDrafts(at);
  return {
    ...engineWithAllRecipes(at),
    drafts,
    // The last revision each recipe's drafts were given is the one its draft has.
    revisions: new Map([...drafts].map(([id, draft]) => [id, draft.revision])),
    ...overrides,
  };
};
