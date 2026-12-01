import { refusal } from "#domain/wording";
import type { View } from "@effect/ui";
import type { Html } from "@effect/ui/html";

/** An address that is no route of the app. */
export const NotFoundPage = <M, T extends View.Children<M>>(
  h: Html.H<M>,
  options: { readonly back: string; readonly tools: T },
) =>
  h.section
    .class("page")
    .children(
      h.div
        .class("bar")
        .children(
          h.h1.class("h1 small").children("Page not found"),
          h.span.class("grow"),
          options.tools,
        ),
      h.div
        .class("doc")
        .children(
          h.p.class("prose").children(refusal.NotFound.says),
          h.a.attr("href", options.back).children(refusal.NotFound.next),
        ),
    );
