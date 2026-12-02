import { RunEvent, RunId } from "@aemeth/core";
import { detailOf, filterEvents, offsetOf, stepOfEvent } from "#domain/eventLog";
import { clockSeconds } from "#domain/time";
import { Command, Component, UiSchema } from "@effect/ui";
import { Html, HtmlFiles } from "@effect/ui/html";
import { VirtualList } from "@effect/ui-kit";
import { Schema } from "effect";

const EventLogMessage = UiSchema.TaggedEnum({
  ScrolledAwayFromEnd: {},
  ScrolledToEnd: {},
  ClickedJumpToEnd: {},
  ClickedEvent: { seq: Schema.Finite },
  ToggledEvent: { seq: Schema.Finite },
  UpdatedStepFilter: { step: Schema.String },
  UpdatedKindFilter: { kind: Schema.String },
  UpdatedSearch: { text: Schema.String },
  ClickedDownload: {},
});

export const EventLogEvents = UiSchema.TaggedEnum({
  /** The event the person picked, by its `seq`: the page selects it. */
  Picked: { seq: Schema.Finite },
});

/** Hands the run's log to the browser as a JSON file. Silent: the browser shows the download. */
export class DownloadLog extends Command.Service<DownloadLog>()("runs/DownloadLog", {
  args: { name: Schema.String, text: Schema.String },
}) {
  static readonly layer = this.toLayer(({ name, text }) =>
    HtmlFiles.download(new File([text], name, { type: "application/json" })),
  );
}

/** The height of a row that is not open, in pixels (design decision 33). */
const rowHeight = 28;

/**
 * A run's event log (design decisions 30 and 37): a table of every event, drawn only as far as
 * it is in view, with filters by step and by kind, a search and a download. A row opens to its
 * event as JSON. While the run goes on the log keeps its end in view, until the person scrolls
 * away from it; "Jump to the end" takes it up again.
 */
