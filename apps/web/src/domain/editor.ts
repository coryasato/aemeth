import {
  failureTargetOf,
  listShape,
  LiteralValue,
  literalFits,
  namesOf,
  own,
  rowsOf,
  sameType,
  setBinding,
  setForEach,
  validate,
} from "@aemeth/core";
import type {
  Binding,
  BlockSpec,
  DataType,
  FailureTarget,
  ListShape,
  Name,
  NotAList,
  Recipe,
  Step,
  StepId,
  StepPlace,
  ValidationFailure,
  ValidRecipe,
} from "@aemeth/core";
import { Option, Result, Schema } from "effect";
import { kindOf } from "./resources";

// What the editor's views ask of a draft (M4 Part D): where a step is, where a moved card lands,
// which blocks fit at a place, and what could feed an input, each source with what the
// validator says of it. Pure, and every verdict here is `validate`'s own.

/** Which of the editor's two kinds of list a card is moved in: the main path with `finally`, or one failure path, by its first step. */
export type ListKey = { readonly _tag: "Main" } | { readonly _tag: "Path"; readonly head: StepId };

/** Where a step is in a list-shaped recipe. */
export type Where =
  | { readonly _tag: "Main"; readonly index: number }
  | { readonly _tag: "Path"; readonly head: StepId; readonly index: number }
  | { readonly _tag: "Finally"; readonly index: number };

export const whereOf = (shape: ListShape, step: StepId): Where | undefined => {
  const main = shape.main.indexOf(step);
  if (main !== -1) {
    return { _tag: "Main", index: main };
  }
  const last = shape.finally.indexOf(step);
  if (last !== -1) {
    return { _tag: "Finally", index: last };
  }
  for (const path of shape.failurePaths) {
    const index = path.steps.indexOf(step);
    if (index !== -1) {
      return { _tag: "Path", head: path.steps[0], index };
    }
  }
  return undefined;
};

/** The steps of one of the editor's lists, in the order its cards are in. */
export const itemsOf = (shape: ListShape, list: ListKey): ReadonlyArray<StepId> =>
  list._tag === "Main"
    ? [...shape.main, ...shape.finally]
    : (shape.failurePaths.find((path) => path.steps[0] === list.head)?.steps ?? []);

/**
 * Where a card lands when the list says the one at `from` is to end up at `to` (M4 decision 13).
 * The main path and `finally` are one list, so a card crosses the divider: moved down it lands
 * after the card now above it, in that card's part; moved up it lands before the card now under
 * it, in that card's part. So the last step of the main path and the first of `finally` are
 * both reachable, one move apart. A card moved to the top while the main path has no other
 * step is put on the main path. `undefined` when nothing moves.
 */
export const placeOfMove = (
  shape: ListShape,
  list: ListKey,
  from: number,
  to: number,
): { readonly step: StepId; readonly place: StepPlace } | undefined => {
  const items = [...itemsOf(shape, list)];
  const [step] = items.splice(from, 1);
  if (step === undefined || from === to || to < 0 || to > items.length) {
    return undefined;
  }
  const above = items[to - 1];
  const under = items[to];
  if (list._tag === "Path") {
    return {
      step,
      place:
        above === undefined
          ? { _tag: "FirstInFailurePath", head: under ?? list.head }
          : { _tag: "After", step: above },
    };
  }
  const down = to > from;
  if (down && above !== undefined) {
    return { step, place: { _tag: "After", step: above } };
  }
  // With no step on the main path, the top of the list is the main path's: the only way back.
  if (above === undefined && shape.main.every((each) => each === step)) {
    return { step, place: { _tag: "FirstInMain" } };
  }
  if (under !== undefined && under === shape.finally[0]) {
    return { step, place: { _tag: "FirstInFinally" } };
  }
  if (above === undefined) {
    return { step, place: { _tag: "FirstInMain" } };
  }
  return { step, place: { _tag: "After", step: above } };
};

const strong = (step: string) => step;

