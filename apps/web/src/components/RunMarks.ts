import type { RunSummary } from "@aemeth/core";
import { Icon } from "#components/icons";
import type { IconName } from "#components/icons";
import { clock, dayLabel, dayOf } from "#domain/time";
import { stateLabel } from "#domain/wording";
import type { Html } from "@effect/ui/html";
import { AppRoute } from "../routes";

const runIcon = {
  Running: ["running", "running"],
  WaitingForApproval: ["waiting", "waiting"],
  Succeeded: ["succeeded", "succeeded"],
  Failed: ["failed", "failed"],
  Cancelled: ["cancelled", "cancelled"],
  NeedsAttention: ["attention", "failed"],
} as const satisfies Record<RunSummary["state"], readonly [IconName, string]>;

/** "today at 11:30", "yesterday at 18:30", "Nov 26 at 19:41". */
export const dayAndTime = (at: number, now: number, zone: string): string => {
  const day = dayLabel(dayOf(at, zone), now, zone);
  return `${day === "Today" || day === "Yesterday" ? day.toLowerCase() : day} at ${clock(at, zone)}`;
};

/** A recipe's last runs as marks, newest first, each a link to its run (design decision 45). */
export const RunMarks = <M>(
  h: Html.H<M>,
  options: { readonly runs: ReadonlyArray<RunSummary>; readonly at: number; readonly zone: string },
) =>
  h.div.class("marks").children(
    ...options.runs.map((run) => {
      const [icon, ink] = runIcon[run.state];
      const label = `${stateLabel[run.state]}, ${dayAndTime(run.startedAt, options.at, options.zone)}`;
      return h.a
        .key(run.runId)
        .class(`ink-${ink}`)
        .attrs({ href: AppRoute.Run.href({ params: { runId: run.runId } }), title: label })
        .children(Icon(h, icon, label));
    }),
  );

/** "4 of the last 6 succeeded · 1 still going": a run that has not ended has not failed. */
export const tallyOf = (runs: ReadonlyArray<RunSummary>): string => {
  const going = runs.filter(
    (run) => run.state === "Running" || run.state === "WaitingForApproval",
  ).length;
  const ended = runs.length - going;
  const succeeded = runs.filter((run) => run.state === "Succeeded").length;
  return [
    ended === 0 ? "" : `${succeeded} of the last ${ended} succeeded`,
    going === 0 ? "" : `${going} still going`,
  ]
    .filter((part) => part !== "")
    .join(" · ");
};
