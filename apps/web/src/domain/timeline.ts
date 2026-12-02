import type {
  BlockSpec,
  LeftRecipe,
  MainEnd,
  Path,
  PathEntry,
  PathView,
  ResolvedStep,
  RunEvent,
  RunResult,
  RunState,
  StepId,
  ValidRecipe,
} from "@aemeth/core";
import { itemsOf, progressOf, replay, valuesOf } from "@aemeth/core";
import { Option, Result } from "effect";

// A run's timeline (M3 decision 5): a pure function of a valid recipe and the run's events. Its
// rows are one of the validator's own paths. What the run has done is the start of that path,
// as core's `progressOf` gives it, and what is ahead is the rest of the path on which
// everything still to come succeeds. Nothing here walks the recipe's edges.

/** One attempt at a step, at one item of a for-each, or at an undo. */
export type AttemptView = {
  readonly item: number | undefined;
  readonly attempt: number;
  readonly status: "Open" | "Succeeded" | "FailedRetryable" | "Failed";
  readonly startedAt: number;
  readonly endedAt: number | undefined;
  readonly error: { readonly name: string; readonly message: string } | undefined;
  readonly idempotencyKey: string;
  /** The `seq` of the event that started it. */
  readonly seq: number;
};

/** A gate's wait, from the moment it opened. */
type GateView = {
  readonly openedAt: number;
  readonly answeredAt: number | undefined;
  readonly by: string | undefined;
  readonly answer: "Approved" | "Denied" | undefined;
};

/**
 * Where a row stands. `Ahead` rows have not begun. `WouldRun` and `WouldNotRun` are a preview of
 * a decision not yet made (design decision 81).
 */
type RowStanding =
  | { readonly _tag: "Over"; readonly outcome: PathEntry["outcome"] }
  | { readonly _tag: "Current" }
  | { readonly _tag: "Ahead" }
  | { readonly _tag: "WouldRun" }
  | { readonly _tag: "WouldNotRun" };

/** How a for-each's items stand. `total` is `null` until its list is known. */
type ItemCounts = {
  readonly total: number | null;
  readonly succeeded: number;
  readonly failed: number;
  readonly open: number;
};

export type TimelineRow = {
  readonly key: string;
  readonly phase: PathEntry["phase"];
  readonly step: StepId;
  /** The block that runs: the step's own, or its undo block on an `Undo` row. */
  readonly block: BlockSpec;
  readonly forEach: boolean;
  readonly standing: RowStanding;
  readonly attempts: ReadonlyArray<AttemptView>;
  readonly gate: GateView | undefined;
  readonly items: ItemCounts | undefined;
  readonly startedAt: number | undefined;
  readonly endedAt: number | undefined;
};

export type Timeline = {
  readonly rows: ReadonlyArray<TimelineRow>;
  /** How the main phase ended, once it has, or would on the path previewed. */
  readonly main: MainEnd | undefined;
  /** How the run ends on the path shown: what happened, or what the rows ahead lead to. */
  readonly ending: { readonly result: RunResult; readonly reached: boolean };
  /** The run's state, as `replay` gives it. */
  readonly state: RunState;
  /** The path the rows are, as the invariants saw it: what each row touches. */
  readonly view: PathView;
  readonly startedAt: number | undefined;
  readonly lastAt: number | undefined;
};

/** A choice not yet made, whose consequence the timeline marks: a gate's answer, or a cancel. */
export type Preview =
  | { readonly _tag: "Answer"; readonly gate: StepId; readonly answer: "Approved" | "Denied" }
  | { readonly _tag: "Cancel" };

export type TimelineProblem =
  | LeftRecipe
  /** `replay` refuses the log: it is not a run at all. */
  | { readonly _tag: "DoesNotReplay"; readonly reason: string }
  /** The log follows the recipe and none of the validator's paths starts as it does. */
  | { readonly _tag: "NoPath" };

