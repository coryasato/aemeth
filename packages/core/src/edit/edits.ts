import { Equal, Result, Schema } from "effect";
import type { BlockSpec } from "../BlockSpec";
import type { DataType } from "../DataType";
import type { BlockId, Name, RecipeId, Version } from "../ids";
import { namesOf, own, StepId } from "../ids";
import type { Binding, EdgeTarget, ForEach, InvariantRef, Outcome, Recipe, Step } from "../Recipe";
import { isSuccess } from "../validate/model";
import type { ListShape } from "./shape";
import { listShape } from "./shape";

// The builder's edits (M4, "Core's additions"): pure functions over a recipe document. None
// refuses and none throws. An edit that cannot apply, because it names a step that is not there
// or because the recipe is not a list, gives back the recipe it was given, the same object. An
// edit of a list gives a list (M4 decision 8); whether the result holds is the validator's to
// say, since a draft that does not hold is a state and not an error.
//
// Every edit takes values already decoded by core's Schemas, so what it gives decodes as a
// `Recipe` (M4 decision 21). `Prose` has no brand: a title or a description must have been
// decoded as one.

/** Where a step is put, by `addStep` and `moveStep`. */
export const StepPlace = Schema.TaggedUnion({
  /** Next after this step, in whichever part of the list it is. */
  After: { step: StepId },
  FirstInMain: {},
  /** Before the first step of a failure path, so the steps that led to that one lead to this. */
  FirstInFailurePath: { head: StepId },
  /** As a failure path of its own, which this main-path step leads to when it fails. */
  NewFailurePath: { from: StepId },
  FirstInFinally: {},
});
export type StepPlace = typeof StepPlace.Type;

/** Where a step that fails, or a gate that is denied, leads. */
export const FailureTarget = Schema.TaggedUnion({
  /** No edge: the main path ends as failed and the undo phase runs. */
  Default: {},
  EndFailed: { undo: Schema.Literals(["Run", "Skip"]) },
  /** The run ends as succeeded all the same. No recipe file says this; a document can. */
  EndSucceeded: {},
  /** The first step of a failure path. Only a main-path step can lead to one. */
  Path: { head: StepId },
});
export type FailureTarget = typeof FailureTarget.Type;

type End = Exclude<EdgeTarget, { readonly _tag: "Step" }>;

/** A run of steps, each leading to the next, and where the last leads if it says. */
type Chain = { readonly steps: ReadonlyArray<StepId>; readonly end: End | undefined };

/** A list-shaped recipe's graph, as the edits change it. `edgesOf` writes it back as edges. */
type Graph = {
  readonly main: Chain;
  readonly paths: ReadonlyArray<Chain>;
  readonly finally: ReadonlyArray<StepId>;
  /** Where each step with an edge for its failure leads. A step is led to only by a main-path step, and only the first of a failure path. */
  readonly failure: ReadonlyMap<StepId, EdgeTarget>;
};

const toStep = (id: StepId): EdgeTarget => ({ _tag: "Step", id });

const graphOf = (recipe: Recipe, shape: ListShape): Graph => {
  const chain = (steps: ReadonlyArray<StepId>): Chain => {
    const end = recipe.edges.find((edge) => edge.from === steps.at(-1) && isSuccess(edge.on))?.to;
    return { steps, end: end === undefined || end._tag === "Step" ? undefined : end };
  };
  return {
    main: chain(shape.main),
    paths: shape.failurePaths.map((path) => chain(path.steps)),
    finally: shape.finally,
    failure: new Map(
      recipe.edges.flatMap((edge) => (isSuccess(edge.on) ? [] : [[edge.from, edge.to]])),
    ),
  };
};

// `step<n>` is a camel-case word, so it is a `StepId` without being decoded.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const numbered = (n: number) => `step${n}` as StepId;

const firstFree = (taken: ReadonlyArray<StepId>): StepId => {
  let n = 1;
  while (taken.includes(numbered(n))) {
    n += 1;
  }
  return numbered(n);
};

/**
 * The steps a recipe's inputs and checks name. Some may not be there: `removeStep` leaves what
 * names the step it removes for the validator to report.
 */
