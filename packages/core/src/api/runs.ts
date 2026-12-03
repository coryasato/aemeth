import { Schema } from "effect";
import { RecipeId, RunId, Version } from "../ids";
import { Actor, EpochMillis, RecipeRef, RunEvent, Seq } from "../run/RunEvent";
import { ResourceValue } from "../Value";
import { RunState } from "../run/RunState";

// The engine's API as data (M3, "The API"): what each route under `/api` takes and answers with.
// Defined once here, for the engine that serves it and the UI that calls it. None carries an
// `identifier`: nothing generates a JSON Schema from these, and a name no test can see is a
// mutant no test can kill.

/**
 * What a stage of Aemeth may be named: lower case, as a DNS label is, and at most 63 characters,
 * since every resource carries its stage in its name. The engine deploys only those of these it
 * knows (`stageKind`): `production`, `staging`, `pr-<number>` and `test_<name>`.
 */
export const StageName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z][a-z0-9_-]*$/u), Schema.isMaxLength(63)),
);

/**
 * One of Aemeth's own resources (design decision 80): a resource value, `{ kind, id }` as a
 * recipe input holds it, and the stage of Aemeth it belongs to, such as `staging`.
 */
export const OwnResource = Schema.Struct({ ...ResourceValue.fields, stage: StageName });
export type OwnResource = typeof OwnResource.Type;

/**
 * `GET /api/me`: who Access says the caller is, and Aemeth's own resources as this engine knows
 * them: its stage's, and on production staging's too, since production operates staging first
 * (decision 0008). A service token's actor starts with `service:`.
 */
export const Me = Schema.Struct({
  actor: Actor,
  kind: Schema.Literals(["Person", "ServiceToken"]),
  own: Schema.Array(OwnResource),
});
export type Me = typeof Me.Type;

/**
 * A run's state as its row in the index holds it: what a list can know without waking the run.
 * A run that is undoing or finishing is `Running` here.
 */
export const IndexedState = Schema.Literals([
  "Running",
  "WaitingForApproval",
  "Succeeded",
  "Failed",
  "Cancelled",
  "NeedsAttention",
]);
export type IndexedState = typeof IndexedState.Type;

/** What was done about a run that needs attention. Never blank. */
export const AcknowledgmentNote = Schema.String.pipe(
  Schema.check(Schema.isPattern(/\S/u), Schema.isMaxLength(2000)),
);

/**
 * Who took note of a run that needs attention, when, and what they say was done. It is on the
 * run's row in the index and is not an event: the run was over before it.
 */
export const Acknowledgment = Schema.Struct({
  by: Actor,
  at: EpochMillis,
  note: AcknowledgmentNote,
});
export type Acknowledgment = typeof Acknowledgment.Type;

/** What every run in a list has, whatever its state. */
const summary = {
  runId: RunId,
  recipe: RecipeRef,
  startedAt: EpochMillis,
  /** Null for a run started before `RunStarted` said who started it. */
  startedBy: Schema.NullOr(Actor),
};

/**
 * One run in a list, by its state in the index. Each state has the fields it can have and no
 * other: only a waiting run says since when, only a run that is over says when it ended, and
 * only one that needs attention can have been acknowledged.
 */
export const RunSummary = Schema.Union([
  Schema.Struct({ ...summary, state: Schema.Literal("Running") }),
  Schema.Struct({
    ...summary,
    state: Schema.Literal("WaitingForApproval"),
    /** When the gate it waits at opened. */
    waitingSince: EpochMillis,
  }),
  Schema.Struct({
    ...summary,
    state: Schema.Literals(["Succeeded", "Failed", "Cancelled"]),
    endedAt: EpochMillis,
  }),
  Schema.Struct({
    ...summary,
    state: Schema.Literal("NeedsAttention"),
    endedAt: EpochMillis,
    /** Null until someone takes note of it. */
    acknowledged: Schema.NullOr(Acknowledgment),
  }),
]);
export type RunSummary = typeof RunSummary.Type;

