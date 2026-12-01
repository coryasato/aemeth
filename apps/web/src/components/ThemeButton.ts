import type { Theme } from "#domain/theme";
import { themeLabel } from "#domain/theme";
import type { Html } from "@effect/ui/html";
import { Icon } from "./icons";

/**
 * The theme switcher in a page's bar: the system's setting until a press, then light, dark and
 * the system's again. Its label says which is in use; the choice is kept between visits.
 */
export const ThemeButton = <M>(h: Html.H<M>, theme: Theme, pressed: M) =>
  h.button
    .class("iconbtn")
    .attrs({ type: "button", "aria-label": themeLabel(theme), title: themeLabel(theme) })
    .on("click", pressed)
    .children(Icon(h, "theme"));
