import type { View } from "@effect/ui";
import type { Html } from "@effect/ui/html";
import { AlertDialog } from "@effect/ui-kit";

/**
 * A decision's dialog (design decision 17): what will happen, then the way back and the button
 * that commits. The way back has the focus when it opens, never the button that commits, and
 * Escape asks for the way back too. A press outside asks nothing.
 */
export const ConfirmDialog = <M, B extends View.Children<M>, A extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly open: boolean;
    readonly title: string;
    /** The way back, in the words of what stays as it is: "Go back", "Keep running". */
    readonly back: string;
    /** Sent by the way back and by Escape. */
    readonly closed: M;
    readonly body: B;
    /** The button that commits, if the dialog still offers one. */
    readonly action: A;
  },
) =>
  AlertDialog(h, {
    props: { open: options.open },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => options.closed,
      Settled: () => undefined,
    },
    view: (alertDialog) =>
      h.div.class("contents").children(
        alertDialog.portal(h.div.class("dialog-portal"))?.children(
          alertDialog.backdrop(h.div.class("dialog-backdrop")),
          alertDialog.viewport(h.div.class("dialog-viewport")).children(
            alertDialog.popup(h.div.class("dialog card")).children(
              alertDialog.title(h.h2.class("title")).children(options.title),
              h.div.class("col dialog-body").children(options.body),
              h.div.class("row dialog-actions").children(
                alertDialog
                  .initialFocus(alertDialog.close(h.button.class("btn tall")))
                  .attr("type", "button")
                  .children(options.back),
                options.action,
              ),
            ),
          ),
        ),
      ),
  });