const succeeds = (entry: PathEntry): boolean =>
  entry.outcome === "Succeeded" || entry.outcome === "Approved";

const same = (a: PathEntry, b: PathEntry): boolean =>
  a.phase === b.phase && a.step === b.step && a.outcome === b.outcome;

/** What is still to come: the run goes on, a cancel is in effect, or the main phase has ended. */
type Course =
  | { readonly _tag: "GoesOn" }
  | { readonly _tag: "Cancelling" }
  | { readonly _tag: "MainEnded"; readonly main: MainEnd };

const sameMain = (a: MainEnd, b: MainEnd): boolean =>
  a.result === b.result && (a.result !== "Failed" || b.result !== "Failed" || a.undo === b.undo);

type Open = { readonly phase: PathEntry["phase"]; readonly step: StepId };

/**
 * The validator's path that starts with `done`, goes through `open` if there is one, and on
 * which everything after succeeds. Cleanups are compared by step only: the validator writes one
 * failed cleanup per path, and a run may have several. A path cut by a cancel is chosen only
 * when a cancel is in effect, and then the one cut soonest.
 */
const pathAhead = (
  paths: ReadonlyArray<Path>,
  done: ReadonlyArray<PathEntry>,
  open: Open | undefined,
  course: Course,
): number => {
  const candidates = paths.flatMap((path, index) => {
    const fits = done.every((entry, at) => {
      const there = path.entries[at];
      return (
        there !== undefined &&
        (entry.phase === "Main"
          ? same(there, entry)
          : there.phase === entry.phase && there.step === entry.step)
      );
    });
    const next = path.entries[done.length];
    return fits &&
      (open === undefined ||
        (next !== undefined && next.phase === open.phase && next.step === open.step))
      ? [{ path, index }]
      : [];
  });
  const rest = (path: Path) => path.entries.slice(done.length);
  const cleanupsSucceed = (path: Path) =>
    rest(path).every((entry) => entry.phase === "Main" || succeeds(entry));
  const goesOn = () =>
    candidates.find(({ path }) => path.main.result !== "Cancelled" && rest(path).every(succeeds));
  const found = (() => {
    switch (course._tag) {
      case "MainEnded":
        return candidates.find(
          ({ path }) => sameMain(path.main, course.main) && cleanupsSucceed(path),
        );
      case "Cancelling":
        // A cancel that a failure handler ignores changes nothing: then the run goes on.
        return (
          candidates
            .filter(({ path }) => path.main.result === "Cancelled" && cleanupsSucceed(path))
            .toSorted((a, b) => a.path.entries.length - b.path.entries.length)[0] ?? goesOn()
        );
      case "GoesOn":
        return goesOn();
    }
  })();
  return found === undefined ? -1 : found.index;
};

const keyOf = (phase: PathEntry["phase"], step: StepId): string => `${phase}/${step}`;

/** The attempt an event begins. */
const started = (
  event: Extract<RunEvent, { readonly _tag: "StepStarted" | "UndoStarted" }>,
): AttemptView => ({
  item: event.item,
  attempt: event.attempt,
  status: "Open",
  startedAt: event.at,
  endedAt: undefined,
  error: undefined,
  idempotencyKey: event.idempotencyKey,
  seq: event.seq,
});

