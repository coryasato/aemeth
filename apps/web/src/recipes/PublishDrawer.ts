import type { Changes, Recipe } from "@aemeth/core";
import { Icon } from "#components/icons";
import type { ChangeLine } from "#domain/changes";
import { changeLinesOf, touchWords } from "#domain/changes";
import { plural } from "#domain/preview";
import { wordsOf } from "#domain/wording";
import { Component, Mount } from "@effect/ui";
import type { Html } from "@effect/ui/html";
import { Effect } from "effect";
import type { Finish } from "./editorModel";
import { RecipeEditorMessage as Message } from "./editorModel";
import type { RecipeEditorMessage } from "./editorModel";

type H = Html.H<RecipeEditorMessage>;

/**
 * Puts the focus on an element when it is drawn: the publish drawer's way back, so that the
 * drawer opens with the safe button in focus (the board "publishing"), as a dialog does.
 */
const FocusOnMount = Mount.make("FocusOnMount", {}, (node: HTMLElement) =>
  Effect.sync(() => node.focus()).pipe(Effect.as(Component.noop)),
);

/** One line of what changed, as the drawer and the line under the tabs list them. */
export const changeRow = (h: H, line: ChangeLine) =>
  h.div
    .key(line.key)
    .class("planline changeline")
    .children(
      h.span.class("sym").attr("aria-hidden", "true").children(line.sym),
      h.span
        .class("strong")
        .children(
          h.span
            .class("visually-hidden")
            .children(line.sym === "+" ? "Added: " : line.sym === "−" ? "Removed: " : "Changed: "),
          line.what,
        ),
      h.span.class("muted small minw0").children(line.detail),
    );

/** A line the checks say: holds, or not. */
const verdict = (h: H, holds: boolean, says: string) =>
  h.div
    .class("verdict")
    .children(
      holds
        ? h.span.class("ink-succeeded row").children(Icon(h, "succeeded", "Holds"))
        : h.span.class("ink-failed row").children(Icon(h, "failed", "Does not hold")),
      h.span.class("prose").children(says),
    );

/**
 * The publish drawer (design decision 52; the board "publishing"): what will be published,
 * every check removed named, what a run of it would newly touch, then the way back, which has
 * the focus, and "Publish". It is open only over a draft that holds and is saved, and the draft
 * is not edited while it is.
 */
