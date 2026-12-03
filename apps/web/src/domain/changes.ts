import { changesOf, listShape, own } from "@aemeth/core";
import type {
  BlockSpec,
  Changes,
  InvariantRef,
  Recipe,
  RunTouch,
  StepDifference,
  StepId,
} from "@aemeth/core";
import { Option, Result } from "effect";
import { typeWords, whereOf } from "./editor";

// What a draft changes of the version it would replace, in the words of the change marks and
// the publish drawer (design decisions 52 and 71; the boards "changes" and "publishing").

/** One line of what changed: added, removed or changed, what, and a few words on it. */
export type ChangeLine = {
  readonly key: string;
  readonly sym: "+" | "−" | "~";
  readonly what: string;
  readonly detail: string;
};

/** How a card is marked while the changes are shown. A card with no mark is the same as before. */
export type ChangeMark =
  | { readonly _tag: "Added" }
  | { readonly _tag: "Changed"; readonly says: string };

const differenceWords = {
  Block: "its block",
  Inputs: "its inputs",
  ForEach: "its for-each",
  Failure: "where it leads when it fails",
  End: "how the run ends after it",
  Moved: "its place",
} as const satisfies Record<StepDifference, string>;

/** What a check is about, in the names it takes. */
const aboutOf = (ref: InvariantRef): string => {
  switch (ref.rule) {
    case "NeverWritten":
    case "NoWriteBeforeApproval":
      return ref.input;
    case "CleanedUp":
      return `${ref.step}.${ref.output}`;
    case "RequiredForSuccess":
      return ref.step;
    case "AfterFailure":
      return `${ref.step} → ${ref.then}`;
    case "DestroysOnlyApproved":
      return ref.gate;
    case "OnlyAfter":
      return `${ref.step} after ${ref.requires.join(", ")}`;
  }
};

const effectWords = {
  Reads: "reads",
  Writes: "writes",
  Destroys: "destroys",
  Creates: "creates",
} as const satisfies Record<RunTouch["effect"], string>;

/** What a run newly does, in a few words: "reads archive", "creates a cloudflare.d1.database". */
export const touchWords = (touch: RunTouch): string =>
  `${effectWords[touch.effect]} ${Option.match(touch.input, {
    onNone: () => typeWords({ _tag: "Resource", kind: touch.kind }),
    onSome: (input) => input,
  })}`;

/** Where a step added to the draft is, in a few words: "after verify", "first in Finally". */
const placeOf = (draft: Recipe, step: StepId): string => {
  const shape = Result.getOrUndefined(listShape(draft));
  const where = shape === undefined ? undefined : whereOf(shape, step);
  if (shape === undefined || where === undefined) {
    return "";
  }
  const list =
    where._tag === "Main"
      ? shape.main
      : where._tag === "Finally"
        ? shape.finally
        : (shape.failurePaths.find((path) => path.steps[0] === where.head)?.steps ?? []);
  const before = list[where.index - 1];
  if (before !== undefined) {
    return `after ${before}`;
  }
  switch (where._tag) {
    case "Main":
      return "first on the main path";
    case "Finally":
      return "first in Finally";
    case "Path":
      return "first on a failure path";
  }
};

const differencesWords = (differences: ReadonlyArray<StepDifference>): string =>
  differences.map((each) => differenceWords[each]).join(", ");

/** Every line of what changed, in the order the drawer lists them. */
export const changeLinesOf = (
  changes: Changes,
  published: Recipe,
  draft: Recipe,
): ReadonlyArray<ChangeLine> => [
  ...changes.details.map((field): ChangeLine => ({
    key: `details/${field}`,
    sym: "~",
    what: field === "Title" ? "title" : "description",
    detail: field === "Title" ? draft.title : "",
  })),
  ...changes.steps.added.map((step): ChangeLine => ({
    key: `step+/${step}`,
    sym: "+",
    what: `step ${step}`,
    detail: placeOf(draft, step),
  })),
  ...changes.steps.removed.map((step): ChangeLine => ({
    key: `step-/${step}`,
    sym: "−",
    what: `step ${step}`,
    detail: "",
  })),
  ...changes.steps.changed.map((change): ChangeLine => ({
    key: `step~/${change.step}`,
    sym: "~",
    what: `step ${change.step}`,
    detail: differencesWords(change.differences),
  })),
  ...changes.inputs.added.map((name): ChangeLine => {
    const input = own(draft.inputs, name);
    return {
      key: `input+/${name}`,
      sym: "+",
      what: `input ${name}`,
      detail: input === undefined ? "" : typeWords(input.type),
    };
  }),
  ...changes.inputs.removed.map((name): ChangeLine => ({
    key: `input-/${name}`,
    sym: "−",
    what: `input ${name}`,
    detail: "",
  })),
  ...changes.inputs.changed.map((name): ChangeLine => {
    const was = own(published.inputs, name);
    const now = own(draft.inputs, name);
    return {
      key: `input~/${name}`,
      sym: "~",
      what: `input ${name}`,
      detail:
        was === undefined || now === undefined
          ? ""
          : `${typeWords(was.type)}, now ${typeWords(now.type)}`,
    };
  }),
  ...changes.checks.added.map((check, index): ChangeLine => ({
    key: `check+/${index}`,
    sym: "+",
    what: `check ${check.rule}`,
    detail: aboutOf(check),
  })),
  ...changes.checks.removed.map((check, index): ChangeLine => ({
    key: `check-/${index}`,
    sym: "−",
    what: `check ${check.rule}`,
    detail: aboutOf(check),
  })),
];

/** The marks on the cards: each step added, and each changed with what. */
export const changeMarksOf = (changes: Changes): ReadonlyMap<StepId, ChangeMark> =>
  new Map<StepId, ChangeMark>([
    ...changes.steps.added.map((step): [StepId, ChangeMark] => [step, { _tag: "Added" }]),
    ...changes.steps.changed.map((change): [StepId, ChangeMark] => [
      change.step,
      { _tag: "Changed", says: `Changed: ${differencesWords(change.differences)}` },
    ]),
  ]);

const known = new WeakMap<ReadonlyArray<BlockSpec>, WeakMap<Recipe, WeakMap<Recipe, Changes>>>();

/** A weak map's entry, made when it has none. */
const entry = <K extends object, V>(map: WeakMap<K, V>, key: K, make: () => V): V => {
  const found = map.get(key);
  if (found !== undefined) {
    return found;
  }
  const made = make();
  map.set(key, made);
  return made;
};

/**
 * `changesOf`, kept for the same catalog, published version and draft, since the view asks on
 * every draw and both are validated to compare what a run touches.
 */
export const changesFor = (
  published: Recipe,
  draft: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
): Changes =>
  entry(
    entry(
      entry(known, blocks, () => new WeakMap()),
      published,
      () => new WeakMap(),
    ),
    draft,
    () => changesOf(published, draft, blocks),
  );
