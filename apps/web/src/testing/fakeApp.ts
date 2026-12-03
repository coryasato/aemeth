import type { RecipeSummary, RunSummary } from "@aemeth/core";
import { fakeEngine } from "./fakeEngine";
import type { EngineState } from "./fakeEngine";
import { runIdOf } from "./logs";
import { engineWithDrafts } from "./editorPages";
import { ownOf, runPages } from "./runPages";
import type { RunFixture } from "./runPages";

// The whole app against the fake engine (`bun run dev:fake` in `apps/web`, M3 Part G0): one
// engine that holds every run the workbench's cases draw, each listed where the index would list
// it and with its log, and every recipe file. Approvals, cancels and starts change only this
// memory; a reload starts it again. The workbench keeps the states one engine cannot hold at
// once: an empty list, a refusal, a signed-out session.

const minute = 60_000;

/** The summary moved by `by` milliseconds, under `runId`. */
const movedSummary = (run: RunSummary, by: number, runId: RunSummary["runId"]): RunSummary => {
  const startedAt = run.startedAt + by;
  switch (run.state) {
    case "Running":
      return { ...run, runId, startedAt };
    case "WaitingForApproval":
      return { ...run, runId, startedAt, waitingSince: run.waitingSince + by };
    case "NeedsAttention":
      return {
        ...run,
        runId,
        startedAt,
        endedAt: run.endedAt + by,
        acknowledged:
          run.acknowledged === null ? null : { ...run.acknowledged, at: run.acknowledged.at + by },
      };
    default:
      return { ...run, runId, startedAt, endedAt: run.endedAt + by };
  }
};

/** The run as if it had started at `startedAt`, under `runId`: its log and its row move with it. */
const moved = (run: RunFixture, startedAt: number, runId = run.runId): RunFixture => {
  const by = startedAt - (run.events[0]?.at ?? startedAt);
  return {
    ...run,
    runId,
    events: run.events.map((event) => ({ ...event, runId, at: event.at + by })),
    summary: run.summary === null ? null : movedSummary(run.summary, by, runId),
  };
};

/** Each recipe's figures as the index would give them from `runs`, newest first. */
const figured = (recipe: RecipeSummary, runs: ReadonlyArray<RunSummary>): RecipeSummary => {
  // A recipe with no published version has no runs to count.
  if (recipe._tag === "DraftOnly") {
    return recipe;
  }
  const its = runs.filter((run) => run.recipe.id === recipe.id);
  const succeeded = its.find((run) => run.state === "Succeeded");
  return {
    ...recipe,
    runs: its.length,
    lastRun: its[0] ?? null,
    lastSucceededAt: succeeded?.state === "Succeeded" ? succeeded.endedAt : null,
  };
};

/** How many older runs the list holds, so that it has a second page to load. */
const older = 60;

/** The fake engine's memory for the whole app, with its newest run started just before `at`. */
export const fakeAppState = (at: number): EngineState => {
  const runs = runPages(at);
  const ago = (minutes: number) => at - minutes * minute;
  const kept: ReadonlyArray<RunFixture> = [
    moved(runs.finishing, ago(1)),
    moved(runs.handling, ago(2)),
    moved(runs.running, ago(3)),
    moved(runs.undoing, ago(4)),
    moved(runs.waiting, ago(6)),
    moved(runs.overItems, ago(9)),
    moved(runs.succeeded, ago(70)),
    moved(runs.ownDrill, ago(120)),
    moved(runs.failed, ago(240)),
    moved(runs.needsAttention, ago(300)),
    moved(runs.canceled, ago(26 * 60)),
    moved(runs.acknowledged, ago(28 * 60)),
    moved(runs.undoSkipped, ago(30 * 60)),
    // Not listed: a run with no event, which only its address reaches (M3 gap 17).
    runs.notStarted,
  ];
  const kinds = [runs.ownDrill, runs.succeeded, runs.failed, runs.ownDrill, runs.canceled];
  const history = Array.from({ length: older }, (_, i) =>
    moved(
      kinds[i % kinds.length] ?? runs.succeeded,
      ago(32 * 60 + i * 47),
      runIdOf(`01kb2${"0".repeat(15)}h${String(i).padStart(5, "0")}`),
    ),
  );
  const all = [...kept, ...history];
  const listed = all
    .flatMap((run) => (run.summary === null ? [] : [run.summary]))
    .toSorted((a, b) => b.startedAt - a.startedAt);
  // With the editor's drafts (M4 Part D): open one at `/recipes/<id>/edit`.
  const state = engineWithDrafts(at);
  return {
    ...state,
    // Production's engine: the drill of staging's index carries "Aemeth · staging".
    me: { ...state.me, own: ownOf(runs.ownDrill, "staging") },
    runs: listed,
    attention: listed.filter(
      (run) =>
        run.state === "WaitingForApproval" ||
        (run.state === "NeedsAttention" && run.acknowledged === null),
    ),
    recipes: state.recipes.map((recipe) => figured(recipe, listed)),
    events: new Map(all.map((run) => [run.runId, run.events])),
    runRecipes: new Map(all.map((run) => [run.runId, run.recipe])),
    now: at,
  };
};

/** The HTTP client the entry module takes in the fake mode: the fake engine, as of `at`. */
export const fakeAppClient = (at: number) => fakeEngine(fakeAppState(at));
