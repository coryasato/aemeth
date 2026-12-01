import type { RunSummary } from "@aemeth/core";
import type { ReadAttention } from "#domain/lists";
import type { Html } from "@effect/ui/html";
import { RunRow } from "./RunRow";

/** How many runs the card shows before it says how many more there are (design decision 61). */
const shownAtFirst = 5;

/** What the last line says of the runs the card does not show. */
const moreLine = (rest: ReadonlyArray<RunSummary>, capped: boolean): string => {
  const n = `${rest.length}${capped ? " or more" : ""}`;
  if (rest.every((run) => run.state === "WaitingForApproval")) {
    return `${n} more ${rest.length === 1 && !capped ? "is" : "are"} waiting for approval`;
  }
  if (rest.every((run) => run.state === "NeedsAttention")) {
    return `${n} more ${rest.length === 1 && !capped ? "needs" : "need"} attention`;
  }
  return `${n} more need you`;
};

/**
 * The runs that need someone, above the list: what needs attention first, then the longest wait,
 * as the engine orders them. Five rows, never a scroll inside it; past five a last line says how
 * many more and opens them in place (design decision 61). With none, it is not drawn. It ignores
 * the list's filters.
 */
export const NeedsYouCard = <M>(
  h: Html.H<M>,
  options: {
    readonly attention: ReadAttention;
    readonly titleOf: (run: RunSummary) => string;
    readonly hrefOf: (run: RunSummary) => string;
    readonly zone: string;
    readonly expanded: boolean;
    readonly toggle: M;
  },
) => {
  const { runs, more, at } = options.attention;
  if (runs.length === 0) {
    return null;
  }
  const shown = options.expanded ? runs : runs.slice(0, shownAtFirst);
  const rest = runs.slice(shownAtFirst);
  const total = `${runs.length}${more ? "+" : ""}`;
  return h.section
    .class("card ncard")
    .attrs({ id: "needs-you", "aria-label": "Needs you" })
    .children(
      h.div
        .class("ncard-head")
        .children(
          h.span.children("Needs you"),
          h.span.class("muted num").children(total),
          runs.length > shownAtFirst
            ? h.span
                .class("muted hint")
                .children("what needs attention first, then the longest wait")
            : null,
        ),
      shown.map((run) =>
        RunRow(h, {
          run,
          title: options.titleOf(run),
          now: at,
          zone: options.zone,
          href: options.hrefOf(run),
          selected: false,
          action: { label: run.state === "NeedsAttention" ? "Open" : "Review" },
        }),
      ),
      rest.length === 0
        ? null
        : h.div.class("ncard-foot").children(
            h.span
              .class("muted")
              .children(options.expanded ? `Showing all ${total}` : moreLine(rest, more)),
            h.button
              .class("mini")
              .attrs({ type: "button", "aria-expanded": options.expanded ? "true" : "false" })
              .on("click", options.toggle)
              .children(options.expanded ? `Collapse to ${shownAtFirst}` : `Show all ${total}`),
          ),
    );
};
