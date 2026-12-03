import { namesOf, sameCheck } from "@aemeth/core";
import type { BlockSpec, Recipe } from "@aemeth/core";
import { Icon } from "#components/icons";
import { Words } from "#components/Sentence";
import type { Checked } from "#domain/checks";
import {
  checkFields,
  DetailsField,
  sameField,
  checkOfForm,
  declarableRules,
  takenBy,
  typeChoices,
  typeKey,
} from "#domain/details";
import { checksOf } from "#domain/spine";
import type { Html } from "@effect/ui/html";
import { RecipeEditorMessage as Message } from "./editorModel";
import type { RecipeEditorMessage, RecipeEditorModel } from "./editorModel";

type H = Html.H<RecipeEditorMessage>;

/**
 * The Details tab (design decision 70; the board "Details"): the title, the id, the description,
 * the recipe's inputs with the steps that take each, the checks it declares, and the two every
 * recipe is held to. Every field sends one of core's edits; text that is not yet a value stays
 * the field's, with what is wrong (M4 decision 21).
 */
export const DetailsTab = (
  h: H,
  options: {
    readonly draft: Recipe;
    readonly blocks: ReadonlyArray<BlockSpec>;
    readonly model: RecipeEditorModel;
    readonly checked: Checked;
    /** The version the draft was made from, or null for a recipe never published. */
    readonly basedOn: number | null;
  },
) => {
  const { draft, blocks, model, checked, basedOn } = options;
  const problem = (field: DetailsField) =>
    model.fieldProblems.find((each) => sameField(each.field, field)) ?? null;
  const said = (field: DetailsField) => {
    const bad = problem(field);
    return bad === null
      ? null
      : h.span.class("small bad-text").attr("role", "alert").children(bad.says);
  };
  const failing = new Set<string>(
    checked._tag === "Fails" ? checked.rows.map((row) => row.rule) : [],
  );
  // A declared check holds only when the checks ran and its rule has no failing row.
  const mark = (rule: string) =>
    checked._tag === "NotRun"
      ? h.span.class("muted row").children(Icon(h, "notStarted", "Not run"))
      : failing.has(rule)
        ? h.span.class("bad-text row").children(Icon(h, "failed", "Fails"))
        : h.span.class("ink-succeeded row").children(Icon(h, "succeeded", "Holds"));

  const types = typeChoices(draft, blocks);
  const titleBad = problem(DetailsField.Title());
  const descriptionBad = problem(DetailsField.Description());

  const about = h.div.class("col gap12").children(
    h.label.class("col gap4").children(
      h.span.class("strong").children("Title"),
      h.input
        .class(`input ${titleBad === null ? "" : "bad"}`)
        .attrs({ "aria-label": "Title", "aria-invalid": titleBad === null ? "false" : "true" })
        .value(titleBad?.text ?? draft.title)
        .on("change", ({ value }) => Message.ChangedTitle({ text: value })),
      said(DetailsField.Title()),
    ),
    h.div
      .class("col gap4")
      .children(
        h.span.class("strong").children("Id"),
        h.span
          .class("row gap6")
          .children(
            h.span.class("id").children(draft.id),
            h.span
              .class("muted small")
              .children("set when the recipe was made; runs and links use it"),
          ),
      ),
    h.label.class("col gap4").children(
      h.span
        .class("row gap6")
        .children(
          h.span.class("strong").children("Description"),
          h.span
            .class("muted small")
            .children("shown on the recipe's page and when a run is started"),
        ),
      h.textarea
        .class(`input prose ${descriptionBad === null ? "" : "bad"}`)
        .attrs({
          rows: "2",
          "aria-label": "Description",
          "aria-invalid": descriptionBad === null ? "false" : "true",
        })
        .value(descriptionBad?.text ?? draft.description)
        .on("change", ({ value }) => Message.ChangedDescription({ text: value })),
      said(DetailsField.Description()),
    ),
  );

  const inputs = h.div.class("col gap6").children(
    h.span
      .class("row gap6")
      .children(
        h.h2.class("h2").children("Inputs"),
        h.span.class("muted small").children("what a person gives when they start a run"),
      ),
    namesOf(draft.inputs).length === 0
      ? h.span.class("muted small").children("It takes none.")
      : h.div
          .class("drows")
          .attrs({ role: "table", "aria-label": "Inputs" })
          .children(
            h.div
              .class("drow dhead")
              .attr("role", "row")
              .children(
                h.span.attr("role", "columnheader").children("Name"),
                h.span.attr("role", "columnheader").children("Type"),
                h.span.attr("role", "columnheader").children("Taken by"),
                h.span,
              ),
            ...namesOf(draft.inputs).map(([name, input]) => {
              const field = DetailsField.InputName({ name });
              const bad = problem(field);
              const takers = takenBy(draft, name);
              const now = typeKey(input.type);
              return h.div
                .key(`input/${name}`)
                .class("drow")
                .attr("role", "row")
                .children(
                  h.span.class("col gap2").children(
                    h.input
                      .class(`input ${bad === null ? "" : "bad"}`)
                      .attrs({
                        "aria-label": `Name of ${name}`,
                        "aria-invalid": bad === null ? "false" : "true",
                      })
                      .value(bad?.text ?? name)
                      .on("change", ({ value }) => Message.ChangedInputName({ name, text: value })),
                    said(field),
                  ),
                  h.select
                    .class("input")
                    .attr("aria-label", `Type of ${name}`)
                    .value(now)
                    .on("change", ({ value }) => Message.ChangedInputType({ name, key: value }))
                    .children(
                      ...types.map((choice) =>
                        h.option
                          .key(choice.key)
                          .attr("value", choice.key)
                          .selected(choice.key === now)
                          .children(choice.label),
                      ),
                    ),
                  h.span
                    .class(takers.length === 0 ? "muted small" : "small")
                    .children(takers.length === 0 ? "no step yet" : takers.join(", ")),
                  h.button
                    .class("mini")
                    .attrs({ type: "button", "aria-label": `Remove ${name}` })
                    .on("click", Message.ClickedRemoveInput({ name }))
                    .children("Remove"),
                );
            }),
          ),
    h.div.children(
      h.button
        .class("mini")
        .attr("type", "button")
        .on("click", Message.ClickedAddInput())
        .children("+ Add an input"),
    ),
  );

  const declared = checksOf(draft).filter((check) => !check.alwaysOn);
  const alwaysOn = checksOf(draft).filter((check) => check.alwaysOn);
  const form = model.newCheck;
  const rule = form?.rule ?? null;
  const fields = rule === null ? [] : checkFields(rule, draft, blocks);
  const ready = form === null ? undefined : checkOfForm(form.rule, form.about);
  const declaredAlready =
    ready !== undefined && draft.invariants.some((each) => sameCheck(each, ready));

  const checks = h.div.class("col gap6").children(
    h.span
      .class("row gap6")
      .children(
        h.h2.class("h2").children("Checks this recipe declares"),
        h.span
          .class("muted small")
          .children("each must hold on every path before the draft can be published"),
      ),
    declared.length === 0
      ? h.span.class("muted small").children("It declares none.")
      : h.div
          .class("drows")
          .attrs({ role: "list", "aria-label": "Checks this recipe declares" })
          .children(
            ...declared.map((check, index) =>
              h.div
                .key(`check/${index}/${check.rule}`)
                .class("drow dcheck")
                .attr("role", "listitem")
                .children(
                  mark(check.rule),
                  h.span.class("strong").children(check.rule),
                  h.span.class("prose").children(Words(h, check.says)),
                  h.button
                    .class("mini")
                    .attrs({ type: "button", "aria-label": `Remove the check ${check.rule}` })
                    .on("click", Message.ClickedRemoveCheck({ index }))
                    .children("Remove"),
                ),
            ),
          ),
    form === null
      ? h.div
          .class("row gap6")
          .children(
            h.button
              .class("mini")
              .attr("type", "button")
              .on("click", Message.ClickedNewCheck())
              .children("+ Add a check"),
            basedOn !== null
              ? h.span
                  .class("prose muted small")
                  .children(`Removing a check that v${basedOn} declared is named when you publish.`)
              : null,
          )
      : h.div
          .class("col gap6 newcheck")
          .attrs({ role: "group", "aria-label": "A new check" })
          .children(
            h.div.class("row gap6 wrap").children(
              h.select
                .class("input")
                .attr("aria-label", "Rule")
                .value(rule ?? "")
                .on("change", ({ value }) =>
                  Message.ChangedNewCheckRule({
                    rule: declarableRules.find((each) => each === value) ?? null,
                  }),
                )
                .children(
                  h.option
                    .attr("value", "")
                    .selected(rule === null)
                    .children("Choose a rule"),
                  ...declarableRules.map((each) =>
                    h.option
                      .key(each)
                      .attr("value", each)
                      .selected(each === rule)
                      .children(each),
                  ),
                ),
              ...fields.map((field) =>
                h.select
                  .key(`${rule ?? ""}/${field.field}`)
                  .class("input")
                  .attr("aria-label", field.label)
                  .value(form.about[field.field] ?? "")
                  .on("change", ({ value }) =>
                    Message.ChangedNewCheckAbout({ field: field.field, value }),
                  )
                  .children(
                    h.option
                      .attr("value", "")
                      .selected(form.about[field.field] === undefined)
                      .children(
                        field.options.length === 0 ? `${field.label}: none here` : field.label,
                      ),
                    ...field.options.map((option) =>
                      h.option
                        .key(option.value)
                        .attr("value", option.value)
                        .selected(form.about[field.field] === option.value)
                        .children(option.label),
                    ),
                  ),
              ),
            ),
            h.div.class("row gap6").children(
              h.button
                .class("btn")
                .attr("type", "button")
                .disabled(ready === undefined || declaredAlready)
                .on("click", Message.ClickedAddCheck())
                .children("Add the check"),
              h.button
                .class("mini")
                .attr("type", "button")
                .on("click", Message.ClickedCancelCheck())
                .children("Cancel"),
            ),
            declaredAlready
              ? h.span
                  .class("small muted")
                  .attr("role", "status")
                  .children("This recipe declares that check already.")
              : null,
          ),
  );

  const always = h.div.class("col gap6").children(
    h.span
      .class("row gap6")
      .children(
        h.h2.class("h2").children("Always on"),
        h.span
          .class("muted small")
          .children("every recipe is held to these; they cannot be removed"),
      ),
    h.div
      .class("drows")
      .attrs({ role: "list", "aria-label": "Always on" })
      .children(
        ...alwaysOn.map((check) =>
          h.div
            .key(check.rule)
            .class("drow dcheck")
            .attr("role", "listitem")
            .children(
              mark(check.rule),
              h.span.class("strong").children(check.rule),
              h.span.class("prose").children(Words(h, check.says)),
              h.span,
            ),
        ),
      ),
  );

  return h.section
    .class("scroll details")
    .attr("aria-label", "Details")
    .children(h.div.class("col gap24 details-col").children(about, inputs, checks, always));
};
