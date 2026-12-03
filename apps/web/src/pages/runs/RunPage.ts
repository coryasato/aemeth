import { RunEvent, StepId, valuesOf } from "@aemeth/core";
import type { RunResult, ValidRecipe } from "@aemeth/core";
import { CopyText } from "#components/Copy";
import { ThemeButton } from "#components/ThemeButton";
import { planOf } from "#domain/plan";
import { markedPlanOf, ownKnownOf, ownResourcesOf } from "#domain/own";
import { approvalWords, cancelWords, denialWords, takes } from "#domain/consequences";
import { stepOfEvent } from "#domain/eventLog";
import { checkedOf, gateListsOf, wordsOfName } from "#domain/gate";
import type { GateList } from "#domain/gate";
import { refusalOf } from "#domain/refusal";
import { resourcesOf } from "#domain/resources";
import { nextTheme, Theme } from "#domain/theme";
import { duration } from "#domain/time";
import { timelineOf } from "#domain/timeline";
import type { Timeline } from "#domain/timeline";
import { validOf } from "#domain/valid";
import { stateLabel, wordsOf } from "#domain/wording";
import { GetMe } from "#queries/GetMe";
import { GetRunEvents } from "#queries/GetRunEvents";
import { GetRunRecipe } from "#queries/GetRunRecipe";
import { GetRunSummary } from "#queries/GetRunSummary";
import { Api } from "#services/Api";
import { Command, Component, Head, Router, Subscription, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Clock, Effect, Layer, Option, Result, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { AppRoute, RunView } from "../../routes";
import { AcknowledgeRun } from "../../runs/AcknowledgeRun";
import { CancelRun } from "../../runs/CancelRun";
import { EventLog } from "../../runs/EventLog";
import { Decision, GatePanel } from "../../runs/GatePanel";
import { ResourceInspector, ResourcesView } from "../../runs/Resources";
import { AttentionBanner, RunBar, RunHeader } from "../../runs/RunHeader";
import { defaultRow, InspectorTab, StepInspector } from "../../runs/StepInspector";
import { TimelineView } from "../../runs/Timeline";

const RunRoute = AppRoute.subset(["Run"]);

export const RunPageMessage = UiSchema.TaggedEnum({
  Ticked: { now: Schema.Finite },
  ClickedView: { view: RunView },
  ClickedStep: { step: StepId, undo: Schema.Boolean },
  ClickedResource: { key: Schema.String },
  PickedLogEvent: { seq: Schema.Finite },
  ClickedInspectorTab: { tab: InspectorTab },
  UpdatedWaits: { waits: Schema.String },
  ToggledAllItems: {},
  ClickedCopy: { text: Schema.String },
  ClickedTheme: {},
  RequestedCheckGate: { gate: StepId, keys: Schema.Array(Schema.String) },
  RequestedUncheckGate: { gate: StepId, keys: Schema.Array(Schema.String) },
  ConsideredGate: { gate: StepId, decision: Schema.NullOr(Decision) },
  AnsweredGate: { event: RunEvent },
});

const RunPageEvents = UiSchema.TaggedEnum({
  /** The theme the switcher in the page's bar asks for; the app owns it. */
  RequestedTheme: { theme: Theme },
});

const RunPageModel = Schema.Struct({
  /** The clock's last reading: what a wait and a run's length are measured to while it goes on. */
  now: Schema.Finite,
  /**
   * What is checked, as `checkKey` writes it, and the gate it was checked on. Nothing, until the
   * person checks it: what was checked on one gate is never checked on another.
   */
  checked: Schema.Struct({ gate: Schema.NullOr(StepId), keys: Schema.Array(Schema.String) }),
  /**
   * The answer whose button has the focus or the pointer, which the timeline marks, and the gate
   * it is an answer to: a gate that opens later is not marked for what was considered on another.
   */
  considering: Schema.NullOr(Schema.Struct({ gate: StepId, decision: Decision })),
  waits: Schema.Literals(["Compressed", "ToScale"]),
  /** The inspector's tab, once the person chose one. */
  tab: Schema.NullOr(InspectorTab),
  /** Whether a for-each's succeeded items are listed. */
  allItems: Schema.Boolean,
});

const finalEvents = new Set<RunEvent["_tag"]>([
  "RunSucceeded",
  "RunFailed",
  "RunCancelled",
  "RunFlaggedForAttention",
]);

const isOver = (events: ReadonlyArray<RunEvent>): boolean => {
  const last = events.at(-1);
  return last !== undefined && finalEvents.has(last._tag);
};

/** What is checked on a gate: nothing, if what the Model holds was checked on another. */
const checkedOn = (
  checked: { readonly gate: StepId | null; readonly keys: ReadonlyArray<string> },
  gate: StepId,
): ReadonlyArray<string> => (checked.gate === gate ? checked.keys : []);

/** The gate a run waits at, with its lists, or nothing. */
const openGate = (
  valid: ValidRecipe,
  timeline: Timeline,
  events: ReadonlyArray<RunEvent>,
): { readonly step: StepId; readonly lists: ReadonlyArray<GateList> } | undefined => {
  const row = timeline.rows.find(
    (each) => each.standing._tag === "Current" && each.block.kind === "Gate",
  );
  return timeline.state._tag !== "WaitingForApproval" || row === undefined
    ? undefined
    : { step: row.step, lists: gateListsOf(valid, events, row.step) };
};

/**
 * What the timeline's rows say besides their own notes while a gate is open (design decision
 * 81): what the gate was given by each step, how much of it is checked, and how many of the
 * checked values each step ahead would take.
 */
const gateNotes = (
  valid: ValidRecipe,
  shown: Timeline,
  gate: { readonly step: StepId; readonly lists: ReadonlyArray<GateList> },
  checked: ReadonlyArray<string>,
): ReadonlyMap<string, string> => {
  const notes = new Map<string, string>();
  const step = valid.resolved.main.find((each) => each.step.id === gate.step);
  const total = gate.lists.reduce((sum, list) => sum + list.items.length, 0);
  if (gate.lists.length > 0) {
    const count = gate.lists.reduce((sum, list) => sum + checkedOf(list, checked).length, 0);
    notes.set(`Main/${gate.step}`, `${count} of ${total} checked`);
  }
  const gave = new Map<string, Array<string>>();
  for (const list of gate.lists) {
    const bound = step?.inputs.find((input) => input.input === list.input)?.binding;
    if (bound?._tag === "StepOutput" || bound?._tag === "OptionalStepOutput") {
      gave.set(bound.step, [
        ...(gave.get(bound.step) ?? []),
        `${list.items.length} ${wordsOfName(list.input)}`,
      ]);
    }
  }
  for (const [from, parts] of gave) {
    notes.set(`Main/${from}`, `gave ${parts.join(", ")}`);
  }
  for (const row of shown.rows) {
    const taken = takes(valid, row, gate.step, gate.lists, checked);
    if (taken !== undefined && row.standing._tag !== "WouldNotRun") {
      notes.set(
        row.key,
        `${taken.count} of ${taken.list.items.length} ${wordsOfName(taken.list.input)}${taken.count === 0 ? ", nothing to do" : ""}`,
      );
    }
  }
  return notes;
};

/**
 * A run's page (design decisions 28 to 30, 35 to 38 and 81): its header, the gate while one
 * waits or the banner when it needs attention, then two panes that scroll by themselves: the
 * timeline, the event log or the resources on the left, and the inspector on the right.
 *
 * The run's state, its timeline and what a decision would do are all computed here, by core's
 * functions, from the run's events and the recipe it started with (decision 0013). The view,
 * the selected step, event and resource are the URL's; the Model holds what the person did on
 * the page that no link should carry.
 */
export const RunPageNoDeps = Html.component({
  name: "RunPage",
  props: Schema.Struct({ route: RunRoute, timeZone: Schema.String, theme: Theme }),
  model: RunPageModel,
  message: RunPageMessage,
  events: RunPageEvents,
  queries: {
    events: { query: GetRunEvents, args: ({ props }) => ({ runId: props.route.params.runId }) },
    recipe: { query: GetRunRecipe, args: ({ props }) => ({ runId: props.route.params.runId }) },
    me: { query: GetMe, args: () => ({}) },
    // Only the index knows whether a run that needs attention was acknowledged.
    summary: {
      query: GetRunSummary,
      args: ({ props, queries }) =>
        Option.getOrUndefined(AsyncResult.value(queries.events))?.at(-1)?._tag ===
        "RunFlaggedForAttention"
          ? { runId: props.route.params.runId }
          : undefined,
    },
  },
  // What was being considered before Back is not being considered after it.
  restore: (model) => ({ ...model, considering: null }),
}).make({
  init: () => ({
    now: 0,
    checked: { gate: null, keys: [] },
    considering: null,
    waits: "Compressed" as const,
    tab: null,
    allItems: false,
  }),
  update: {
    Ticked: ($, { now }) => $.evolve({ now }),
    ClickedView: ($, { view }) =>
      $.run(Router.patchSearch(AppRoute, $.props.route, { view }).pipe(Command.asNoop)),
    ClickedStep: ($, { step, undo }) =>
      $.evolve({ tab: null, allItems: false }).run(
        Router.patchSearch(AppRoute, $.props.route, {
          step,
          undo: undo ? "1" : undefined,
          event: undefined,
          resource: undefined,
        }).pipe(Command.asNoop),
      ),
    ClickedResource: ($, { key }) =>
      $.run(
        Router.patchSearch(AppRoute, $.props.route, {
          resource: key,
          step: undefined,
          undo: undefined,
          event: undefined,
        }).pipe(Command.asNoop),
      ),
    PickedLogEvent: ($, { seq }) =>
      $.evolve({ tab: null }).run(
        Router.patchSearch(AppRoute, $.props.route, {
          event: seq,
          step: undefined,
          undo: undefined,
          resource: undefined,
        }).pipe(Command.asNoop),
      ),
    ClickedInspectorTab: ($, { tab }) => $.evolve({ tab }),
    UpdatedWaits: ($, { waits }) =>
      $.evolve({ waits: waits === "ToScale" ? ("ToScale" as const) : ("Compressed" as const) }),
    ToggledAllItems: ($) => $.evolve({ allItems: (all) => !all }),
    ClickedCopy: ($, { text }) => $.run(CopyText.make({ text })),
    ClickedTheme: ($) => $.emit(RunPageEvents.RequestedTheme({ theme: nextTheme($.props.theme) })),
    RequestedCheckGate: ($, { gate, keys }) =>
      $.evolve({
        checked: (now) => ({
          gate,
          keys: [...checkedOn(now, gate).filter((key) => !keys.includes(key)), ...keys],
        }),
      }),
    RequestedUncheckGate: ($, { gate, keys }) =>
      $.evolve({
        checked: (now) => ({
          gate,
          keys: checkedOn(now, gate).filter((key) => !keys.includes(key)),
        }),
      }),
    ConsideredGate: ($, { decision, gate }) =>
      $.evolve({ considering: decision === null ? null : { gate, decision } }),
    // The Command read the run's queries again: the answer is in the log, and the panel goes.
    AnsweredGate: ($) => $.evolve({ checked: { gate: null, keys: [] }, considering: null }),
  },
  subscriptions: ($) => [
    // A run that goes on is measured against the clock every second: a wait, and how long it
    // has taken. One that is over reads it once, for "Today" and "Yesterday".
    Option.match(AsyncResult.value($.queries.events), {
      onNone: () => true,
      onSome: (log) => !isOver(log),
    })
      ? Subscription.make(
          "clock",
          Stream.tick("1 second").pipe(
            Stream.mapEffect(() =>
              Effect.map(Clock.currentTimeMillis, (now) => RunPageMessage.Ticked({ now })),
            ),
          ),
        )
      : Subscription.make(
          "moment",
          Stream.fromEffect(
            Effect.map(Clock.currentTimeMillis, (now) => RunPageMessage.Ticked({ now })),
          ),
        ),
  ],
  head: ($) => {
    const recipe = $.queries.recipe;
    return [
      Head.title(
        AsyncResult.isSuccess(recipe)
          ? `${recipe.value.recipe.title} · run ${$.props.route.params.runId.slice(-6)}`
          : `Run ${$.props.route.params.runId.slice(-6)}`,
      ),
    ];
  },
  view: (h, model) => {
    const { route, timeZone: zone } = h.props;
    const { runId } = route.params;
    const { search } = route;
    const copy = (text: string) => RunPageMessage.ClickedCopy({ text });
    const theme = ThemeButton(h, h.props.theme, RunPageMessage.ClickedTheme());
    const runsHref = AppRoute.Runs.href({ search: { run: runId } });

    const frame = (says: string, next: string) =>
      h.section
        .class("page")
        .children(
          RunBar(h, { runId, runsHref, copy, actions: [theme] }),
          h.div
            .class("state-line")
            .attr("role", "alert")
            .children(h.p.children(says), h.p.class("muted").children(next)),
        );

    const events = h.queries.events;
    const recipe = h.queries.recipe;
    // A read that fails after one that worked keeps the page: what was read is still true of
    // the run, and a gate half answered is not thrown away for one lost poll.
    const known = Option.getOrUndefined(AsyncResult.value(events));
    const knownRecipe = Option.getOrUndefined(AsyncResult.value(recipe));
    const failure =
      known === undefined && AsyncResult.isFailure(events)
        ? events.cause
        : knownRecipe === undefined && AsyncResult.isFailure(recipe)
          ? recipe.cause
          : undefined;
    if (failure !== undefined) {
      const words = wordsOf(refusalOf(failure));
      return frame(words.says, words.next);
    }
    if (known === undefined || knownRecipe === undefined) {
      return h.section
        .class("page")
        .children(
          RunBar(h, { runId, runsHref, copy, actions: [theme] }),
          h.p.class("muted state-line").children("Reading the run…"),
        );
    }
    const stale = AsyncResult.isFailure(events) ? wordsOf(refusalOf(events.cause)) : null;
    const log = known;
    const over = isOver(log);
    const now = Math.max(model.now, log.at(-1)?.at ?? 0);

    const logTab = () =>
      h.keepAlive((s) =>
        EventLog(s, {
          key: "log",
          props: {
            runId,
            events: log,
            selected: search.event ?? null,
            timeZone: zone,
            live: !over,
          },
          onEmit: { Picked: ({ seq }) => RunPageMessage.PickedLogEvent({ seq }) },
        }),
      );

    // A log the recipe cannot explain is still the engine's facts: it is shown, as events alone.
    const eventsOnly = (says: string, next: string) =>
      h.section
        .class("page")
        .children(
          RunBar(h, { runId, runsHref, copy, actions: [theme] }),
          h.div
            .class("state-line")
            .attr("role", "alert")
            .children(h.p.children(says), h.p.class("muted").children(next)),
          h.div.class("split one").children(h.section.attr("aria-label", "Run").children(logTab())),
        );

    const validated = validOf(knownRecipe);
    if (Result.isFailure(validated)) {
      return eventsOnly(
        `The recipe this run started with does not pass its checks here (${validated.failure._tag}).`,
        "Its timeline cannot be drawn. The events below are what the engine recorded.",
      );
    }
    const valid = validated.success;
    const drawn = timelineOf(valid, log);
    if (Result.isFailure(drawn)) {
      const problem = drawn.failure;
      return eventsOnly(
        problem._tag === "LeftRecipe"
          ? `The run's log leaves its recipe at event ${problem.seq} (${problem.departure}).`
          : problem._tag === "DoesNotReplay"
            ? `The run's log does not replay (${problem.reason}).`
            : "None of the recipe's paths begins as this run did.",
        "Its timeline cannot be drawn: tell whoever runs Aemeth. The events below are what the engine recorded.",
      );
    }
    const timeline = drawn.success;
    const { state } = timeline;
    const resources = resourcesOf(valid, timeline, log);
    const gate = openGate(valid, timeline, log);
    const checked = gate === undefined ? [] : checkedOn(model.checked, gate.step);
    const preview = (answer: "Approved" | "Denied") =>
      gate === undefined
        ? undefined
        : Result.getOrUndefined(
            timelineOf(valid, log, { _tag: "Answer", gate: gate.step, answer }),
          );
    const approved = preview("Approved");
    const denied = preview("Denied");
    const considering =
      gate !== undefined && model.considering?.gate === gate.step
        ? model.considering.decision
        : null;
    const considered =
      considering === "Approve" ? approved : considering === "Deny" ? denied : undefined;
    const shown = considered ?? timeline;
    const ifApproved =
      gate === undefined || approved === undefined
        ? undefined
        : approvalWords(valid, approved, gate.step, gate.lists, checked);
    // Aemeth's own resources, whose values carry the mark (design decision 80).
    const ownKnown = ownKnownOf(h.queries.me);
    const own = ownResourcesOf(ownKnown);
    // What an approval starts: the rest of the path it leads to, after the gate.
    const plan =
      gate === undefined || approved === undefined
        ? []
        : markedPlanOf(
            planOf(
              approved.view,
              approved.view.entries.findIndex(
                ({ entry }) => entry.phase === "Main" && entry.step === gate.step,
              ) + 1,
            ),
            own,
            valuesOf(log).inputs,
          );
    const otherwise: { readonly result: RunResult; readonly when: string } | null =
      considering === "Approve" &&
      approved !== undefined &&
      approved.rows.some((row) => row.standing._tag === "WouldRun" && row.phase === "Main")
        ? { result: "Failed", when: "if a step fails" }
        : null;
    const cancellable =
      (state._tag === "Running" || state._tag === "WaitingForApproval") && state.track === "Normal";
    const cancelPreview = cancellable
      ? Result.getOrUndefined(timelineOf(valid, log, { _tag: "Cancel" }))
      : undefined;
    const summary = AsyncResult.isSuccess(h.queries.summary) ? h.queries.summary.value : null;
    const acknowledged = summary?.state === "NeedsAttention" ? summary.acknowledged : null;
    const me = AsyncResult.isSuccess(h.queries.me) ? h.queries.me.value.actor : null;

    const selectedEvent =
      search.event === undefined ? undefined : log.find((event) => event.seq === search.event);
    const eventStep = selectedEvent === undefined ? undefined : stepOfEvent(selectedEvent);
    const row = defaultRow(
      timeline,
      search.step !== undefined
        ? { step: search.step, undo: search.undo !== undefined }
        : eventStep !== undefined
          ? { step: eventStep, undo: selectedEvent?._tag.startsWith("Undo") === true }
          : undefined,
    );
    const resource =
      search.view === "resources" && search.resource !== undefined
        ? resources.columns.find((each) => each.key === search.resource)
        : undefined;

    const tab = (view: typeof RunView.Type, name: string) =>
      h.button
        .key(view)
        .class("tab")
        .attrs({
          role: "tab",
          type: "button",
          "aria-selected": search.view === view ? "true" : "false",
        })
        .on("click", RunPageMessage.ClickedView({ view }))
        .children(name);

    return h.section.class("page runpage").children(
      RunBar(h, {
        runId,
        runsHref,
        copy,
        actions: [
          theme,
          cancelPreview === undefined
            ? null
            : CancelRun(h, {
                props: {
                  runId,
                  lines: cancelWords(cancelPreview),
                  atGate: gate !== undefined,
                },
                onEmit: { Requested: () => undefined },
                fallback: () => h.span.class("muted small").children("Cancel is unavailable."),
              }),
          state._tag !== "NeedsAttention" || acknowledged !== null
            ? null
            : summary?.state === "NeedsAttention"
              ? AcknowledgeRun(h, {
                  props: { runId },
                  onEmit: { Acknowledged: () => undefined },
                  fallback: () =>
                    h.span.class("muted small").children("Acknowledging is unavailable."),
                })
              : // Only a row the index holds as needing attention can be acknowledged; it is
                // read again until it is one.
                h.span
                  .class("muted small")
                  .attr("role", "status")
                  .children(
                    AsyncResult.isFailure(h.queries.summary)
                      ? "Cannot acknowledge yet: the engine could not read its list of runs."
                      : "Cannot acknowledge yet: the list of runs has not caught up with this run.",
                  ),
        ],
      }),
      RunHeader(h, {
        title: valid.recipe.title,
        version: valid.recipe.version,
        recipeHref: AppRoute.Recipe.href({ params: { recipeId: valid.recipe.id } }),
        timeline,
        events: log,
        acknowledged,
        now,
        zone,
      }),
      stale === null
        ? null
        : h.p
            .class("muted state-line stale")
            .attr("role", "status")
            .children(`${stale.says} What is shown is the run as it was last read.`),
      gate !== undefined && ifApproved !== undefined && denied !== undefined
        ? GatePanel(h, {
            key: gate.step,
            props: {
              runId,
              step: gate.step,
              title:
                valid.resolved.main.find((each) => each.step.id === gate.step)?.block.title ??
                gate.step,
              waited: duration(
                now -
                  (timeline.rows.find((each) => each.key === `Main/${gate.step}`)?.gate?.openedAt ??
                    now),
              ),
              lists: gate.lists,
              checked: [...checked],
              ifApproved,
              plan,
              marks: ownKnown._tag === "NotKnown" ? "NotKnown" : "Shown",
              ifDenied: denialWords(denied),
              me,
            },
            onEmit: {
              Answered: ({ event }) => RunPageMessage.AnsweredGate({ event }),
              RequestedCheck: ({ keys }) =>
                RunPageMessage.RequestedCheckGate({ gate: gate.step, keys }),
              RequestedUncheck: ({ keys }) =>
                RunPageMessage.RequestedUncheckGate({ gate: gate.step, keys }),
              Considered: ({ decision }) =>
                RunPageMessage.ConsideredGate({ gate: gate.step, decision }),
            },
            fallback: () =>
              h.p
                .class("prose state-line")
                .attr("role", "alert")
                .children("The approval panel is unavailable. Reload the page."),
          })
        : null,
      state._tag === "NeedsAttention"
        ? AttentionBanner(h, { timeline, resources, acknowledged, zone, now, copy })
        : null,
      h.div.class("split").children(
        h.section.attr("aria-label", "Run").children(
          h.div
            .class("tabs")
            .attrs({ role: "tablist", "aria-label": "Run views" })
            .children(
              tab("timeline", "Timeline"),
              tab("log", "Event log"),
              tab("resources", "Resources"),
              h.span.class("grow"),
              search.view === "timeline" && timeline.rows.some((each) => each.gate !== undefined)
                ? h.label.class("row gap6 muted small").children(
                    "Waits",
                    h.select
                      .class("input tiny")
                      .attr("aria-label", "How waits are drawn")
                      .on("change", ({ value }) => RunPageMessage.UpdatedWaits({ waits: value }))
                      .children(
                        h.option
                          .attr("value", "Compressed")
                          .selected(model.waits === "Compressed")
                          .children("Compressed"),
                        h.option
                          .attr("value", "ToScale")
                          .selected(model.waits === "ToScale")
                          .children("To scale"),
                      ),
                  )
                : null,
            ),
          search.view === "log"
            ? logTab()
            : search.view === "resources"
              ? ResourcesView(h, {
                  timeline,
                  resources,
                  selected: search.resource,
                  select: (key) => RunPageMessage.ClickedResource({ key }),
                  own: ownKnown,
                })
              : TimelineView(h, {
                  timeline: shown,
                  zone,
                  now,
                  waits: model.waits,
                  selected: row?.key,
                  allItems: model.allItems,
                  notes: gate === undefined ? new Map() : gateNotes(valid, shown, gate, checked),
                  marking:
                    considered === undefined
                      ? null
                      : considering === "Approve"
                        ? "marked: what approving would start"
                        : "marked: what denying would do",
                  otherwise,
                  select: (picked) =>
                    RunPageMessage.ClickedStep({
                      step: picked.step,
                      undo: picked.phase === "Undo",
                    }),
                  toggleAllItems: RunPageMessage.ToggledAllItems(),
                }),
        ),
        // On a phone the inspector is a sheet over the page, open while something is selected
        // (design decision 63); beside the run it is always there.
        h.div
          .class(
            resource !== undefined || search.step !== undefined || search.event !== undefined
              ? "inspwrap open"
              : "inspwrap",
          )
          .children(
            h.a
              .class("btn small inspwrap-close")
              .attr("href", AppRoute.Run.href({ params: { runId }, search: { view: search.view } }))
              .children("Close"),
            resource !== undefined
              ? ResourceInspector(h, { resource, copy, own })
              : row === undefined
                ? h.aside
                    .class("insp")
                    .attr("aria-label", "Step")
                    .children(h.p.class("muted insp-head").children("This recipe has no step."))
                : StepInspector(h, {
                    valid,
                    timeline,
                    events: log,
                    row,
                    tab: model.tab,
                    zone,
                    now,
                    pickTab: (name) => RunPageMessage.ClickedInspectorTab({ tab: name }),
                    copy,
                    eventHref: (seq) =>
                      AppRoute.Run.href({
                        params: { runId },
                        search: { view: "log", event: seq },
                      }),
                  }),
          ),
      ),
      h.span.class("visually-hidden").attr("role", "status").children(stateLabel[state._tag]),
    );
  },
});

/** The page with its queries, and the clipboard its copy buttons write to. */
export const RunPage = RunPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetRunEvents.layer,
      GetRunRecipe.layer,
      GetRunSummary.layer,
      GetMe.layer,
      CopyText.layer,
    ).pipe(Layer.provideMerge(Api.layer)),
  ),
);
