import { Schema } from "effect";
import { DataType, sameType } from "./DataType";
import { BlockId, Name, namesOf, own, Prose, Version } from "./ids";

/** What a block is. Its outcomes follow: an action or check succeeds or fails, a gate is approved or denied. */
export const BlockKind = Schema.Literals(["Action", "Check", "Gate"]).annotate({
  identifier: "BlockKind",
});
export type BlockKind = typeof BlockKind.Type;

/** An `Optional` input receives an `Option`: the block must handle `None`. */
export const BlockInput = Schema.TaggedUnion({
  Required: { type: DataType },
  Optional: { type: DataType },
}).annotate({ identifier: "BlockInput" });
export type BlockInput = typeof BlockInput.Type;

/**
 * How long a created resource lasts. `Temporary` is tagged with its run's id and must be destroyed
 * by that run (the always-on `TemporaryCleanedUp` invariant). `Expiring` goes away by itself, such
 * as a download link, so nothing has to destroy it. `Durable` is meant to stay.
 */
export const Lifetime = Schema.Literals(["Temporary", "Expiring", "Durable"]).annotate({
  identifier: "Lifetime",
});
export type Lifetime = typeof Lifetime.Type;

/**
 * What a block touches. An effect names the block's own inputs and outputs, never a concrete
 * resource. `Records` is the one that names neither: the block writes to its own run's record,
 * which no recipe wires (M3, design decision 41). It is a change, so a block that records cannot
 * claim `NothingToUndo`, and it is not a touch of a resource, so no invariant sees it.
 */
export const BlockEffect = Schema.TaggedUnion({
  Reads: { input: Name },
  Writes: { input: Name },
  Creates: { output: Name, lifetime: Lifetime },
  Destroys: { input: Name },
  Records: {},
}).annotate({ identifier: "BlockEffect" });
export type BlockEffect = typeof BlockEffect.Type;

/** Where one input of an undo block comes from: an input or an output of the step being undone. */
export const UndoSource = Schema.TaggedUnion({
  FromInput: { name: Name },
  FromOutput: { name: Name },
}).annotate({ identifier: "UndoSource" });
export type UndoSource = typeof UndoSource.Type;

/**
 * How a block's work is taken back. `Undo` names a compensating block and says, input by input,
 * which of this block's inputs or outputs feeds it (M1 decision 21). A block that writes and
 * cannot be undone says so with `NoUndo` and a reason. `NothingToUndo` is only for a block that
 * changes nothing.
 */
export const BlockUndo = Schema.TaggedUnion({
  Undo: { block: BlockId, version: Version, inputs: Schema.Record(Name, UndoSource) },
  NoUndo: { reason: Prose },
  NothingToUndo: {},
}).annotate({ identifier: "BlockUndo" });
export type BlockUndo = typeof BlockUndo.Type;

/**
 * A block's declaration: data only, no implementation.
 *
 * `rerun` has one value, so a block that is not safe to re-run after a crash cannot be declared
 * (M1 decision 9). A `BlockSpec` has no field for a target: targets reach a block only through
 * its inputs.
 *
 * `draws` is for a gate that approves a choice (M3 decision 8): by output name, the input its
 * values are drawn from. An approval then holds only values the gate was shown (`notAmongShown`).
 * Every list a gate gives out is drawn, so none may sit inside a struct; an output that holds no
 * list, such as a note, is the approver's own. Empty for every other block.
 */
export const BlockSpec = Schema.Struct({
  id: BlockId,
  version: Version,
  title: Prose,
  kind: BlockKind,
  inputs: Schema.Record(Name, BlockInput),
  outputs: Schema.Record(Name, DataType),
  effects: Schema.Array(BlockEffect),
  undo: BlockUndo,
  draws: Schema.Record(Name, Name),
  rerun: Schema.Literal("SafeWithIdempotencyKey"),
}).annotate({ identifier: "BlockSpec" });
export type BlockSpec = typeof BlockSpec.Type;

/** What is wrong inside one block declaration, beyond what the Schema can say. */
export type BlockSpecProblem =
  | { readonly _tag: "EffectNamesUnknownInput"; readonly effect: BlockEffect; readonly input: Name }
  | {
      readonly _tag: "EffectNamesUnknownOutput";
      readonly effect: BlockEffect;
      readonly output: Name;
    }
  | { readonly _tag: "NothingToUndoButChanges"; readonly effect: BlockEffect }
  | { readonly _tag: "GateChanges"; readonly effect: BlockEffect }
  | { readonly _tag: "GateHasUndo" }
  | { readonly _tag: "UndoFedFromUnknownInput"; readonly undoInput: Name; readonly input: Name }
  | { readonly _tag: "UndoFedFromUnknownOutput"; readonly undoInput: Name; readonly output: Name }
  /** Only a gate approves a choice. */
  | { readonly _tag: "DrawsButNotGate"; readonly output: Name }
  | { readonly _tag: "DrawsUnknownOutput"; readonly output: Name }
  | { readonly _tag: "DrawsFromUnknownInput"; readonly output: Name; readonly input: Name }
  /** The output and the input it is drawn from are not lists of one type. */
  | { readonly _tag: "DrawsDoNotFit"; readonly output: Name; readonly input: Name }
  /**
   * A gate gives out a list that it does not say is drawn from what it showed: the output is a
   * list and is not in `draws`, or it holds a list inside a struct, which cannot be drawn.
   */
  | { readonly _tag: "GateListNotDrawn"; readonly output: Name };

