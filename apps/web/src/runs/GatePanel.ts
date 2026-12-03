import { RunEvent, RunId, StepId } from "@aemeth/core";
import { ConfirmDialog } from "#components/ConfirmDialog";
import { Sentence } from "#components/Sentence";
import { AnswerWords } from "#domain/consequences";
import { MarkedPlanLine } from "#domain/own";
import { OwnMark, OwnNotKnownNote } from "#components/OwnMark";
import { approvedOutputs, checkedOf, checkKey, GateList, wordsOfName } from "#domain/gate";
import { ApiRefusal } from "#domain/refusal";
import { RunsTag } from "#domain/tags";
import { wordsOf } from "#domain/wording";
import { Api } from "#services/Api";
import { Command, Component, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Effect, Layer, Schema } from "effect";

/** The two answers a gate takes. */
export const Decision = Schema.Literals(["Approve", "Deny"]);

/** Where a decision stands: nothing asked, asked and not confirmed, sent, or refused. */
const GateStage = UiSchema.TaggedEnum({
  Choosing: {},
  Confirming: { decision: Decision },
  Submitting: { decision: Decision },
  Refused: { refusal: ApiRefusal },
});

export const GatePanelMessage = UiSchema.TaggedEnum({
  ToggledItem: { key: Schema.String, checked: Schema.Boolean },
  ClickedCheckAll: { output: Schema.String },
  ClickedCheckNone: { output: Schema.String },
  UpdatedFilter: { output: Schema.String, text: Schema.String },
  ClickedApprove: {},
  ClickedDeny: {},
  ConsideredApprove: {},
  ConsideredDeny: {},
  LeftAnswers: {},
  ToggledPlan: {},
  RequestedCloseConfirm: {},
  ClickedConfirm: {},
  SucceededAnswerGate: { event: RunEvent },
  FailedAnswerGate: { refusal: ApiRefusal },
});

export const GatePanelEvents = UiSchema.TaggedEnum({
  /** The gate was answered: the event the engine appended. */
  Answered: { event: RunEvent },
  /** The values the person asks to check, or to uncheck. The page holds what is checked. */
  RequestedCheck: { keys: Schema.Array(Schema.String) },
  RequestedUncheck: { keys: Schema.Array(Schema.String) },
  /** The answer whose button has the focus or the pointer, for the timeline's marks. */
  Considered: { decision: Schema.NullOr(Decision) },
});

const answered = Effect.match({
  onSuccess: (event: RunEvent) => GatePanelMessage.SucceededAnswerGate({ event }),
  onFailure: (error: { readonly refusal: ApiRefusal }) =>
    GatePanelMessage.FailedAnswerGate({ refusal: error.refusal }),
});

/** Approves a gate with the values checked. The run's queries read again, so the answer shows at once. */
export class ApproveGate extends Command.Service<ApproveGate>()("runs/ApproveGate", {
  args: { runId: RunId, step: StepId, outputs: Schema.Record(Schema.String, Schema.Json) },
  success: GatePanelMessage,
  invalidates: () => [RunsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ outputs, runId, step }) => api.approve(runId, step, outputs).pipe(answered);
    }),
  );
}

/** Denies a gate. */
export class DenyGate extends Command.Service<DenyGate>()("runs/DenyGate", {
  args: { runId: RunId, step: StepId },
  success: GatePanelMessage,
  invalidates: () => [RunsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ runId, step }) => api.deny(runId, step).pipe(answered);
    }),
  );
}

const GatePanelProps = Schema.Struct({
  runId: RunId,
  step: StepId,
  /** The gate's own title, from its block. */
  title: Schema.String,
  /** How long it has waited, in words. */
  waited: Schema.String,
  lists: Schema.Array(GateList),
  /** What is checked, as `checkKey` writes it. The page's: the timeline counts it too. */
  checked: Schema.Array(Schema.String),
  ifApproved: AnswerWords,
  /** What an approval would start, as the plan of the rest of its path (design decision 40). */
  plan: Schema.Array(MarkedPlanLine),
  /**
   * Whether the plan's marks can be trusted: `NotKnown` when the engine did not say which
   * resources are Aemeth's own, which the plan then says.
   */
  marks: Schema.Literals(["Shown", "NotKnown"]),
  ifDenied: AnswerWords,
  /** Who is signed in, to say whose name goes into the log. */
  me: Schema.NullOr(Schema.String),
  /**
   * `Whole` shows the lists and what each answer does; `Line` is the gate as one line, with how
   * much is checked and the two buttons, while the run's panel is raised over it (design
   * decision 86).
   */
  layout: Schema.Literals(["Whole", "Line"]),
});

const filtered = (list: GateList, text: string) => {
  const needle = text.trim().toLowerCase();
  return needle === ""
    ? list.items
    : list.items.filter((item) => `${item.label} ${item.hint}`.toLowerCase().includes(needle));
};