const referenced = (recipe: Recipe): ReadonlyArray<StepId> => {
  const found: Array<StepId> = [];
  const note = (step: StepId): StepId => {
    found.push(step);
    return step;
  };
  withBindings(recipe, (binding) =>
    binding._tag === "StepOutput" || binding._tag === "OptionalStepOutput"
      ? { ...binding, step: note(binding.step) }
      : binding,
  );
  for (const check of recipe.invariants) {
    checkOfSteps(check, note);
  }
  return found;
};

/**
 * The id `addStep` gives the next step: the first of `step1`, `step2`, … that no step has and
 * that no input or check names. A removed step's id is not given again while something still
 * names it, or a check of that step would come to hold of another without anyone deciding so.
 */
export const nextStepId = (recipe: Recipe): StepId =>
  firstFree([...recipe.nodes.map((node) => node.id), ...referenced(recipe)]);

/**
 * A recipe with no steps, as a new draft starts (M4, "Where recipes live"): version 1, its
 * description the title's text, and its `start` the id the first step added will take. It
 * decodes as a recipe and does not hold until it has a step.
 */
export const emptyRecipe = (id: RecipeId, title: string): Recipe => ({
  format: 1,
  id,
  // 1 is a `Version` without being decoded.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  version: 1 as Version,
  title,
  description: title,
  start: numbered(1),
  inputs: {},
  nodes: [],
  edges: [],
  finally: [],
  invariants: [],
});

/**
 * The recipe with its graph written from `graph`: `start`, the steps in the list's order, the
 * edges and `finally`. An edge keeps the outcome it was written with. A new edge is given the
 * outcome its step's block has, an approval or a denial for a gate.
 */
const written = (
  recipe: Recipe,
  nodes: ReadonlyArray<Step>,
  graph: Graph,
  blocks: ReadonlyArray<BlockSpec>,
): Recipe => {
  const order = [
    ...graph.main.steps,
    ...graph.paths.flatMap((path) => path.steps),
    ...graph.finally,
  ];
  const isGate = (step: StepId): boolean => {
    const node = nodes.find((each) => each.id === step);
    return blocks.some(
      (block) =>
        block.id === node?.block && block.version === node.version && block.kind === "Gate",
    );
  };
  const outcome = (step: StepId, success: boolean): Outcome => {
    const had = recipe.edges.find((edge) => edge.from === step && isSuccess(edge.on) === success);
    if (had !== undefined) {
      return had.on;
    }
    if (isGate(step)) {
      return success ? "Approved" : "Denied";
    }
    return success ? "Succeeded" : "Failed";
  };
  const edgesOf = (chain: Chain): Recipe["edges"] => [
    ...chain.steps.flatMap((step, index) => {
      const after = chain.steps[index + 1];
      const to = after === undefined ? chain.end : toStep(after);
      return to === undefined ? [] : [{ from: step, on: outcome(step, true), to }];
    }),
    ...chain.steps.flatMap((step) => {
      const to = graph.failure.get(step);
      return to === undefined ? [] : [{ from: step, on: outcome(step, false), to }];
    }),
  ];
  // With no main path, `start` must name no step: one that does would put that step on it.
  const start = order.includes(recipe.start) ? firstFree(order) : recipe.start;
  return {
    ...recipe,
    start: graph.main.steps[0] ?? start,
    nodes: order.flatMap((id) => nodes.filter((node) => node.id === id)),
    edges: [graph.main, ...graph.paths].flatMap(edgesOf),
    finally: graph.finally,
  };
};

/**
 * The graph with a step taken out of the list. The steps around it close up. If it was the first
 * of a failure path, the steps that led to it lead to the next of that path, or take the default
 * if it was the only one.
 */
const without = (graph: Graph, step: StepId): Graph => {
  const heir = graph.paths.find((path) => path.steps[0] === step)?.steps[1];
  const less = (steps: ReadonlyArray<StepId>) => steps.filter((each) => each !== step);
  return {
    main: { ...graph.main, steps: less(graph.main.steps) },
    paths: graph.paths
      .map((path) => ({ ...path, steps: less(path.steps) }))
      .filter((path) => path.steps.length > 0),
    finally: less(graph.finally),
    failure: new Map(
      [...graph.failure].flatMap(([from, to]): Array<[StepId, EdgeTarget]> => {
        if (from === step) {
          return [];
        }
        if (to._tag !== "Step" || to.id !== step) {
          return [[from, to]];
        }
        return heir === undefined ? [] : [[from, toStep(heir)]];
      }),
    ),
  };
};

