import { failureTargetOf, namesOf, own } from "@aemeth/core";
import type { BlockSpec, ListShape, Name, Recipe, Step } from "@aemeth/core";
import { Icon } from "#components/icons";
import {
  bindingWords,
  blockKey,
  fitWords,
  literalText,
  sourcesOf,
  targetChoices,
  targetKey,
  typeWords,
  whereOf,
} from "#domain/editor";
import type { Source, SourceGroup, Target } from "#domain/editor";
import { kindOf } from "#domain/resources";
import { touchesOf } from "#domain/spine";
import type { Html } from "@effect/ui/html";
import { RecipeEditorMessage as Message } from "./editorModel";
import type { RecipeEditorMessage, RecipeEditorModel } from "./editorModel";

type H = Html.H<RecipeEditorMessage>;

const groups: ReadonlyArray<SourceGroup> = ["Recipe inputs", "Outputs of other steps", "Other"];

/**
 * The picker of an input's sources, open under its field (design decision 68): everything that
 * could feed it, each marked as fitting or not and why not, and one that fits with what the
 * checks would say of the draft with it chosen (M4 decision 15).
 */
const SourcePicker = (
  h: H,
  options: {
    readonly step: Step;
    readonly input: Name | null;
    readonly label: string;
    readonly sources: ReadonlyArray<Source>;
    readonly text: string;
  },
) => {
  const wanted = options.text.trim().toLowerCase();
  const shown = options.sources.filter(
    (source) => wanted === "" || source.label.toLowerCase().includes(wanted),
  );
  return h.div
    .class("picker inline")
    .attrs({ role: "group", "aria-label": `Where ${options.label} comes from` })
    .children(
      h.input
        .class("input")
        .attrs({ type: "search", "aria-label": "Filter", placeholder: "Filter" })
        .value(options.text)
        .on("input", ({ value }) => Message.UpdatedPickerText({ text: value })),
      shown.length === 0 ? h.span.class("muted small").children("Nothing by that name.") : null,
      ...groups.flatMap((group) => {
        const its = shown.filter((source) => source.group === group);
        return its.length === 0
          ? []
          : [
              h.span.key(`group/${group}`).class("h2").children(group),
              ...its.map((source) =>
                h.button
                  .key(source.key)
                  .class(`src ${source.fit._tag === "No" ? "no" : ""}`)
                  .attr("type", "button")
                  .disabled(source.fit._tag === "No")
                  .on(
                    "click",
                    Message.PickedSource({
                      step: options.step.id,
                      input: options.input,
                      key: source.key,
                    }),
                  )
                  .children(
                    h.span.children(
                      h.span.class("mono").children(source.label),
                      source.kind === "" ? null : ` · ${source.kind}`,
                    ),
                    h.span.class("muted srcfit").children(fitWords(source.fit)),
                  ),
              ),
            ];
      }),
    );
};

/** A field's button that opens its picker, saying what is chosen. */
const pick = (h: H, input: Name | null, open: boolean, label: string, chosen: string | null) =>
  h.button
    .class("pick")
    .attrs({
      type: "button",
      "aria-expanded": open ? "true" : "false",
      "aria-label": `${label}: ${chosen ?? "choose where it comes from"}`,
    })
    .on("click", Message.ToggledPicker({ input }))
    .children(
      h.span.children(chosen ?? h.span.class("muted").children("Choose where it comes from")),
      h.span.class("muted").attr("aria-hidden", "true").children(Icon(h, "chevronDown")),
    );

/**
 * The step editor, in the drawer beside the spine (design decisions 68 and 69): the step's id,
 * its block, a field for each input with the picker of its sources, for-each, and where a
 * failure leads. Every control sends an edit of the draft; none refuses.
 */