/** Every attempt and gate wait in the log, by the row it belongs to. */
const workOf = (events: ReadonlyArray<RunEvent>) => {
  const attempts = new Map<string, Array<AttemptView>>();
  const gates = new Map<string, GateView>();
  const phaseOf = new Map<StepId, "Main" | "Finally">();
  const open = (key: string, view: AttemptView): void => {
    attempts.set(key, [...(attempts.get(key) ?? []), view]);
  };
  const close = (
    key: string,
    event: { readonly item?: number; readonly attempt: number; readonly at: number },
    status: AttemptView["status"],
    error: AttemptView["error"],
  ): void => {
    attempts.set(
      key,
      (attempts.get(key) ?? []).map((view) =>
        view.item === event.item && view.attempt === event.attempt
          ? { ...view, status, endedAt: event.at, error }
          : view,
      ),
    );
  };
  const answered = (
    event: Extract<RunEvent, { readonly _tag: "ApprovalGranted" | "ApprovalDenied" }>,
  ): void => {
    const gate = gates.get(keyOf("Main", event.step));
    if (gate !== undefined) {
      gates.set(keyOf("Main", event.step), {
        ...gate,
        answeredAt: event.at,
        by: event.by,
        answer: event._tag === "ApprovalGranted" ? "Approved" : "Denied",
      });
    }
  };
  for (const event of events) {
    switch (event._tag) {
      case "StepStarted":
        phaseOf.set(event.step, event.phase);
        open(keyOf(event.phase, event.step), started(event));
        break;
      case "StepSucceeded":
        close(keyOf(phaseOf.get(event.step) ?? "Main", event.step), event, "Succeeded", undefined);
        break;
      case "StepFailed":
        close(
          keyOf(phaseOf.get(event.step) ?? "Main", event.step),
          event,
          event.retryable ? "FailedRetryable" : "Failed",
          event.error,
        );
        break;
      case "UndoStarted":
        open(keyOf("Undo", event.step), started(event));
        break;
      case "UndoSucceeded":
        close(keyOf("Undo", event.step), event, "Succeeded", undefined);
        break;
      case "UndoFailed":
        close(
          keyOf("Undo", event.step),
          event,
          event.retryable ? "FailedRetryable" : "Failed",
          event.error,
        );
        break;
      case "GateOpened":
        gates.set(keyOf("Main", event.step), {
          openedAt: event.at,
          answeredAt: undefined,
          by: undefined,
          answer: undefined,
        });
        break;
      case "ApprovalGranted":
      case "ApprovalDenied":
        answered(event);
        break;
      default:
        break;
    }
  }
  return { attempts, gates };
};

const finalEvents = new Set<RunEvent["_tag"]>([
  "RunSucceeded",
  "RunFailed",
  "RunCancelled",
  "RunFlaggedForAttention",
]);

/**
 * The timeline of a run: one row per entry of the path it is on. With `preview`, the rows after
 * the work in progress say what that decision would run, and what it would not.
 */