/** Why the list editor cannot draw a recipe, in a sentence (design decision 47). */
export const notAListWords = (reason: NotAList): string => {
  switch (reason._tag) {
    case "DuplicateStepId":
      return `Two steps are named ${strong(reason.step)}.`;
    case "UnknownStep":
      return `An edge or Finally names ${strong(reason.step)}, and no step has that name.`;
    case "TwoEdges":
      return `${strong(reason.step)} has two ways out for when it ${reason.on === "Success" ? "succeeds" : "fails"}.`;
    case "FinallyStepHasEdge":
      return `${strong(reason.step)} is a Finally step and has a way out of its own.`;
    case "StepInTwoPlaces":
      return `${strong(reason.step)} is in two places at once.`;
    case "Loops":
      return `Following the steps from ${strong(reason.step)} comes back to it.`;
    case "FailurePathRejoins":
      return `${strong(reason.step)} is on a failure path and leads back into the main path at ${strong(reason.into)}.`;
    case "FailurePathReachesFinally":
      return `${strong(reason.step)} is on a failure path and leads to ${strong(reason.into)}, a Finally step.`;
    case "FailurePathBranches":
      return `${strong(reason.step)} is on a failure path and has a failure path of its own.`;
  }
};

const article = (words: string): string =>
  /^[aeiou]/iu.test(words) ? `an ${words}` : `a ${words}`;

/** A type in a few words, as a field's hint: "a cloudflare.d1.database". */
export const typeWords = (type: DataType): string => article(kindOf(type));

/** Whether any value of the type can be written in a recipe: not a resource, a duration or a timestamp, at any depth. What a block that fits can be fed. */
const writable = (type: DataType): boolean => {
  switch (type._tag) {
    case "Text":
    case "Integer":
    case "Boolean":
      return true;
    case "List":
      return writable(type.item);
    case "Struct":
      return namesOf(type.fields).every(([, field]) => writable(field));
    case "Duration":
    case "Timestamp":
    case "Resource":
      return false;
  }
};

/** The value a literal starts as, before the person writes theirs. */
const blank = (type: DataType): LiteralValue => {
  switch (type._tag) {
    case "Integer":
      return 0;
    case "Boolean":
      return false;
    case "List":
      return [];
    case "Struct":
      return Object.fromEntries(namesOf(type.fields).map(([name, field]) => [name, blank(field)]));
    default:
      return "";
  }
};

/** A literal as the text of its field: text as it is, anything else as JSON. */
export const literalText = (value: LiteralValue): string =>
  typeof value === "string" ? value : JSON.stringify(value);

const literalFromJson = Schema.decodeOption(Schema.fromJsonString(LiteralValue));

/** The text of a literal's field as a value of the input's type, if it is one (M4 decision 21). */
export const literalOf = (type: DataType, text: string): LiteralValue | undefined => {
  if (type._tag === "Text") {
    return text;
  }
  const value = Option.getOrUndefined(literalFromJson(text));
  return value !== undefined && literalFits(type, value) ? value : undefined;
};

const blockOf = (blocks: ReadonlyArray<BlockSpec>, step: Step): BlockSpec | undefined =>
  blocks.find((block) => block.id === step.block && block.version === step.version);

/** What the checks say of the draft as it would be with one source chosen (M4 decision 15). */
type Verdict =
  | { readonly _tag: "Holds" }
  /** The rules that would fail, each once. */
  | { readonly _tag: "Fails"; readonly rules: ReadonlyArray<string> }
  /** The checks would not run: the validator stops earlier, at something this source does not put right. */
  | { readonly _tag: "NotRun"; readonly stage: ValidationFailure["_tag"] }
  /** Past the cap on how many sources a picker tries. */
  | { readonly _tag: "NotTried" };

export type Fit =
  | { readonly _tag: "Fits"; readonly verdict: Verdict }
  | { readonly _tag: "No"; readonly why: string };

export type SourceGroup = "Recipe inputs" | "Outputs of other steps" | "Other";

/** Something that could feed an input, and whether it fits. */
export type Source = {
  /** Its binding as text: what a picker sends back. */
  readonly key: string;
  readonly binding: Binding;
  readonly group: SourceGroup;
  readonly label: string;
  /** What it is, in a word or two; empty for a source that has no type of its own. */
  readonly kind: string;
  readonly fit: Fit;
};

