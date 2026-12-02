import { failedCleanups, replay } from "@aemeth/core";
import type { Attempt, RunEvent, RunState } from "@aemeth/core";
import { Result, Schema } from "effect";

// What the run list's preview says of a run (design decision 62): why it ended, what it was
// started with, and its work as far as the log goes. All of it is read from the run's log
// through core's `replay`; nothing here decides what a recipe does next.

/** A piece of a sentence: words, or a name the page sets as code. */
export const Segment = Schema.Union([
  Schema.Struct({ text: Schema.String }),
  Schema.Struct({ code: Schema.String }),
]);
export type Segment = typeof Segment.Type;

/** How a piece of work stands, as the preview marks it. */
export type Mark = "succeeded" | "failed" | "running" | "waiting" | "cancelled";

/** One piece of work: a step, a gate, an undo, or a for-each's items as one line. */
type PreviewStep = {
  readonly key: string;
  readonly step: string;
  readonly kind: Attempt["_tag"];
  readonly phase: "Main" | "Finally" | "Undo";
  readonly mark: Mark;
  /** How many items a for-each ran, or `null` for work that is not one. */
  readonly items: number | null;
  /** From its first event to its last, in milliseconds. */
  readonly took: number;
};

export type Preview =
  | {
      readonly _tag: "Read";
      readonly state: RunState;
      readonly why: ReadonlyArray<Segment>;
      readonly inputs: ReadonlyArray<readonly [name: string, value: string]>;
      readonly steps: ReadonlyArray<PreviewStep>;
    }
  /** A log `replay` refuses: the engine wrote something core does not take. */
  | { readonly _tag: "Unreadable"; readonly reason: string };

const markOf = (attempt: Attempt): Mark => {
  switch (attempt.status) {
    case "Succeeded":
    case "Approved":
      return "succeeded";
    case "Failed":
    case "Denied":
      return "failed";
    case "Cancelled":
      return "cancelled";
    case "Open":
      return attempt._tag === "Gate" ? "waiting" : "running";
    case "FailedRetryable":
      return "running";
  }
};

/** Which piece of work an event belongs to, as `<kind>:<step>`, or `null` for the run's own. */
const workOf = (event: RunEvent): string | null => {
  switch (event._tag) {
    case "StepStarted":
    case "StepSucceeded":
    case "StepFailed":
      return `Step:${event.step}`;
    case "GateOpened":
    case "ApprovalGranted":
    case "ApprovalDenied":
      return `Gate:${event.step}`;
    case "UndoStarted":
    case "UndoSucceeded":
    case "UndoFailed":
      return `Undo:${event.step}`;
    default:
      return null;
  }
};