const after = (steps: ReadonlyArray<StepId>, anchor: StepId, step: StepId): ReadonlyArray<StepId> =>
  steps.flatMap((each) => (each === anchor ? [each, step] : [each]));

/** A failure path ends the run as failed, with the undo phase, until `setFailurePathEnd` says otherwise. */
const failedEnd: End = { _tag: "End", result: "Failed", undo: "Run" };

/**
 * The graph with a step that is in no part of it put at a place, or nothing if the place is not
 * there. `fails` is where the step leads when it fails: kept on the main path, kept on a failure
 * path unless it is a failure path of its own, and dropped in `finally`, whose steps have no edges.
 */
const placed = (
  graph: Graph,
  step: StepId,
  place: StepPlace,
  fails: EdgeTarget | undefined,
): Graph | undefined => {
  const failing = (to: EdgeTarget | undefined, more: ReadonlyArray<[StepId, EdgeTarget]> = []) =>
    new Map([...graph.failure, ...more, ...(to === undefined ? [] : [[step, to] as const])]);
  const beside = fails?._tag === "Step" ? undefined : fails;
  switch (place._tag) {
    case "FirstInMain": {
      return {
        ...graph,
        main: { ...graph.main, steps: [step, ...graph.main.steps] },
        failure: failing(fails),
      };
    }
    case "FirstInFinally": {
      return { ...graph, finally: [step, ...graph.finally] };
    }
    case "FirstInFailurePath": {
      if (!graph.paths.some((path) => path.steps[0] === place.head)) {
        return undefined;
      }
      const led = [...graph.failure].flatMap(([from, to]): Array<[StepId, EdgeTarget]> =>
        to._tag === "Step" && to.id === place.head ? [[from, toStep(step)]] : [],
      );
      return {
        ...graph,
        paths: graph.paths.map((path) =>
          path.steps[0] === place.head ? { ...path, steps: [step, ...path.steps] } : path,
        ),
        failure: failing(beside, led),
      };
    }
    case "NewFailurePath": {
      if (!graph.main.steps.includes(place.from)) {
        return undefined;
      }
      return {
        ...graph,
        paths: [...graph.paths, { steps: [step], end: failedEnd }],
        failure: failing(beside, [[place.from, toStep(step)]]),
      };
    }
    case "After": {
      const anchor = place.step;
      if (graph.main.steps.includes(anchor)) {
        return {
          ...graph,
          main: { ...graph.main, steps: after(graph.main.steps, anchor, step) },
          failure: failing(fails),
        };
      }
      if (graph.finally.includes(anchor)) {
        return { ...graph, finally: after(graph.finally, anchor, step) };
      }
      if (!graph.paths.some((path) => path.steps.includes(anchor))) {
        return undefined;
      }
      return {
        ...graph,
        paths: graph.paths.map((path) => ({ ...path, steps: after(path.steps, anchor, step) })),
        failure: failing(beside),
      };
    }
  }
};

/** The recipe's graph if it is a list that has the step. */
const graphWith = (recipe: Recipe, step: StepId): Graph | undefined => {
  const shape = listShape(recipe);
  return Result.isSuccess(shape) && recipe.nodes.some((node) => node.id === step)
    ? graphOf(recipe, shape.success)
    : undefined;
};

/**
 * Adds a step that uses a block, with no input bound, and gives it `nextStepId`. Nothing is
 * added if the place is not there: its step is missing, is not the first of a failure path, or
 * is not on the main path, as the place asks.
 */
export const addStep = (
  recipe: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
  place: StepPlace,
  block: BlockId,
  version: Version,
): Recipe => {
  const shape = listShape(recipe);
  if (Result.isFailure(shape)) {
    return recipe;
  }
  const id = nextStepId(recipe);
  const graph = placed(graphOf(recipe, shape.success), id, place, undefined);
  const node: Step = { _tag: "Step", id, block, version, inputs: {} };
  return graph === undefined ? recipe : written(recipe, [...recipe.nodes, node], graph, blocks);
};

