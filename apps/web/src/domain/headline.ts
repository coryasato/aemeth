import type { RunEvent } from "@aemeth/core";
import type { Line } from "./consequences";
import { code, plural, text, whyOf } from "./preview";
import { duration } from "./time";
import type { Timeline, TimelineRow } from "./timeline";

// The one line a run's header says under its state (the board's "A run's header in each state"):
// what the run is doing now and whether anyone has anything to do. Read from the timeline and
// the log.

const named = (rows: ReadonlyArray<TimelineRow>): Line =>
  rows.flatMap((row, index) => [...(index === 0 ? [] : [text(", ")]), code(row.step)]);

/** Where the run is among its rows: "2 of 5 · approve", or nothing once no row is in progress. */
export const stepAt = (
  timeline: Timeline,
): { readonly at: number; readonly of: number; readonly row: TimelineRow } | undefined => {
  const rows = timeline.rows.filter((row) => row.standing._tag !== "WouldNotRun");
  const index = rows.findIndex((row) => row.standing._tag === "Current");
  const row = rows[index];
  return row === undefined ? undefined : { at: index + 1, of: rows.length, row };
};

/** The line under a run's state. `now` is the moment a wait is measured to. */
export const headlineOf = (
  timeline: Timeline,
  events: ReadonlyArray<RunEvent>,
  now: number,
): Line => {
  const { state } = timeline;
  const at = stepAt(timeline);
  const current = at === undefined ? [] : [at.row];
  switch (state._tag) {
    case "Running": {
      if (state.track === "CancelRequested") {
        const cancel = events.findLast((event) => event._tag === "CancellationRequested");
        return [
          text(`Cancel requested${cancel === undefined ? "" : ` by ${cancel.by}`}. `),
          ...(current.length === 0 ? [] : [...named(current), text(" will finish; ")]),
          text(current.length === 0 ? "No new step starts." : "no new step starts."),
        ];
      }
      if (state.track === "Handling") {
        const failed = events.findLast(
          (event) =>
            (event._tag === "StepFailed" && !event.retryable) || event._tag === "ApprovalDenied",
        );
        return [
          ...(failed === undefined || !("step" in failed)
            ? []
            : [
                code(failed.step),
                text(failed._tag === "ApprovalDenied" ? " was denied. " : " failed. "),
              ]),
          text("The recipe's own failure path is running"),
          ...(current.length === 0 ? [] : [text(": "), ...named(current)]),
          text(". It cannot be canceled."),
        ];
      }
      return at === undefined
        ? [text("Between steps. Nothing to do.")]
        : [
            text("Running "),
            code(at.row.step),
            text(`, step ${at.at} of ${at.of}. Nothing to do.`),
          ];
    }
    case "WaitingForApproval": {
      const opened = at?.row.gate?.openedAt;
      return [
        text("Waiting at "),
        ...named(current),
        text(`${opened === undefined ? "" : ` for ${duration(now - opened)}`}. Needs a person.`),
      ];
    }
    case "Compensating": {
      const undos = timeline.rows.filter((row) => row.phase === "Undo");
      const done = undos.filter((row) => row.standing._tag === "Over").length;
      return [
        text(
          `The main path ${state.main === "Cancelled" ? "was canceled" : "failed"}. Undoing what succeeded, in reverse order: ${done} of ${undos.length} done.`,
        ),
      ];
    }
    case "Finalizing":
      return [
        text(
          `The main path ${state.main === "Succeeded" ? "succeeded" : state.main === "Failed" ? "failed" : "was canceled"}. Running the steps that always run`,
        ),
        ...(current.length === 0 ? [] : [text(": "), ...named(current)]),
        text("."),
      ];
    case "Succeeded":
      return [
        text(
          timeline.startedAt === undefined || timeline.lastAt === undefined
            ? "Done."
            : `Done in ${duration(timeline.lastAt - timeline.startedAt)}.`,
        ),
      ];
    case "Cancelled": {
      const undone = events.filter((event) => event._tag === "UndoSucceeded").length;
      return [
        ...whyOf(state, events),
        text(
          undone === 0
            ? " Nothing was undone; every cleanup succeeded."
            : ` ${plural(undone, "step", "steps")} undone; every cleanup succeeded.`,
        ),
      ];
    }
    case "NotStarted":
    case "Failed":
    case "NeedsAttention":
      return whyOf(state, events);
  }
};

/** What became of a failed run's work, beside its state: "3 steps undone", or that undo was skipped. */
export const undoNote = (events: ReadonlyArray<RunEvent>): string | null => {
  const ended = events.find((event) => event._tag === "MainPhaseEnded");
  if (ended?._tag !== "MainPhaseEnded" || ended.main.result !== "Failed") {
    return null;
  }
  if (ended.main.undo === "Skip") {
    return "undo skipped by the recipe";
  }
  const undone = events.filter((event) => event._tag === "UndoSucceeded").length;
  return undone === 0 ? null : `${plural(undone, "step", "steps")} undone`;
};
