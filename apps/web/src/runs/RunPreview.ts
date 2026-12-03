import type { RecipeWithBlocks, RunEvent, RunSummary } from "@aemeth/core";
import { Icon } from "#components/icons";
import { OwnMark, OwnNotKnown } from "#components/OwnMark";
import { ownMarksOf, ownResourcesOf } from "#domain/own";
import type { OwnKnown } from "#domain/own";
import type { IconName } from "#components/icons";
import { Actor, StateChip } from "#components/StateChip";
import { previewOf } from "#domain/preview";
import type { Mark, Segment } from "#domain/preview";
import { refusalOf } from "#domain/refusal";
import type { ApiRefused } from "#domain/refusal";
import { resourcesOf, touchedLines } from "#domain/resources";
import { clockSeconds, dayLabel, dayOf, duration } from "#domain/time";
import { timelineOf } from "#domain/timeline";
import { validOf } from "#domain/valid";
import { wordsOf } from "#domain/wording";
import type { View } from "@effect/ui";
import type { Html } from "@effect/ui/html";
import { Result } from "effect";
import { AsyncResult } from "effect/reactivity";
import { tookOf } from "./RunRow";

const markIcon = {
  succeeded: "succeeded",
  failed: "failed",
  running: "running",
  waiting: "waiting",
  cancelled: "cancelled",
} as const satisfies Record<Mark, IconName>;

const Sentence = <M>(h: Html.H<M>, segments: ReadonlyArray<Segment>) =>
  h.p
    .class("prose")
    .children(
      segments.map((s) => ("code" in s ? h.strong.class("mono").children(s.code) : s.text)),
    );

const Pair = <M, C extends View.Children<M>>(h: Html.H<M>, name: string, value: C) => [
  h.dt.children(name),
  h.dd.children(value),
];

/**
 * The selected run beside the list: does it need opening? Why it ended, what it was started
 * with, its work and what it touched (design decision 62). No tabs and no event log: those are
 * its page's.
 */
