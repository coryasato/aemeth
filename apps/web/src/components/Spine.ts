import type { ListShape, Outcome, StepId } from "@aemeth/core";
import { itemsOf } from "#domain/editor";
import type { ListKey } from "#domain/editor";
import { touchesOf } from "#domain/spine";
import type { PathMarks } from "#domain/spine";
import { cancelKey } from "@aemeth/spine";
import type { Box, Card, SpineLayout, Terminal, WayTarget } from "@aemeth/spine";
import type { View } from "@effect/ui";
import type { Html } from "@effect/ui/html";
import { SortableList } from "@effect/ui-kit";
import { Icon } from "./icons";

/**
 * What makes the spine the editor (M4 Part D, decision 13). The cards become two kinds of list
 * whose order the editor owns: the main path with `finally` as one, so a card crosses the
 * divider, and each failure path as its own. Every card has a grip, a button that moves it by
 * dragging or from the keyboard, and its name is a button that selects it.
 */
export type SpineEdit<M, P extends View.Children<M>> = {
  readonly shape: ListShape;
  readonly selected: StepId | null;
  /** The steps that give the selected one a value. */
  readonly makers: ReadonlySet<StepId>;
  /** A card was pressed: its step is to be selected. */
  readonly select: (step: StepId) => M;
  /** The card at `from` of a list is to end up at `to`. */
  readonly moved: (list: ListKey, from: number, to: number) => M;
  readonly add: (section: "Main" | "Finally") => M;
  /** The picker that adds a step, drawn under a section's "+ Add a step" ("Main", "Finally") or under a step's card. */
  readonly adding: {
    readonly under: string;
    readonly picker: P;
  } | null;
};

const headWords = {
  Main: ["Main path", ""],
  Finally: ["Finally", "always runs, after any ending, in this order"],
  Unreached: ["Nothing leads here", "unreachable, by the checks"],
} as const;

const px = (n: number): string => `${n}px`;

/** The parts the kit's sortable list gives its view. */
type SortableParts = Parameters<Parameters<typeof SortableList>[1]["view"]>[0];

const at = (box: Box) => ({
  left: px(box.x),
  top: px(box.y),
  width: px(box.width),
  height: px(box.height),
});

const when = {
  Succeeded: "If it succeeds",
  Failed: "If it fails",
  Approved: "If it is approved",
  Denied: "If it is denied",
} as const satisfies Record<Outcome, string>;

const stateClass = {
  Plain: "",
  Done: "",
  Reached: "sel",
  Next: "same",
  Ahead: "same",
  StopsHere: "here",
  NotReached: "dim",
} as const;

const endIcon = { Succeeded: "succeeded", Failed: "failed", Cancelled: "cancelled" } as const;

/**
 * The spine (design decisions 67, 68 and 77): a recipe's steps as cards on one line, each
 * step's way out in a lane on the right, every ending as a terminal, and `finally` under its
 * divider. Read-only here; M4 makes it the editor.
 *
 * Every position and size is the layout's (`@aemeth/spine`): this only draws. Underneath it is
 * an ordered list of the steps, each with its ways out in words, which is what a screen reader
 * and the keyboard get; the lines, the labels on them and the terminals are decoration over it.
 *
 * `marks` is a path being shown or stepped through: it is lit by brightness, and red is kept for
 * where it fails (design decision 73).
 */
