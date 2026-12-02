import type { RunResult } from "@aemeth/core";
import { Icon } from "#components/icons";
import type { IconName } from "#components/icons";
import { duration } from "#domain/time";
import type { AttemptView, Timeline, TimelineRow } from "#domain/timeline";
import type { Html } from "@effect/ui/html";
import { scaleOf } from "./axis";
import type { Scale } from "./axis";

/** How a row reads at a glance: its icon, and its color's name in the tokens. */
type Look = readonly [icon: IconName, ink: string, label: string];

const overLook = (row: TimelineRow, outcome: string, attention: boolean): Look => {
  switch (outcome) {
    case "Succeeded":
      return ["succeeded", "succeeded", "Succeeded"];
    case "Approved":
      return ["succeeded", "succeeded", "Approved"];
    case "Denied":
      return ["failed", "failed", "Denied"];
    case "Failed":
      // A cleanup that failed is why the run needs attention.
      return row.phase !== "Main" && attention
        ? ["attention", "failed", "Failed"]
        : ["failed", "failed", "Failed"];
    default:
      return ["cancelled", "cancelled", "Canceled"];
  }
};

export const lookOf = (row: TimelineRow, attention: boolean): Look => {
  const { standing } = row;
  switch (standing._tag) {
    case "Over":
      return overLook(row, standing.outcome, attention);
    case "Current":
      return row.block.kind === "Gate"
        ? ["waiting", "waiting", "Waiting for approval"]
        : row.phase === "Undo"
          ? ["undoing", "undoing", "Undoing"]
          : ["running", "running", "Running"];
    case "Ahead":
    case "WouldRun":
    case "WouldNotRun":
      return ["notStarted", "cancelled", "Not started"];
  }
};

/** How one attempt reads. */
const attemptLook = (attempt: AttemptView): Look =>
  attempt.status === "Succeeded"
    ? ["succeeded", "succeeded", "Succeeded"]
    : attempt.status === "Open"
      ? ["running", "running", "Running"]
      : ["failed", "failed", "Failed"];

/** The latest attempt at each item of a row, in item order. */
const latestByItem = (row: TimelineRow): ReadonlyArray<AttemptView> => {
  const latest = new Map<number | undefined, AttemptView>();
  for (const attempt of row.attempts) {
    latest.set(attempt.item, attempt);
  }
  return [...latest.values()];
};

const attemptsOf = (row: TimelineRow, item: number | undefined): number =>
  row.attempts.filter((attempt) => attempt.item === item).length;

/** What a row says at its right edge: how long, how many, or why not. */
const noteOf = (row: TimelineRow, now: number): string => {
  const { standing, gate, items } = row;
  const took = row.startedAt === undefined ? "" : duration((row.endedAt ?? now) - row.startedAt);
  const count =
    items === undefined ? "" : `${items.succeeded + items.failed} of ${items.total ?? "?"}`;
  switch (standing._tag) {
    case "Over": {
      if (gate !== undefined) {
        const waited = duration((gate.answeredAt ?? now) - gate.openedAt);
        return standing.outcome === "Approved"
          ? `approved in ${waited}`
          : standing.outcome === "Denied"
            ? `denied after ${waited}`
            : `canceled after ${waited}`;
      }
      if (standing.outcome === "Failed") {
        const last = row.attempts.findLast((attempt) => attempt.status === "Failed");
        const tries = last === undefined ? 0 : attemptsOf(row, last.item);
        return items !== undefined
          ? `${items.failed} failed · ${count}`
          : tries > 1
            ? `failed, ${tries} attempts`
            : (last?.error?.name ?? "failed");
      }
      return items === undefined ? took : `${count} · ${took}`;
    }
    case "Current":
      return gate !== undefined
        ? `waiting ${duration(now - gate.openedAt)}`
        : items !== undefined
          ? count
          : (() => {
              const tries = row.attempts.length;
              return tries > 1 ? `attempt ${tries} · ${took}` : took;
            })();
    case "Ahead":
      return row.forEach ? "for each item" : "";
    case "WouldRun":
      return row.phase === "Main" ? "would run" : "would still run";
    case "WouldNotRun":
      return "would not run";
  }
};

const Lane = <M>(
  h: Html.H<M>,
  row: TimelineRow,
  scale: Scale,
  now: number,
  ink: string,
  child = false,
) => {
  const { items } = row;
  if (
    !child &&
    items !== undefined &&
    items.total !== null &&
    items.total > 0 &&
    row.startedAt !== undefined
  ) {
    const share = (n: number) => `${(n / (items.total ?? 1)) * 100}%`;
    const done = items.succeeded;
    return h.span
      .class("lane meter")
      .attr("aria-hidden", "true")
      .children(
        h.i.class("ink-succeeded").style({ left: "0", width: share(done) }),
        h.i.class("ink-failed").style({ left: share(done), width: share(items.failed) }),
        h.i
          .class("ink-running")
          .style({ left: share(done + items.failed), width: share(items.open) }),
      );
  }
  if (row.startedAt === undefined) {
    return h.span.class("lane").attr("aria-hidden", "true");
  }
  const left = scale.at(row.startedAt);
  const right = scale.at(row.endedAt ?? now);
  return h.span
    .class("lane")
    .attr("aria-hidden", "true")
    .children(
      h.i
        .class(`ink-${ink}${row.gate === undefined ? "" : " wait"}`)
        .style({ left: `${left}%`, width: `${Math.max(0, right - left)}%` }),
    );
};