/**
 * Removes a step, and joins the step before it to the step after. What still names it, an input
 * bound to one of its outputs or a check, is left as it is for the validator to report: removing
 * a declared check weakens a recipe, so it is never done for the person (design decision 52).
 */
export const removeStep = (recipe: Recipe, step: StepId): Recipe => {
  const graph = graphWith(recipe, step);
  return graph === undefined
    ? recipe
    : written(
        recipe,
        recipe.nodes.filter((node) => node.id !== step),
        without(graph, step),
        // Closing up writes no new edge, so no block's kind is asked for.
        [],
      );
};

const names = (place: StepPlace): StepId | undefined => {
  switch (place._tag) {
    case "After": {
      return place.step;
    }
    case "FirstInFailurePath": {
      return place.head;
    }
    case "NewFailurePath": {
      return place.from;
    }
    case "FirstInMain":
    case "FirstInFinally": {
      return undefined;
    }
  }
};

/**
 * Moves a step to a place, with its inputs and, where the place allows one, where it leads when
 * it fails. Nothing moves if the place is not there or is named by the step itself.
 */
export const moveStep = (
  recipe: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
  step: StepId,
  place: StepPlace,
): Recipe => {
  const graph = graphWith(recipe, step);
  if (graph === undefined || names(place) === step) {
    return recipe;
  }
  const moved = placed(without(graph, step), step, place, graph.failure.get(step));
  return moved === undefined ? recipe : written(recipe, recipe.nodes, moved, blocks);
};

const edgeOf = (target: Exclude<FailureTarget, { readonly _tag: "Default" }>): EdgeTarget => {
  switch (target._tag) {
    case "EndFailed": {
      return { _tag: "End", result: "Failed", undo: target.undo };
    }
    case "EndSucceeded": {
      return { _tag: "End", result: "Succeeded" };
    }
    case "Path": {
      return toStep(target.head);
    }
  }
};

/**
 * Sets where a step leads when it fails. Nothing changes for a `finally` step, which has no
 * edges, or for a failure path that is not there or would start from a step off the main path.
 * A failure path that nothing leads to any more stays, with its steps (M4 decision 22).
 */
export const setFailureTarget = (
  recipe: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
  step: StepId,
  target: FailureTarget,
): Recipe => {
  const graph = graphWith(recipe, step);
  if (graph === undefined || graph.finally.includes(step)) {
    return recipe;
  }
  const noSuchPath =
    target._tag === "Path" &&
    !(graph.main.steps.includes(step) && graph.paths.some((path) => path.steps[0] === target.head));
  if (noSuchPath) {
    return recipe;
  }
  const failure = new Map(graph.failure);
  failure.delete(step);
  if (target._tag !== "Default") {
    failure.set(step, edgeOf(target));
  }
  return written(recipe, recipe.nodes, { ...graph, failure }, blocks);
};

/** Where a step leads when it fails, as its edge says. `Default` for a step with no such edge, or that is not there. */
export const failureTargetOf = (recipe: Recipe, step: StepId): FailureTarget => {
  const to = recipe.edges.find((edge) => edge.from === step && !isSuccess(edge.on))?.to;
  if (to === undefined) {
    return { _tag: "Default" };
  }
  if (to._tag === "Step") {
    return { _tag: "Path", head: to.id };
  }
  return to.result === "Succeeded"
    ? { _tag: "EndSucceeded" }
    : { _tag: "EndFailed", undo: to.undo };
};

/** Sets whether the run undoes its steps after a failure path, named by its first step, has run. */
export const setFailurePathEnd = (
  recipe: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
  head: StepId,
  undo: "Run" | "Skip",
): Recipe => {
  const graph = graphWith(recipe, head);
  if (graph === undefined || !graph.paths.some((path) => path.steps[0] === head)) {
    return recipe;
  }
  const end: End = { _tag: "End", result: "Failed", undo };
  const paths = graph.paths.map((path) => (path.steps[0] === head ? { ...path, end } : path));
  return written(recipe, recipe.nodes, { ...graph, paths }, blocks);
};

const withNode = (recipe: Recipe, step: StepId, change: (node: Step) => Step): Recipe =>
  recipe.nodes.some((node) => node.id === step)
    ? { ...recipe, nodes: recipe.nodes.map((node) => (node.id === step ? change(node) : node)) }
    : recipe;

