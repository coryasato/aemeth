import type { RunEvent, StepId, ValidRecipe } from "@aemeth/core";
import { inputsOf, own, undoInputsOf, valuesOf } from "@aemeth/core";
import { CopyButton } from "#components/Copy";
import { Icon } from "#components/icons";
import { declares } from "#domain/consequences";
import { detailOf, offsetOf, stepOfEvent } from "#domain/eventLog";
import { clockSeconds, duration } from "#domain/time";
import type { AttemptView, Timeline, TimelineRow } from "#domain/timeline";
import type { Html } from "@effect/ui/html";
import { Option, Schema } from "effect";
import { lookOf } from "./Timeline";

/** The inspector's tabs (design decision 35). Which ones a step has depends on the step. */
export const InspectorTab = Schema.Literals(["Items", "Input", "Output", "Error", "Events"]);
export type InspectorTab = typeof InspectorTab.Type;

type Json = Schema.Json;

const written = (value: Json): string => JSON.stringify(value, null, 2);

/** A value in a few words: how many items a list holds, or the value itself if it is short. */
const summaryOf = (value: Json): string =>
  Array.isArray(value)
    ? `${value.length} ${value.length === 1 ? "item" : "items"}`
    : typeof value === "string"
      ? value
      : typeof value === "object" && value !== null
        ? "a value"
        : String(value);

const Section = <M>(h: Html.H<M>, name: string) =>
  h.section.class("col gap6").children(h.h3.class("h2").children(name));

const Json_ = <M>(h: Html.H<M>, value: Json) => h.pre.class("json").children(written(value));

/** The tabs a row has, in order, and the one shown unless another was chosen. */
const tabsOf = (row: TimelineRow) => {
  const failed = row.attempts.some((attempt) => attempt.error !== undefined);
  const tabs: ReadonlyArray<InspectorTab> = [
    ...(row.forEach ? (["Items"] as const) : []),
    "Input",
    "Output",
    ...(failed ? (["Error"] as const) : []),
    "Events",
  ];
  const over = row.standing._tag === "Over";
  const first: InspectorTab = row.forEach
    ? "Items"
    : failed && !(over && row.standing.outcome !== "Failed")
      ? "Error"
      : over && row.gate === undefined
        ? "Output"
        : "Input";
  return { tabs, first };
};

/**
 * The step inspector (design decisions 29 and 35): what the selected step declares, what it was
 * given and where each value came from, what it gave, its errors and its own events. It shows
 * only what happened: what a decision would do is on the gate and the timeline (decision 81).
 */