/** What a picker feeds: one input of a step, or the list its for-each runs over. */
export type Target =
  | { readonly _tag: "Input"; readonly input: Name }
  | { readonly _tag: "ForEachOver" };

/** How many sources one picker validates the draft with; the rest say they were not tried. */
export const sourceCap = 40;

const keyOf = (binding: Binding): string => JSON.stringify(binding);

/** The draft as it would be with the source chosen. */
export const withSource = (draft: Recipe, step: Step, target: Target, binding: Binding): Recipe =>
  target._tag === "Input"
    ? setBinding(draft, step.id, target.input, binding)
    : setForEach(draft, step.id, {
        over: binding,
        onItemFailure: step.forEach?.onItemFailure ?? "Stop",
      });

/** A wiring error's words, when it is about the place a picker feeds. */
const wiringWhy = (
  failure: ValidationFailure,
  step: StepId,
  target: Target,
): string | undefined => {
  if (failure._tag !== "Wiring") {
    return undefined;
  }
  for (const error of failure.errors) {
    const here =
      "at" in error
        ? error.at._tag === "Input"
          ? target._tag === "Input" && error.at.step === step && error.at.input === target.input
          : error.at._tag === "ForEachOver" &&
            target._tag === "ForEachOver" &&
            error.at.step === step
        : "input" in error
          ? target._tag === "Input" && error.step === step && error.input === target.input
          : "step" in error && target._tag === "ForEachOver" && error.step === step;
    if (!here) {
      continue;
    }
    switch (error._tag) {
      case "TypeMismatch":
        return `not ${typeWords(error.expected)}`;
      case "LiteralDoesNotFit":
        return "what is written does not fit";
      case "OutputNotGuaranteed":
        return `${error.producer} has not always succeeded by this step`;
      case "OptionalOutputOutsideFinally":
        return "only a Finally step takes a value that may be missing";
      case "OptionalOutputIntoRequired":
        return "may be missing, and this input is required";
      case "ForEachOverNotList":
        return "not a list";
      case "ForEachOverNotAllowed":
        return "a for-each runs over an input or a step's output";
      default:
        return "does not fit here";
    }
  }
  return undefined;
};

const verdictOf = (result: Result.Result<ValidRecipe, ValidationFailure>): Verdict => {
  if (Result.isSuccess(result)) {
    return { _tag: "Holds" };
  }
  return result.failure._tag === "Invariants"
    ? {
        _tag: "Fails",
        rules: [
          ...new Set(
            rowsOf(result.failure).flatMap((row) => (row._tag === "Invariant" ? [row.rule] : [])),
          ),
        ],
      }
    : { _tag: "NotRun", stage: result.failure._tag };
};

type Blocks = ReadonlyArray<BlockSpec>;

/** What was worked out of a draft, kept by the catalog it was worked out against and by the draft. */
const keptBy = <A>() => {
  const all = new WeakMap<Blocks, WeakMap<Recipe, A>>();
  return {
    get: (blocks: Blocks, draft: Recipe): A | undefined => all.get(blocks)?.get(draft),
    set: (blocks: Blocks, draft: Recipe, value: A): void => {
      const drafts = all.get(blocks) ?? new WeakMap<Recipe, A>();
      drafts.set(draft, value);
      all.set(blocks, drafts);
    },
  };
};

const cache = keptBy<Map<string, ReadonlyArray<Source>>>();

/**
 * Everything that could feed an input of a step, or its for-each: the recipe's inputs, the
 * outputs of the other steps, a value written in, and the item of the step's own for-each. Each
 * is marked as fitting or not, and why not; one that fits carries what the checks would say of
 * the draft with it chosen (M4 decision 15).
 *
 * A source of another type does not fit, by core's `sameType`. One of the right type is tried:
 * the draft is validated with it bound, and what the validator says of that input is the
 * answer, so "fits" is never this file's opinion. At most `sourceCap` are tried. Kept by the
 * draft and the catalog, never in a Model.
 */