/** A record's entries, changed or dropped, with its names still typed. */
const entries = <A>(
  record: { readonly [name: Name]: A },
  change: (name: Name, value: A) => ReadonlyArray<[Name, A]>,
): { readonly [name: Name]: A } =>
  Object.fromEntries(namesOf(record).flatMap(([name, value]) => change(name, value)));

/**
 * Sets the block a step uses. The step's edges take the outcomes of the block's kind: an approval
 * and a denial for a gate, a success and a failure for the rest, and for a block that is not
 * among `blocks`. If it is among them, the step keeps only the inputs the new block has too.
 */
export const setBlock = (
  recipe: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
  step: StepId,
  block: BlockId,
  version: Version,
): Recipe => {
  const spec = blocks.find((each) => each.id === block && each.version === version);
  const changed = withNode(recipe, step, (node) => ({
    ...node,
    block,
    version,
    inputs:
      spec === undefined
        ? node.inputs
        : entries(node.inputs, (name, binding) =>
            own(spec.inputs, name) === undefined ? [] : [[name, binding]],
          ),
  }));
  if (changed === recipe) {
    return recipe;
  }
  // A block the catalog does not have counts as one that succeeds or fails (M4 decision 23).
  const outcome = (success: boolean): Outcome => {
    if (spec?.kind === "Gate") {
      return success ? "Approved" : "Denied";
    }
    return success ? "Succeeded" : "Failed";
  };
  return {
    ...changed,
    edges: changed.edges.map((edge) =>
      edge.from === step ? { ...edge, on: outcome(isSuccess(edge.on)) } : edge,
    ),
  };
};

/** Binds an input of a step. */
export const setBinding = (recipe: Recipe, step: StepId, input: Name, binding: Binding): Recipe =>
  withNode(recipe, step, (node) => ({ ...node, inputs: { ...node.inputs, [input]: binding } }));

/** Leaves an input of a step unbound. */
export const clearBinding = (recipe: Recipe, step: StepId, input: Name): Recipe =>
  withNode(recipe, step, (node) => ({
    ...node,
    inputs: entries(node.inputs, (name, binding) => (name === input ? [] : [[name, binding]])),
  }));

/** Makes a step run once for each item of a list. */
export const setForEach = (recipe: Recipe, step: StepId, forEach: ForEach): Recipe =>
  withNode(recipe, step, (node) => ({ ...node, forEach }));

/** Makes a step run once. An input still bound to the item is left for the validator to report. */
export const clearForEach = (recipe: Recipe, step: StepId): Recipe =>
  withNode(recipe, step, ({ forEach: _, ...node }) => node);

const withBindings = (recipe: Recipe, change: (binding: Binding) => Binding): Recipe => ({
  ...recipe,
  nodes: recipe.nodes.map((node) => {
    const inputs = entries(node.inputs, (name, binding) => [[name, change(binding)]]);
    return node.forEach === undefined
      ? { ...node, inputs }
      : { ...node, inputs, forEach: { ...node.forEach, over: change(node.forEach.over) } };
  }),
});

const checkOfSteps = (check: InvariantRef, to: (step: StepId) => StepId): InvariantRef => {
  switch (check.rule) {
    case "NeverWritten":
    case "NoWriteBeforeApproval": {
      return check;
    }
    case "CleanedUp":
    case "RequiredForSuccess": {
      return { ...check, step: to(check.step) };
    }
    case "AfterFailure": {
      return { ...check, step: to(check.step), then: to(check.then) };
    }
    case "DestroysOnlyApproved": {
      return { ...check, gate: to(check.gate) };
    }
    case "OnlyAfter": {
      const [first, ...rest] = check.requires;
      return { ...check, step: to(check.step), requires: [to(first), ...rest.map(to)] };
    }
  }
};

/**
 * Gives a step another id, everywhere the document names it: `start`, the edges, `finally`,
 * every input bound to one of its outputs, and every check. Nothing changes if a step has the
 * new id already.
 */
