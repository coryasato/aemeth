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
import {
  afterDrag,
  afterKey,
  dragTop,
  gripValue,
  gripWords,
  nearestStop,
  PanelGeometry,
  PanelHeight,
  magnetTop,
  stopsOf,
  toggled,
} from "#domain/panel";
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
import { Command, Component, Head, Mount, Router, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Clock, Effect, Layer, Option, Result, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { AppRoute, RunView } from "../../routes";
import { AcknowledgeRun } from "../../runs/AcknowledgeRun";
import { CancelRun } from "../../runs/CancelRun";
import { MeasurePanel } from "../../runs/MeasurePanel";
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
  PressedGrip: { gate: StepId, y: Schema.Finite, pointerId: Schema.Finite },
  MovedGrip: { y: Schema.Finite, pointerId: Schema.Finite },
  ReleasedGrip: { y: Schema.Finite, pointerId: Schema.Finite },
  CancelledGrip: { pointerId: Schema.Finite },
  SettledGrip: {},
  MeasuredPanel: {
    gate: StepId,
    pageTop: Schema.Finite,
    pageWidth: Schema.Finite,
    pageBottom: Schema.Finite,
    gateTop: Schema.Finite,
    panelTop: Schema.Finite,
  },
  PressedGripKey: { gate: StepId, key: Schema.String },
  ClickedPanelToggle: { gate: StepId },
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
  /**
   * How far the run's panel is pulled up over an open gate (design decision 86), and the gate it
   * was pulled over: another gate opens with the panel at rest, however this one was closed.
   */
  panel: Schema.Struct({ gate: Schema.NullOr(StepId), height: PanelHeight }),
  /**
   * The grip held down by a pointer on a gate, and where the press began, until it is let go.
   * A press on a gate that has closed is no press.
   */
  grip: Schema.Union([
    Schema.TaggedStruct("Free", {}),
    // `y` is where the press began and `at` where the pointer is now, in the window's pixels;
    // `from` is where the panel's top was when it began, if the panel was measured.
    Schema.TaggedStruct("Held", {
      gate: StepId,
      pointerId: Schema.Finite,
      y: Schema.Finite,
      at: Schema.Finite,
      from: Schema.NullOr(Schema.Finite),
    }),
    // Let go: the panel slides from where it was left to its stop's top, then rests there.
    Schema.TaggedStruct("Settling", { gate: StepId, top: Schema.Finite }),
  ]),
  /** Where the page and the panel are over a gate, as the browser last measured them. */
  measured: Schema.NullOr(Schema.Struct({ gate: StepId, geometry: PanelGeometry })),
});

/** How far the panel is pulled over a gate: at rest, if it was pulled over another. */
const heightOn = (
  panel: { readonly gate: StepId | null; readonly height: PanelHeight },
  gate: StepId,
): PanelHeight => (panel.gate === gate ? panel.height : "Resting");