export const sourcesOf = (
  draft: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
  stepId: StepId,
  target: Target,
): ReadonlyArray<Source> => {
  const key = `${stepId}/${target._tag === "Input" ? target.input : ""}`;
  const kept = cache.get(blocks, draft)?.get(key);
  if (kept !== undefined) {
    return kept;
  }
  const step = draft.nodes.find((node) => node.id === stepId);
  const block = step === undefined ? undefined : blockOf(blocks, step);
  const expected =
    target._tag === "Input" ? own(block?.inputs ?? {}, target.input)?.type : undefined;
  if (step === undefined || (target._tag === "Input" && expected === undefined)) {
    return [];
  }
  const shape = Result.getOrUndefined(listShape(draft));
  const inFinally = shape?.finally.includes(stepId) ?? draft.finally.includes(stepId);
  let tried = 0;

  const judge = (binding: Binding): Fit => {
    if (tried >= sourceCap) {
      return { _tag: "Fits", verdict: { _tag: "NotTried" } };
    }
    tried += 1;
    const result = validate(withSource(draft, step, target, binding), blocks);
    const why = Result.isFailure(result) ? wiringWhy(result.failure, stepId, target) : undefined;
    return why === undefined ? { _tag: "Fits", verdict: verdictOf(result) } : { _tag: "No", why };
  };

  /** A source that has a type: one of another type is not tried. */
  const typed = (actual: DataType, binding: () => Fit): Fit => {
    if (expected === undefined) {
      return actual._tag === "List" ? binding() : { _tag: "No", why: "not a list" };
    }
    return sameType(expected, actual)
      ? binding()
      : { _tag: "No", why: `not ${typeWords(expected)}` };
  };

  const sources: Array<Source> = [];
  const add = (group: SourceGroup, label: string, kind: string, binding: Binding, fit: Fit) => {
    sources.push({ key: keyOf(binding), binding, group, label, kind, fit });
  };

  for (const [name, input] of namesOf(draft.inputs)) {
    const binding: Binding = { _tag: "RecipeInput", name };
    add(
      "Recipe inputs",
      name,
      kindOf(input.type),
      binding,
      typed(input.type, () => judge(binding)),
    );
  }
  for (const other of draft.nodes) {
    if (other.id === stepId) {
      continue;
    }
    for (const [output, type] of namesOf(blockOf(blocks, other)?.outputs ?? {})) {
      const plain: Binding = { _tag: "StepOutput", step: other.id, output };
      const maybe: Binding = { _tag: "OptionalStepOutput", step: other.id, output };
      // A Finally step takes a value that may be missing, where the validator allows no other.
      let binding: Binding = plain;
      const fit = typed(type, () => {
        const first = judge(plain);
        if (first._tag === "Fits" || !inFinally || target._tag === "ForEachOver") {
          return first;
        }
        const second = judge(maybe);
        if (second._tag === "Fits") {
          binding = maybe;
          return second;
        }
        return first;
      });
      add("Outputs of other steps", `${other.id}.${output}`, kindOf(type), binding, fit);
    }
  }
  if (target._tag === "Input" && expected !== undefined) {
    const literal: Binding = { _tag: "Literal", value: blank(expected) };
    add(
      "Other",
      "A value written here",
      "",
      literal,
      // Core's own rule for what can be written: an empty list of anything can.
      literalFits(expected, literal.value)
        ? judge(literal)
        : {
            _tag: "No",
            why: `${article(expected._tag === "Resource" ? "resource" : kindOf(expected))} cannot be written in`,
          },
    );
    const item: Binding = { _tag: "ForEachItem" };
    add(
      "Other",
      "The item of this for-each",
      "",
      item,
      step.forEach === undefined ? { _tag: "No", why: "this step is not a for-each" } : judge(item),
    );
  }
  const made = cache.get(blocks, draft) ?? new Map<string, ReadonlyArray<Source>>();
  made.set(key, sources);
  cache.set(blocks, draft, made);
  return sources;
};

/** What a source's mark says: that it fits, and what the checks would say; or why it does not. */
export const fitWords = (fit: Fit): string => {
  if (fit._tag === "No") {
    return fit.why;
  }
  switch (fit.verdict._tag) {
    case "Holds":
      return "fits";
    case "Fails":
      return `fits · ${fit.verdict.rules.length === 1 ? "1 check" : `${fit.verdict.rules.length} checks`} would fail: ${fit.verdict.rules.join(", ")}`;
    case "NotRun":
      return "fits · the checks would not run yet";
    case "NotTried":
      return "fits · the checks were not tried";
  }
};

