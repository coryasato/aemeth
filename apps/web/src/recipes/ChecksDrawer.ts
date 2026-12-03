import { Icon } from "#components/icons";
import { Words } from "#components/Sentence";
import type { Checked } from "#domain/checks";
import type { Check } from "#domain/spine";
import type { Html } from "@effect/ui/html";
import { RecipeEditorMessage as Message } from "./editorModel";
import type { RecipeEditorMessage } from "./editorModel";

type H = Html.H<RecipeEditorMessage>;

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const stageWords = {
  Size: "the recipe is too large",
  Structure: "its structure has problems",
  Cycle: "its steps loop",
  Wiring: "the wiring has problems",
  TooManyPaths: "it has too many paths",
} as const;

/** A check that holds, as the drawer lists it. */
const holdingRow = (h: H, check: Check, index: number, ran: boolean) =>
  h.div
    .key(`hold/${index}/${check.rule}`)
    .class("prob")
    .children(
      ran
        ? h.span.class("ink-succeeded row").children(Icon(h, "succeeded", "Holds"))
        : h.span.class("muted row").children(Icon(h, "notStarted", "Not run")),
      h.span
        .class(`col gap2 ${ran ? "" : "muted"}`)
        .children(
          h.span
            .class("row gap6")
            .children(
              h.span.class("strong").children(check.rule),
              h.span.class("muted small").children(check.alwaysOn ? "always on" : "this recipe"),
            ),
          h.span.class("prose").children(Words(h, check.says)),
        ),
      h.span,
    );

/**
 * The checks in the editor's drawer (design decisions 49 and 69; the boards "a check fails" and
 * "wrong wiring"): the stage the validator reached, a row per problem or per failing rule with
 * the count of its paths, and the checks that hold. A failing rule's shortest path can be lit on
 * the cards; a problem before the invariants goes to its step. With a problem before them, the
 * checks have not run, and none is marked as holding.
 */
export const ChecksDrawer = (
  h: H,
  options: {
    readonly checked: Checked;
    readonly shown: string | null;
    /**
     * Whether the steps are drawn on the spine, where a path is lit and a step is edited. A draft
     * that is read-only here has neither, so its rows have no "Show path" and no "Go to".
     */
    readonly onSpine: boolean;
  },
) => {
  const { checked, shown, onSpine } = options;
  // A rule can fail with more than one message: what fails is counted by checks, as what holds is.
  const failing = checked._tag === "Fails" ? new Set(checked.rows.map((row) => row.rule)).size : 0;
  const summary =
    checked._tag === "Holds"
      ? h.span
          .class("row gap6 ink-succeeded")
          .children(
            Icon(h, "succeeded"),
            count(checked.checks.length, "check holds", "checks hold"),
          )
      : checked._tag === "Fails"
        ? h.span
            .class("row gap6")
            .children(
              h.span.class("row gap6 bad-text").children(Icon(h, "failed"), `${failing} fail`),
              h.span.class("muted").children(`${checked.holding.length} hold`),
            )
        : h.span
            .class("row gap6 bad-text")
            .children(
              Icon(h, "failed"),
              checked.stage === "Wiring"
                ? count(checked.rows.length, "problem with the wiring", "problems with the wiring")
                : count(checked.rows.length, "problem", "problems"),
            );

  const body =
    checked._tag === "Holds"
      ? checked.checks.map((check, index) => holdingRow(h, check, index, true))
      : checked._tag === "Fails"
        ? [
            ...checked.rows.map((row) => {
              const on = row.key === shown;
              return h.div
                .key(`fail/${row.key}`)
                .class(`prob ${on ? "sel" : ""}`)
                .children(
                  h.span.class("bad-text row").children(Icon(h, "failed", "Fails")),
                  h.span
                    .class("col gap2")
                    .children(
                      h.span
                        .class("row gap6 wrap")
                        .children(
                          h.span.class("strong").children(row.rule),
                          h.span
                            .class("muted small")
                            .children(
                              `${row.alwaysOn ? "always on" : "this recipe"} · ${count(row.count, "path", "paths")}`,
                            ),
                        ),
                      h.span
                        .class("prose")
                        .children(`${row.message[0]?.toUpperCase() ?? ""}${row.message.slice(1)}.`),
                      row.culprit === undefined
                        ? null
                        : h.span.class("prose muted").children(`Marked on ${row.culprit}.`),
                    ),
                  h.span.children(
                    !onSpine
                      ? null
                      : h.button
                          .class("mini")
                          .attrs({
                            type: "button",
                            "aria-pressed": on ? "true" : "false",
                            "aria-label": `${on ? "Showing" : "Show"} the path of ${row.rule}`,
                          })
                          .on("click", Message.ClickedShowPath({ key: row.key }))
                          .children(on ? "Showing path" : "Show path"),
                  ),
                );
            }),
            ...checked.holding.map((check, index) => holdingRow(h, check, index, true)),
          ]
        : [
            ...checked.rows.map((row) =>
              h.div
                .key(`problem/${row.key}`)
                .class("prob")
                .children(
                  h.span.class("bad-text row").children(Icon(h, "failed", "A problem")),
                  h.span
                    .class("col gap2")
                    .children(
                      h.span
                        .class("row gap6 wrap")
                        .children(
                          h.span.class("strong").children(row.title),
                          row.at === null
                            ? null
                            : h.span
                                .class("muted small")
                                .children(
                                  row.at.input === null
                                    ? row.at.step
                                    : `${row.at.step} · ${row.at.input}`,
                                ),
                        ),
                      h.span.class("prose").children(row.says),
                      row.hint === "" ? null : h.span.class("prose muted").children(row.hint),
                    ),
                  h.span.children(
                    row.at === null || !onSpine
                      ? null
                      : h.button
                          .class("mini")
                          .attr("type", "button")
                          .on(
                            "click",
                            Message.ClickedGoTo({ step: row.at.step, input: row.at.input }),
                          )
                          .children(row.at.input === null ? "Go to step" : "Go to input"),
                  ),
                ),
            ),
            h.div
              .key("not-run")
              .class("prob")
              .attr("role", "note")
              .children(
                h.span.class("muted row").children(Icon(h, "notStarted")),
                h.span
                  .class("prose muted")
                  .children(
                    `The ${count(checked.checks, "check has", "checks have")} not run, since ${stageWords[checked.stage]}. The paths are walked once ${checked.stage === "Wiring" ? "the wiring is right: a path through steps that do not fit together means nothing" : "that is put right"}.`,
                  ),
                h.span,
              ),
          ];

  return h.aside
    .class("insp checksdrawer")
    .attr("aria-label", "Checks")
    .children(
      h.div
        .class("row between insp-head")
        .children(
          h.span.class("row gap6").children(h.h2.class("h2").children("Checks"), summary),
          h.button
            .class("iconbtn")
            .attrs({ type: "button", "aria-label": "Close the checks", title: "Close the checks" })
            .on("click", Message.ClickedChecks())
            .children(Icon(h, "close")),
        ),
      h.div.class("scroll col insp-body").children(...body),
      h.div
        .class("insp-foot muted small")
        .children("Checked as you edit, and again by the engine when you publish."),
    );
};
