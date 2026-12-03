import { InvariantRef, Name, namesOf, sameType } from "@aemeth/core";
import type { BlockSpec, DataType, Recipe, StepId } from "@aemeth/core";
import { UiSchema } from "@effect/ui";
import { Option, Schema } from "effect";
import { kindOf } from "./resources";

// What the Details tab asks of a draft (M4 Part E, E3; the board "Details"): the types an input
// can be given, which steps take an input, and the checks a recipe can declare, each with what it
// is about. Pure; every change it leads to is one of core's edits.

/** A type an input can be given, by the key its `select` sends. */
export type TypeChoice = { readonly key: string; readonly type: DataType; readonly label: string };

export const typeKey = (type: DataType): string => JSON.stringify(type);

/**
 * The types an input can be given: every type a block of the catalog takes or gives, and every
 * type the draft's inputs have, each once, in the order first found.
 */
export const typeChoices = (
  draft: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
): ReadonlyArray<TypeChoice> => {
  const found: Array<DataType> = [];
  const all = [
    ...namesOf(draft.inputs).map(([, input]) => input.type),
    ...blocks.flatMap((block) => [
      ...namesOf(block.inputs).map(([, input]) => input.type),
      ...namesOf(block.outputs).map(([, type]) => type),
    ]),
  ];
  for (const type of all) {
    if (!found.some((each) => sameType(each, type))) {
      found.push(type);
    }
  }
  return found.map((type) => ({ key: typeKey(type), type, label: kindOf(type) }));
};

/** The steps that take a recipe input, by binding or as what they run for each item of. */
export const takenBy = (draft: Recipe, name: Name): ReadonlyArray<StepId> =>
  draft.nodes.flatMap((node) =>
    [
      ...Object.values(node.inputs),
      ...(node.forEach === undefined ? [] : [node.forEach.over]),
    ].some((binding) => binding._tag === "RecipeInput" && binding.name === name)
      ? [node.id]
      : [],
  );

/** The first of `input1`, `input2`, … that the draft has no input by. */
const nameOf = Schema.decodeOption(Name);

export const nextInputName = (draft: Recipe): Name => {
  for (let n = 1; ; n += 1) {
    const name = nameOf(`input${n}`);
    if (Option.isSome(name) && !Object.hasOwn(draft.inputs, name.value)) {
      return name.value;
    }
  }
};

/** A rule a recipe can declare. */
export const DeclarableRule = Schema.Literals([
  "NeverWritten",
  "NoWriteBeforeApproval",
  "CleanedUp",
  "RequiredForSuccess",
  "AfterFailure",
  "OnlyAfter",
  "DestroysOnlyApproved",
]);
export type DeclarableRule = typeof DeclarableRule.Type;

export const declarableRules: ReadonlyArray<DeclarableRule> = DeclarableRule.literals;

/** What a check's form asks for: an input, what a step made, a step, the step after, the one required, a gate. */
export const CheckFieldName = Schema.Literals([
  "input",
  "made",
  "step",
  "then",
  "requires",
  "gate",
]);
export type CheckFieldName = typeof CheckFieldName.Type;

/** A field of Details that text is typed in: the title, the description, or an input's name. */
export const DetailsField = UiSchema.TaggedEnum({
  Title: {},
  Description: {},
  InputName: { name: Name },
});
export type DetailsField = typeof DetailsField.Type;

/** Whether two fields of Details are the same one. */
export const sameField = (a: DetailsField, b: DetailsField): boolean =>
  a._tag === b._tag && (a._tag !== "InputName" || b._tag !== "InputName" || a.name === b.name);

/** One thing a check is about, as the form asks for it: its field, its label and what it can be. */
export type CheckField = {
  readonly field: CheckFieldName;
  readonly label: string;
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
};

/** The fields of a rule, each with the draft's names it can take. */
export const checkFields = (
  rule: DeclarableRule,
  draft: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
): ReadonlyArray<CheckField> => {
  const inputs = namesOf(draft.inputs).map(([name]) => ({ value: name, label: name }));
  const steps = draft.nodes.map((node) => ({ value: node.id, label: node.id }));
  const blockOf = (block: string, version: number) =>
    blocks.find((each) => each.id === block && each.version === version);
  switch (rule) {
    case "NeverWritten":
    case "NoWriteBeforeApproval":
      return [{ field: "input", label: "Input", options: inputs }];
    case "CleanedUp":
      return [
        {
          field: "made",
          label: "What is made",
          options: draft.nodes.flatMap((node) =>
            namesOf(blockOf(node.block, node.version)?.outputs ?? {}).map(([output]) => ({
              value: `${node.id}.${output}`,
              label: `${node.id}.${output}`,
            })),
          ),
        },
      ];
    case "RequiredForSuccess":
      return [{ field: "step", label: "Step", options: steps }];
    case "AfterFailure":
      return [
        { field: "step", label: "If this fails", options: steps },
        { field: "then", label: "This runs", options: steps },
      ];
    case "OnlyAfter":
      return [
        { field: "step", label: "Step", options: steps },
        { field: "requires", label: "Runs only after", options: steps },
      ];
    case "DestroysOnlyApproved":
      return [
        {
          field: "gate",
          label: "Gate",
          options: draft.nodes
            .filter((node) => blockOf(node.block, node.version)?.kind === "Gate")
            .map((node) => ({ value: node.id, label: node.id })),
        },
      ];
  }
};

const decodeCheck = Schema.decodeUnknownOption(InvariantRef);

/**
 * The check the form says, once every field it asks for is filled in with a name the draft
 * has; `undefined` until then.
 */
export const checkOfForm = (
  rule: DeclarableRule | null,
  about: { readonly [field in CheckFieldName]?: string },
): InvariantRef | undefined => {
  if (rule === null) {
    return undefined;
  }
  const made = (about.made ?? "").split(".");
  const fields =
    rule === "CleanedUp"
      ? { step: made[0], output: made[1] }
      : rule === "OnlyAfter"
        ? { step: about.step, requires: about.requires === undefined ? [] : [about.requires] }
        : about;
  return Option.getOrUndefined(decodeCheck({ ...fields, rule }));
};