/** The most runs one page of the list holds. */
export const maxPageSize = 100;

/**
 * `GET /api/runs?state=&recipe=&id=&before=&limit=`, once its search is read: newest first.
 * `id` finds the runs whose id contains the text, and `before` is the `next` of the page before.
 */
export const ListRunsQuery = Schema.Struct({
  state: Schema.optionalKey(IndexedState),
  recipe: Schema.optionalKey(RecipeId),
  id: Schema.optionalKey(
    Schema.String.pipe(Schema.check(Schema.isPattern(/^[a-zA-Z0-9_-]+$/u), Schema.isMaxLength(64))),
  ),
  before: Schema.optionalKey(
    Schema.String.pipe(Schema.check(Schema.isMinLength(1), Schema.isMaxLength(128))),
  ),
  limit: Schema.optionalKey(
    Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 1, maximum: maxPageSize }))),
  ),
});
export type ListRunsQuery = typeof ListRunsQuery.Type;

/** `GET /api/runs/counts?recipe=`, once its search is read. */
export const CountsQuery = Schema.Struct({ recipe: Schema.optionalKey(RecipeId) });
export type CountsQuery = typeof CountsQuery.Type;

/** One page of runs. `next` is null on the last page. */
export const RunsPage = Schema.Struct({
  runs: Schema.Array(RunSummary),
  next: Schema.NullOr(Schema.String),
});
export type RunsPage = typeof RunsPage.Type;

const Count = Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum: 1e9 })));

/** `GET /api/runs/counts?recipe=`: how many runs are in each state, every state named. */
export const CountsResponse = Schema.Struct({
  counts: Schema.Struct({
    Running: Count,
    WaitingForApproval: Count,
    Succeeded: Count,
    Failed: Count,
    Cancelled: Count,
    NeedsAttention: Count,
  }),
});
export type CountsResponse = typeof CountsResponse.Type;

/**
 * `GET /api/runs/attention`: the runs that wait for an approval, and those that need attention
 * and are not acknowledged. `more` says the list was cut at its cap.
 */
export const AttentionResponse = Schema.Struct({
  runs: Schema.Array(RunSummary),
  more: Schema.Boolean,
});
export type AttentionResponse = typeof AttentionResponse.Type;

/** `POST /api/runs/:id/acknowledge`. */
export const AcknowledgeRequest = Schema.Struct({ note: AcknowledgmentNote });
/** The acknowledgment that stands: the first one, whoever asks again. */
export const AcknowledgedResponse = Schema.Struct({ acknowledged: Acknowledgment });

/** Named values, as a start's inputs and an approval's outputs are sent. */
export const Values = Schema.Record(Schema.String, Schema.Json);

/**
 * `POST /api/runs`. The engine checks the inputs against the recipe, and says what is wrong.
 * `version` is the one the person was shown: the run starts only if it is still the latest
 * (M4 decision 6). Left out, by a script, the latest is started.
 */
export const StartRequest = Schema.Struct({
  recipe: Schema.String,
  version: Schema.optional(Version),
  inputs: Schema.optional(Values),
});
export const StartedResponse = Schema.Struct({ runId: RunId });

/** `POST /api/runs/:id/gates/:step/approve`: what was approved, for a gate that has outputs. */
export const ApproveRequest = Schema.Struct({ outputs: Schema.optional(Values) });

/** `GET /api/runs/:id`. */
export const RunResponse = Schema.Struct({ runId: RunId, state: RunState });

/** `GET /api/runs/:id/events?after=<seq>`, once its search is read. */
export const EventsQuery = Schema.Struct({ after: Schema.optionalKey(Seq) });
/** The run's events in order: all of them, or those whose `seq` is greater than `after`. */
export const EventsResponse = Schema.Struct({ events: Schema.Array(RunEvent) });
/** What an approval, a denial or a cancel recorded. */
export const EventResponse = Schema.Struct({ event: RunEvent });