export const EventLogNoDeps = Html.component({
  name: "EventLog",
  props: Schema.Struct({
    runId: RunId,
    events: Schema.Array(RunEvent),
    /** The event selected on the page, by its `seq`. */
    selected: Schema.NullOr(Schema.Finite),
    timeZone: Schema.String,
    /** Whether the run goes on, so that events are still to come. */
    live: Schema.Boolean,
  }),
  model: Schema.Struct({
    /** Whether the log keeps its end in view as events arrive. */
    following: Schema.Boolean,
    /** How many times the person asked for the end: each is one scroll. */
    jumps: Schema.Finite,
    step: Schema.String,
    kind: Schema.Literals(["All", "Failures"]),
    text: Schema.String,
    /** The rows opened to their JSON, by `seq`. */
    open: Schema.Array(Schema.Finite),
  }),
  message: EventLogMessage,
  events: EventLogEvents,
}).make({
  init: () => ({ following: true, jumps: 0, step: "", kind: "All" as const, text: "", open: [] }),
  update: {
    ScrolledAwayFromEnd: ($) => $.evolve({ following: false }),
    ScrolledToEnd: ($) => $.evolve({ following: true }),
    ClickedJumpToEnd: ($) => $.evolve({ following: true, jumps: (n) => n + 1 }),
    ClickedEvent: ($, { seq }) => $.emit(EventLogEvents.Picked({ seq })),
    ToggledEvent: ($, { seq }) =>
      $.evolve({
        open: (open) => (open.includes(seq) ? open.filter((each) => each !== seq) : [...open, seq]),
      }),
    UpdatedStepFilter: ($, { step }) => $.evolve({ step }),
    UpdatedKindFilter: ($, { kind }) =>
      $.evolve({ kind: kind === "Failures" ? ("Failures" as const) : ("All" as const) }),
    UpdatedSearch: ($, { text }) => $.evolve({ text }),
    ClickedDownload: ($) =>
      $.run(
        DownloadLog.make({
          name: `${$.props.runId}.events.json`,
          text: `${JSON.stringify($.props.events, null, 2)}\n`,
        }),
      ),
  },
  view: (h, model) => {
    const { events, selected, timeZone: zone, live } = h.props;
    const shown = filterEvents(events, model);
    const from = events[0]?.at ?? 0;
    const steps = [...new Set(events.flatMap((event) => stepOfEvent(event) ?? []))];
    const filtering = shown.length !== events.length;
    return h.section.class("logpane").children(
      h.div.class("bar logtools").children(
        h.label.class("row gap6 muted").children(
          "Step",
          h.select
            .class("input tiny")
            .attr("aria-label", "Show the events of a step")
            .on("change", ({ value }) => EventLogMessage.UpdatedStepFilter({ step: value }))
            .children(
              h.option
                .attr("value", "")
                .selected(model.step === "")
                .children("All"),
              steps.map((step) =>
                h.option
                  .key(step)
                  .attr("value", step)
                  .selected(model.step === step)
                  .children(step),
              ),
            ),
        ),
        h.label.class("row gap6 muted").children(
          "Event",
          h.select
            .class("input tiny")
            .attr("aria-label", "Show every event, or failures")
            .on("change", ({ value }) => EventLogMessage.UpdatedKindFilter({ kind: value }))
            .children(
              h.option
                .attr("value", "All")
                .selected(model.kind === "All")
                .children("All"),
              h.option
                .attr("value", "Failures")
                .selected(model.kind === "Failures")
                .children("Failures"),
            ),
        ),
        h.input
          .class("input tiny wide")
          .attrs({
            type: "search",
            "aria-label": "Find in the log",
            placeholder: "Find in the log",
          })
          .value(model.text)
          .on("input", ({ value }) => EventLogMessage.UpdatedSearch({ text: value })),
        h.span.class("grow"),
        h.span
          .class("muted small")
          .attr("role", "status")
          .children(
            `${filtering ? `${shown.length} of ` : ""}${events.length} ${events.length === 1 ? "event" : "events"} · ${live ? "the run goes on" : "the run is over"}`,
          ),
        live && !model.following
          ? h.button
              .class("mini")
              .attr("type", "button")
              .on("click", EventLogMessage.ClickedJumpToEnd())
              .children("Jump to the end")
          : null,
        h.button
          .class("mini")
          .attr("type", "button")
          .on("click", EventLogMessage.ClickedDownload())
          .children("Download JSON"),
      ),
      h.div
        .class("logrow loghead")
        .attr("aria-hidden", "true")
        .children(
          h.span,
          h.span
            .class("logcells")
            .children(
              h.span.class("right").children("#"),
              h.span.children("Time"),
              h.span.children("Event"),
              h.span.children("Step"),
              h.span.children("What it says"),
            ),
        ),
      shown.length === 0
        ? h.p
            .class("muted state-line")
            .children(events.length === 0 ? "No events yet." : "No event matches these filters.")
        : VirtualList(h, {
            props: {
              count: shown.length,
              itemSize: rowHeight,
              initialCount: 60,
              keys: shown.map((event) => String(event.seq)),
              // A log that goes on keeps its end in view while the person is there.
              followEnd: live && model.following,
              // Each time the person asks for the end is one scroll to it; none until they ask.
              scrollTo:
                model.jumps === 0
                  ? undefined
                  : { target: { _tag: "End" as const }, id: model.jumps },
            },
            onEmit: {
              Scrolled: ({ atEnd }) =>
                atEnd === model.following
                  ? undefined
                  : atEnd
                    ? EventLogMessage.ScrolledToEnd()
                    : EventLogMessage.ScrolledAwayFromEnd(),
            },
            view: (virtualList) =>
              virtualList.viewport(h.div.class("scroll")).children(
                virtualList
                  .list(h.div.class("logrows"))
                  .attr("aria-label", "Events")
                  .children(
                    virtualList.items.map((index) => {
                      const event = shown[index];
                      if (event === undefined) {
                        return null;
                      }
                      const open = model.open.includes(event.seq);
                      return virtualList
                        .item({ element: h.div.key(String(event.seq)), index })
                        .class(`logitem${event.seq === selected ? " sel" : ""}`)
                        .children(
                          h.div.class("logrow").children(
                            h.button
                              .class("logtoggle muted")
                              .attrs({
                                type: "button",
                                "aria-expanded": open ? "true" : "false",
                                "aria-label": `Event ${event.seq} as JSON`,
                              })
                              .on("click", EventLogMessage.ToggledEvent({ seq: event.seq }))
                              .children(open ? "▾" : "▸"),
                            h.button
                              .class("logcells logpick")
                              .attrs({
                                type: "button",
                                "aria-current": event.seq === selected ? "true" : undefined,
                              })
                              .on("click", EventLogMessage.ClickedEvent({ seq: event.seq }))
                              .children(
                                h.span.class("muted num right").children(String(event.seq)),
                                h.span
                                  .class("muted num")
                                  .children(
                                    event.seq === 0
                                      ? clockSeconds(event.at, zone)
                                      : offsetOf(event.at, from),
                                  ),
                                h.span.children(event._tag),
                                h.span.class("ellipsis").children(stepOfEvent(event) ?? ""),
                                h.span.class("muted ellipsis").children(detailOf(event)),
                              ),
                          ),
                          open
                            ? h.div
                                .class("logopen")
                                .children(
                                  h.pre.class("json").children(JSON.stringify(event, null, 2)),
                                )
                            : null,
                        );
                    }),
                  ),
              ),
          }),
    );
  },
});

/** The event log with its download. */
export const EventLog = EventLogNoDeps.pipe(Component.provide(DownloadLog.layer));
