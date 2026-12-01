import type { RunSummary } from "@aemeth/core";
import { Actor, StateChip } from "#components/StateChip";
import { stateLabel } from "#domain/wording";
import { clock, duration } from "#domain/time";
import { Html } from "@effect/ui/html";

/** A row of the run list, by its run, for the focus to be moved to. */
export const RunRowRef = Html.ref("RunRow", "a");

/** A run's id as a list shows it: its last six characters, the whole id on hover (decision 58). */
const IdTail = <M>(h: Html.H<M>, runId: string) =>
  h.span
    .class("id r-id")
    .attr("title", runId)
    .children(`…${runId.slice(-6)}`);

/** A recipe's title and version, or its id when the engine no longer has it. */
const RecipeName = <M>(h: Html.H<M>, title: string, version: number) =>
  h.span
    .class("r-recipe ellipsis")
    .children(title, " ", h.span.class("muted version").children(`v${version}`));

/**
 * How long a run took, or has taken so far: a run that is over, from its start to its end; one
 * that waits, how long it has waited (decision 0013's table); one that runs, from its start to
 * the moment the list was read.
 */
export const tookOf = (run: RunSummary, now: number): string => {
  switch (run.state) {
    case "WaitingForApproval":
      return duration(now - run.waitingSince);
    case "Running":
      return duration(now - run.startedAt);
    default:
      return duration(run.endedAt - run.startedAt);
  }
};

/** The headings over the rows. A screen reader reads each row by itself, so these are hidden. */
export const RowHead = <M>(h: Html.H<M>) =>
  h.div
    .class("qrow qhead")
    .attr("aria-hidden", "true")
    .children(
      h.span.class("r-state").children("State"),
      h.span.class("r-recipe").children("Recipe"),
      h.span.class("r-by").children("Started by"),
      h.span.class("r-started num").children("Started"),
      h.span.class("r-took num").children("Took"),
      h.span.class("r-id num").children("Run"),
    );

/**
 * One run: one line when the list is wide, two when it is narrow, as beside the open preview or
 * on a phone (design decision 63). The two layouts are one row: which shows is the stylesheet's,
 * by the width of the list.
 */
export const RunRow = <M>(
  h: Html.H<M>,
  options: {
    readonly run: RunSummary;
    readonly title: string;
    readonly now: number;
    readonly zone: string;
    readonly href: string;
    readonly selected: boolean;
    /** What the last column holds instead of the id: the "Needs you" card's button. */
    readonly action?: { readonly label: string } | undefined;
    /** Sent on a plain click, in place of following the link, while the preview is open. */
    readonly select?: M | undefined;
    /** Sent when the row takes the focus. */
    readonly focus?: M | undefined;
    /** Whether the list can move the focus here; a run is drawn once so. */
    readonly focusable?: boolean | undefined;
  },
) => {
  const { run } = options;
  const took = tookOf(run, options.now);
  const select = options.select;
  const row = h.a
    .key(run.runId)
    .class(`qrow${options.selected ? " sel" : ""}${options.action === undefined ? "" : " act"}`)
    .attrs({ href: options.href, "aria-current": options.selected ? "true" : undefined });
  return (options.focusable === true ? row.ref(RunRowRef.at(run.runId)) : row)
    .on(
      "click",
      ({ ctrl, meta, shift, alt }) =>
        select === undefined || ctrl || meta || shift || alt ? undefined : select,
      { preventDefault: true },
    )
    .on("focus", () => options.focus)
    .children(
      h.span.class("r-state").children(StateChip(h, run.state)),
      RecipeName(h, options.title, run.recipe.version),
      h.span.class("r-by muted").children(Actor(h, run.startedBy)),
      h.span.class("r-started muted num").children(clock(run.startedAt, options.zone)),
      h.span.class("r-took muted num").children(took),
      options.action === undefined
        ? IdTail(h, run.runId)
        : h.span.class("r-id r-go").children(options.action.label, " ›"),
      // The second line of the narrow layout.
      h.span
        .class("r-sub muted")
        .children(
          h.span.class(`ink-${run.state}`).children(stateLabel[run.state]),
          ` · ${run.startedBy ?? "unknown"} · ${took}`,
        ),
    );
};

/** The line that stands for a fold of successes (design decision 60), with its button. */
export const FoldRow = <M>(
  h: Html.H<M>,
  options: {
    readonly runs: ReadonlyArray<RunSummary>;
    readonly latest: RunSummary;
    readonly earliest: RunSummary;
    readonly title: string;
    readonly zone: string;
    readonly open: boolean;
    readonly toggle: M;
  },
) => {
  const { latest, earliest } = options;
  const n = options.runs.length;
  const span = `${clock(earliest.startedAt, options.zone)} to ${clock(latest.startedAt, options.zone)}`;
  return h.div.class("qrow fold").children(
    h.span.class("r-state").children(StateChip(h, "Succeeded", `${n} succeeded`)),
    h.span
      .class("r-recipe ellipsis muted")
      .children(options.title, " ", h.span.class("version").children(`v${latest.recipe.version}`)),
    h.span.class("r-by muted").children(Actor(h, latest.startedBy)),
    h.span.class("r-span muted num").children(span),
    h.span.class("r-id r-act").children(
      h.button
        .class("mini")
        .attrs({ type: "button", "aria-expanded": options.open ? "true" : "false" })
        .on("click", options.toggle)
        // Its own keys, so that the list's do not take Enter and Space from it.
        .on("keydown", () => undefined)
        .children(options.open ? `hide ${n}` : `show ${n}`),
    ),
    h.span.class("r-sub muted").children(`${n} succeeded · ${latest.startedBy ?? "unknown"}`),
  );
};
