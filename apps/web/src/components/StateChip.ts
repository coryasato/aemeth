import type { RunState } from "@aemeth/core";
import { stateLabel } from "#domain/wording";
import type { Html } from "@effect/ui/html";
import { Icon } from "./icons";
import type { IconName } from "./icons";

type Tag = RunState["_tag"];

/** Each state's icon and its color's name in the tokens (design spec, "Visual system"). */
const look = {
  NotStarted: ["notStarted", "notstarted"],
  Running: ["running", "running"],
  WaitingForApproval: ["waiting", "waiting"],
  Compensating: ["undoing", "undoing"],
  Finalizing: ["finishing", "running"],
  Succeeded: ["succeeded", "succeeded"],
  Failed: ["failed", "failed"],
  Cancelled: ["cancelled", "cancelled"],
  NeedsAttention: ["attention", "attention"],
} as const satisfies Record<Tag, readonly [IconName, string]>;

/**
 * A run's state as an icon and a word in the state's color: a color, an icon and a word together
 * (decision 0013). Only waiting for approval and needs attention are boxed, being the two loud
 * states (design decision 26). A success in a list is a green tick beside plain text, so that it
 * does not read as a canceled run (design decision 58). `label` replaces the word, as a fold's
 * "3 succeeded" does.
 */
export const StateChip = <M>(h: Html.H<M>, state: Tag, label: string = stateLabel[state]) => {
  const [icon, color] = look[state];
  return h.span
    .class(`chip c-${color}`)
    .children(
      h.span.class("chip-icon").children(Icon(h, icon)),
      h.span.class("chip-label").children(label),
    );
};

/** Who did something: a person, or a service token by its `service:` name. */
export const Actor = <M>(h: Html.H<M>, actor: string | null) =>
  actor === null
    ? h.span.class("muted").children("unknown")
    : h.span
        .class("actor")
        .attr("title", actor)
        .children(
          Icon(
            h,
            actor.startsWith("service:") ? "service" : "person",
            actor.startsWith("service:") ? "Service token" : "Person",
          ),
          h.span.class("ellipsis").children(actor),
        );