export const RunPreview = <M>(
  h: Html.H<M>,
  options: {
    readonly run: RunSummary;
    readonly title: string;
    readonly events: AsyncResult.AsyncResult<ReadonlyArray<RunEvent>, ApiRefused>;
    /** The recipe the run started with: what its steps touch is read from it. */
    readonly recipe: AsyncResult.AsyncResult<RecipeWithBlocks, ApiRefused>;
    readonly now: number;
    readonly zone: string;
    readonly href: string;
    readonly close: M;
    /** Aemeth's own resources, whose values carry the mark (design decision 80). */
    readonly own: OwnKnown;
  },
) => {
  const { run } = options;
  const events = options.events;
  const body =
    events._tag === "Initial"
      ? [h.p.class("muted").children("Reading the run's log…")]
      : events._tag === "Failure"
        ? [
            h.p
              .class("prose")
              .attr("role", "alert")
              .children(wordsOf(refusalOf(events.cause)).says),
          ]
        : (() => {
            const preview = previewOf(events.value);
            if (preview._tag === "Unreadable") {
              return [
                h.p
                  .class("prose")
                  .attr("role", "alert")
                  .children(`The run's log does not replay: ${preview.reason}.`),
              ];
            }
            const main = preview.steps.filter((step) => step.phase === "Main");
            const fin = preview.steps.filter((step) => step.phase === "Finally");
            const undo = preview.steps.filter((step) => step.phase === "Undo");
            const line = (step: (typeof preview.steps)[number]) =>
              h.li
                .key(step.key)
                .class("pstep")
                .children(
                  h.span
                    .class(`ink-${step.mark}`)
                    .children(Icon(h, markIcon[step.mark], step.mark)),
                  h.span
                    .class("mono")
                    .children(step.kind === "Undo" ? `undo ${step.step}` : step.step),
                  h.span
                    .class("muted num")
                    .children(
                      step.items === null
                        ? duration(step.took)
                        : `${step.items} items · ${duration(step.took)}`,
                    ),
                );
            // What the run touched, from its recipe's path and its log, as its page's Resources
            // tab draws it. Left out while the recipe is read, or if it does not explain the log.
            const touched = AsyncResult.isSuccess(options.recipe)
              ? Result.match(validOf(options.recipe.value), {
                  onFailure: () => [],
                  onSuccess: (valid) =>
                    Result.match(timelineOf(valid, events.value), {
                      onFailure: () => [],
                      onSuccess: (timeline) =>
                        touchedLines(resourcesOf(valid, timeline, events.value)),
                    }),
                })
              : [];
            return [
              Sentence(h, preview.why),
              h.section
                .class("col gap6")
                .children(
                  h.h2.class("h2").children("Steps"),
                  h.ul
                    .class("plain")
                    .children(
                      main.map(line),
                      undo.length === 0 ? null : h.li.class("muted small").children("Undo"),
                      undo.map(line),
                      fin.length === 0 ? null : h.li.class("muted small").children("Finally"),
                      fin.map(line),
                    ),
                ),
              touched.length === 0
                ? null
                : h.section
                    .class("col gap6")
                    .children(
                      h.h2.class("h2").children("What it touched"),
                      h.dl
                        .class("kv")
                        .children(
                          touched.flatMap((line) =>
                            Pair(h, line.label, [
                              h.span.class(line.open ? "ink-failed" : "").children(line.says),
                              ...ownMarksOf(ownResourcesOf(options.own), line.value).map((mark) =>
                                OwnMark(h, mark),
                              ),
                            ]),
                          ),
                        ),
                      OwnNotKnown(h, options.own),
                    ),
              preview.inputs.length === 0
                ? null
                : h.section
                    .class("col gap6")
                    .children(
                      h.h2.class("h2").children("Inputs"),
                      h.dl
                        .class("kv")
                        .children(
                          preview.inputs.flatMap(([name, value]) =>
                            Pair(h, name, [
                              h.span.class("mono ellipsis").attr("title", value).children(value),
                            ]),
                          ),
                        ),
                    ),
            ];
          })();
  return h.aside
    .class("peek")
    .attr("aria-label", "The selected run")
    .children(
      h.div.class("peek-head").children(
        h.span.class("h2").children("Selected run"),
        h.span.class("row gap6").children(
          h.a.class("btn btn-primary small").attr("href", options.href).children("Open the run"),
          h.button
            .class("iconbtn")
            .attrs({
              type: "button",
              "aria-label": "Close the preview",
              title: "Close the preview",
            })
            .on("click", options.close)
            .children(Icon(h, "close")),
        ),
      ),
      h.div
        .class("col gap6")
        .children(
          h.div
            .class("row wrap")
            .children(
              h.span
                .class("title")
                .children(
                  options.title,
                  " ",
                  h.span.class("muted version").children(`v${run.recipe.version}`),
                ),
              StateChip(h, run.state),
            ),
          h.span.class("id").children(run.runId),
        ),
      h.dl
        .class("kv")
        .children(
          Pair(h, "Started by", [Actor(h, run.startedBy)]),
          Pair(h, "Started", [
            `${dayLabel(dayOf(run.startedAt, options.zone), options.now, options.zone)} ${clockSeconds(run.startedAt, options.zone)}`,
          ]),
          Pair(
            h,
            run.state === "WaitingForApproval"
              ? "Waiting"
              : run.state === "Running"
                ? "Running for"
                : "Took",
            [tookOf(run, options.now)],
          ),
          run.state === "NeedsAttention" && run.acknowledged !== null
            ? Pair(h, "Acknowledged", [`${run.acknowledged.by}: ${run.acknowledged.note}`])
            : null,
        ),
      body,
      events._tag === "Failure"
        ? h.p.class("muted small").children(wordsOf(refusalOf(events.cause)).next)
        : null,
    );
};
