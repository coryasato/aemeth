import { Inputs, OwnResource, replay, ResourceValue, valuesOf } from "@aemeth/core";
import type { Path, RecipeWithBlocks, RunEvent, RunId, RunSummary } from "@aemeth/core";
import { Option, Result, Schema } from "effect";
import { engineState } from "./fakeEngine";
import type { EngineState } from "./fakeEngine";
import { asRun, ends, pathWhere, playPath, recipeWithBlocks, runIdOf, upTo, validOf } from "./logs";
import { recipes, summary } from "./runs";

// One run for each state a run's page draws, and a few more that the board draws: each a real
// recipe file played along one of its own paths and cut where the state is. `runPages` takes
// the moment the runs started at, so the workbench draws them today and a test at a fixed time.

/** A run as the fake engine holds it: its log, its recipe and its row in the index. */
export type RunFixture = {
  readonly runId: RunId;
  readonly events: ReadonlyArray<RunEvent>;
  readonly recipe: RecipeWithBlocks;
  readonly summary: RunSummary | null;
};

const idOf = (tail: string) => runIdOf(`01kb2${"0".repeat(15)}${tail.padStart(6, "0")}`);

const fixture = (
  recipeId: string,
  tail: string,
  startedAt: number,
  wanted: (path: Path) => boolean,
  until?: (event: RunEvent) => boolean,
  options: { readonly wait?: number; readonly step?: number } = {},
): RunFixture => {
  const valid = validOf(recipeId);
  const whole = playPath(valid, pathWhere(valid, wanted));
  const cut = until === undefined ? whole : upTo(whole, until);
  const runId = idOf(tail);
  const events = asRun(cut, { runId, startedAt, ...options });
  const state = Result.getOrThrow(replay(events));
  const base = {
    runId,
    recipe: { id: valid.recipe.id, version: valid.recipe.version },
    startedAt,
    startedBy: "cory@example.com",
  };
  const last = events.at(-1)?.at ?? startedAt;
  const row = (): RunSummary | null => {
    switch (state._tag) {
      case "NotStarted":
        return null;
      case "WaitingForApproval":
        return summary({ ...base, state: "WaitingForApproval", waitingSince: last });
      case "Succeeded":
      case "Failed":
      case "Cancelled":
        return summary({ ...base, state: state._tag, endedAt: last });
      case "NeedsAttention":
        return summary({ ...base, state: "NeedsAttention", endedAt: last, acknowledged: null });
      default:
        return summary({ ...base, state: "Running" });
    }
  };
  return { runId, events, recipe: recipeWithBlocks(recipeId), summary: row() };
};

/** The run as if it had been started with `inputs`. */
const withInputs = (run: RunFixture, inputs: typeof Inputs.Type): RunFixture => ({
  ...run,
  events: run.events.map((event) => (event._tag === "RunStarted" ? { ...event, inputs } : event)),
});

const succeeds = (path: Path) => path.result === "Succeeded";
const started =
  (step: string, phase = "Main") =>
  (event: RunEvent) =>
    event._tag === "StepStarted" && event.step === step && event.phase === phase;

/** The drill's path on which the check fails and then the temporary database is not destroyed. */
const leftBehind = (path: Path) =>
  ends(path, "Main", "verify", "Failed") && ends(path, "Finally", "destroyTemp", "Failed");

