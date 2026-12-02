import type { Acknowledgment, RunEvent, RunId } from "@aemeth/core";
import { CopyButton } from "#components/Copy";
import { Icon } from "#components/icons";
import { Sentence } from "#components/Sentence";
import { Actor, StateChip } from "#components/StateChip";
import { headlineOf, stepAt, undoNote } from "#domain/headline";
import type { Resources } from "#domain/resources";
import { clockSeconds, dayLabel, dayOf, duration } from "#domain/time";
import type { Timeline } from "#domain/timeline";
import { afterBadge, trackBadge } from "#domain/wording";
import type { View } from "@effect/ui";
import type { Html } from "@effect/ui/html";

/** A value of a run's inputs as its header writes it: a resource by its id, a text as itself. */
const inputWords = (value: unknown): string =>
  typeof value === "string"
    ? value
    : typeof value === "object" && value !== null && "id" in value && typeof value.id === "string"
      ? value.id
      : JSON.stringify(value);

/**
 * The bar at the top of a run's page: the way back, the run's id, and what the corner offers.
 * `actions` is the page's: the theme, and the cancel or the acknowledgment when one applies.
 */
export const RunBar = <M, A extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly runId: RunId;
    readonly runsHref: string;
    readonly copy: (text: string) => M;
    readonly actions: A;
  },
) =>
  h.div.class("bar").children(
    h.nav
      .class("crumbs muted")
      .attr("aria-label", "Breadcrumb")
      .children(
        h.a.attr("href", options.runsHref).children("Runs"),
        h.span.children("/"),
        h.span.class("id ellipsis").children(options.runId),
        CopyButton(h, "the run's id", options.copy(options.runId)),
      ),
    h.span.class("grow"),
    options.actions,
  );

/**
 * A run's header (design decisions 35 and 42, and the board's "A run's header in each state"):
 * the recipe and the state with its badge, the run's properties, and one line that says what
 * the run is doing and whether anyone has anything to do. All of it is read from the timeline
 * and the log; the acknowledgment alone is the index's.
 */
export const RunHeader = <M>(
  h: Html.H<M>,
  options: {
    readonly title: string;
    readonly version: number;
    readonly recipeHref: string;
    readonly timeline: Timeline;
    readonly events: ReadonlyArray<RunEvent>;
    readonly acknowledged: Acknowledgment | null;
    readonly now: number;
    readonly zone: string;
  },
) => {
  const { timeline, events, zone } = options;
  const { state } = timeline;
  const started = events.find((event) => event._tag === "RunStarted");
  const over = timeline.ending.reached;
  const end = over ? (timeline.lastAt ?? options.now) : Math.max(options.now, timeline.lastAt ?? 0);
  const at = stepAt(timeline);
  const badges: ReadonlyArray<string> = [
    ...("track" in state && trackBadge[state.track] !== null
      ? [trackBadge[state.track] ?? ""]
      : []),
    ...(state._tag === "NeedsAttention" ? [afterBadge[state.main]] : []),
  ];
  const note =
    state._tag === "Failed"
      ? undoNote(events)
      : state._tag === "NeedsAttention" && options.acknowledged !== null
        ? "acknowledged"
        : null;
  const answers = timeline.rows.flatMap((row) =>
    row.gate?.by === undefined || row.gate.answeredAt === undefined ? [] : [row.gate],
  );
  const inputs = started?._tag === "RunStarted" ? Object.entries(started.inputs) : [];
  const pair = <C extends View.Children<M>>(name: string, value: C) =>
    h.div.key(name).children(h.dt.class("muted").children(name), h.dd.children(value));
  return h.header.class("runhead").children(
    h.div.class("bar titlebar").children(
      h.h1
        .class("h1")
        .children(
          options.title,
          " ",
          h.a.class("version").attr("href", options.recipeHref).children(`v${options.version}`),
        ),
      StateChip(h, state._tag),
      badges.map((badge) => h.span.key(badge).class("badge").children(badge)),
      note === null ? null : h.span.class("muted").children(note),
    ),
    h.dl.class("props").children(
      started === undefined
        ? null
        : pair("Started", [
            `${dayLabel(dayOf(started.at, zone), options.now, zone)} ${clockSeconds(started.at, zone)}`,
          ]),
      started?._tag === "RunStarted" ? pair("By", [Actor(h, started.by ?? null)]) : null,
      over && timeline.lastAt !== undefined
        ? pair("Ended", [clockSeconds(timeline.lastAt, zone)])
        : null,
      started === undefined ? null : pair(over ? "Took" : "Elapsed", [duration(end - started.at)]),
      at === undefined
        ? null
        : pair("Step", [
            `${at.at} of ${at.of} · ${at.row.phase === "Undo" ? "undo " : ""}${at.row.step}`,
          ]),
      answers.map((gate, index) =>
        pair(index === 0 ? (gate.answer === "Denied" ? "Denied by" : "Approved by") : `Then by`, [
          Actor(h, gate.by ?? null),
          h.span.class("muted").children(` at ${clockSeconds(gate.answeredAt ?? 0, zone)}`),
        ]),
      ),
      inputs.length === 0
        ? null
        : pair("Inputs", [
            h.span
              .class("ellipsis")
              .children(
                inputs.flatMap(([name, value], index) => [
                  index === 0 ? "" : " · ",
                  `${name} = `,
                  h.span.class("mono").children(inputWords(value)),
                ]),
              ),
          ]),
    ),
    h.div.class("headline").children(Sentence(h, headlineOf(timeline, events, end))),
  );
};