const endWords = {
  Succeeded: "succeeded",
  Failed: "failed",
  Cancelled: "canceled",
  NeedsAttention: "needs attention",
} as const satisfies Record<RunResult, string>;

/**
 * A run's timeline on its time axis (design decisions 29, 36 and 37): one row a step, its bar
 * where its work sat in the run's length, a wait hatched, and under the selected row its
 * attempts or its items. While a decision is being considered, the rows it would run are marked
 * and those it would not are dimmed (design decision 81).
 */
export const TimelineView = <M>(
  h: Html.H<M>,
  options: {
    readonly timeline: Timeline;
    readonly zone: string;
    readonly now: number;
    readonly waits: "Compressed" | "ToScale";
    /** The selected row, by its key. */
    readonly selected: string | undefined;
    /** Whether a for-each's succeeded items are listed too. */
    readonly allItems: boolean;
    /** More to say on a row, by its key: what a gate was given, what is checked. */
    readonly notes: ReadonlyMap<string, string>;
    /** What is being considered, in words, while the rows are marked for it. */
    readonly marking: string | null;
    /** A second way the considered decision could end, and when. */
    readonly otherwise: { readonly result: RunResult; readonly when: string } | null;
    readonly select: (row: TimelineRow) => M;
    readonly toggleAllItems: M;
  },
) => {
  const { timeline, now } = options;
  const live = !timeline.ending.reached;
  const start = timeline.startedAt ?? now;
  const end = live ? Math.max(now, timeline.lastAt ?? now) : (timeline.lastAt ?? now);
  const scale = scaleOf(
    start,
    end,
    timeline.rows.flatMap((row) =>
      row.gate === undefined ? [] : [[row.gate.openedAt, row.gate.answeredAt ?? end] as const],
    ),
    options.waits,
    options.zone,
    live,
  );
  const attention = timeline.state._tag === "NeedsAttention";
  const attempts = timeline.rows.reduce((sum, row) => sum + row.attempts.length, 0);

  const child = (row: TimelineRow, key: string, look: Look, name: string, attempt: AttemptView) =>
    h.div
      .key(key)
      .class("wf child")
      .children(
        h.span.class(`ink-${look[1]}`).children(Icon(h, look[0], look[2])),
        h.span.class("name").children(name),
        Lane(
          h,
          { ...row, gate: undefined, startedAt: attempt.startedAt, endedAt: attempt.endedAt },
          scale,
          end,
          look[1],
          true,
        ),
        h.span
          .class("muted num note")
          .children(duration((attempt.endedAt ?? end) - attempt.startedAt)),
      );

  const children = (row: TimelineRow) => {
    if (row.forEach) {
      const items = latestByItem(row);
      const shown = items.filter((attempt) => options.allItems || attempt.status !== "Succeeded");
      const cap = 100;
      const succeeded = items.filter((attempt) => attempt.status === "Succeeded").length;
      const notStarted =
        row.items === undefined || row.items.total === null ? 0 : row.items.total - items.length;
      return [
        ...shown.slice(0, cap).map((attempt) => {
          const tries = attemptsOf(row, attempt.item);
          return child(
            row,
            `${row.key}/item/${attempt.item ?? 0}`,
            attemptLook(attempt),
            `item ${(attempt.item ?? 0) + 1}${
              attempt.status === "Failed"
                ? ` · failed${tries > 1 ? `, ${tries} attempts` : ""}`
                : attempt.status === "FailedRetryable"
                  ? " · failed, to be tried again"
                  : ""
            }`,
            attempt,
          );
        }),
        succeeded === 0 && notStarted === 0 && shown.length <= cap
          ? null
          : h.div
              .key(`${row.key}/more`)
              .class("wf child more")
              .children(
                h.span,
                h.span.class("name").children(
                  shown.length > cap ? `${shown.length - cap} more not listed · ` : null,
                  succeeded === 0
                    ? null
                    : h.button
                        .class("linklike")
                        .attr("type", "button")
                        .on("click", options.toggleAllItems)
                        .children(
                          options.allItems
                            ? `Hide the ${succeeded} that succeeded`
                            : `Show the ${succeeded} that succeeded`,
                        ),
                  notStarted === 0
                    ? null
                    : h.span
                        .class("muted")
                        .children(`${succeeded === 0 ? "" : " · "}${notStarted} not started`),
                ),
                h.span,
                h.span,
              ),
      ];
    }
    return row.attempts.length <= 1
      ? []
      : row.attempts.map((attempt, index) =>
          child(
            row,
            `${row.key}/attempt/${attempt.attempt}`,
            attemptLook(attempt),
            `attempt ${attempt.attempt}${
              attempt.status === "FailedRetryable"
                ? (() => {
                    const next = row.attempts[index + 1];
                    return next === undefined || attempt.endedAt === undefined
                      ? " · to be tried again"
                      : ` · tried again after ${duration(next.startedAt - attempt.endedAt)}`;
                  })()
                : attempt.status === "Failed"
                  ? " · failed for good"
                  : ""
            }`,
            attempt,
          ),
        );
  };

  const line = (row: TimelineRow) => {
    const look = lookOf(row, attention);
    const selected = row.key === options.selected;
    const more = options.notes.get(row.key);
    // A row that has not begun and has more to say says that, in place of "for each item".
    const base = more !== undefined && row.standing._tag === "Ahead" ? "" : noteOf(row, end);
    const note = [more, base].filter((part) => part !== undefined && part !== "").join(" · ");
    const opens = row.forEach ? row.attempts.length > 0 : row.attempts.length > 1;
    return [
      h.button
        .key(row.key)
        .class(
          `wf${selected ? " sel" : ""}${row.standing._tag === "WouldRun" ? " would" : ""}${row.standing._tag === "WouldNotRun" ? " wont" : ""}`,
        )
        .attrs({
          type: "button",
          title: `${row.block.id} v${row.block.version}`,
          "aria-current": selected ? "true" : undefined,
        })
        .on("click", options.select(row))
        .children(
          h.span.class(`ink-${look[1]}`).children(Icon(h, look[0], look[2])),
          h.span.class("name strong").children(
            opens
              ? h.span
                  .class("muted")
                  .attr("aria-hidden", "true")
                  .children(selected ? "▾ " : "▸ ")
              : null,
            row.phase === "Undo" ? `undo ${row.step}` : row.step,
          ),
          Lane(h, row, scale, end, look[1]),
          h.span
            .class(
              `num note${look[1] === "failed" ? " ink-failed" : look[1] === "waiting" ? " ink-waiting" : " muted"}`,
            )
            .children(note),
        ),
      ...(selected ? children(row) : []),
    ];
  };

  const group = (name: string, hint: string) =>
    h.div
      .key(`group/${name}`)
      .class("group")
      .children(h.span.children(name), h.span.class("muted hint").children(hint));

  const endRow = (result: RunResult, name: string, note: string) =>
    h.div
      .key(`end/${name}`)
      .class("wf would")
      .children(
        h.span
          .class(
            `ink-${result === "Succeeded" ? "succeeded" : result === "Cancelled" ? "cancelled" : "failed"}`,
          )
          .children(
            Icon(
              h,
              result === "Succeeded"
                ? "succeeded"
                : result === "Cancelled"
                  ? "cancelled"
                  : "failed",
            ),
          ),
        h.span.class("name strong").children(name),
        h.span.class("lane"),
        h.span.class("muted num note").children(note),
      );

  const main = timeline.rows.filter((row) => row.phase === "Main");
  const undo = timeline.rows.filter((row) => row.phase === "Undo");
  const after = timeline.rows.filter((row) => row.phase === "Finally");
  const ended = timeline.main;
  const mainHint =
    options.marking ??
    (ended === undefined ||
    timeline.state._tag === "Running" ||
    timeline.state._tag === "WaitingForApproval"
      ? ""
      : `ended as ${ended.result === "Cancelled" ? "canceled" : ended.result.toLowerCase()}`);
  const undoHint =
    ended === undefined || ended.result === "Succeeded"
      ? null
      : ended.result === "Failed" && ended.undo === "Skip"
        ? "skipped by the recipe"
        : undo.length === 0
          ? "nothing to undo"
          : "what succeeded, in reverse order";

  return h.div.class("scroll").children(
    h.div
      .class("wf axis")
      .attr("aria-hidden", "true")
      .children(
        h.span,
        h.span
          .class("muted")
          .children(
            `${timeline.rows.length} ${timeline.rows.length === 1 ? "step" : "steps"}${attempts > timeline.rows.length ? ` · ${attempts} attempts` : ""}`,
          ),
        h.span.class("ticks").children(scale.ticks.map((tick) => h.span.children(tick))),
        h.span,
      ),
    group("Main path", mainHint),
    main.flatMap(line),
    undoHint === null && undo.length === 0 ? null : group("Undo", undoHint ?? ""),
    undo.flatMap(line),
    after.length === 0 ? null : group("Finally", "runs however the main path ends"),
    after.flatMap(line),
    options.marking === null
      ? null
      : endRow(
          timeline.ending.result,
          `ends, ${endWords[timeline.ending.result]}`,
          options.otherwise === null ? "" : "if every step succeeds",
        ),
    options.marking === null || options.otherwise === null
      ? null
      : endRow(
          options.otherwise.result,
          `or ends, ${endWords[options.otherwise.result]}`,
          options.otherwise.when,
        ),
  );
};
