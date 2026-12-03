import { CopyButton } from "#components/Copy";
import { Icon } from "#components/icons";
import { OwnMark, OwnMarkLine, OwnNotKnown } from "#components/OwnMark";
import { ownMarksOf, ownResourcesOf } from "#domain/own";
import type { OwnKnown } from "#domain/own";
import { opSymbol } from "#domain/resources";
import type { Cell, Resource, Resources, Touched } from "#domain/resources";
import type { Timeline, TimelineRow } from "#domain/timeline";
import type { OwnResource } from "@aemeth/core";
import type { Html } from "@effect/ui/html";
import { lookOf } from "./Timeline";

const opWords = (touched: Touched): string =>
  `${opSymbol[touched.op]} ${touched.op}${touched.failed ? (touched.op === "read" ? "" : " failed") : ""}`;

const CellView = <M>(h: Html.H<M>, cell: Cell | undefined, resource: Resource, key: string) =>
  h.span
    .key(key)
    .class(
      `cell${cell?.live === true ? " live" : ""}${cell?.starts === true ? " start" : ""}${cell?.ends === true ? " end" : ""}${resource.lifetime === "Expiring" ? " dash" : ""}${cell?.open === true ? " open" : ""}`,
    )
    .children(
      (cell?.ops ?? []).map((touched, index) =>
        h.span
          .key(String(index))
          .class(
            `op${touched.failed && touched.op !== "read" ? " bad" : ""}${touched.done ? "" : " planned"}`,
          )
          .children(opWords(touched)),
      ),
    );

/**
 * A run by its resources (design decisions 38 and 74): a column for each resource the run's
 * path touches, a row for each step, and a line from the step that created a resource to the
 * step that destroyed it. A line that never closed is what the run left behind.
 */
export const ResourcesView = <M>(
  h: Html.H<M>,
  options: {
    readonly timeline: Timeline;
    readonly resources: Resources;
    readonly selected: string | undefined;
    readonly select: (key: string) => M;
    /** Aemeth's own resources, whose values carry the mark (design decision 80). */
    readonly own: OwnKnown;
  },
) => {
  const { timeline, resources } = options;
  const own = ownResourcesOf(options.own);
  const { columns } = resources;
  const attention = timeline.state._tag === "NeedsAttention";
  const grid = {
    gridTemplateColumns: `16px minmax(0, 18ch) repeat(${Math.max(1, columns.length)}, minmax(0, 1fr))`,
  };
  const rows = timeline.rows.filter((row) => resources.cells.has(row.key));
  const line = (row: TimelineRow) => {
    const look = lookOf(row, attention);
    const cells = resources.cells.get(row.key) ?? [];
    return h.div
      .key(row.key)
      .class("res")
      .style(grid)
      .children(
        h.span.class(`ink-${look[1]}`).children(Icon(h, look[0], look[2])),
        h.span
          .class("strong ellipsis")
          .children(row.phase === "Undo" ? `undo ${row.step}` : row.step),
        columns.map((resource, index) => CellView(h, cells[index], resource, resource.key)),
      );
  };
  const group = (name: string) =>
    h.div.key(`group/${name}`).class("group").children(h.span.children(name));
  const phase = (name: string, of: TimelineRow["phase"]) => {
    const found = rows.filter((row) => row.phase === of);
    return found.length === 0 ? [] : [group(name), ...found.map(line)];
  };
  if (columns.length === 0) {
    return h.div
      .class("scroll")
      .children(h.p.class("muted state-line").children("This run's path touches no resource."));
  }
  return h.div.class("scroll").children(
    OwnNotKnown(h, options.own),
    h.div
      .class("res reshead")
      .style(grid)
      .children(
        h.span,
        h.span,
        columns.map((resource) =>
          h.button
            .key(resource.key)
            .class(`reshead-cell${resource.key === options.selected ? " sel" : ""}`)
            .attrs({
              type: "button",
              "aria-current": resource.key === options.selected ? "true" : undefined,
            })
            .on("click", options.select(resource.key))
            .children(
              h.span.class("strong ellipsis").children(resource.label),
              h.span
                .class("muted small ellipsis")
                .children([resource.from, resource.kind].filter((part) => part !== "").join(" · ")),
              ownMarksOf(own, resource.value).map((mark) => OwnMark(h, mark)),
            ),
        ),
      ),
    ...phase("Main path", "Main"),
    ...phase("Undo", "Undo"),
    ...phase("Finally", "Finally"),
    timeline.ending.reached
      ? [
          group("When the run ended"),
          h.div
            .key("left")
            .class("res")
            .style(grid)
            .children(
              h.span,
              h.span.class("muted").children("what is left"),
              columns.map((resource) =>
                h.span
                  .key(resource.key)
                  .class(
                    `cell${resource.left === "destroyed" || resource.source === "Record" ? "" : " live end"}${resource.lifetime === "Expiring" ? " dash" : ""}${resource.leftOpen ? " open" : ""}`,
                  )
                  .children(
                    h.span
                      .class(`op${resource.leftOpen ? " bad" : ""}`)
                      .children(resource.left ?? ""),
                  ),
              ),
            ),
        ]
      : null,
  );
};

