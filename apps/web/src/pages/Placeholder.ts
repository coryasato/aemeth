import type { View } from "@effect/ui";
import type { Html } from "@effect/ui/html";

/** A page of M3 that a later part builds: its name, what it will show, and the way back. */
export const Placeholder = <M, T extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly title: string;
    readonly says: string;
    readonly back: string;
    readonly tools: T;
  },
) =>
  h.section
    .class("page")
    .children(
      h.div
        .class("bar")
        .children(
          h.h1.class("h1 small").children(options.title),
          h.span.class("grow"),
          options.tools,
        ),
      h.div
        .class("doc")
        .children(
          h.p.class("prose").children(options.says),
          h.a.attr("href", options.back).children("Back to the runs"),
        ),
    );