/** How many of a gate's listed items are checked. */
const checkedCount = (lists: ReadonlyArray<GateList>, checked: ReadonlyArray<string>) =>
  lists.reduce((sum, list) => sum + checkedOf(list, checked).length, 0);

/**
 * An open gate, across its run's page (design decisions 28, 39, 81 and 84): what is to be
 * approved, what each answer will do, and the two buttons, each of which opens a dialog and
 * commits nothing by itself. Nothing is checked until the person checks it, and a gate with
 * lists cannot be approved until something is checked.
 */
export const GatePanelNoDeps = Html.component({
  name: "GatePanel",
  props: GatePanelProps,
  model: Schema.Struct({
    stage: GateStage,
    /** The text each list is filtered by, by the list's output. */
    filters: Schema.Record(Schema.String, Schema.String),
    /** Whether the plan of what an approval starts is shown beside the sentences. */
    plan: Schema.Boolean,
  }),
  message: GatePanelMessage,
  events: GatePanelEvents,
  // A decision asked for before Back is not one after it.
  restore: (model) => ({ ...model, stage: GateStage.Choosing() }),
}).make({
  init: () => ({ stage: GateStage.Choosing(), filters: {}, plan: false }),
  update: {
    ToggledPlan: ($) => $.evolve({ plan: (shown) => !shown }),
    ToggledItem: ($, { checked, key }) =>
      $.model.stage._tag !== "Choosing"
        ? $.model
        : $.emit(
            checked
              ? GatePanelEvents.RequestedCheck({ keys: [key] })
              : GatePanelEvents.RequestedUncheck({ keys: [key] }),
          ),
    ClickedCheckAll: ($, { output }) =>
      $.model.stage._tag !== "Choosing"
        ? $.model
        : $.emit(
            GatePanelEvents.RequestedCheck({
              keys: $.props.lists
                .filter((list) => list.output === output)
                .flatMap((list) => list.items.map((item) => checkKey(list, item))),
            }),
          ),
    ClickedCheckNone: ($, { output }) =>
      $.model.stage._tag !== "Choosing"
        ? $.model
        : $.emit(
            GatePanelEvents.RequestedUncheck({
              keys: $.props.lists
                .filter((list) => list.output === output)
                .flatMap((list) => list.items.map((item) => checkKey(list, item))),
            }),
          ),
    UpdatedFilter: ($, { output, text }) =>
      $.evolve({ filters: (filters) => ({ ...filters, [output]: text }) }),
    // A gate with lists is approved only with something checked (design decision 84).
    ClickedApprove: ($) =>
      $.model.stage._tag === "Choosing" &&
      ($.props.lists.length === 0 || checkedCount($.props.lists, $.props.checked) > 0)
        ? $.evolve({ stage: GateStage.Confirming({ decision: "Approve" }) })
        : $.model,
    ClickedDeny: ($) =>
      $.model.stage._tag === "Choosing"
        ? $.evolve({ stage: GateStage.Confirming({ decision: "Deny" }) })
        : $.model,
    ConsideredApprove: ($) => $.emit(GatePanelEvents.Considered({ decision: "Approve" })),
    ConsideredDeny: ($) => $.emit(GatePanelEvents.Considered({ decision: "Deny" })),
    LeftAnswers: ($) => $.emit(GatePanelEvents.Considered({ decision: null })),
    // The way back from a question, and from a refusal once it is read.
    RequestedCloseConfirm: ($) =>
      $.model.stage._tag === "Confirming" || $.model.stage._tag === "Refused"
        ? $.evolve({ stage: GateStage.Choosing() })
        : $.model,
    ClickedConfirm: ($) => {
      const { stage } = $.model;
      // One decision is in flight at a time: a second press while it is sends nothing.
      if (stage._tag !== "Confirming") {
        return $.model;
      }
      const next = $.evolve({ stage: GateStage.Submitting({ decision: stage.decision }) });
      return stage.decision === "Deny"
        ? next.run(DenyGate.make({ runId: $.props.runId, step: $.props.step }))
        : next.run(
            ApproveGate.make({
              runId: $.props.runId,
              step: $.props.step,
              // Built from the lists the gate showed: only values that were shown are sent.
              outputs: approvedOutputs($.props.lists, $.props.checked),
            }),
          );
    },
    SucceededAnswerGate: ($, { event }) =>
      $.model.stage._tag === "Submitting"
        ? $.evolve({ stage: GateStage.Choosing() }).emit(GatePanelEvents.Answered({ event }))
        : $.model,
    FailedAnswerGate: ($, { refusal }) =>
      $.model.stage._tag === "Submitting"
        ? $.evolve({ stage: GateStage.Refused({ refusal }) })
        : $.model,
  },
  view: (h, model) => {
    const { props } = h;
    const { stage } = model;
    const count = checkedCount(props.lists, props.checked);
    const choosing = props.lists.length > 0;
    const decision =
      stage._tag === "Confirming" || stage._tag === "Submitting" ? stage.decision : null;
    const sending = stage._tag === "Submitting";
    const as = props.me === null ? "" : `, as ${props.me}`;

    const dialogBody = () => {
      if (stage._tag === "Refused") {
        const words = wordsOf(stage.refusal);
        return [
          h.p.class("prose").attr("role", "alert").children(words.says),
          h.p.class("prose muted").children(words.next),
        ];
      }
      if (decision === "Deny") {
        return [
          ...props.ifDenied.lines.map((line) => Sentence(h, line)),
          h.p.class("prose").children("Deny when this run should not go on."),
          h.p
            .class("prose muted")
            .children(
              "Your name and the time go into the run's log. A denial cannot be taken back: start a new run to ask again.",
            ),
        ];
      }
      const picked = props.lists.flatMap((list) => checkedOf(list, props.checked));
      return [
        h.p
          .class("prose")
          .children(!choosing ? `You are approving${as}.` : `You are approving${as}:`),
        picked.length === 0
          ? null
          : h.ul.class("plain picked").children(
              picked
                .slice(0, 12)
                .map((item, index) => h.li.key(String(index)).children(item.label)),
              picked.length > 12
                ? h.li.class("muted").children(`and ${picked.length - 12} more`)
                : null,
            ),
        ...props.ifApproved.lines.map((line) => Sentence(h, line)),
        props.ifApproved.irreversible
          ? h.p.class("prose strong").children("It cannot be undone.")
          : null,
        choosing && count > 0
          ? h.p.class("prose").children("Nothing you left unchecked is touched.")
          : null,
        h.p.class("prose muted").children("Your name and the time go into the run's log."),
      ];
    };

    const answers = () =>
      h.div
        .class("row wrap")
        .on("pointerleave", GatePanelMessage.LeftAnswers())
        .children(
          h.button
            .class("btn")
            .attr("type", "button")
            .on("click", GatePanelMessage.ClickedDeny())
            .on("focus", GatePanelMessage.ConsideredDeny())
            .on("blur", GatePanelMessage.LeftAnswers())
            .on("pointerenter", GatePanelMessage.ConsideredDeny())
            .children("Deny"),
          h.button
            .class("btn btn-primary")
            .attr("type", "button")
            .disabled(choosing && count === 0)
            .on("click", GatePanelMessage.ClickedApprove())
            .on("focus", GatePanelMessage.ConsideredApprove())
            .on("blur", GatePanelMessage.LeftAnswers())
            .on("pointerenter", GatePanelMessage.ConsideredApprove())
            .children(h.span.class("btn-label").children("Approve")),
        );
    const line = props.layout === "Line";
    const waiting = `Gate · ${props.step} · waiting for a person for ${props.waited}`;

    return h.section
      .class(line ? "gatebox line" : "gatebox")
      .attr("aria-label", "Approval")
      .children(
        line
          ? h.div.class("row spread").children(
              h.span.class("row gap12 minw0").children(
                // On a phone the line is short, and the wait is what it keeps.
                h.span
                  .class("h2 ink-waiting ellipsis")
                  .children(
                    `Gate · ${props.step} · waiting `,
                    h.span.class("not-phone").children("for a person for "),
                    props.waited,
                  ),
                choosing
                  ? h.span
                      .class("muted small")
                      .children(
                        `${count} of ${props.lists.reduce((sum, list) => sum + list.items.length, 0)} checked`,
                      )
                  : null,
              ),
              answers(),
            )
          : h.div
              .class("row wrap spread")
              .children(
                h.div
                  .class("col gap2")
                  .children(
                    h.span.class("h2 ink-waiting").children(waiting),
                    h.span.class("title").children(props.title),
                  ),
                answers(),
              ),
        line
          ? null
          : h.div.class(choosing ? "gate" : "gate one").children(
              !choosing
                ? null
                : h.div.class("col gap6 minw0").children(
                    props.lists.flatMap((list) => {
                      const text = model.filters[list.output] ?? "";
                      const items = filtered(list, text);
                      const checked = checkedOf(list, props.checked).length;
                      const name = wordsOfName(list.input);
                      const all = checked === list.items.length && list.items.length > 0;
                      return [
                        h.div
                          .key(`${list.output}/head`)
                          .class("row spread")
                          .children(
                            h.span
                              .class("h2")
                              .children(`${name} · ${checked} of ${list.items.length} checked`),
                            h.span.class("row gap6").children(
                              list.items.length <= 6
                                ? null
                                : h.input
                                    .class("input tiny")
                                    .attrs({
                                      type: "search",
                                      "aria-label": `Filter ${name}`,
                                      placeholder: "Filter",
                                    })
                                    .value(text)
                                    .on("input", ({ value }) =>
                                      GatePanelMessage.UpdatedFilter({
                                        output: list.output,
                                        text: value,
                                      }),
                                    ),
                              list.items.length === 0
                                ? null
                                : h.button
                                    .class("mini")
                                    .attr("type", "button")
                                    .on(
                                      "click",
                                      all
                                        ? GatePanelMessage.ClickedCheckNone({ output: list.output })
                                        : GatePanelMessage.ClickedCheckAll({ output: list.output }),
                                    )
                                    .children(
                                      all ? "Check none" : `Check all ${list.items.length}`,
                                    ),
                            ),
                          ),
                        h.div
                          .key(`${list.output}/list`)
                          .class("checks")
                          .attrs({ role: "group", "aria-label": name })
                          .children(
                            list.items.length === 0
                              ? h.span.class("muted small check").children("Nothing was listed.")
                              : items.length === 0
                                ? h.span
                                    .class("muted small check")
                                    .children("Nothing matches the filter.")
                                : null,
                            items.map((item) => {
                              const key = checkKey(list, item);
                              const on = props.checked.includes(key);
                              return h.label
                                .key(key)
                                .class("check")
                                .children(
                                  h.input
                                    .attr("type", "checkbox")
                                    .checked(on)
                                    .on("change", ({ checked: now }) =>
                                      GatePanelMessage.ToggledItem({ key, checked: now }),
                                    ),
                                  h.span.class("ellipsis").children(item.label),
                                  h.span.class("muted small hint").children(item.hint),
                                );
                            }),
                          ),
                      ];
                    }),
                    h.span
                      .class("muted small")
                      .children(
                        "Each list scrolls to its end · nothing is checked until you check it",
                      ),
                  ),
              h.div.class("col gap12 minw0").children(
                h.div.class("col gap4").children(
                  h.span.class("row gap6").children(
                    h.span.class("strong").children("If you approve"),
                    props.plan.length === 0
                      ? null
                      : h.button
                          .class("mini")
                          .attrs({ type: "button", "aria-expanded": model.plan ? "true" : "false" })
                          .on("click", GatePanelMessage.ToggledPlan())
                          .children(model.plan ? "Hide plan" : "Show plan"),
                  ),
                  props.ifApproved.lines.map((line) => Sentence(h, line)),
                  model.plan
                    ? h.div
                        .class("col gatepl")
                        .attr("aria-label", "What an approval starts")
                        .attr("role", "list")
                        .children(
                          props.plan.map((line) =>
                            h.div
                              .key(line.key)
                              .class("planline")
                              .attr("role", "listitem")
                              .children(
                                h.span
                                  .class("sym")
                                  .attr("aria-hidden", "true")
                                  .children(line.symbol),
                                h.span
                                  .class("wrap-anywhere")
                                  .children(
                                    line.says,
                                    ...line.marks.map((mark) => OwnMark(h, mark)),
                                  ),
                                h.span.class("muted small").children(line.step),
                              ),
                          ),
                          props.marks === "NotKnown" ? OwnNotKnownNote(h) : null,
                        )
                    : null,
                  props.ifApproved.choice
                    ? h.p.class("prose strong").children("Nothing you leave unchecked is touched.")
                    : null,
                ),
                h.div.class("col gap4").children(
                  h.span.class("strong").children("If you deny"),
                  props.ifDenied.lines.map((line) => Sentence(h, line)),
                ),
              ),
            ),
        ConfirmDialog(h, {
          open: stage._tag !== "Choosing",
          title:
            stage._tag === "Refused"
              ? "The answer was not taken"
              : decision === "Deny"
                ? "Deny this approval?"
                : !choosing
                  ? "Approve?"
                  : `Approve ${count} ${count === 1 ? "item" : "items"}?`,
          back: stage._tag === "Refused" ? "Close" : "Go back",
          closed: GatePanelMessage.RequestedCloseConfirm(),
          body: dialogBody(),
          action: [
            stage._tag === "Refused"
              ? null
              : h.button
                  .class(decision === "Deny" ? "btn btn-danger tall" : "btn btn-primary tall")
                  .attrs({ type: "button", "aria-busy": sending ? "true" : undefined })
                  .on("click", GatePanelMessage.ClickedConfirm())
                  .children(
                    h.span
                      .class("btn-label")
                      .children(
                        sending
                          ? "Sending…"
                          : decision === "Deny"
                            ? "Deny"
                            : props.ifApproved.irreversible
                              ? "Approve, it cannot be undone"
                              : "Approve",
                      ),
                  ),
          ],
        }),
      );
  },
});

/** The gate panel with its two Commands. */
export const GatePanel = GatePanelNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(ApproveGate.layer, DenyGate.layer).pipe(Layer.provideMerge(Api.layer)),
  ),
);
