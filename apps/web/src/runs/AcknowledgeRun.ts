import { Acknowledgment, AcknowledgmentNote, RunId } from "@aemeth/core";
import { ConfirmDialog } from "#components/ConfirmDialog";
import { ApiRefusal } from "#domain/refusal";
import { RunsTag } from "#domain/tags";
import { wordsOf } from "#domain/wording";
import { Api } from "#services/Api";
import { Command, Component, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Effect, Layer, Schema } from "effect";

const AcknowledgeStage = UiSchema.TaggedEnum({
  Idle: {},
  Writing: {},
  Submitting: {},
  Refused: { refusal: ApiRefusal },
});

export const AcknowledgeRunMessage = UiSchema.TaggedEnum({
  ClickedAcknowledge: {},
  UpdatedNote: { note: Schema.String },
  RequestedCloseConfirm: {},
  ClickedConfirm: {},
  SucceededWriteAcknowledgment: { acknowledged: Acknowledgment },
  FailedWriteAcknowledgment: { refusal: ApiRefusal },
});

export const AcknowledgeRunEvents = UiSchema.TaggedEnum({
  /** The run was acknowledged: who, when and the note, as the index holds them. */
  Acknowledged: { acknowledged: Acknowledgment },
});

/** Writes an acknowledgment on a run's row. The lists and the run's row read again. */
export class WriteAcknowledgment extends Command.Service<WriteAcknowledgment>()(
  "runs/WriteAcknowledgment",
  {
    args: { runId: RunId, note: Schema.String },
    success: AcknowledgeRunMessage,
    invalidates: () => [RunsTag],
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ note, runId }) =>
        api.acknowledge(runId, note).pipe(
          Effect.match({
            onSuccess: (acknowledged) =>
              AcknowledgeRunMessage.SucceededWriteAcknowledgment({ acknowledged }),
            onFailure: (error) =>
              AcknowledgeRunMessage.FailedWriteAcknowledgment({ refusal: error.refusal }),
          }),
        );
    }),
  );
}

/** Whether a note can be sent: core's own rule for one, not blank and not too long. */
const sendable = (note: string): boolean => Schema.is(AcknowledgmentNote)(note);

/**
 * "Acknowledge…" on a run that needs attention, and its dialog (design decisions 22 and 66):
 * a note of what was done, required, so that the record does not end at "may still exist". The
 * run stays as it is and leaves "Needs you".
 */
export const AcknowledgeRunNoDeps = Html.component({
  name: "AcknowledgeRun",
  props: Schema.Struct({ runId: RunId }),
  model: Schema.Struct({
    stage: AcknowledgeStage,
    /** The note as typed. */
    note: Schema.String,
    /** Whether a send was tried, after which an empty note says so. */
    tried: Schema.Boolean,
  }),
  message: AcknowledgeRunMessage,
  events: AcknowledgeRunEvents,
  restore: (model) => ({ ...model, stage: AcknowledgeStage.Idle(), tried: false }),
}).make({
  init: () => ({ stage: AcknowledgeStage.Idle(), note: "", tried: false }),
  update: {
    ClickedAcknowledge: ($) =>
      $.model.stage._tag === "Idle" ? $.evolve({ stage: AcknowledgeStage.Writing() }) : $.model,
    UpdatedNote: ($, { note }) => ($.model.stage._tag === "Writing" ? $.evolve({ note }) : $.model),
    RequestedCloseConfirm: ($) =>
      $.model.stage._tag === "Writing" || $.model.stage._tag === "Refused"
        ? $.evolve({ stage: AcknowledgeStage.Idle(), tried: false })
        : $.model,
    ClickedConfirm: ($) => {
      if ($.model.stage._tag !== "Writing") {
        return $.model;
      }
      return sendable($.model.note)
        ? $.evolve({ stage: AcknowledgeStage.Submitting(), tried: true }).run(
            WriteAcknowledgment.make({ runId: $.props.runId, note: $.model.note }),
          )
        : $.evolve({ tried: true });
    },
    SucceededWriteAcknowledgment: ($, { acknowledged }) =>
      $.model.stage._tag === "Submitting"
        ? $.evolve({ stage: AcknowledgeStage.Idle(), note: "", tried: false }).emit(
            AcknowledgeRunEvents.Acknowledged({ acknowledged }),
          )
        : $.model,
    FailedWriteAcknowledgment: ($, { refusal }) =>
      $.model.stage._tag === "Submitting"
        ? $.evolve({ stage: AcknowledgeStage.Refused({ refusal }) })
        : $.model,
  },
  view: (h, model) => {
    const { stage } = model;
    const refused = stage._tag === "Refused" ? wordsOf(stage.refusal) : null;
    const bad = model.tried && !sendable(model.note);
    return h.span.class("contents").children(
      h.button
        .class("btn")
        .attr("type", "button")
        .on("click", AcknowledgeRunMessage.ClickedAcknowledge())
        .children("Acknowledge…"),
      ConfirmDialog(h, {
        open: stage._tag !== "Idle",
        title: refused === null ? "Acknowledge this run?" : "The run was not acknowledged",
        back: refused === null ? "Go back" : "Close",
        closed: AcknowledgeRunMessage.RequestedCloseConfirm(),
        body:
          refused !== null
            ? [
                h.p.class("prose").attr("role", "alert").children(refused.says),
                h.p.class("prose muted").children(refused.next),
              ]
            : [
                h.p
                  .class("prose")
                  .children(
                    'It stays as needs attention and leaves "Needs you". It can still be found under that state.',
                  ),
                h.label.class("col gap6").children(
                  h.span.class("strong").children("What was done"),
                  h.textarea
                    .class(`input area${bad ? " bad" : ""}`)
                    .attrs({ rows: "3", "aria-invalid": bad ? "true" : undefined })
                    .value(model.note)
                    .on("input", ({ value }) => AcknowledgeRunMessage.UpdatedNote({ note: value })),
                  bad
                    ? h.span
                        .class("small bad-text")
                        .attr("role", "alert")
                        .children(
                          model.note.trim() === ""
                            ? "Say what was done: the note is the record of it."
                            : "A note holds at most 2,000 characters.",
                        )
                    : h.span
                        .class("muted small")
                        .children("Shown on the run with your name and the time."),
                ),
              ],
        action: [
          refused !== null
            ? null
            : h.button
                .class("btn btn-primary tall")
                .attrs({
                  type: "button",
                  "aria-busy": stage._tag === "Submitting" ? "true" : undefined,
                })
                .on("click", AcknowledgeRunMessage.ClickedConfirm())
                .children(
                  h.span
                    .class("btn-label")
                    .children(stage._tag === "Submitting" ? "Acknowledging…" : "Acknowledge"),
                ),
        ],
      }),
    );
  },
});

/** The acknowledgment with its Command. */
export const AcknowledgeRun = AcknowledgeRunNoDeps.pipe(
  Component.provide(WriteAcknowledgment.layer.pipe(Layer.provideMerge(Api.layer))),
);