/** What a step's input is bound to, as a picker's button says it. */
export const bindingWords = (binding: Binding): string => {
  switch (binding._tag) {
    case "RecipeInput":
      return binding.name;
    case "StepOutput":
      return `${binding.step}.${binding.output}`;
    case "OptionalStepOutput":
      return `${binding.step}.${binding.output}, if it is there`;
    case "ForEachItem":
      return "the item of this for-each";
    case "Literal":
      return "a value written here";
  }
};

/** A block in the picker that adds a step. */
export type BlockChoice = {
  /** `id@version`. */
  readonly key: string;
  readonly spec: BlockSpec;
  /** Whether every input it requires could be fed at the place. */
  readonly fits: boolean;
  /** "fits", or the first thing it needs that nothing gives. */
  readonly says: string;
};

/** A block's `id@version`, as the add picker's buttons send it. */
export const blockKey = (spec: Pick<BlockSpec, "id" | "version">): string =>
  `${spec.id}@${spec.version}`;

/** The steps whose outputs a step put at `place` could take: those that come before it. */
const before = (shape: ListShape, place: StepPlace): ReadonlyArray<StepId> => {
  const upTo = (step: StepId): ReadonlyArray<StepId> => {
    const where = whereOf(shape, step);
    if (where === undefined) {
      return [];
    }
    if (where._tag === "Main") {
      return shape.main.slice(0, where.index + 1);
    }
    if (where._tag === "Finally") {
      return [...shape.main, ...shape.finally.slice(0, where.index + 1)];
    }
    const path = shape.failurePaths.find((each) => each.steps[0] === where.head);
    const first = path?.from[0];
    return [
      ...(first === undefined ? [] : shape.main.slice(0, shape.main.indexOf(first))),
      ...(path?.steps.slice(0, where.index + 1) ?? []),
    ];
  };
  switch (place._tag) {
    case "After":
      return upTo(place.step);
    case "FirstInMain":
      return [];
    case "FirstInFinally":
      return shape.main;
    case "FirstInFailurePath":
      return upTo(place.head).slice(0, -1);
    case "NewFailurePath":
      return upTo(place.from).slice(0, -1);
  }
};

/**
 * The blocks a step added at `place` could use, those that fit first (design decision 68): a
 * block fits when each input it requires is of a type that a recipe input or an earlier step
 * gives, or that can be written in. Filtered by `text`, in the block's id, title and what it
 * takes and gives.
 */
export const blockChoices = (
  draft: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
  place: StepPlace,
  text: string,
): ReadonlyArray<BlockChoice> => {
  const shape = Result.getOrUndefined(listShape(draft));
  const earlier = new Set(shape === undefined ? [] : before(shape, place));
  const given: ReadonlyArray<DataType> = [
    ...namesOf(draft.inputs).map(([, input]) => input.type),
    ...draft.nodes
      .filter((node) => earlier.has(node.id))
      .flatMap((node) => namesOf(blockOf(blocks, node)?.outputs ?? {}).map(([, type]) => type)),
  ];
  const wanted = text.trim().toLowerCase();
  const named = (spec: BlockSpec): boolean =>
    wanted === "" ||
    [
      spec.id,
      spec.title,
      ...namesOf(spec.inputs).map(([, input]) => kindOf(input.type)),
      ...namesOf(spec.outputs).map(([, type]) => kindOf(type)),
    ].some((word) => word.toLowerCase().includes(wanted));
  const choices = blocks.flatMap((spec): ReadonlyArray<BlockChoice> => {
    if (!named(spec)) {
      return [];
    }
    const missing = namesOf(spec.inputs).find(
      ([, input]) =>
        input._tag === "Required" &&
        !writable(input.type) &&
        !given.some((type) => sameType(type, input.type)),
    );
    return [
      {
        key: blockKey(spec),
        spec,
        fits: missing === undefined,
        says: missing === undefined ? "fits" : `nothing here gives ${typeWords(missing[1].type)}`,
      },
    ];
  });
  return [...choices.filter((choice) => choice.fits), ...choices.filter((choice) => !choice.fits)];
};