export const Spine = <M, P extends View.Children<M> = readonly []>(
  h: Html.H<M>,
  options: {
    readonly layout: SpineLayout;
    readonly marks: PathMarks | null;
    readonly edit?: SpineEdit<M, P> | undefined;
  },
) => {
  const { layout, marks, edit } = options;
  const taken = (key: string): string =>
    marks === null ? "" : marks.ways.has(key) ? "lit" : "dim";

  /** Where a way leads, in words. */
  const leadsTo = (to: WayTarget): string => {
    if (to._tag === "Card") {
      return `goes on to ${to.step}`;
    }
    if (to._tag === "Join") {
      return `goes to ${layout.joins.find((each) => each.key === to.key)?.to ?? "another step"}`;
    }
    const end = layout.terminals.find((each) => each.key === to.key);
    return end === undefined ? "ends" : `${end.text}${end.sub === "" ? "" : `, then ${end.sub}`}`;
  };

  const terminalLit = (terminal: Terminal): string => {
    if (marks === null) {
      return "";
    }
    const reached =
      terminal.key === cancelKey
        ? marks.canceled
        : !marks.canceled &&
          layout.ways.some(
            (way) =>
              marks.ways.has(way.key) && way.to._tag === "Terminal" && way.to.key === terminal.key,
          );
    return reached ? "lit" : "dim";
  };

  const cardView = (card: Card, sortable?: SortableParts) => {
    const mark = marks?.cards.get(card.step);
    const selected = edit?.selected === card.step;
    const gate = card.block?.kind === "Gate";
    const ways = layout.ways.filter((way) => way.from === card.step);
    const li =
      sortable === undefined
        ? h.li.key(card.step)
        : sortable.item({ element: h.li, id: card.step });
    return li
      .class(
        `scard ${gate ? "gate" : ""} ${card.use.forEach === undefined ? "" : "each"} ${mark === undefined ? "" : stateClass[mark.state]} ${selected ? "sel" : ""} ${edit?.makers.has(card.step) === true ? "maker" : ""} ${edit === undefined ? "" : `editable ${card.place === "Lane" ? "in-lane" : ""}`}`,
      )
      .attr("aria-current", mark?.state === "Reached" ? "step" : selected ? "true" : undefined)
      .style(at(card))
      .children(
        h.div
          .class("scard-main")
          .style({ height: px(card.base - 2) })
          .children(
            sortable === undefined
              ? null
              : sortable
                  .handle({ element: h.button, id: card.step })
                  .class("sgrip")
                  .attrs({
                    "aria-label": `Move ${card.step}`,
                    title: "Move: drag, or press Enter and use the arrows",
                  })
                  .children("⋮⋮"),
            h.span.class("muted num").children(String(card.number)),
            h.span.class("col minw0").children(
              h.span
                .class("snm")
                .children(
                  edit === undefined
                    ? h.span.class("ellipsis").children(card.step)
                    : h.button
                        .class("ellipsis slink")
                        .attr("type", "button")
                        .on("click", edit.select(card.step))
                        .children(card.step),
                  gate ? h.span.class("badge").children("gate") : null,
                  card.use.forEach === undefined
                    ? null
                    : h.span.class("badge").children("for each"),
                  card.place === "Lane" && card.from > 1
                    ? h.span
                        .class("muted small")
                        .attr("title", `${card.from} steps lead here when they fail or are denied`)
                        .children(`← ${card.from} steps`)
                    : null,
                ),
              h.span
                .class("sds")
                .attr(
                  "title",
                  `${card.block?.title ?? ""} · ${card.use.block} v${card.use.version}`,
                )
                .children(
                  h.span
                    .class("stitle")
                    .children(card.block?.title ?? "A block this page was not given"),
                  ` · ${card.use.block} v${card.use.version}`,
                ),
            ),
            h.span
              .class("sfx")
              .children(
                touchesOf(card.use, card.block).map((line, index) =>
                  h.span.key(String(index)).class("ellipsis").children(line),
                ),
              ),
          ),
        card.note.length === 0
          ? null
          : h.div
              .class("sx")
              .children(card.note.map((line, index) => h.span.key(String(index)).children(line))),
        h.span
          .class("visually-hidden")
          .children(ways.map((way) => `${when[way.outcome]}: ${leadsTo(way.to)}. `).join("")),
      );
  };

  /** One of the editor's lists: its cards, in the list's order, with the words of a move. */
  const sortableList = (list: ListKey, label: string) => {
    if (edit === undefined) {
      return null;
    }
    const items = itemsOf(edit.shape, list).filter((step) =>
      layout.cards.some((card) => card.step === step),
    );
    return SortableList(h, {
      // A step may be named `main`: the two kinds of key cannot be the same.
      key: list._tag === "Main" ? "main" : `path/${list.head}`,
      props: { items },
      onEmit: ({ from, to }) => edit.moved(list, from, to),
      view: (sortable) => {
        const said = sortable.announcement;
        return h.div.class("contents").children(
          sortable
            .list(h.ol)
            .class("spine-steps")
            .attr("aria-label", label)
            .children(
              items.flatMap((step) => {
                const card = layout.cards.find((each) => each.step === step);
                return card === undefined ? [] : [cardView(card, sortable)];
              }),
            ),
          sortable
            .status(h.span)
            .class("visually-hidden")
            .children(
              said === undefined
                ? ""
                : said._tag === "PickedUp"
                  ? `${said.id} picked up, at ${said.position} of ${said.count}. Arrows move it, Enter drops it, Escape puts it back.`
                  : said._tag === "Moved"
                    ? `${said.id} would be ${said.position} of ${said.count}.`
                    : said._tag === "Dropped"
                      ? `${said.id} is now ${said.position} of ${said.count}.`
                      : `${said.id} was put back.`,
            ),
        );
      },
    });
  };

  /** The picker that adds a step, under what it was opened from. */
  const pickerView = () => {
    const adding = edit?.adding;
    if (adding === null || adding === undefined) {
      return null;
    }
    const under =
      layout.adds.find((add) => add.section === adding.under) ??
      layout.cards.find((card) => card.step === adding.under);
    return under === undefined
      ? null
      : h.div
          .key("adding")
          .class("sadding")
          .style({ left: px(under.x), top: px(under.y + under.height + 4) })
          .children(adding.picker);
  };

  return h.div
    .class(`spine ${marks === null ? "" : "marked"} ${edit === undefined ? "" : "editing"}`)
    .style({ width: px(layout.width), height: px(layout.height) })
    .children(
      h.svg
        .class("spine-lines")
        .attrs({
          viewBox: `0 0 ${layout.width} ${layout.height}`,
          width: String(layout.width),
          height: String(layout.height),
          "aria-hidden": "true",
        })
        .children(
          layout.rails.map((line, index) =>
            h.path
              .key(`rail/${index}`)
              .class("rail-line")
              .attr("d", `M${line.x1} ${line.y1}L${line.x2} ${line.y2}`),
          ),
          layout.divider === undefined
            ? null
            : h.path
                .class("divide")
                .attr(
                  "d",
                  `M${layout.divider.x1} ${layout.divider.y1}L${layout.divider.x2} ${layout.divider.y2}`,
                ),
          // The ways a shown path takes are drawn last, over those it does not.
          layout.ways
            .toSorted((a, b) => Number(taken(a.key) === "lit") - Number(taken(b.key) === "lit"))
            .map((way) =>
              h.g
                .key(way.key)
                .class(`way ${way.explicit ? "" : "dash"} ${taken(way.key)}`)
                .children(
                  way.lines.length === 0
                    ? null
                    : h.path.attr(
                        "d",
                        way.lines
                          .map((line) => `M${line.x1} ${line.y1}L${line.x2} ${line.y2}`)
                          .join(""),
                      ),
                  way.tip === undefined
                    ? null
                    : h.path.class("tip").attr("d", `M${way.tip.x} ${way.tip.y}l-7 -4v8z`),
                ),
            ),
        ),
      layout.ways.map((way) =>
        way.label === undefined
          ? null
          : h.span
              .key(`label/${way.key}`)
              .class(`way-label ${taken(way.key)}`)
              .attr("aria-hidden", "true")
              .style({ left: px(way.label.x), top: px(way.label.y - 14) })
              .children(way.label.text),
      ),
      layout.heads.map((head) =>
        h.div
          .key(`head/${head.section}`)
          .class("shead")
          .style(at(head))
          .children(
            h.span.children(headWords[head.section][0]),
            headWords[head.section][1] === ""
              ? null
              : h.span.class("muted regular").children(headWords[head.section][1]),
          ),
      ),
      edit === undefined
        ? h.ol
            .class("spine-steps")
            .attr("aria-label", "Steps")
            .children(layout.cards.map((card) => cardView(card)))
        : [
            sortableList({ _tag: "Main" }, "Steps"),
            ...edit.shape.failurePaths.map((path) =>
              sortableList(
                { _tag: "Path", head: path.steps[0] },
                `Failure path at ${path.steps[0]}`,
              ),
            ),
            ...layout.adds.map((add) =>
              h.div
                .key(`add/${add.section}`)
                .class("sadd")
                .style(at(add))
                .children(
                  h.button
                    .class("mini")
                    .attrs({
                      type: "button",
                      "aria-expanded": edit.adding?.under === add.section ? "true" : "false",
                    })
                    .on("click", edit.add(add.section))
                    .children(
                      add.section === "Main"
                        ? "+ Add a step to the main path"
                        : "+ Add a step to Finally",
                    ),
                ),
            ),
            pickerView(),
          ],
      layout.terminals.map((terminal) =>
        h.span
          .key(`end/${terminal.key}`)
          .class(`sterm r-${terminal.ending.result.toLowerCase()} ${terminalLit(terminal)}`)
          .attr("aria-hidden", "true")
          .style(at(terminal))
          .children(
            h.span.class("sterm-icon").children(Icon(h, endIcon[terminal.ending.result])),
            h.span
              .class("sterm-text")
              .children(
                terminal.text,
                terminal.sub === ""
                  ? null
                  : h.span.class("sterm-sub").children(` · ${terminal.sub}`),
              ),
          ),
      ),
      layout.joins.map((join) =>
        h.span
          .key(`join/${join.key}`)
          .class(`sterm ${taken(join.key)}`)
          .attr("aria-hidden", "true")
          .style(at(join))
          .children(join.text),
      ),
    );
};
