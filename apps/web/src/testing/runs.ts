import { PublishedRecipeSummary, RunEvent, RunSummary } from "@aemeth/core";
import { Schema } from "effect";

// Runs and recipes for tests and the workbench's cases, each read through core's Schema as the
// engine's answers are. Times are fixed, around 14:00 UTC on 2026-12-01, so a test that writes
// "Today" or "14:02" does so in "UTC" wherever it runs.

export const now = Date.UTC(2026, 11, 1, 14, 6, 0);
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

const person = "cory@example.com";
export const bot = "service:9f2c41d7";

/** A value that does not fit its Schema is a mistake in the test, which this throws for. */
export const summary = Schema.decodeUnknownSync(RunSummary);
const events = Schema.decodeUnknownSync(Schema.Array(RunEvent));
const recipeSummary = Schema.decodeUnknownSync(PublishedRecipeSummary);

const recipe = (id: string, title: string, version: number, runs: number) =>
  recipeSummary({
    _tag: "Published",
    id,
    version,
    fileConflict: false,
    title,
    description: `${title}.`,
    inputs: {},
    runnable: true,
    runs,
    lastRun: null,
    lastSucceededAt: null,
  });

export const recipes: ReadonlyArray<PublishedRecipeSummary> = [
  recipe("aemeth-restore-drill", "Restore drill of Aemeth's index", 1, 861),
  recipe("environment-cleanup", "Environment cleanup", 1, 11),
  recipe("restore-drill", "Restore drill", 3, 412),
];

/** A run id as the engine makes them: 26 characters, the last six told apart in a list. */
const idOf = (tail: string) => `01kb2${"0".repeat(15)}${tail.padStart(6, "0")}`;

type Shape =
  | { readonly state: "Running" }
  | { readonly state: "WaitingForApproval"; readonly waited: number }
  | {
      readonly state: "Succeeded" | "Failed" | "Cancelled" | "NeedsAttention";
      readonly took: number;
    };

/** One run of a recipe, started at a moment by someone, in a state, with the id's last six. */
export const run = (
  recipeId: string,
  startedAt: number,
  startedBy: string | null,
  shape: Shape,
  tail: string,
): RunSummary => {
  const version = recipes.find((r) => r.id === recipeId)?.version ?? 1;
  const base = { runId: idOf(tail), recipe: { id: recipeId, version }, startedAt, startedBy };
  switch (shape.state) {
    case "Running":
      return summary({ ...base, state: "Running" });
    case "WaitingForApproval":
      return summary({ ...base, state: "WaitingForApproval", waitingSince: now - shape.waited });
    case "NeedsAttention":
      return summary({
        ...base,
        state: "NeedsAttention",
        endedAt: startedAt + shape.took,
        acknowledged: null,
      });
    default:
      return summary({ ...base, state: shape.state, endedAt: startedAt + shape.took });
  }
};

const today = Date.UTC(2026, 11, 1);
const at = (dayBack: number, h: number, m: number) => today - dayBack * day + h * hour + m * minute;

const needsAttention = run(
  "restore-drill",
  at(0, 9, 14),
  person,
  { state: "NeedsAttention", took: 112_000 },
  "a77ent",
);
const waiting = run(
  "environment-cleanup",
  at(0, 14, 2),
  person,
  { state: "WaitingForApproval", waited: 220_000 },
  "wa1t01",
);

/** A run that needs attention, and one that waits: the "Needs you" card at its usual size. */
export const attention: ReadonlyArray<RunSummary> = [needsAttention, waiting];

/** Twelve that need someone: two need attention, ten wait, the longest first. */
export const twelve: ReadonlyArray<RunSummary> = [
  needsAttention,
  run(
    "environment-cleanup",
    at(0, 7, 48),
    person,
    { state: "NeedsAttention", took: 242_000 },
    "a77en2",
  ),
  ...Array.from({ length: 10 }, (_, i) =>
    run(
      "environment-cleanup",
      at(0, 11, 52 + i * 8),
      i === 9 ? person : bot,
      { state: "WaitingForApproval", waited: (134 - i * 12) * minute },
      `wa${String(i).padStart(4, "0")}`,
    ),
  ),
];

/** A restore drill whose check failed today, and whose cleanups all succeeded. */
export const failed = run(
  "restore-drill",
  at(0, 8, 2),
  person,
  { state: "Failed", took: 126_000 },
  "fai108",
);