const lifetimeSays = {
  Temporary: "Temporary: this run must destroy it",
  Expiring: "Expires by itself",
  Durable: "Kept after the run",
} as const;

/** The selected resource, in the inspector's place: what touched it, and how to find it. */
export const ResourceInspector = <M>(
  h: Html.H<M>,
  options: {
    readonly resource: Resource;
    readonly copy: (text: string) => M;
    readonly own: ReadonlyArray<OwnResource>;
  },
) => {
  const { resource } = options;
  const marks = ownMarksOf(options.own, resource.value);
  const found =
    resource.value === undefined
      ? undefined
      : typeof resource.value === "string"
        ? resource.value
        : JSON.stringify(resource.value, null, 2);
  const created = resource.touched.find((touched) => touched.op === "create");
  return h.aside
    .class("insp")
    .attr("aria-label", `Resource ${resource.label}`)
    .children(
      h.div.class("col gap6 insp-head").children(
        h.div
          .class("row wrap spread")
          .children(
            h.span.class("title").children(resource.label),
            resource.leftOpen
              ? h.span.class("chip c-failed").children(Icon(h, "attention"), "Left open")
              : null,
          ),
        marks.map((mark) => OwnMarkLine(h, mark)),
        h.dl
          .class("kv")
          .children(
            resource.kind === "" ? [] : [h.dt.children("Kind"), h.dd.children(resource.kind)],
            resource.lifetime === undefined
              ? [h.dt.children("From"), h.dd.children(resource.from)]
              : [h.dt.children("Lifetime"), h.dd.children(lifetimeSays[resource.lifetime])],
            created === undefined
              ? []
              : [h.dt.children("Created by"), h.dd.class("mono").children(created.step)],
            resource.left === undefined ? [] : [h.dt.children("Now"), h.dd.children(resource.left)],
          ),
      ),
      h.div.class("scroll col insp-body").children(
        h.section.class("col gap6").children(
          h.h3.class("h2").children("In this run"),
          h.dl.class("kv").children(
            resource.touched.flatMap((touched, index) => [
              h.dt
                .key(`t${index}`)
                .class("mono")
                .children(touched.phase === "Undo" ? `undo ${touched.step}` : touched.step),
              h.dd
                .key(`d${index}`)
                .class(touched.failed && touched.op !== "read" ? "ink-failed" : "")
                .children(`${opWords(touched)}${touched.done ? "" : " · not yet"}`),
            ]),
          ),
        ),
        resource.leftOpen
          ? h.section
              .class("col gap6")
              .children(
                h.h3.class("h2").children("What that means"),
                h.p
                  .class("prose")
                  .children(
                    "The recipe destroys this on every path, and its checks held. The destroy itself failed, so it may still exist. That is why the run needs attention.",
                  ),
              )
          : null,
        found === undefined
          ? null
          : h.section
              .class("col gap6")
              .children(
                h.h3.class("h2").children("Find it"),
                h.pre.class("json").children(found),
                h.span.children(CopyButton(h, resource.label, options.copy(found))),
              ),
      ),
    );
};
