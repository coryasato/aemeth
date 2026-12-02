import type { RunEvent, StepId } from "@aemeth/core";
import type { Schema } from "effect";

// What the event log's table says of each event, and how its filters and search read one. The
// events are the engine's facts; a row restates none of them, it only picks what to show.

/** The step an event is about, or none for the run's own events. */
export const stepOfEvent = (event: RunEvent): StepId | undefined =>
  "step" in event ? event.step : undefined;

/** Whether an event is a failure of work: for good, or one that is tried again. */
const isFailureEvent = (event: RunEvent): boolean =>
  event._tag === "StepFailed" ||
  event._tag === "UndoFailed" ||
  event._tag === "ApprovalDenied" ||
  event._tag === "RunFailed" ||
  event._tag === "RunFlaggedForAttention";

const itemWords = (event: { readonly item?: number; readonly attempt: number }): string =>
  `${event.item === undefined ? "" : `item ${event.item + 1} · `}attempt ${event.attempt}`;

const valueWords = (values: { readonly [name: string]: Schema.Json }): string =>
  Object.entries(values)
    .map(([name, value]) => {
      // A list by its length, a resource by its id, anything else as written.
      const written = Array.isArray(value)
        ? `${value.length} ${value.length === 1 ? "item" : "items"}`
        : typeof value === "string"
          ? value
          : typeof value === "object" &&
              value !== null &&
              "id" in value &&
              typeof value.id === "string"
            ? value.id
            : JSON.stringify(value);
      return `${name} ${written}`;
    })
    .join(" · ");

/** The few words a row says of its event. */
export const detailOf = (event: RunEvent): string => {
  switch (event._tag) {
    case "RunStarted": {
      const inputs = valueWords(event.inputs);
      const by = event.by === undefined ? "" : `by ${event.by}`;
      return [by, inputs].filter((part) => part !== "").join(" · ");
    }
    case "StepStarted":
      return `${event.phase === "Finally" ? "Finally · " : ""}${itemWords(event)}`;
    case "UndoStarted":
      return itemWords(event);
    case "StepSucceeded": {
      const outputs = valueWords(event.outputs);
      return event.item === undefined
        ? outputs
        : [itemWords(event), outputs].filter(Boolean).join(" · ");
    }
    case "UndoSucceeded":
      return itemWords(event);
    case "StepFailed":
    case "UndoFailed":
      return `${itemWords(event)} · ${event.error.name}${event.retryable ? ", will be tried again" : ", for good"}`;
    case "GateOpened":
      return "waiting for a person";
    case "ApprovalGranted": {
      const outputs = valueWords(event.outputs);
      return `by ${event.by}${outputs === "" ? "" : ` · ${outputs}`}`;
    }
    case "ApprovalDenied":
    case "CancellationRequested":
      return `by ${event.by}`;
    case "MainPhaseEnded":
      return event.main.result === "Failed"
        ? `Failed · undo ${event.main.undo === "Run" ? "runs" : "skipped by the recipe"}`
        : event.main.result === "Cancelled"
          ? "Canceled"
          : "Succeeded";
    case "RunSucceeded":
    case "RunFailed":
    case "RunCancelled":
    case "RunFlaggedForAttention":
      return "";
  }
};

/** Which events a log shows: of one step or of all, failures or all, and holding a text. */
export type LogFilter = {
  readonly step: string;
  readonly kind: "All" | "Failures";
  readonly text: string;
};

export const noFilter: LogFilter = { step: "", kind: "All", text: "" };

/** The events the filter keeps, in the log's order. */
export const filterEvents = (
  events: ReadonlyArray<RunEvent>,
  filter: LogFilter,
): ReadonlyArray<RunEvent> => {
  const needle = filter.text.trim().toLowerCase();
  return events.filter(
    (event) =>
      (filter.step === "" || stepOfEvent(event) === filter.step) &&
      (filter.kind === "All" || isFailureEvent(event)) &&
      (needle === "" ||
        `${event._tag} ${stepOfEvent(event) ?? ""} ${detailOf(event)}`
          .toLowerCase()
          .includes(needle)),
  );
};

/** A time as the log writes it after the first row: `+4.203 s` from the run's start. */
export const offsetOf = (at: number, startedAt: number): string =>
  `+${((at - startedAt) / 1000).toFixed(3)} s`;