export const StepEditor = (
  h: H,
  options: {
    readonly draft: Recipe;
    readonly blocks: ReadonlyArray<BlockSpec>;
    readonly shape: ListShape;
    readonly step: Step;
    readonly model: RecipeEditorModel;
  },
) => {
  const { draft, blocks, shape, step, model } = options;
  const block = blocks.find((each) => each.id === step.block && each.version === step.version);
  const where = whereOf(shape, step.id);
  const picking = model.picking;
  const problem = model.problem?.step === step.id ? model.problem : null;
  const idProblem = problem?.input === null ? problem : null;

  const field = (name: Name, input: BlockSpec["inputs"][Name]) => {
    const binding = own(step.inputs, name);
    const open = picking?.input === name;
    const target: Target = { _tag: "Input", input: name };
    const bad = problem?.input === name ? problem : null;
    return h.div
      .key(`input/${name}`)
      .class("col gap4")
      .children(
        h.div
          .class("row between")
          .children(
            h.span.class("strong").children(name),
            h.span
              .class("muted small")
              .children(
                `${typeWords(input.type)} · ${input._tag === "Required" ? "required" : "optional"}`,
              ),
          ),
        pick(h, name, open, name, binding === undefined ? null : bindingWords(binding)),
        binding?._tag === "Literal"
          ? h.input
              .class(`input ${bad === null ? "" : "bad"}`)
              .attrs({
                "aria-label": `${name}, written here`,
                "aria-invalid": bad === null ? "false" : "true",
              })
              .value(bad?.text ?? literalText(binding.value))
              .on("change", ({ value }) =>
                Message.ChangedLiteral({ step: step.id, input: name, text: value }),
              )
          : null,
        bad === null
          ? null
          : h.span.class("small bad-text").attr("role", "alert").children(bad.says),
        open
          ? SourcePicker(h, {
              step,
              input: name,
              label: name,
              sources: sourcesOf(draft, blocks, step.id, target),
              text: picking.text,
            })
          : null,
        binding === undefined || open
          ? null
          : h.div.class("row").children(
              h.button
                .class("mini")
                .attr("type", "button")
                .on("click", Message.ClearedBinding({ step: step.id, input: name }))
                .children(`Clear ${name}`),
            ),
      );
  };

  const forEach = h.div.class("col gap4").children(
    h.span.class("strong").children("Run once per item"),
    h.label.class("row gap6").children(
      h.input
        .attr("type", "checkbox")
        .checked(step.forEach !== undefined)
        .on("change", ({ checked }) => Message.ToggledForEach({ step: step.id, on: checked })),
      "for each item of a list",
    ),
    ...(step.forEach === undefined
      ? []
      : [
          pick(h, null, picking?.input === null, "The list", bindingWords(step.forEach.over)),
          picking?.input === null
            ? SourcePicker(h, {
                step,
                input: null,
                label: "the list",
                sources: sourcesOf(draft, blocks, step.id, { _tag: "ForEachOver" }),
                text: picking.text,
              })
            : null,
          h.label.class("col gap4").children(
            h.span.class("strong").children("If an item fails"),
            h.select
              .class("input")
              .attr("aria-label", "If an item fails")
              .value(step.forEach.onItemFailure)
              .on("change", ({ value }) => Message.ChangedOnItemFailure({ step: step.id, value }))
              .children(
                h.option
                  .attr("value", "Stop")
                  .selected(step.forEach.onItemFailure === "Stop")
                  .children("stop at the first failure"),
                h.option
                  .attr("value", "Continue")
                  .selected(step.forEach.onItemFailure === "Continue")
                  .children("continue with the rest"),
              ),
            h.span.class("prose muted").children("Either way the step fails if any item did."),
          ),
        ]),
  );

  const gate = block?.kind === "Gate";
  const failure = () => {
    if (where === undefined || where._tag === "Finally") {
      return h.div
        .class("col gap4")
        .children(
          h.span.class("strong").children(gate ? "If it is denied" : "If it fails"),
          h.span
            .class("prose muted")
            .children("A Finally step has no way out: the next one runs whatever happens."),
        );
    }
    if (where._tag === "Path") {
      const path = shape.failurePaths.find((each) => each.steps[0] === where.head);
      const last = path?.steps.at(-1);
      const end = last === undefined ? undefined : draft.edges.find((edge) => edge.from === last);
      const skips = end?.to._tag === "End" && end.to.result === "Failed" && end.to.undo === "Skip";
      return h.label.class("col gap4").children(
        h.span.class("strong").children("After this failure path"),
        h.select
          .class("input")
          .attr("aria-label", "After this failure path")
          .value(skips ? "Skip" : "Run")
          .on("change", ({ value }) =>
            Message.ChangedFailurePathEnd({ head: where.head, undo: value }),
          )
          .children(
            h.option
              .attr("value", "Run")
              .selected(!skips)
              .children("the run ends as failed · then Undo"),
            h.option
              .attr("value", "Skip")
              .selected(skips)
              .children("the run ends as failed · undo skipped"),
          ),
        h.span
          .class("prose muted")
          .children(
            path === undefined || path.from.length === 0
              ? "Nothing leads to this failure path yet: point a step of the main path at it."
              : `${path.from.join(", ")} ${path.from.length === 1 ? "leads" : "lead"} here.`,
          ),
      );
    }
    const now = targetKey(failureTargetOf(draft, step.id));
    return h.label.class("col gap4").children(
      h.span.class("strong").children(gate ? "If it is denied" : "If it fails"),
      h.select
        .class("input")
        .attr("aria-label", gate ? "If it is denied" : "If it fails")
        .value(now)
        .on("change", ({ value }) => Message.ChangedFailureTarget({ step: step.id, key: value }))
        .children(
          ...targetChoices(draft, shape, step.id).map((choice) =>
            h.option
              .key(choice.key)
              .attr("value", choice.key)
              .selected(choice.key === now)
              .children(choice.label),
          ),
        ),
      h.span.class("row").children(
        h.button
          .class("mini")
          .attr("type", "button")
          .on(
            "click",
            Message.ClickedAdd({
              place: { _tag: "NewFailurePath", from: step.id },
              under: step.id,
            }),
          )
          .children("+ A new failure path from this step"),
      ),
    );
  };

  const outputs = namesOf(block?.outputs ?? {});
  return h.aside
    .class("insp stepedit")
    .attr("aria-label", `Step ${step.id}`)
    .children(
      h.div.class("col gap6 insp-head").children(
        h.div.class("row between").children(
          h.h2.class("h2").children("Step"),
          h.span.class("row gap6").children(
            h.button
              .class("mini")
              .attr("type", "button")
              .on("click", Message.ClickedRemoveStep({ step: step.id }))
              .children("Remove step"),
            h.button
              .class("iconbtn")
              .attrs({ type: "button", "aria-label": "Close the step", title: "Close the step" })
              .on("click", Message.ClickedCloseStep())
              .children(Icon(h, "close")),
          ),
        ),
        h.input
          .class(`input ${idProblem === null ? "" : "bad"}`)
          .attrs({ "aria-label": "Step id", "aria-invalid": idProblem === null ? "false" : "true" })
          .value(idProblem?.text ?? step.id)
          .on("change", ({ value }) => Message.ChangedStepId({ step: step.id, text: value })),
        idProblem === null
          ? null
          : h.span.class("small bad-text").attr("role", "alert").children(idProblem.says),
        h.select
          .class("input")
          .attr("aria-label", "Block")
          .value(block === undefined ? "" : blockKey(block))
          .on("change", ({ value }) => Message.ChangedStepBlock({ step: step.id, key: value }))
          .children(
            block === undefined
              ? h.option
                  .attr("value", "")
                  .selected(true)
                  .children(`${step.block} v${step.version} · no such block here`)
              : null,
            ...blocks.map((each) =>
              h.option
                .key(blockKey(each))
                .attr("value", blockKey(each))
                .selected(each === block)
                .children(`${each.id} v${each.version} · ${each.title}`),
            ),
          ),
      ),
      h.div.class("scroll col insp-body").children(
        ...namesOf(block?.inputs ?? {}).map(([name, input]) => field(name, input)),
        block !== undefined && namesOf(block.inputs).length === 0
          ? h.span.class("muted small").children("This block takes no input.")
          : null,
        forEach,
        failure(),
        h.div.class("row").children(
          h.button
            .class("mini")
            .attr("type", "button")
            .on(
              "click",
              Message.ClickedAdd({ place: { _tag: "After", step: step.id }, under: step.id }),
            )
            .children("+ Add a step after this one"),
        ),
        h.div
          .class("col gap4")
          .children(
            h.h2.class("h2").children("What the block declares"),
            h.span
              .class("col sfx-list")
              .children(
                ...touchesOf(step, block).map((line, index) =>
                  h.span.key(String(index)).children(line),
                ),
              ),
            block === undefined
              ? null
              : h.span
                  .class("prose muted")
                  .children(
                    block.kind === "Gate" ? "A gate. " : block.kind === "Check" ? "A check. " : "",
                    outputs.length === 0
                      ? "Gives nothing."
                      : `Gives ${outputs.map(([name, type]) => `${name}, ${typeWords(type)}`).join("; ")}.`,
                  ),
          ),
      ),
    );
};

/** A block as the add picker says it: what kind it is, and what it takes. */
export const blockSummary = (spec: BlockSpec): string => {
  const takes = namesOf(spec.inputs).map(([, input]) => kindOf(input.type));
  return [
    spec.kind === "Gate" ? "a gate" : spec.kind === "Check" ? "a check" : "",
    takes.length === 0 ? "takes nothing" : `takes ${takes.join(", ")}`,
  ]
    .filter((part) => part !== "")
    .join(" · ");
};
