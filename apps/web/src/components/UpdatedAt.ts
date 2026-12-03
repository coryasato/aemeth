import { ago, clockSeconds } from "#domain/time";
import { Subscription, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Clock, Effect, Schema, Stream } from "effect";

const UpdatedAtMessage = UiSchema.TaggedEnum({ Ticked: { now: Schema.Finite } });

/**
 * "Last updated 3 s ago": when a list was read, as an age. A component of its own, so that the
 * clock it reads every second redraws these few words and not the list.
 */
export const UpdatedAt = Html.component({
  name: "UpdatedAt",
  props: Schema.Struct({
    at: Schema.Finite,
    timeZone: Schema.String,
    /** What happened then, if not a read: "Saved". */
    label: Schema.optional(Schema.String),
  }),
  /** The clock's last reading: what the age is measured to. */
  model: Schema.Struct({ now: Schema.Finite }),
  message: UpdatedAtMessage,
}).make({
  init: ($) => ({ now: $.props.at }),
  update: { Ticked: ($, { now }) => $.evolve({ now }) },
  subscriptions: () => [
    Subscription.make(
      "clock",
      Stream.tick("1 second").pipe(
        Stream.mapEffect(() =>
          Effect.map(Clock.currentTimeMillis, (now) => UpdatedAtMessage.Ticked({ now })),
        ),
      ),
    ),
  ],
  view: (h, model) =>
    h.span
      .class("muted small")
      .attr("title", clockSeconds(h.props.at, h.props.timeZone))
      .children(
        `${h.props.label ?? "Last updated"} ${ago(h.props.at, Math.max(model.now, h.props.at), h.props.timeZone)}`,
      ),
});
