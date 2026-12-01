import type { View } from "@effect/ui";
import type { Html } from "@effect/ui/html";
import { Actor } from "./StateChip";
import { Icon, Seal } from "./icons";
import type { IconName } from "./icons";

/** The destinations of the navigation; `null` on a page that is none of them. */
export type Section = "Runs" | "Recipes" | null;

/** The places the navigation links to, printed by the caller from its routes. */
export type ShellLinks = {
  readonly runs: string;
  readonly needs: string;
  readonly recipes: string;
  /** The page that is open, with the start panel opened over it (design decision 83). */
  readonly start: string;
};

const NavLink = <M>(
  h: Html.H<M>,
  options: {
    readonly name: string;
    readonly icon: IconName;
    readonly href: string;
    readonly current: boolean;
    readonly folded: boolean;
    readonly count?: number | undefined;
  },
) =>
  h.a
    .class(`nav${options.folded ? " ic" : ""}`)
    .attrs({
      href: options.href,
      "aria-current": options.current ? "page" : undefined,
      title: options.folded ? options.name : undefined,
    })
    .children(
      h.span
        .class("nav-icon")
        .children(Icon(h, options.icon, options.folded ? options.name : undefined)),
      options.folded ? null : h.span.class("nav-name").children(options.name),
      options.count === undefined || options.count === 0
        ? null
        : h.span
            .class("count")
            .attr(
              "aria-label",
              `${options.count} ${options.count === 1 ? "run needs" : "runs need"} you`,
            )
            .children(String(options.count)),
    );

/**
 * The app's frame: the navigation, the same on every page, and the page beside it, which fills
 * the window (design decisions 32, 56 and 57). The navigation folds to a strip of icons; the
 * current page is marked by a fill, its icon in the seal's gold, and a bar on the edge where the
 * navigation meets the page.
 */
export const Shell = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly section: Section;
    readonly links: ShellLinks;
    readonly folded: boolean;
    /** How many runs need someone, or `undefined` while it is not known. */
    readonly needs: number | undefined;
    /** Who is signed in, or `null` while it is not known. */
    readonly me: string | null;
    readonly toggleFold: M;
    readonly children: C;
  },
) => {
  const { folded } = options;
  return h.div.class(`app${folded ? " strip" : ""}`).children(
    h.aside
      .class("side")
      .attr("aria-label", "Aemeth")
      .children(
        h.a
          .class("brand")
          .attrs({ href: options.links.runs, title: "Aemeth" })
          .children(Seal(h, 22), folded ? null : h.span.children("Aemeth")),
        h.a
          .class(`btn btn-primary start${folded ? " ic" : ""}`)
          .attrs({ href: options.links.start, title: folded ? "Start a run" : undefined })
          .children(
            Icon(h, "plus", folded ? "Start a run" : undefined),
            folded ? null : h.span.class("btn-label").children("Start a run"),
          ),
        h.nav
          .class("col navlist")
          .attr("aria-label", "Main")
          .children(
            NavLink(h, {
              name: "Needs you",
              icon: "needs",
              href: options.links.needs,
              current: false,
              folded,
              count: options.needs,
            }),
            NavLink(h, {
              name: "Runs",
              icon: "runs",
              href: options.links.runs,
              current: options.section === "Runs",
              folded,
            }),
            NavLink(h, {
              name: "Recipes",
              icon: "recipes",
              href: options.links.recipes,
              current: options.section === "Recipes",
              folded,
            }),
          ),
        h.div.class("sidefoot").children(
          h.span
            .class("muted who")
            .children(
              options.me === null
                ? null
                : folded
                  ? Icon(h, "person", options.me)
                  : Actor(h, options.me),
            ),
          h.button
            .class("iconbtn")
            .attrs({
              type: "button",
              "aria-label": folded ? "Expand the navigation" : "Collapse the navigation",
              title: folded ? "Expand the navigation" : "Collapse the navigation",
            })
            .on("click", options.toggleFold)
            .children(Icon(h, folded ? "unfold" : "fold")),
        ),
      ),
    h.div.class("main").children(options.children),
  );
};