export const timelineOf = (
  valid: ValidRecipe,
  events: ReadonlyArray<RunEvent>,
  preview?: Preview,
): Result.Result<Timeline, TimelineProblem> => {
  const replayed = replay(events);
  if (Result.isFailure(replayed)) {
    return Result.fail({ _tag: "DoesNotReplay", reason: replayed.failure.reason });
  }
  const state = replayed.success;
  const followed = progressOf(valid, events);
  if (Result.isFailure(followed)) {
    return Result.fail(followed.failure);
  }
  const progress = followed.success;
  const open = Option.getOrUndefined(progress.current);
  const mainEnded = Option.isSome(progress.main);
  // A preview is of a decision that can still be made: an answer to the gate that is open, or a
  // cancel while the main phase goes on.
  const answering =
    preview?._tag === "Answer" && open?.phase === "Main" && open.step === preview.gate
      ? preview
      : undefined;
  const cancelling = preview?._tag === "Cancel" && !mainEnded;
  const course: Course = Option.match(progress.main, {
    onSome: (main): Course => ({ _tag: "MainEnded", main }),
    onNone: () =>
      "track" in state && state.track === "CancelRequested"
        ? { _tag: "Cancelling" }
        : { _tag: "GoesOn" },
  });
  const resting = pathAhead(valid.paths, progress.done, open, course);
  const previewed =
    answering !== undefined
      ? pathAhead(
          valid.paths,
          [...progress.done, { phase: "Main", step: answering.gate, outcome: answering.answer }],
          undefined,
          { _tag: "GoesOn" },
        )
      : cancelling
        ? pathAhead(valid.paths, progress.done, open, { _tag: "Cancelling" })
        : resting;
  const ahead = valid.paths[previewed];
  const view = valid.views[previewed];
  if (ahead === undefined || view === undefined) {
    return Result.fail({ _tag: "NoPath" });
  }
  const previewing = answering !== undefined || cancelling;
  // What the decision would not run is what the run would have run without it.
  const other = previewing ? valid.paths[resting] : undefined;

  const { attempts, gates } = workOf(events);
  const values = valuesOf(events);
  const steps = [...valid.resolved.main, ...valid.resolved.finally];
  const stepOf = (id: StepId): ResolvedStep | undefined =>
    steps.find((each) => each.step.id === id);

  const row = (entry: PathEntry, index: number): Array<TimelineRow> => {
    const step = stepOf(entry.step);
    if (step === undefined) {
      return [];
    }
    const key = keyOf(entry.phase, entry.step);
    const ofRow = attempts.get(key) ?? [];
    const forEach = Option.isSome(step.forEach);
    const latest = new Map<number | undefined, AttemptView>();
    for (const attempt of ofRow) {
      latest.set(attempt.item, attempt);
    }
    const settled = [...latest.values()];
    const gate = gates.get(key);
    const done = progress.done[index];
    const standing: RowStanding =
      done !== undefined
        ? { _tag: "Over", outcome: done.outcome }
        : index === progress.done.length && open !== undefined
          ? { _tag: "Current" }
          : previewing
            ? { _tag: "WouldRun" }
            : { _tag: "Ahead" };
    const times = [
      ...ofRow.flatMap((attempt) => [attempt.startedAt, attempt.endedAt]),
      gate?.openedAt,
      gate?.answeredAt,
    ].filter((at): at is number => at !== undefined);
    const block =
      entry.phase === "Undo"
        ? Option.match(step.undo, { onNone: () => step.block, onSome: (undo) => undo.block })
        : step.block;
    return [
      {
        key,
        phase: entry.phase,
        step: entry.step,
        block,
        forEach,
        standing,
        attempts: ofRow,
        gate,
        items: forEach
          ? {
              total: Option.match(itemsOf(valid.resolved, step, values), {
                onNone: () => null,
                onSome: (items) => items.length,
              }),
              succeeded: settled.filter((attempt) => attempt.status === "Succeeded").length,
              failed: settled.filter((attempt) => attempt.status === "Failed").length,
              open: settled.filter(
                (attempt) => attempt.status === "Open" || attempt.status === "FailedRetryable",
              ).length,
            }
          : undefined,
        startedAt: times.length === 0 ? undefined : Math.min(...times),
        endedAt: standing._tag === "Over" && times.length > 0 ? Math.max(...times) : undefined,
      },
    ];
  };

  const rows = ahead.entries.flatMap(row);
  const begun = progress.done.length + (open === undefined ? 0 : 1);
  const wouldNot: ReadonlyArray<TimelineRow> =
    other === undefined
      ? []
      : other.entries
          .slice(begun)
          .filter(
            (entry) =>
              !ahead.entries.some((mine) => mine.phase === entry.phase && mine.step === entry.step),
          )
          .flatMap((entry, index) => row(entry, ahead.entries.length + index))
          .map((each) => ({ ...each, standing: { _tag: "WouldNotRun" } as const }));
  const last = events.at(-1);
  const reached = last !== undefined && finalEvents.has(last._tag);
  const failedCleanup = progress.done.some(
    (entry) => entry.phase !== "Main" && entry.outcome === "Failed",
  );
  return Result.succeed({
    rows: [...rows, ...wouldNot],
    main: Option.getOrUndefined(progress.main) ?? (previewing ? ahead.main : undefined),
    ending: { result: failedCleanup ? "NeedsAttention" : ahead.result, reached },
    state,
    view,
    startedAt: events[0]?.at,
    lastAt: last?.at,
  });
};