/** Two days of the list, as the board draws it: the drill of Aemeth's own index folds. */
export const page: ReadonlyArray<RunSummary> = [
  waiting,
  run("environment-cleanup", at(0, 14, 1), person, { state: "Running" }, "run001"),
  run("aemeth-restore-drill", at(0, 14, 5), bot, { state: "Succeeded", took: 38_000 }, "own014"),
  run("restore-drill", at(0, 11, 30), person, { state: "Succeeded", took: 44_000 }, "dri113"),
  run("aemeth-restore-drill", at(0, 10, 5), bot, { state: "Succeeded", took: 36_000 }, "own010"),
  needsAttention,
  failed,
  run("aemeth-restore-drill", at(0, 6, 5), bot, { state: "Succeeded", took: 41_000 }, "own006"),
  run("restore-drill", at(1, 18, 30), person, { state: "Succeeded", took: 41_000 }, "dri018"),
  run("aemeth-restore-drill", at(1, 18, 5), bot, { state: "Succeeded", took: 39_000 }, "own118"),
  run(
    "environment-cleanup",
    at(1, 16, 45),
    person,
    { state: "Cancelled", took: 720_000 },
    "can116",
  ),
  run("aemeth-restore-drill", at(1, 14, 5), bot, { state: "Succeeded", took: 37_000 }, "own114"),
  run("environment-cleanup", at(1, 9, 12), person, { state: "Failed", took: 58_000 }, "fai109"),
].toSorted((a, b) => b.startedAt - a.startedAt);

const envelope = (n: number, moment: number) => ({
  eventSchemaVersion: 1,
  runId: failed.runId,
  // `seq` counts from 0, as the engine writes it.
  seq: n - 1,
  at: moment,
  recipe: failed.recipe,
});
const t = failed.startedAt;
const key = (step: string, phase: string) => `${failed.runId}:${step}:${phase}`;

/** The log of `failed`: `verify` failed, `export` was undone, and nothing was left behind. */
export const failedLog: ReadonlyArray<RunEvent> = events([
  { _tag: "RunStarted", ...envelope(1, t), inputs: { production: "4c1e7a90" }, by: person },
  {
    _tag: "StepStarted",
    ...envelope(2, t + 1000),
    phase: "Main",
    step: "export",
    attempt: 1,
    idempotencyKey: key("export", "Forward"),
  },
  { _tag: "StepSucceeded", ...envelope(3, t + 15_000), step: "export", attempt: 1, outputs: {} },
  {
    _tag: "StepStarted",
    ...envelope(4, t + 16_000),
    phase: "Main",
    step: "verify",
    attempt: 1,
    idempotencyKey: key("verify", "Forward"),
  },
  {
    _tag: "StepFailed",
    ...envelope(5, t + 25_000),
    step: "verify",
    attempt: 1,
    error: { name: "ChecksumMismatch", message: "The restored checksum differs." },
    retryable: false,
  },
  {
    _tag: "MainPhaseEnded",
    ...envelope(6, t + 26_000),
    main: { result: "Failed", undo: "Run" },
  },
  {
    _tag: "UndoStarted",
    ...envelope(7, t + 27_000),
    step: "export",
    attempt: 1,
    idempotencyKey: key("export", "Undo"),
  },
  { _tag: "UndoSucceeded", ...envelope(8, t + 30_000), step: "export", attempt: 1 },
  { _tag: "RunFailed", ...envelope(9, t + 31_000) },
]);

/**
 * A long history: `n` runs, one every 47 minutes back from the newest of `page`, of every
 * recipe and most states, so that the list has older pages to load.
 */
export const history = (n: number): ReadonlyArray<RunSummary> =>
  Array.from({ length: n }, (_, i) => {
    const startedAt = at(0, 13, 0) - i * 47 * minute;
    const tail = `h${String(i).padStart(5, "0")}`;
    switch (i % 7) {
      case 3:
        return run("restore-drill", startedAt, person, { state: "Failed", took: 66_000 }, tail);
      case 5:
        return run(
          "environment-cleanup",
          startedAt,
          person,
          { state: "Cancelled", took: 300_000 },
          tail,
        );
      case 6:
        return run("restore-drill", startedAt, person, { state: "Succeeded", took: 52_000 }, tail);
      default:
        return run(
          "aemeth-restore-drill",
          startedAt,
          bot,
          { state: "Succeeded", took: 39_000 },
          tail,
        );
    }
  });
