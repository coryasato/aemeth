import { blockSpecs } from "@aemeth/blocks";
import { RecipeId, RunEvent, RunId, StepId, validateDocument } from "@aemeth/core";
import type { BlockSpec, Path, RecipeResponse, RecipeWithBlocks, ValidRecipe } from "@aemeth/core";
import { play, scriptOf } from "@aemeth/core/testing";
import { recipeFiles } from "@aemeth/recipes";
import { Result, Schema } from "effect";

// Runs of the real recipe files for tests and the workbench's cases: each log is played by
// core's scripted player along one of the validator's own paths, so a fixture is always a log
// the engine could have written. A helper here throws when a test asks for what is not there.

/** Every block's declaration, as the engine's `Catalog` gives them to a page. */
export const catalog: ReadonlyArray<BlockSpec> = Result.getOrThrow(blockSpecs);

const valids = new Map<string, ValidRecipe>();

/** A recipe file, validated against the catalog. */
export const validOf = (id: string): ValidRecipe => {
  const found = valids.get(id);
  if (found !== undefined) {
    return found;
  }
  const valid = Result.getOrThrow(
    validateDocument(
      recipeFiles.find((file) => file.id === id),
      catalog,
    ),
  );
  valids.set(id, valid);
  return valid;
};

/** What `GET /api/runs/:id/recipe` answers for a run of the recipe. */
export const recipeWithBlocks = (id: string): RecipeWithBlocks => {
  const valid = validOf(id);
  const steps = [...valid.resolved.main, ...valid.resolved.finally];
  const used = new Set(
    steps.flatMap((step) => [
      step.block,
      ...(step.undo._tag === "Some" ? [step.undo.value.block] : []),
    ]),
  );
  return { recipe: valid.recipe, blocks: catalog.filter((block) => used.has(block)) };
};

/** What `GET /api/recipes/:id` answers for a recipe file whose blocks all have code. */
export const recipeResponse = (id: string): RecipeResponse => ({
  ...recipeWithBlocks(id),
  runnable: true,
});

const decodeLog = Schema.decodeUnknownSync(Schema.Array(RunEvent));

/** A step's id, or a run's, from its text: one that is not an id fails the test that wrote it. */
export const stepId = Schema.decodeUnknownSync(StepId);
export const runIdOf = Schema.decodeUnknownSync(RunId);
export const recipeIdOf = Schema.decodeUnknownSync(RecipeId);

/** The log of a run that took the path, played to its end. */
export const playPath = (valid: ValidRecipe, path: Path): ReadonlyArray<RunEvent> => {
  const played = play(valid, scriptOf(valid, path));
  if (played._tag !== "Finished") {
    throw new Error(`The path did not play: ${played.why}`);
  }
  return played.log;
};

/** The first of the recipe's paths that `wanted` takes. */
export const pathWhere = (valid: ValidRecipe, wanted: (path: Path) => boolean): Path => {
  const found = valid.paths.find(wanted);
  if (found === undefined) {
    throw new Error(`No path of ${valid.recipe.id} is the one asked for`);
  }
  return found;
};

/** Whether the path's entry for a step is this outcome. */
export const ends = (path: Path, phase: string, step: string, outcome: string): boolean =>
  path.entries.some(
    (entry) => entry.phase === phase && entry.step === step && entry.outcome === outcome,
  );

type Json = Schema.Json;

const isList = (json: Json): json is ReadonlyArray<Json> => Array.isArray(json);

/** The resources of a list given names that tell them apart, as a real listing's would. */
const named = (json: Json): Json => {
  if (isList(json)) {
    return json.map((item, index) => {
      if (typeof item !== "object" || item === null || isList(item)) {
        return named(item);
      }
      const kind = item["kind"];
      return typeof kind === "string" && "id" in item
        ? Object.fromEntries([
            ...Object.entries(item),
            ["id", `${kind.split(".").at(-1) ?? "item"}-${index + 14}`],
          ])
        : named(item);
    });
  }
  if (typeof json === "object" && json !== null) {
    return Object.fromEntries(Object.entries(json).map(([name, value]) => [name, named(value)]));
  }
  return json;
};

/**
 * A played log as a run of its own: its id, who started it and answered its gates, and its
 * times, each event `step` after the one before and an answer to a gate `wait` after it opened.
 */
export const asRun = (
  log: ReadonlyArray<RunEvent>,
  options: {
    readonly runId: RunId;
    readonly startedAt: number;
    readonly by?: string;
    readonly step?: number;
    readonly wait?: number;
  },
): ReadonlyArray<RunEvent> => {
  const by = options.by ?? "cory@example.com";
  let at = options.startedAt;
  return decodeLog(
    log.map((event, index) => {
      if (index > 0) {
        at +=
          event._tag === "ApprovalGranted" || event._tag === "ApprovalDenied"
            ? (options.wait ?? 19_000)
            : (options.step ?? 1300);
      }
      const base = { ...event, runId: options.runId, at };
      const key =
        "idempotencyKey" in event
          ? { idempotencyKey: event.idempotencyKey.replace(/^[^:]+/u, options.runId) }
          : {};
      const who = "by" in event || event._tag === "RunStarted" ? { by } : {};
      const outputs = "outputs" in event ? { outputs: named(event.outputs) } : {};
      return { ...base, ...key, ...who, ...outputs };
    }),
  );
};

/** The log up to and with the first event that `until` takes. */
export const upTo = (
  log: ReadonlyArray<RunEvent>,
  until: (event: RunEvent) => boolean,
): ReadonlyArray<RunEvent> => {
  const index = log.findIndex(until);
  if (index === -1) {
    throw new Error("The log has no such event");
  }
  return log.slice(0, index + 1);
};