const effectProblems = (spec: BlockSpec, effect: BlockEffect): ReadonlyArray<BlockSpecProblem> => {
  const problems: Array<BlockSpecProblem> = [];
  if (effect._tag === "Creates") {
    if (!Object.hasOwn(spec.outputs, effect.output)) {
      problems.push({ _tag: "EffectNamesUnknownOutput", effect, output: effect.output });
    }
  } else if (effect._tag !== "Records" && !Object.hasOwn(spec.inputs, effect.input)) {
    problems.push({ _tag: "EffectNamesUnknownInput", effect, input: effect.input });
  }
  if (spec.undo._tag === "NothingToUndo" && effect._tag !== "Reads") {
    problems.push({ _tag: "NothingToUndoButChanges", effect });
  }
  if (spec.kind === "Gate" && effect._tag !== "Reads") {
    problems.push({ _tag: "GateChanges", effect });
  }
  return problems;
};

const undoProblems = (spec: BlockSpec): ReadonlyArray<BlockSpecProblem> => {
  if (spec.undo._tag !== "Undo") {
    return [];
  }
  return namesOf(spec.undo.inputs).flatMap(([undoInput, source]): Array<BlockSpecProblem> => {
    if (source._tag === "FromInput") {
      return Object.hasOwn(spec.inputs, source.name)
        ? []
        : [{ _tag: "UndoFedFromUnknownInput", undoInput, input: source.name }];
    }
    return Object.hasOwn(spec.outputs, source.name)
      ? []
      : [{ _tag: "UndoFedFromUnknownOutput", undoInput, output: source.name }];
  });
};

// A gate ends `Approved` or `Denied`, never `Succeeded`, and it changes nothing, so an undo
// declared on one would never run.
const gateUndoProblems = (spec: BlockSpec): ReadonlyArray<BlockSpecProblem> =>
  spec.kind === "Gate" && spec.undo._tag === "Undo" ? [{ _tag: "GateHasUndo" }] : [];

/** Whether a value of the type holds a list, at any depth. */
const holdsList = (type: DataType): boolean => {
  switch (type._tag) {
    case "List": {
      return true;
    }
    case "Struct": {
      return namesOf(type.fields).some(([, field]) => holdsList(field));
    }
    default: {
      return false;
    }
  }
};

const drawProblems = (spec: BlockSpec): ReadonlyArray<BlockSpecProblem> => [
  ...namesOf(spec.draws).flatMap(([output, input]): Array<BlockSpecProblem> => {
    if (spec.kind !== "Gate") {
      return [{ _tag: "DrawsButNotGate", output }];
    }
    const drawn = own(spec.outputs, output);
    const from = own(spec.inputs, input);
    if (drawn === undefined) {
      return [{ _tag: "DrawsUnknownOutput", output }];
    }
    if (from === undefined) {
      return [{ _tag: "DrawsFromUnknownInput", output, input }];
    }
    return drawn._tag === "List" && sameType(drawn, from.type)
      ? []
      : [{ _tag: "DrawsDoNotFit", output, input }];
  }),
  // A gate that could say nothing of a list it gives out would leave open what the rule closes.
  // Only an output that is itself a list can be drawn, so a list inside a struct is a problem
  // too: it could be held to nothing.
  ...namesOf(spec.outputs).flatMap(([output, type]): Array<BlockSpecProblem> =>
    spec.kind === "Gate" && holdsList(type) && own(spec.draws, output) === undefined
      ? [{ _tag: "GateListNotDrawn", output }]
      : [],
  ),
];

/**
 * Checks one declaration against itself: every effect names a declared input or output,
 * `NothingToUndo` is claimed only by a block with no `Writes`, `Creates`, `Destroys` or `Records`,
 * a gate has none of those either (it shows its inputs and waits, so it cannot be the write it
 * guards) and no undo block, an undo is fed only from inputs and outputs the block declares, and
 * only a gate draws: each of its list outputs from an input that is a list of the same type.
 * Returns every problem; an empty list means the declaration is consistent.
 */
export const blockSpecProblems = (spec: BlockSpec): ReadonlyArray<BlockSpecProblem> => [
  ...spec.effects.flatMap((effect) => effectProblems(spec, effect)),
  ...gateUndoProblems(spec),
  ...undoProblems(spec),
  ...drawProblems(spec),
];
