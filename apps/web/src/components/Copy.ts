import { Command } from "@effect/ui";
import type { Html } from "@effect/ui/html";
import { Effect, Schema } from "effect";

/**
 * Puts a text on the clipboard. Silent: a browser that refuses, or a page with no clipboard,
 * leaves the text where it was, selectable.
 */
export class CopyText extends Command.Service<CopyText>()("app/CopyText", {
  args: { text: Schema.String },
}) {
  static readonly layer = this.toLayer(({ text }) =>
    Effect.promise(async () => {
      try {
        await globalThis.navigator?.clipboard?.writeText(text);
      } catch {
        // Refused by the browser: nothing to report.
      }
    }),
  );
}

/** The small "copy" button beside a long id or name (design decision 37). */
export const CopyButton = <M>(h: Html.H<M>, what: string, clicked: M) =>
  h.button
    .class("mini")
    .attrs({ type: "button", "aria-label": `Copy ${what}` })
    .on("click", clicked)
    .children("copy");
