import { RunEvent, RunId } from "@aemeth/core";
import { ConfirmDialog } from "#components/ConfirmDialog";
import { Sentence } from "#components/Sentence";
import { Line } from "#domain/consequences";
import { ApiRefusal } from "#domain/refusal";
import { RunsTag } from "#domain/tags";
import { wordsOf } from "#domain/wording";
import { Api } from "#services/Api";
import { Command, Component, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Effect, Layer, Schema } from "effect";

const CancelStage = UiSchema.TaggedEnum({
  Idle: {},
  Confirming: {},
  Submitting: {},
  Refused: { refusal: ApiRefusal },
});

export const CancelRunMessage = UiSchema.TaggedEnum({
  ClickedCancel: {},
  RequestedCloseConfirm: {},
  ClickedConfirm: {},
  SucceededRequestCancel: { event: RunEvent },
  FailedRequestCancel: { refusal: ApiRefusal },
});

export const CancelRunEvents = UiSchema.TaggedEnum({
  /** The cancel was recorded: the event the engine appended. */
  Requested: { event: RunEvent },
});

/** Asks the engine to cancel a run. The run's queries read again, so the request shows at once. */
export class RequestCancel extends Command.Service<RequestCancel>()("runs/RequestCancel", {
  args: { runId: RunId },
  success: CancelRunMessage,
  invalidates: () => [RunsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ runId }) =>
        api.cancel(runId).pipe(
          Effect.match({
            onSuccess: (event) => CancelRunMessage.SucceededRequestCancel({ event }),
            onFailure: (error) => CancelRunMessage.FailedRequestCancel({ refusal: error.refusal }),
          }),
        );
    }),
  );
}

/**
 * "Cancel run…" in a run's header, and its dialog (design decision 17, and "The run's page,
 * reviewed"): what a cancel would do, written by the page from the run's own timeline. While a
 * gate is open the button is quiet, since the gate is the decision at hand, and the dialog says
 * how a cancel differs from a denial.
 */
export const CancelRunNoDeps = Html.component({
  name: "CancelRun",
  props: Schema.Struct({
    runId: RunId,
    /** What a cancel would do now, a sentence a line. */
    lines: Schema.Array(Line),
    /** Whether the run waits at a gate. */
    atGate: Schema.Boolean,
  }),
  model: Schema.Struct({ stage: CancelStage }),
  message: CancelRunMessage,
  events: CancelRunEvents,
  restore: () => ({ stage: CancelStage.Idle() }),
}).make({
  init: () => ({ stage: CancelStage.Idle() }),
  update: {
    ClickedCancel: ($) =>
      $.model.stage._tag === "Idle" ? $.set({ stage: CancelStage.Confirming() }) : $.model,
    RequestedCloseConfirm: ($) =>
      $.model.stage._tag === "Confirming" || $.model.stage._tag === "Refused"
        ? $.set({ stage: CancelStage.Idle() })
        : $.model,
    // One cancel is in flight at a time: a second press while it is sends nothing.
    ClickedConfirm: ($) =>
      $.model.stage._tag === "Confirming"
        ? $.set({ stage: CancelStage.Submitting() }).run(
            RequestCancel.make({ runId: $.props.runId }),
          )
        : $.model,
    SucceededRequestCancel: ($, { event }) =>
      $.model.stage._tag === "Submitting"
        ? $.set({ stage: CancelStage.Idle() }).emit(CancelRunEvents.Requested({ event }))
        : $.model,
    FailedRequestCancel: ($, { refusal }) =>
      $.model.stage._tag === "Submitting"
        ? $.set({ stage: CancelStage.Refused({ refusal }) })
        : $.model,
  },
  view: (h, { stage }) => {
    const refused = stage._tag === "Refused" ? wordsOf(stage.refusal) : null;
    return h.span.class("contents").children(
      h.button
        .class(h.props.atGate ? "btn quiet" : "btn btn-danger-outline")
        .attr("type", "button")
        .on("click", CancelRunMessage.ClickedCancel())
        .children("Cancel run…"),
      ConfirmDialog(h, {
        open: stage._tag !== "Idle",
        title: refused === null ? "Cancel this run?" : "The cancel was not taken",
        back: refused !== null ? "Close" : h.props.atGate ? "Keep waiting" : "Keep running",
        closed: CancelRunMessage.RequestedCloseConfirm(),
        body:
          refused !== null
            ? [
                h.p.class("prose").attr("role", "alert").children(refused.says),
                h.p.class("prose muted").children(refused.next),
              ]
            : [
                ...h.props.lines.map((line) => Sentence(h, line)),
                h.p.class("prose muted").children("Your name and the time go into the run's log."),
              ],
        action: [
          refused !== null
            ? null
            : h.button
                .class("btn btn-danger tall")
                .attrs({
                  type: "button",
                  "aria-busy": stage._tag === "Submitting" ? "true" : undefined,
                })
                .on("click", CancelRunMessage.ClickedConfirm())
                .children(stage._tag === "Submitting" ? "Canceling…" : "Cancel the run"),
        ],
      }),
    );
  },
});

/** The cancel with its Command. */
export const CancelRun = CancelRunNoDeps.pipe(
  Component.provide(RequestCancel.layer.pipe(Layer.provideMerge(Api.layer))),
);
