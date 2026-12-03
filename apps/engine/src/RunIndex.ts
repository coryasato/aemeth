import type { RecipeId, RunSummary } from "@aemeth/core";
import {
  Acknowledgment,
  Actor,
  EpochMillis,
  IndexedState,
  RecipeRef,
  RunId,
  RunSummary as RunSummarySchema,
} from "@aemeth/core";
import { Context, Effect, Option, Result, Schema } from "effect";

/** The index could not be written or read. */
export class IndexFailed extends Schema.TaggedError<
  IndexFailed,
  { readonly brand: unique symbol }
>()("IndexFailed", { message: Schema.String }) {}

/** How a run ended, as the index records it: the tag of its final state. */
export const FinalState = Schema.Literals(["Succeeded", "Failed", "Cancelled", "NeedsAttention"]);
export type FinalState = typeof FinalState.Type;

/**
 * A run's row in the index. `result` is what a record block wrote, such as the rows a drill
 * compared; the engine itself never writes it. Which of the other fields are set follows the
 * state, and `summaryOf` holds a row to that.
 */
export const RunRow = Schema.Struct({
  id: RunId,
  recipe: RecipeRef,
  state: IndexedState,
  startedAt: Schema.Int,
  /** Null for a run started before `RunStarted` said who started it. */
  startedBy: Schema.NullOr(Actor),
  /** When the gate the run waits at opened, while it waits. */
  waitingSince: Schema.NullOr(Schema.Int),
  endedAt: Schema.NullOr(Schema.Int),
  archiveKey: Schema.NullOr(Schema.String),
  result: Schema.NullOr(Schema.Json),
  acknowledged: Schema.NullOr(Acknowledgment),
}).annotate({ identifier: "RunRow" });
export type RunRow = typeof RunRow.Type;

const decodeSummary = Schema.decodeUnknownResult(RunSummarySchema, { onExcessProperty: "error" });

/**
 * A row as a list shows it: the fields its state has and no other. A row whose fields do not
 * fit its state (a waiting run with no time it began to wait) is no summary, and says why.
 */
export const summaryOf = (row: RunRow): Result.Result<RunSummary, string> => {
  const common = {
    runId: row.id,
    recipe: row.recipe,
    startedAt: row.startedAt,
    startedBy: row.startedBy,
    state: row.state,
  };
  const fields =
    row.state === "Running"
      ? common
      : row.state === "WaitingForApproval"
        ? { ...common, waitingSince: row.waitingSince }
        : row.state === "NeedsAttention"
          ? { ...common, endedAt: row.endedAt, acknowledged: row.acknowledged }
          : { ...common, endedAt: row.endedAt };
  return Result.mapError(
    decodeSummary(fields),
    (issue) => `The row of ${row.id} does not fit its state: ${String(issue)}`,
  );
};

/**
 * Rows of the index as a list shows them. A row whose fields do not fit its state is an index
 * that cannot be read, and is refused as one.
 */
export const summariesOf = (rows: ReadonlyArray<RunRow>) =>
  Effect.forEach(rows, (row) =>
    Result.match(summaryOf(row), {
      onSuccess: Effect.succeed<RunSummary>,
      onFailure: (message) => Effect.fail(new IndexFailed({ message })),
    }),
  );

/** Where a page of the list ends: the last row's start time and id. */
export type Cursor = { readonly startedAt: number; readonly id: string };

/** A cursor as the API hands it out: `<started at>:<id>`. */
export const cursorText = ({ id, startedAt }: Cursor): string => `${startedAt}:${id}`;

const decodeCursorParts = Schema.decodeUnknownOption(
  Schema.Struct({ startedAt: EpochMillis, id: RunId }),
);

/** A cursor the API handed out, read back. Anything else is none. */
export const cursorOf = (text: string): Option.Option<Cursor> => {
  const match = /^([0-9]{1,16}):(.+)$/u.exec(text);
  return match === null
    ? Option.none()
    : decodeCursorParts({ startedAt: Number(match[1]), id: match[2] });
};

/** Which runs a list asks for, newest first. */
export type ListQuery = {
  readonly state?: IndexedState | undefined;
  readonly recipe?: string | undefined;
  /** Part of a run's id, matched as text: no character in it is a wildcard. */
  readonly id?: string | undefined;
  readonly before?: Cursor | undefined;
  readonly limit: number;
};