/** The page's measurements over a gate: none, if they were taken over another. */
const geometryOn = (
  measured: { readonly gate: StepId; readonly geometry: PanelGeometry } | null,
  gate: StepId,
): PanelGeometry | null => (measured?.gate === gate ? measured.geometry : null);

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
  // What was being considered before Back is not being considered after it, nor a press.
  restore: (model) => ({ ...model, considering: null, grip: { _tag: "Free" as const } }),
  // The event log outlives the view leaving it out: its filters are kept while the timeline or
  // the resources are shown. It is bound once the run's events have been read.
  children: ($) => {
    const events = Option.getOrUndefined(AsyncResult.value($.queries.events));
    return {
      log:
        events !== undefined &&
        Component.child(EventLog, {
          key: "log",
          props: {
            runId: $.props.route.params.runId,
            events,
            selected: $.props.route.search.event ?? null,
            timeZone: $.props.timeZone,
            live: !isOver(events),
          },
          onEmit: { Picked: ({ seq }) => RunPageMessage.PickedLogEvent({ seq }) },
        }),
    };
  },
}).make({
  init: () => ({
    now: 0,
    checked: { gate: null, keys: [] },
    considering: null,
    waits: "Compressed" as const,
    tab: null,
    allItems: false,
    panel: { gate: null, height: "Resting" as const },
    grip: { _tag: "Free" as const },
    measured: null,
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
    // The run's panel comes back to rest: the next gate opens as a whole.
    AnsweredGate: ($) =>
      $.evolve({
        checked: { gate: null, keys: [] },
        considering: null,
        panel: { gate: null, height: "Resting" as const },
        grip: { _tag: "Free" as const },
      }),
    PressedGrip: ($, { gate, pointerId, y }) => {
      const geometry = geometryOn($.model.measured, gate);
      const height = heightOn($.model.panel, gate);
      const from =
        geometry === null
          ? null
          : (stopsOf(geometry).find((stop) => stop.height === height)?.top ??
            geometry.tops[height]);
      return $.evolve({ grip: { _tag: "Held", gate, pointerId, y, at: y, from } });
    },
    MovedGrip: ($, { pointerId, y }) => {
      const { grip } = $.model;
      return grip._tag !== "Held" || grip.pointerId !== pointerId
        ? $.model
        : $.evolve({ grip: { ...grip, at: y } });
    },
    // A press ends where it is let go. Measured, the panel slides to the stop nearest where it
    // was left; otherwise it snaps by how far and which way it was dragged.
    ReleasedGrip: ($, { pointerId, y }) => {
      const { grip } = $.model;
      if (grip._tag !== "Held" || grip.pointerId !== pointerId) {
        return $.model;
      }
      const geometry = geometryOn($.model.measured, grip.gate);
      if (geometry === null || grip.from === null) {
        return $.evolve({
          grip: { _tag: "Free" as const },
          panel: (panel) => ({
            gate: grip.gate,
            height: afterDrag(heightOn(panel, grip.gate), grip.y, y),
          }),
        });
      }
      const height = nearestStop(geometry, dragTop(geometry, grip.from, grip.y, y));
      const stop = stopsOf(geometry).find((each) => each.height === height);
      return $.evolve({
        panel: { gate: grip.gate, height },
        grip:
          stop === undefined
            ? { _tag: "Free" as const }
            : { _tag: "Settling" as const, gate: grip.gate, top: stop.top },
      });
    },
    SettledGrip: ($) =>
      $.model.grip._tag === "Settling" ? $.evolve({ grip: { _tag: "Free" as const } }) : $.model,
    // A press the browser cancels, as for a system gesture, moves nothing: its place says nothing.
    CancelledGrip: ($, { pointerId }) =>
      $.model.grip._tag === "Held" && $.model.grip.pointerId === pointerId
        ? $.evolve({ grip: { _tag: "Free" as const } })
        : $.model,
    // Each stop's top is kept as it is drawn; while the grip is held the panel is where the
    // pointer put it, which is no stop. A page of another size has its stops measured again.
    MeasuredPanel: ($, { gate, gateTop, pageBottom, pageTop, pageWidth, panelTop }) => {
      const known = geometryOn($.model.measured, gate);
      const height = heightOn($.model.panel, gate);
      // Held or sliding to its stop, the panel is at no stop yet.
      const held = $.model.grip._tag !== "Free" && $.model.grip.gate === gate;
      const tops =
        known === null ||
        known.pageTop !== pageTop ||
        known.pageBottom !== pageBottom ||
        known.pageWidth !== pageWidth
          ? { Resting: null, Half: null, Full: null }
          : known.tops;
      return $.evolve({
        measured: {
          gate,
          geometry: {
            pageTop,
            pageWidth,
            pageBottom,
            gateTop: held && known !== null ? known.gateTop : gateTop,
            tops: held ? tops : { ...tops, [height]: panelTop },
          },
        },
      });
    },
    PressedGripKey: ($, { gate, key }) =>
      $.evolve({
        panel: (panel) => ({
          gate,
          height: afterKey(heightOn(panel, gate), key) ?? heightOn(panel, gate),
        }),
      }),
    ClickedPanelToggle: ($, { gate }) =>
      $.evolve({ panel: (panel) => ({ gate, height: toggled(heightOn(panel, gate)) }) }),
  },
  subscriptions: ($) => [
    // Let go, the panel slides to its stop, then rests as the stop draws it.
    $.model.grip._tag === "Settling"
      ? Subscription.make(
          "settle",
          Stream.fromEffect(Effect.as(Effect.sleep("160 millis"), RunPageMessage.SettledGrip())),
        )
      : null,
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
    const now = Math.max(model.now, log.at(-1)?.at ?? 0);

    // Bound in `children`, so its filters survive the timeline being shown in its place.
    const logTab = () => h.children.log();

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

    // How far the run's panel is pulled over the gate, while the gate's panel is drawn.
    const drawnGate =
      gate !== undefined && ifApproved !== undefined && denied !== undefined ? gate : undefined;
    const pulled = drawnGate === undefined ? null : heightOn(model.panel, drawnGate.step);
    const held =
      drawnGate !== undefined && model.grip._tag === "Held" && model.grip.gate === drawnGate.step
        ? model.grip
        : null;
    // Held over a measured page, the panel's top follows the pointer between the stops.
    const geometry = drawnGate === undefined ? null : geometryOn(model.measured, drawnGate.step);
    const dragged =
      held === null || geometry === null || held.from === null
        ? null
        : dragTop(geometry, held.from, held.y, held.at);
    const settling =
      drawnGate !== undefined &&
      model.grip._tag === "Settling" &&
      model.grip.gate === drawnGate.step
        ? model.grip.top
        : null;
    // The panel's height while it follows the pointer, pulled onto a stop within reach of one,
    // or while it slides to its stop once let go.
    const drawnTop =
      geometry === null ? null : dragged !== null ? magnetTop(geometry, dragged) : settling;
    // Exact, not rounded: a press that has not moved draws the panel where it already is.
    const following =
      geometry === null || drawnTop === null ? null : geometry.pageBottom - drawnTop;
    // Lifted above its resting stop, the panel has the raised edge; at rest it has none.
    const lifted =
      geometry !== null &&
      drawnTop !== null &&
      drawnTop < (stopsOf(geometry).at(-1)?.top ?? drawnTop);
    // On the raised stop, held or sliding there, the gate is the one line it is once let go.
    const onFull =
      geometry !== null &&
      drawnTop !== null &&
      stopsOf(geometry).some((stop) => stop.height === "Full" && stop.top === drawnTop);
    const grip = (on: StepId, height: PanelHeight) =>
      h.div
        .class("grip")
        .attrs({
          role: "separator",
          tabindex: "0",
          "aria-orientation": "horizontal",
          "aria-label": "Resize the run's panel",
          "aria-controls": "run-panel",
          "aria-valuemin": "0",
          "aria-valuemax": "100",
          "aria-valuenow": String(gripValue[height]),
          "aria-valuetext": gripWords[height],
        })
        // The grip captures its pointer: the rest of the press comes to it wherever it goes.
        .on(
          "pointerdown",
          ({ button, pointerId, y }) =>
            button === 0 ? RunPageMessage.PressedGrip({ gate: on, pointerId, y }) : undefined,
          { capturePointer: true },
        )
        .on("pointermove", ({ pointerId, y }) =>
          held === null ? undefined : RunPageMessage.MovedGrip({ pointerId, y }),
        )
        .on("pointerup", ({ pointerId, y }) => RunPageMessage.ReleasedGrip({ pointerId, y }))
        .on("pointercancel", ({ pointerId }) => RunPageMessage.CancelledGrip({ pointerId }))
        .on(
          "keydown",
          ({ key, ctrl, meta, alt, shift }) =>
            ctrl || meta || alt || shift || afterKey(height, key) === undefined
              ? undefined
              : RunPageMessage.PressedGripKey({ gate: on, key }),
          { preventDefault: true },
        )
        .children(h.span.class("grip-bar").attr("aria-hidden", "true"));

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

    return h.section
      .class(
        pulled === null
          ? "page runpage"
          : following !== null
            ? settling !== null
              ? `page runpage pullable-page pull-drag settling${lifted ? " pull-lifted" : ""}`
              : `page runpage pullable-page pull-drag${lifted ? " pull-lifted" : ""}`
            : pulled === "Full"
              ? "page runpage pullable-page pull-full"
              : pulled === "Half"
                ? "page runpage pullable-page pull-half"
                : "page runpage pullable-page",
      )
      .children(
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
                    (timeline.rows.find((each) => each.key === `Main/${gate.step}`)?.gate
                      ?.openedAt ?? now),
                ),
                lists: gate.lists,
                checked: [...checked],
                ifApproved,
                plan,
                marks: ownKnown._tag === "NotKnown" ? "NotKnown" : "Shown",
                ifDenied: denialWords(denied),
                me,
                // Held, the gate is whole: dragged down from raised, it comes back into view.
                layout: (pulled === "Full" && following === null) || onFull ? "Line" : "Whole",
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
        h.div
          .class(pulled === null ? "split" : "split pullable")
          .attrs({
            id: "run-panel",
            // While the grip is held the panel is as tall as the pointer makes it, its bottom on
            // the page's: it snaps to a stop when let go.
            style: following === null ? undefined : `--panel-height: ${following}px`,
          })
          .onMount(
            MeasurePanel({}).pipe(
              Mount.map((place) =>
                drawnGate === undefined
                  ? Component.noop
                  : RunPageMessage.MeasuredPanel({ gate: drawnGate.step, ...place }),
              ),
            ),
          )
          .children(
            drawnGate === undefined || pulled === null ? null : grip(drawnGate.step, pulled),
            h.section.attr("aria-label", "Run").children(
              h.div
                .class("tabs")
                .attrs({ role: "tablist", "aria-label": "Run views" })
                .children(
                  tab("timeline", "Timeline"),
                  tab("log", "Event log"),
                  tab("resources", "Resources"),
                  h.span.class("grow"),
                  search.view === "timeline" &&
                    timeline.rows.some((each) => each.gate !== undefined)
                    ? h.label.class("row gap6 muted small").children(
                        "Waits",
                        h.select
                          .class("input tiny")
                          .attr("aria-label", "How waits are drawn")
                          .on("change", ({ value }) =>
                            RunPageMessage.UpdatedWaits({ waits: value }),
                          )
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
                  drawnGate === undefined || pulled === null
                    ? null
                    : h.button
                        .class("mini")
                        .attrs({
                          type: "button",
                          "aria-expanded": pulled === "Full" ? "true" : "false",
                          "aria-controls": "run-panel",
                        })
                        .on("click", RunPageMessage.ClickedPanelToggle({ gate: drawnGate.step }))
                        .children(pulled === "Full" ? "Collapse" : "Expand"),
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
                      notes:
                        gate === undefined ? new Map() : gateNotes(valid, shown, gate, checked),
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
                  .attr(
                    "href",
                    AppRoute.Run.href({ params: { runId }, search: { view: search.view } }),
                  )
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