export const StepInspector = <M>(
  h: Html.H<M>,
  options: {
    readonly valid: ValidRecipe;
    readonly timeline: Timeline;
    readonly events: ReadonlyArray<RunEvent>;
    /** The row shown: the step selected, or the one the run is at. */
    readonly row: TimelineRow;
    readonly tab: InspectorTab | null;
    readonly zone: string;
    readonly now: number;
    readonly pickTab: (tab: InspectorTab) => M;
    readonly copy: (text: string) => M;
    /** The address of an event in the log's tab. */
    readonly eventHref: (seq: number) => string;
  },
) => {
  const { row, valid, events, zone } = options;
  const { tabs, first } = tabsOf(row);
  const tab = options.tab !== null && tabs.includes(options.tab) ? options.tab : first;
  const look = lookOf(row, options.timeline.state._tag === "NeedsAttention");
  const step = [...valid.resolved.main, ...valid.resolved.finally].find(
    (each) => each.step.id === row.step,
  );
  const values = valuesOf(events);
  const last = row.attempts.at(-1);
  const started = row.startedAt;
  const ended = row.endedAt;
  const end = ended ?? options.now;
  const forEach = step === undefined ? undefined : Option.getOrUndefined(step.forEach);

  const timing: ReadonlyArray<readonly [string, string]> = [
    ...(started === undefined
      ? []
      : [[row.gate === undefined ? "Started" : "Opened", clockSeconds(started, zone)] as const]),
    ...(ended === undefined ? [] : [["Ended", clockSeconds(ended, zone)] as const]),
    ...(started === undefined
      ? []
      : [
          [
            ended === undefined ? (row.gate === undefined ? "Running for" : "Waiting") : "Took",
            duration(end - started),
          ] as const,
        ]),
    ...(row.gate?.by === undefined
      ? []
      : [[row.gate.answer === "Denied" ? "Denied by" : "Approved by", row.gate.by] as const]),
    ...(last === undefined || row.forEach ? [] : [["Attempt", String(last.attempt)] as const]),
    ...(row.items === undefined
      ? []
      : [
          [
            "Items",
            `${row.items.succeeded} succeeded · ${row.items.failed} failed · ${row.items.open} running${
              row.items.total === null
                ? ""
                : ` · ${row.items.total - row.items.succeeded - row.items.failed - row.items.open} not started`
            }`,
          ] as const,
        ]),
  ];

  const source = (name: string): string => {
    const bound = step?.inputs.find((input) => input.input === name)?.binding;
    if (bound === undefined) {
      return "not bound";
    }
    switch (bound._tag) {
      case "RecipeInput":
        return `← the run's input ${bound.name}`;
      case "StepOutput":
      case "OptionalStepOutput":
        return `← ${bound.step}.${bound.output}`;
      case "ForEachItem":
        return "← one item of the list";
      case "Literal":
        return "← written in the recipe";
    }
  };

  const idempotency = (attempt: AttemptView | undefined) =>
    attempt === undefined
      ? null
      : Section(h, "Idempotency key").children(
          h.span
            .class("row gap6 minw0")
            .children(
              h.span.class("mono wrap-anywhere").children(attempt.idempotencyKey),
              CopyButton(h, "the idempotency key", options.copy(attempt.idempotencyKey)),
            ),
        );

  const body = () => {
    switch (tab) {
      case "Items": {
        const failed = row.attempts.filter((attempt) => attempt.status === "Failed");
        return [
          row.items === undefined || row.items.total === null || row.items.total === 0
            ? h.p.class("muted").children("Its list is not known yet.")
            : h.div.class("col gap6").children(
                h.span
                  .class("lane meter wide")
                  .attrs({
                    role: "img",
                    "aria-label": `${row.items.succeeded + row.items.failed} of ${row.items.total} items done`,
                  })
                  .children(
                    h.i.class("ink-succeeded").style({
                      left: "0",
                      width: `${(row.items.succeeded / row.items.total) * 100}%`,
                    }),
                    h.i.class("ink-failed").style({
                      left: `${(row.items.succeeded / row.items.total) * 100}%`,
                      width: `${(row.items.failed / row.items.total) * 100}%`,
                    }),
                  ),
                h.span
                  .class("muted small")
                  .children(`${row.items.succeeded + row.items.failed} of ${row.items.total} done`),
              ),
          failed.length === 0
            ? null
            : Section(h, `Failed · ${failed.length}`).children(
                h.dl
                  .class("kv")
                  .children(
                    failed
                      .slice(0, 50)
                      .flatMap((attempt) => [
                        h.dt.children(`item ${(attempt.item ?? 0) + 1}`),
                        h.dd.children(
                          `${attempt.error?.name ?? "failed"}, attempt ${attempt.attempt}`,
                        ),
                      ]),
                  ),
                failed.length > 50
                  ? h.span.class("muted small").children(`and ${failed.length - 50} more`)
                  : null,
              ),
          forEach === undefined
            ? null
            : Section(h, "When an item fails").children(
                h.p
                  .class("prose")
                  .children(
                    forEach.onItemFailure === "Continue"
                      ? "The other items go on: this for-each runs every item. When it ends, the step has failed and the recipe's failure path decides what follows."
                      : "No further item starts: this for-each stops at the first item that fails for good.",
                  ),
              ),
        ];
      }
      case "Input": {
        if (step === undefined) {
          return [];
        }
        // An undo is given what its block's declaration feeds it: the step's inputs or outputs.
        const undo = row.phase === "Undo" ? Option.getOrUndefined(step.undo) : undefined;
        const given =
          undo === undefined
            ? inputsOf(valid.resolved, step, values, undefined)
            : undoInputsOf(valid.resolved, step, undo, values, undefined);
        const names = Object.keys(row.block.inputs);
        return [
          names.length === 0 ? h.p.class("muted").children("This step takes no input.") : null,
          ...names.map((name) => {
            const value = Option.getOrUndefined(given[name] ?? Option.none());
            const bound =
              undo === undefined
                ? step.inputs.find((input) => input.input === name)?.binding
                : undefined;
            const fed = undo === undefined ? undefined : own(undo.inputs, name);
            return Section(h, name)
              .key(name)
              .children(
                h.span.children(
                  bound?._tag === "ForEachItem"
                    ? "each item in turn "
                    : value === undefined
                      ? "nothing yet "
                      : `${summaryOf(value)} `,
                  h.span
                    .class("muted")
                    .children(
                      undo === undefined
                        ? source(name)
                        : fed === undefined
                          ? "not fed"
                          : `← ${row.step}'s ${fed._tag === "FromInput" ? "input" : "output"} ${fed.name}`,
                    ),
                ),
                value === undefined || typeof value !== "object" ? null : Json_(h, value),
              );
          }),
        ];
      }
      case "Output": {
        const outputs = row.forEach ? undefined : values.outputs.get(row.step)?.get(undefined);
        const names = outputs === undefined ? [] : Object.keys(outputs);
        const said =
          row.phase === "Undo"
            ? "An undo gives no output."
            : outputs === undefined
              ? row.forEach
                ? "Each item's output is in its own event, in the Events tab."
                : "No output yet."
              : names.length === 0
                ? "This step gave no output."
                : null;
        return [
          said === null ? null : h.p.class("muted").children(said),
          ...(said !== null || outputs === undefined
            ? []
            : names.map((name) => {
                const value = outputs[name];
                return value === undefined
                  ? null
                  : Section(h, name)
                      .key(name)
                      .children(
                        h.span.children(summaryOf(value)),
                        typeof value === "object" ? Json_(h, value) : null,
                      );
              })),
          row.forEach ? null : idempotency(last),
        ];
      }
      case "Error": {
        const failed = row.attempts.filter((attempt) => attempt.error !== undefined);
        const latest = failed.at(-1);
        const earlier = failed.slice(0, -1);
        return [
          latest?.error === undefined
            ? null
            : Section(h, latest.error.name).children(
                h.p.class("prose").children(latest.error.message),
                Json_(h, {
                  name: latest.error.name,
                  message: latest.error.message,
                  retryable: latest.status === "FailedRetryable",
                }),
                h.span
                  .class("muted small")
                  .children(
                    `${latest.item === undefined ? "" : `item ${latest.item + 1} · `}attempt ${latest.attempt}${latest.endedAt === undefined ? "" : ` · ${clockSeconds(latest.endedAt, zone)}`}`,
                  ),
              ),
          earlier.length === 0
            ? null
            : Section(h, `Earlier failures · ${earlier.length}`).children(
                h.dl
                  .class("kv")
                  .children(
                    earlier
                      .slice(-20)
                      .flatMap((attempt) => [
                        h.dt.children(
                          `${attempt.item === undefined ? "" : `item ${attempt.item + 1}, `}attempt ${attempt.attempt}`,
                        ),
                        h.dd.children(
                          `${attempt.error?.name ?? ""}${attempt.endedAt === undefined ? "" : ` · ${clockSeconds(attempt.endedAt, zone)}`}`,
                        ),
                      ]),
                  ),
              ),
          idempotency(latest),
        ];
      }
      case "Events": {
        const own = events.filter((event) => stepOfEvent(event) === row.step);
        const from = events[0]?.at ?? 0;
        const cap = 200;
        return [
          own.length === 0 ? h.p.class("muted").children("No event yet.") : null,
          h.ul.class("plain events").children(
            own.slice(-cap).map((event) =>
              h.li.key(String(event.seq)).children(
                h.a
                  .class("evt")
                  .attr("href", options.eventHref(event.seq))
                  .children(
                    h.span.class("muted num").children(`#${event.seq}`),
                    h.span.children(event._tag),
                    h.span.class("muted num").children(offsetOf(event.at, from)),
                    h.span.class("muted ellipsis").children(detailOf(event)),
                  ),
              ),
            ),
          ),
          own.length > cap
            ? h.span.class("muted small").children(`The last ${cap} of ${own.length} are listed.`)
            : null,
        ];
      }
    }
  };

  return h.aside
    .class("insp")
    .attr("aria-label", `Step ${row.phase === "Undo" ? "undo " : ""}${row.step}`)
    .children(
      h.div
        .class("col gap6 insp-head")
        .children(
          h.div
            .class("row wrap spread")
            .children(
              h.span.class("title").children(row.phase === "Undo" ? `undo ${row.step}` : row.step),
              h.span
                .class(`row gap6 ink-${look[1]}`)
                .children(Icon(h, look[0]), h.span.children(look[2])),
            ),
          h.span
            .class("id")
            .children(
              `${row.block.id} v${row.block.version}${
                forEach === undefined
                  ? ""
                  : ` · for each item${row.items?.total === null || row.items === undefined ? "" : ` of ${row.items.total}`}`
              }`,
            ),
          h.span.class("small").children(row.block.title),
          h.dl
            .class("kv")
            .children(timing.flatMap(([k, v]) => [h.dt.children(k), h.dd.children(v)])),
        ),
      h.div
        .class("tabs")
        .attrs({ role: "tablist", "aria-label": "Step details" })
        .children(
          tabs.map((name) =>
            h.button
              .key(name)
              .class("tab")
              .attrs({
                role: "tab",
                type: "button",
                "aria-selected": name === tab ? "true" : "false",
              })
              .on("click", options.pickTab(name))
              .children(name),
          ),
        ),
      h.div
        .class("scroll col insp-body")
        .attr("role", "tabpanel")
        .children(
          body(),
          Section(h, "Declares").children(h.p.class("prose").children(declares(row.block))),
        ),
    );
};

/**
 * The row the inspector shows: the one selected, a step's undo being a row of its own, or with
 * none selected the one the run is at, or its last.
 */
export const defaultRow = (
  timeline: Timeline,
  selected: { readonly step: StepId; readonly undo: boolean } | undefined,
): TimelineRow | undefined =>
  (selected === undefined
    ? undefined
    : (timeline.rows.find(
        (row) => row.step === selected.step && (row.phase === "Undo") === selected.undo,
      ) ?? timeline.rows.find((row) => row.step === selected.step))) ??
  timeline.rows.find((row) => row.standing._tag === "Current") ??
  timeline.rows.findLast((row) => row.standing._tag === "Over") ??
  timeline.rows[0];