/** The runs, each started at `at`. */
export const runPages = (at: number) => {
  const needsAttention = fixture("restore-drill", "a77ent", at, leftBehind);
  const taken = fixture("restore-drill", "ackn0w", at, leftBehind);
  return {
    /** A run the engine has an entity for and no event of. */
    notStarted: { ...fixture("restore-drill", "n0tyet", at, succeeds), events: [], summary: null },
    running: fixture("restore-drill", "runn1n", at, succeeds, started("restore")),
    waiting: fixture(
      "environment-cleanup",
      "wa1t01",
      at,
      succeeds,
      (event) => event._tag === "GateOpened",
    ),
    undoing: fixture(
      "gradual-release",
      "und01n",
      at,
      (path) => ends(path, "Main", "check50", "Failed") && ends(path, "Main", "rollBack", "Failed"),
      (event) => event._tag === "UndoStarted",
    ),
    finishing: fixture("restore-drill", "f1n1sh", at, succeeds, started("destroyTemp", "Finally")),
    succeeded: fixture("restore-drill", "dri018", at, succeeds),
    failed: fixture(
      "restore-drill",
      "fai108",
      at,
      (path) => ends(path, "Main", "verify", "Failed") && path.result === "Failed",
    ),
    canceled: fixture("environment-cleanup", "can116", at, (path) =>
      ends(path, "Main", "approve", "CancelledWaiting"),
    ),
    needsAttention,
    /** The same run once someone has taken note of it. */
    acknowledged: {
      ...taken,
      summary:
        taken.summary?.state === "NeedsAttention"
          ? {
              ...taken.summary,
              acknowledged: {
                by: "cory@example.com",
                at: taken.summary.endedAt + 66 * 60_000,
                note: "Deleted the database by hand.",
              },
            }
          : null,
    },
    /** A for-each partway: one item done, three in flight, one not started. */
    overItems: fixture(
      "environment-cleanup",
      "1tems0",
      at,
      succeeds,
      (event) => event._tag === "StepSucceeded" && event.step === "destroyStacks",
    ),
    /** The recipe's own failure path at work: it cannot be canceled. */
    handling: fixture(
      "gradual-release",
      "handl1",
      at,
      (path) =>
        ends(path, "Main", "check50", "Failed") && ends(path, "Main", "rollBack", "Succeeded"),
      started("rollBack"),
    ),
    /**
     * The drill of Aemeth's own index, given staging's index and archive as the board draws them
     * (`ownOf`). The scripted player names every resource `id-1`, which would make the temporary
     * database staging's index too.
     */
    ownDrill: withInputs(
      fixture("aemeth-restore-drill", "own0st", at, succeeds),
      Schema.decodeSync(Inputs)({
        production: { kind: "cloudflare.d1.database", id: "9d2b61f4-7c0a-4e15-b8d3-52a1e6f09c7b" },
        archive: { kind: "cloudflare.r2.bucket", id: "aemeth-staging-archive" },
      }),
    ),
    /** Failed, with nothing undone: the recipe's failure path put things right. */
    undoSkipped: fixture(
      "gradual-release",
      "sk1ped",
      at,
      (path) =>
        ends(path, "Main", "check50", "Failed") &&
        ends(path, "Main", "rollBack", "Succeeded") &&
        path.result === "Failed",
    ),
  } satisfies Record<string, RunFixture>;
};

const decodeOwn = Schema.decodeUnknownOption(OwnResource);
const decodeResource = Schema.decodeUnknownOption(ResourceValue);

/**
 * The run's resource inputs as Aemeth's own of `stage`, as an engine would name them: the drill of
 * staging's index, started on production, carries "Aemeth · staging" (design decision 80).
 */
export const ownOf = (run: RunFixture, stage: string): ReadonlyArray<OwnResource> =>
  Object.values(valuesOf(run.events).inputs).flatMap((value) =>
    Option.toArray(
      Option.flatMap(decodeResource(value), (resource) => decodeOwn({ ...resource, stage })),
    ),
  );

/** A fake engine that holds one run, and lists it where the index would. */
export const engineWith = (run: RunFixture, overrides: Partial<EngineState> = {}): EngineState =>
  engineState({
    recipes,
    runs: run.summary === null ? [] : [run.summary],
    attention:
      run.summary !== null &&
      (run.summary.state === "WaitingForApproval" ||
        (run.summary.state === "NeedsAttention" && run.summary.acknowledged === null))
        ? [run.summary]
        : [],
    events: new Map([[run.runId, run.events]]),
    runRecipes: new Map([[run.runId, run.recipe]]),
    ...overrides,
  });