export const code = (text: string): Segment => ({ code: text });
export const text = (words: string): Segment => ({ text: words });
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Why the run is where it is, as a sentence. */
export const whyOf = (state: RunState, events: ReadonlyArray<RunEvent>): ReadonlyArray<Segment> => {
  switch (state._tag) {
    case "NotStarted":
      return [text("The run has not started.")];
    case "Succeeded":
      return [text("Every step succeeded.")];
    case "Cancelled": {
      const cancel = events.find((event) => event._tag === "CancellationRequested");
      return [text(cancel === undefined ? "Canceled." : `Canceled by ${cancel.by}.`)];
    }
    case "Running":
    case "Compensating":
    case "Finalizing": {
      const open = state.run.attempts.filter((attempt) => attempt.status === "Open");
      const verb =
        state._tag === "Compensating"
          ? "Undoing"
          : state._tag === "Finalizing"
            ? "Finishing with"
            : "Running";
      return open.length === 0
        ? [text(`${verb}.`)]
        : [
            text(`${verb} `),
            ...open.flatMap((attempt, i) => [...(i === 0 ? [] : [text(", ")]), code(attempt.step)]),
            text("."),
          ];
    }
    case "WaitingForApproval": {
      const gate = state.run.attempts.find(
        (attempt) => attempt._tag === "Gate" && attempt.status === "Open",
      );
      return gate === undefined
        ? [text("Waiting for approval.")]
        : [text("Waiting for approval at "), code(gate.step), text(".")];
    }
    case "Failed": {
      const failed = events.findLast(
        (event) =>
          (event._tag === "StepFailed" && !event.retryable) || event._tag === "ApprovalDenied",
      );
      const cause: ReadonlyArray<Segment> =
        failed === undefined
          ? [text("The run failed.")]
          : failed._tag === "ApprovalDenied"
            ? [code(failed.step), text(` was denied by ${failed.by}.`)]
            : failed._tag === "StepFailed"
              ? [code(failed.step), text(` failed: ${failed.error.name}.`)]
              : [text("The run failed.")];
      const ended = events.find((event) => event._tag === "MainPhaseEnded");
      if (
        ended?._tag === "MainPhaseEnded" &&
        ended.main.result === "Failed" &&
        ended.main.undo === "Skip"
      ) {
        return [...cause, text(" Undo was skipped by the recipe, and every cleanup succeeded.")];
      }
      const undone = events.filter((event) => event._tag === "UndoSucceeded").length;
      return [
        ...cause,
        text(
          undone === 0
            ? " Every cleanup succeeded, so nothing is left behind."
            : ` ${plural(undone, "step", "steps")} undone, and every cleanup succeeded, so nothing is left behind.`,
        ),
      ];
    }
    case "NeedsAttention": {
      const cleanups = failedCleanups(state.run);
      return [
        text(`${plural(cleanups.length, "cleanup", "cleanups")} failed: `),
        ...cleanups.flatMap((attempt, i) => [...(i === 0 ? [] : [text(", ")]), code(attempt.step)]),
        text(". Something may be left behind."),
      ];
    }
  }
};

/** What the preview shows of a run, from its log. */
export const previewOf = (events: ReadonlyArray<RunEvent>): Preview =>
  Result.match(replay(events), {
    onFailure: (rejected) => ({ _tag: "Unreadable" as const, reason: rejected.reason }),
    onSuccess: (state): Preview => {
      const started = events.find((event) => event._tag === "RunStarted");
      const inputs =
        started?._tag === "RunStarted"
          ? Object.entries(started.inputs).map(
              // A text is shown as itself; any other value as JSON.
              ([name, value]) =>
                [name, typeof value === "string" ? value : JSON.stringify(value)] as const,
            )
          : [];
      const times = new Map<string, { first: number; last: number }>();
      for (const event of events) {
        const work = workOf(event);
        if (work !== null) {
          const seen = times.get(work);
          times.set(work, { first: seen?.first ?? event.at, last: event.at });
        }
      }
      const steps: Array<PreviewStep> = [];
      const attempts = state._tag === "NotStarted" ? [] : state.run.attempts;
      for (const attempt of attempts) {
        const key = `${attempt._tag}:${attempt.step}`;
        const phase =
          attempt._tag === "Undo" ? "Undo" : attempt._tag === "Step" ? attempt.phase : "Main";
        const items = attempt._tag !== "Gate" && attempt.item !== undefined;
        const index = steps.findIndex((step) => step.key === key);
        const span = times.get(key);
        const took = span === undefined ? 0 : span.last - span.first;
        const mark = markOf(attempt);
        const existing = steps[index];
        if (existing !== undefined && items) {
          // A for-each is one line: running while an item runs, failed if any item failed.
          const worst: ReadonlyArray<Mark> = [
            "failed",
            "running",
            "waiting",
            "cancelled",
            "succeeded",
          ];
          steps[index] = {
            ...existing,
            items: (existing.items ?? 0) + 1,
            mark: worst.find((m) => m === mark || m === existing.mark) ?? existing.mark,
          };
        } else {
          steps.push({
            key,
            step: attempt.step,
            kind: attempt._tag,
            phase,
            mark,
            items: items ? 1 : null,
            took,
          });
        }
      }
      return { _tag: "Read", state, why: whyOf(state, events), inputs, steps };
    },
  });