/** A failure target as the text a `select` holds. */
export const targetKey = (target: FailureTarget): string =>
  target._tag === "Path"
    ? `path:${target.head}`
    : target._tag === "EndFailed"
      ? `failed:${target.undo}`
      : target._tag;

/** One choice of where a main-path step leads when it fails. */
export type TargetChoice = {
  readonly key: string;
  readonly target: FailureTarget;
  readonly label: string;
};

const targetWords = (target: FailureTarget, hasFinally: boolean): string => {
  const then = hasFinally ? " · then Finally" : "";
  switch (target._tag) {
    case "Default":
      return `ends as failed · then Undo${then}`;
    case "EndFailed":
      return target.undo === "Run"
        ? `ends as failed · then Undo${then} (written as an edge)`
        : `ends as failed · undo skipped${then}`;
    case "EndSucceeded":
      return `ends as succeeded all the same${then}`;
    case "Path":
      return `goes to the failure path at ${target.head}`;
  }
};

/**
 * Where a main-path step can lead when it fails or is denied: the default, an end with undo
 * skipped, each failure path the draft has, and what it says now if that is none of those.
 */
export const targetChoices = (
  draft: Recipe,
  shape: ListShape,
  step: StepId,
): ReadonlyArray<TargetChoice> => {
  const hasFinally = shape.finally.length > 0;
  const now = failureTargetOf(draft, step);
  const offered: ReadonlyArray<FailureTarget> = [
    { _tag: "Default" },
    { _tag: "EndFailed", undo: "Skip" },
    ...shape.failurePaths.map((path): FailureTarget => ({ _tag: "Path", head: path.steps[0] })),
  ];
  const all = offered.some((each) => targetKey(each) === targetKey(now))
    ? offered
    : [...offered, now];
  return all.map((target) => ({
    key: targetKey(target),
    target,
    label: targetWords(target, hasFinally),
  }));
};

const checked = keptBy<Result.Result<ValidRecipe, ValidationFailure>>();

/**
 * What core's `validate` says of a draft against the catalog the editor was given. Kept by the
 * draft and the catalog, so a view that draws again validates once for each edit.
 */
export const checkedOf = (
  draft: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
): Result.Result<ValidRecipe, ValidationFailure> => {
  const found = checked.get(blocks, draft);
  if (found !== undefined) {
    return found;
  }
  const result = validate(draft, blocks);
  checked.set(blocks, draft, result);
  return result;
};

/** Whether a draft's checks hold, and what the bar says of them. */
export type ChecksWords = { readonly holds: boolean; readonly says: string };

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * The checks in a few words, for the editor's bar (builder.md, "Checks"). A draft the validator
 * stops at before its invariants has no verdict, and that is not a pass: it says the checks
 * have not run. `declared` is how many checks the draft has, always-on ones included.
 */
export const checksWords = (
  result: Result.Result<ValidRecipe, ValidationFailure>,
  draft: Recipe,
  declared: number,
): ChecksWords => {
  if (Result.isSuccess(result)) {
    return { holds: true, says: `${count(declared, "check holds", "checks hold")}` };
  }
  const failure = result.failure;
  const notRun = "the checks have not run";
  switch (failure._tag) {
    case "Invariants":
      return {
        holds: false,
        // A rule that fails with two messages is still one check that fails.
        says: count(
          new Set(failure.violations.map((violation) => violation.rule)).size,
          "check fails",
          "checks fail",
        ),
      };
    case "Wiring":
      return {
        holds: false,
        says: `${count(failure.errors.length, "wiring problem", "wiring problems")} · ${notRun}`,
      };
    case "Structure":
      return {
        holds: false,
        says:
          draft.nodes.length === 0
            ? `No steps yet · ${notRun}`
            : `${count(failure.errors.length, "problem", "problems")} in its structure · ${notRun}`,
      };
    case "Size":
      return { holds: false, says: `Too large · ${notRun}` };
    case "Cycle":
      return { holds: false, says: `Its steps loop · ${notRun}` };
    case "TooManyPaths":
      return { holds: false, says: `Too many paths to walk · ${notRun}` };
  }
};