/** One page of the list: `next` is where the next page starts, or none on the last. */
export type ListPage = { readonly rows: ReadonlyArray<RunRow>; readonly next: Cursor | null };

/** How many runs are in each state, every state named. */
export type Counts = { readonly [State in IndexedState]: number };

/** What an acknowledgment came to: the one that stands, or why there is none. */
export type Acknowledged =
  | { readonly _tag: "Acknowledged"; readonly acknowledgment: Acknowledgment }
  | { readonly _tag: "NoSuchRun" }
  | { readonly _tag: "NotNeedsAttention" };

/** What the index knows of one recipe's runs, for the recipe list. */
export type RecipeFigures = {
  readonly recipe: RecipeId;
  readonly runs: number;
  readonly lastRun: RunRow;
  readonly lastSucceededAt: number | null;
};

/** The most rows the attention list holds before it says there are more. */
export const attentionCap = 200;

/** Counts with every state at zero, to add to. */
export const noCounts = () =>
  ({
    Running: 0,
    WaitingForApproval: 0,
    Succeeded: 0,
    Failed: 0,
    Cancelled: 0,
    NeedsAttention: 0,
  }) satisfies Counts;

/**
 * The index of runs (decision 0004): one row per run, for listing and for finding a finished
 * run's archive without waking its objects. The log stays the source of truth for a run; the
 * index says that it started and by whom, whether it waits at a gate, how it ended, where its
 * archive is, and who took note of it if it needs attention.
 *
 * Every write can be made again with the same effect, as a workflow's activity may be.
 */
export class RunIndex extends Context.Service<
  RunIndex,
  {
    /** Records a run that has started. A run already there is left as it is. */
    readonly started: (run: {
      readonly runId: RunId;
      readonly recipe: RecipeRef;
      readonly at: number;
      readonly by: string | null;
    }) => Effect.Effect<void, IndexFailed>;
    /** Records that a run waits at a gate opened at `at`. A run that is over is left alone. */
    readonly waiting: (run: {
      readonly runId: RunId;
      readonly at: number;
    }) => Effect.Effect<void, IndexFailed>;
    /** Records that a run woke from its gate, whatever woke it. A run not waiting is left alone. */
    readonly resumed: (run: { readonly runId: RunId }) => Effect.Effect<void, IndexFailed>;
    /** Records how a run ended and where its log is archived. */
    readonly ended: (run: {
      readonly runId: RunId;
      readonly state: FinalState;
      readonly at: number;
      readonly archiveKey: string;
    }) => Effect.Effect<void, IndexFailed>;
    /** Writes what a record block found, such as the rows a drill compared, on the run's row. */
    readonly record: (run: {
      readonly runId: RunId;
      readonly result: Schema.Json;
    }) => Effect.Effect<void, IndexFailed>;
    readonly find: (runId: RunId) => Effect.Effect<RunRow | undefined, IndexFailed>;
    /** A page of runs, newest first, from `before` on. */
    readonly list: (query: ListQuery) => Effect.Effect<ListPage, IndexFailed>;
    readonly counts: (query: {
      readonly recipe?: string | undefined;
    }) => Effect.Effect<Counts, IndexFailed>;
    /**
     * The runs that wait, and those that need attention and are not acknowledged: what needs
     * attention first, then the longest wait. At most `attentionCap`, and whether there are more.
     */
    readonly attention: Effect.Effect<
      { readonly rows: ReadonlyArray<RunRow>; readonly more: boolean },
      IndexFailed
    >;
    /** Records who took note of a run that needs attention. The first acknowledgment stands. */
    readonly acknowledge: (run: {
      readonly runId: RunId;
      readonly by: string;
      readonly at: number;
      readonly note: string;
    }) => Effect.Effect<Acknowledged, IndexFailed>;
    /** Each recipe that has runs: how many, its last run, and when it last succeeded. */
    readonly recipeFigures: Effect.Effect<ReadonlyArray<RecipeFigures>, IndexFailed>;
  }
>()("@aemeth/engine/RunIndex") {}

/** Whether a row is on the attention list. */
export const needsLooking = (row: RunRow): boolean =>
  row.state === "WaitingForApproval" ||
  (row.state === "NeedsAttention" && row.acknowledged === null);