export const PublishDrawer = (
  h: H,
  options: {
    readonly draft: Recipe;
    readonly published: Recipe | null;
    readonly changes: Changes | null;
    readonly checks: { readonly count: number; readonly paths: number };
    readonly finish: Finish;
  },
) => {
  const { changes, checks, draft, finish, published } = options;
  const next = `v${draft.version}`;
  const lines =
    published === null || changes === null ? [] : changeLinesOf(changes, published, draft);
  const removed = changes?.checks.removed ?? [];
  const refusal = finish._tag === "PublishFailed" ? finish.refusal : undefined;
  const publishing = finish._tag === "Publishing";
  // Only a publish the engine did not answer is worth sending again as it is.
  const retry =
    refusal === undefined ||
    refusal.error === "Unreachable" ||
    refusal.error === "IndexUnavailable";
  return h.aside
    .class("insp publishdrawer")
    .attrs({
      "aria-label": `Publish version ${draft.version}?`,
      "aria-busy": publishing ? "true" : "false",
    })
    .children(
      h.div
        .class("col gap4 insp-head")
        .children(
          h.h2.class("h2").children(`Publish version ${draft.version} of ${draft.title}?`),
          h.span
            .class("prose muted small")
            .children(
              `Runs started from now use ${next}. A run in flight keeps the version it started with.`,
            ),
        ),
      h.div.class("scroll col").children(
        published === null
          ? h.div
              .class("group")
              .children(
                h.span.children("The first version"),
                h.span.class("hint").children(plural(draft.nodes.length, "step", "steps")),
              )
          : [
              h.div
                .key("since")
                .class("group")
                .children(
                  h.span.children(`Since v${published.version}`),
                  h.span
                    .class("hint")
                    .children(`${plural(lines.length, "change", "changes")}, marked on the steps`),
                ),
              ...lines.map((line) => changeRow(h, line)),
            ],
        h.div
          .class("group")
          .children(
            h.span.children("Checks"),
            h.span.class("hint").children("run again by the engine"),
          ),
        h.div
          .class("col gap6 insp-body")
          .children(
            verdict(
              h,
              true,
              `${plural(checks.count, "check holds", "checks hold")} on all ${plural(checks.paths, "path", "paths")}.`,
            ),
            published === null
              ? null
              : removed.length === 0
                ? verdict(h, true, `No check that v${published.version} declared has been removed.`)
                : verdict(
                    h,
                    false,
                    `${plural(removed.length, "check", "checks")} that v${published.version} declared ${removed.length === 1 ? "is" : "are"} removed: ${removed.map((check) => check.rule).join(", ")}. A run of ${next} is no longer held to ${removed.length === 1 ? "it" : "them"}.`,
                  ),
          ),
        published === null || changes === null
          ? null
          : [
              h.div
                .key("touch-head")
                .class("group")
                .children(
                  h.span.children(
                    `What a run of ${next} touches that v${published.version} did not`,
                  ),
                ),
              changes.newlyTouched._tag === "NotCompared"
                ? h.p
                    .key("touch-not")
                    .class("prose muted small insp-body")
                    .children(`Not compared: v${published.version} does not pass its checks.`)
                : changes.newlyTouched.touches.length === 0
                  ? h.p
                      .key("touch-none")
                      .class("prose muted small insp-body")
                      .children("Nothing new: every resource it touches, a run already did.")
                  : h.div
                      .key("touches")
                      .class("col")
                      .children(
                        changes.newlyTouched.touches.map((touch, index) =>
                          h.div
                            .key(String(index))
                            .class("planline")
                            .children(
                              h.span.class("sym").attr("aria-hidden", "true").children("○"),
                              h.span.class("strong").children(touchWords(touch)),
                              h.span,
                            ),
                        ),
                      ),
            ],
        refusal === undefined
          ? h.p
              .class("prose muted small insp-body")
              .children("The draft cannot be edited while this is open.")
          : h.div
              .class("col gap6 insp-body editor-notice")
              .attr("role", "alert")
              .children(
                h.p.children(wordsOf(refusal).says),
                refusal.error === "PublishRefused"
                  ? h.p
                      .class("prose small")
                      .children(`The engine stopped at ${refusal.stage}: ${refusal.detail}`)
                  : null,
                refusal.error === "VersionChanged"
                  ? h.p
                      .class("prose small")
                      .children(
                        `Version ${refusal.latest} was published since this draft was made from v${published?.version ?? 0}.`,
                      )
                  : null,
                h.p.class("muted small").children(wordsOf(refusal).next),
                refusal.error === "VersionChanged"
                  ? h.div
                      .class("row")
                      .children(
                        h.button
                          .class("btn btn-danger-outline")
                          .attr("type", "button")
                          .on("click", Message.ClickedDiscard())
                          .children("Discard the draft"),
                      )
                  : null,
              ),
      ),
      h.div.class("insp-foot").children(
        h.button
          .onMount(FocusOnMount({}))
          .class("btn tall")
          .attr("type", "button")
          .disabled(publishing)
          .on("click", Message.ClickedGoBack())
          .children("Go back"),
        retry
          ? h.button
              .class("btn btn-primary tall")
              .attr("type", "button")
              .disabled(publishing)
              .on("click", Message.ClickedConfirmPublish())
              .children(
                publishing
                  ? "Publishing…"
                  : refusal === undefined
                    ? `Publish ${next}`
                    : "Try again",
              )
          : null,
      ),
    );
};