export const renameStep = (recipe: Recipe, step: StepId, to: StepId): Recipe => {
  const ids = recipe.nodes.map((node) => node.id);
  if (!ids.includes(step) || ids.includes(to)) {
    return recipe;
  }
  const renamed = (id: StepId): StepId => (id === step ? to : id);
  const bound = withBindings(recipe, (binding) =>
    binding._tag === "StepOutput" || binding._tag === "OptionalStepOutput"
      ? { ...binding, step: renamed(binding.step) }
      : binding,
  );
  // A recipe with no main path has a `start` that names no step. The new id must not make it name this one.
  const start = recipe.start === to ? firstFree([...ids, to]) : renamed(recipe.start);
  return {
    ...bound,
    start,
    nodes: bound.nodes.map((node) => ({ ...node, id: renamed(node.id) })),
    edges: recipe.edges.map((edge) => ({
      ...edge,
      from: renamed(edge.from),
      to: edge.to._tag === "Step" ? toStep(renamed(edge.to.id)) : edge.to,
    })),
    finally: recipe.finally.map(renamed),
    invariants: recipe.invariants.map((check) => checkOfSteps(check, renamed)),
  };
};

/** Sets the recipe's title, which must be `Prose`. */
export const setTitle = (recipe: Recipe, title: string): Recipe => ({ ...recipe, title });

/** Sets the recipe's description, which must be `Prose`. */
export const setDescription = (recipe: Recipe, description: string): Recipe => ({
  ...recipe,
  description,
});

/** Adds a recipe input. Nothing changes if the recipe has one by that name. */
export const addInput = (recipe: Recipe, name: Name, type: DataType): Recipe =>
  own(recipe.inputs, name) === undefined
    ? { ...recipe, inputs: { ...recipe.inputs, [name]: { type } } }
    : recipe;

/**
 * Gives a recipe input another name, in every input bound to it and every check that names it.
 * Nothing changes if the recipe has no such input, or has one by the new name.
 */
export const renameInput = (recipe: Recipe, name: Name, to: Name): Recipe => {
  if (own(recipe.inputs, name) === undefined || own(recipe.inputs, to) !== undefined) {
    return recipe;
  }
  const bound = withBindings(recipe, (binding) =>
    binding._tag === "RecipeInput" && binding.name === name ? { ...binding, name: to } : binding,
  );
  return {
    ...bound,
    inputs: entries(recipe.inputs, (each, input) => [[each === name ? to : each, input]]),
    invariants: recipe.invariants.map((check) =>
      (check.rule === "NeverWritten" || check.rule === "NoWriteBeforeApproval") &&
      check.input === name
        ? { ...check, input: to }
        : check,
    ),
  };
};

/** Removes a recipe input. What is bound to it, and a check that names it, are left for the validator to report. */
export const removeInput = (recipe: Recipe, name: Name): Recipe =>
  own(recipe.inputs, name) === undefined
    ? recipe
    : {
        ...recipe,
        inputs: entries(recipe.inputs, (each, input) => (each === name ? [] : [[each, input]])),
      };

/**
 * Gives a recipe input another type, in its place. What is bound to it is left for the
 * validator to hold to the new type. Nothing changes if the recipe has no such input.
 */
export const setInputType = (recipe: Recipe, name: Name, type: DataType): Recipe =>
  own(recipe.inputs, name) === undefined
    ? recipe
    : {
        ...recipe,
        inputs: entries(recipe.inputs, (each, input) => [
          [each, each === name ? { ...input, type } : input],
        ]),
      };

/** Whether two declared checks are the same rule of the same things. */
export const sameCheck = (a: InvariantRef, b: InvariantRef): boolean => Equal.equals(a, b);

/** Declares a check. Nothing changes if the recipe declares the same one already. */
export const addCheck = (recipe: Recipe, check: InvariantRef): Recipe =>
  recipe.invariants.some((each) => sameCheck(each, check))
    ? recipe
    : { ...recipe, invariants: [...recipe.invariants, check] };

/** Takes a declared check away. Publishing names it as removed (design decision 52). */
export const removeCheck = (recipe: Recipe, check: InvariantRef): Recipe =>
  recipe.invariants.some((each) => sameCheck(each, check))
    ? { ...recipe, invariants: recipe.invariants.filter((each) => !sameCheck(each, check)) }
    : recipe;