/** The name a resource is found by: the text itself, or a resource's id. */
const nameOf = (value: unknown): string | undefined =>
  typeof value === "string"
    ? value
    : typeof value === "object" && value !== null && "id" in value && typeof value.id === "string"
      ? value.id
      : undefined;

/**
 * The banner on a run that needs attention ("The run's page, reviewed"): which cleanup failed,
 * what may be left behind, by a name that can be copied, and what to do. Once the run is
 * acknowledged it says who took note, when, and what they wrote.
 */
export const AttentionBanner = <M>(
  h: Html.H<M>,
  options: {
    readonly timeline: Timeline;
    readonly resources: Resources;
    readonly acknowledged: Acknowledgment | null;
    readonly zone: string;
    readonly now: number;
    readonly copy: (text: string) => M;
  },
) => {
  const failed = options.timeline.rows.filter(
    (row) =>
      row.phase !== "Main" && row.standing._tag === "Over" && row.standing.outcome === "Failed",
  );
  const left = options.resources.columns.filter((resource) => resource.leftOpen);
  const { acknowledged } = options;
  return h.section
    .class(acknowledged === null ? "alertbox" : "alertbox taken")
    .attr("role", acknowledged === null ? "alert" : "note")
    .children(
      h.span
        .class("row title gap6 ink-failed")
        .children(Icon(h, "attention"), "A cleanup failed. Something may be left behind."),
      failed.map((row) => {
        const tries = row.attempts.filter((attempt) => attempt.error !== undefined).length;
        return h.p
          .key(row.key)
          .class("prose")
          .children(
            h.strong.class("mono").children(row.phase === "Undo" ? `undo ${row.step}` : row.step),
            ` failed${tries > 1 ? ` after ${tries} attempts` : ""}: ${row.attempts.findLast((attempt) => attempt.error !== undefined)?.error?.name ?? "it did not succeed"}.`,
          );
      }),
      left.map((resource) => {
        const name = nameOf(resource.value);
        return h.p
          .key(resource.key)
          .class("prose")
          .children(
            `The ${resource.lifetime === "Temporary" ? "temporary " : ""}${resource.kind === "" ? "resource" : resource.kind} `,
            name === undefined
              ? h.strong.class("mono").children(resource.label)
              : [
                  h.span.class("mono wrap-anywhere").children(name),
                  " ",
                  CopyButton(h, "its name", options.copy(name)),
                ],
            " may still exist.",
          );
      }),
      h.p
        .class("prose")
        .children(
          "This run is over: Aemeth does nothing more to it. Look for what is named above and remove it by hand.",
        ),
      acknowledged === null
        ? h.p
            .class("prose")
            .children(
              'Then acknowledge this run, with a note of what was done, and it leaves "Needs you".',
            )
        : h.p
            .class("prose strong")
            .children(
              `Acknowledged by ${acknowledged.by} on ${dayLabel(dayOf(acknowledged.at, options.zone), options.now, options.zone)} at ${clockSeconds(acknowledged.at, options.zone)}: "${acknowledged.note}"`,
            ),
    );
};
