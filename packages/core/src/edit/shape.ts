import { Result } from "effect";
import type { StepId } from "../ids";
import type { Edge, Recipe } from "../Recipe";
import { isSuccess } from "../validate/model";

// What the list editor can draw (design decision 47): a main path, failure paths that end, and
// `finally`. A recipe document can say more, since several edges may enter one step. One that
// does opens read-only with the reason, and its checks still run.

/**
 * A chain of steps beside the main path, each leading to the next when it succeeds. `from` are
 * the main-path steps that lead to its first step when they fail or are denied, in the main
 * path's order. With none it is a failure path nothing leads to: what is left when the last step
 * that led to it is removed or pointed elsewhere (M4 decision 22). The validator calls its steps
 * unreachable.
 */
export type FailurePath = {
  readonly steps: readonly [StepId, ...Array<StepId>];
  readonly from: ReadonlyArray<StepId>;
};

/** A recipe as a list: every step is in exactly one of these places. */
export type ListShape = {
  /** From `start`, each step leading to the next when it succeeds or is approved. Empty when `start` names no step. */
  readonly main: ReadonlyArray<StepId>;
  /** In the order of their first steps in the document. */
  readonly failurePaths: ReadonlyArray<FailurePath>;
  readonly finally: ReadonlyArray<StepId>;
};

/** Why a recipe is not a list, with the steps at fault. */
export type NotAList =
  /** Two steps have this id. */
  | { readonly _tag: "DuplicateStepId"; readonly step: StepId }
  /** An edge or `finally` names a step that is not there. */
  | { readonly _tag: "UnknownStep"; readonly step: StepId }
  /** The step has two edges for when it succeeds, or two for when it fails. */
  | { readonly _tag: "TwoEdges"; readonly step: StepId; readonly on: "Success" | "Failure" }
  | { readonly _tag: "FinallyStepHasEdge"; readonly step: StepId }
  /** The step is on the main path and in `finally`, twice in `finally`, or in two failure paths. */
  | { readonly _tag: "StepInTwoPlaces"; readonly step: StepId }
  /** Following the steps from this one comes back to it. */
  | { readonly _tag: "Loops"; readonly step: StepId }
  /** `step` leads back to `into`, a step of the main path. */
  | { readonly _tag: "FailurePathRejoins"; readonly step: StepId; readonly into: StepId }
  /** `step` leads to `into`, a `finally` step. */
  | { readonly _tag: "FailurePathReachesFinally"; readonly step: StepId; readonly into: StepId }
  /** A step of a failure path has a failure path of its own. */
  | { readonly _tag: "FailurePathBranches"; readonly step: StepId };

/** The step an edge leads to, if it leads to one. */
export const stepOf = (edge: Edge | undefined): StepId | undefined =>
  edge?.to._tag === "Step" ? edge.to.id : undefined;

type Ways = { readonly onward: ReadonlyArray<Edge>; readonly failure: ReadonlyArray<Edge> };

type Followed = { readonly steps: ReadonlyArray<StepId>; readonly loopsAt: StepId | undefined };

/** Follows `next` from a step until it ends, or comes back to a step it has passed. */
const follow = (from: StepId | undefined, next: (step: StepId) => StepId | undefined): Followed => {
  const steps: Array<StepId> = [];
  for (let step = from; step !== undefined; step = next(step)) {
    if (steps.includes(step)) {
      return { steps, loopsAt: step };
    }
    steps.push(step);
  }
  return { steps, loopsAt: undefined };
};

/**
 * Whether the list editor can draw this recipe, and as what. A recipe with no steps is a list.
 * It reads the graph only: whether the recipe holds is the validator's to say.
 */
export const listShape = (recipe: Recipe): Result.Result<ListShape, NotAList> => {
  const ids = recipe.nodes.map((node) => node.id);
  const known = new Set(ids);
  const fail = (reason: NotAList) => Result.fail(reason);

  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated !== undefined) {
    return fail({ _tag: "DuplicateStepId", step: repeated });
  }
  const named = [
    ...recipe.edges.flatMap((edge) => [
      edge.from,
      ...(edge.to._tag === "Step" ? [edge.to.id] : []),
    ]),
    ...recipe.finally,
  ];
  const unknown = named.find((step) => !known.has(step));
  if (unknown !== undefined) {
    return fail({ _tag: "UnknownStep", step: unknown });
  }
  const twice = recipe.finally.find((step, index) => recipe.finally.indexOf(step) !== index);
  if (twice !== undefined) {
    return fail({ _tag: "StepInTwoPlaces", step: twice });
  }

  const ways = new Map<StepId, Ways>(
    ids.map((id) => {
      const from = recipe.edges.filter((edge) => edge.from === id);
      return [
        id,
        {
          onward: from.filter((edge) => isSuccess(edge.on)),
          failure: from.filter((edge) => !isSuccess(edge.on)),
        },
      ];
    }),
  );
  for (const [step, { failure, onward }] of ways) {
    if (onward.length > 1) {
      return fail({ _tag: "TwoEdges", step, on: "Success" });
    }
    if (failure.length > 1) {
      return fail({ _tag: "TwoEdges", step, on: "Failure" });
    }
  }
  const next = (step: StepId): StepId | undefined => stepOf(ways.get(step)?.onward[0]);
  const failsTo = (step: StepId): StepId | undefined => stepOf(ways.get(step)?.failure[0]);

  const last = new Set(recipe.finally);
  const withEdge = recipe.finally.find((step) => recipe.edges.some((edge) => edge.from === step));
  if (withEdge !== undefined) {
    return fail({ _tag: "FinallyStepHasEdge", step: withEdge });
  }

  const main = follow(known.has(recipe.start) ? recipe.start : undefined, next);
  if (main.loopsAt !== undefined) {
    return fail({ _tag: "Loops", step: main.loopsAt });
  }
  const mainInFinally = main.steps.find((step) => last.has(step));
  if (mainInFinally !== undefined) {
    return fail({ _tag: "StepInTwoPlaces", step: mainInFinally });
  }
  const onMain = new Set(main.steps);

  // Everything else is beside the main path: the steps of failure paths.
  const beside = ids.filter((id) => !onMain.has(id) && !last.has(id));
  for (const step of beside) {
    const into = next(step);
    if (into !== undefined && onMain.has(into)) {
      return fail({ _tag: "FailurePathRejoins", step, into });
    }
    if (into !== undefined && last.has(into)) {
      return fail({ _tag: "FailurePathReachesFinally", step, into });
    }
    if (failsTo(step) !== undefined) {
      return fail({ _tag: "FailurePathBranches", step });
    }
  }
  const entered = beside.flatMap((step) => {
    const into = next(step);
    return into === undefined ? [] : [into];
  });
  const merged = entered.find((step, index) => entered.indexOf(step) !== index);
  if (merged !== undefined) {
    return fail({ _tag: "StepInTwoPlaces", step: merged });
  }
  const heads = beside.filter((step) => !entered.includes(step));
  const chains = heads.map((head) => follow(head, next).steps);
  const placed = new Set(chains.flat());
  // A step beside the main path that no chain reaches from a first step is on a loop.
  const looping = beside.find((step) => !placed.has(step));
  if (looping !== undefined) {
    return fail({ _tag: "Loops", step: looping });
  }

  for (const step of main.steps) {
    const into = failsTo(step);
    if (into === undefined) {
      continue;
    }
    if (onMain.has(into)) {
      return fail({ _tag: "FailurePathRejoins", step, into });
    }
    if (last.has(into)) {
      return fail({ _tag: "FailurePathReachesFinally", step, into });
    }
    if (!heads.includes(into)) {
      return fail({ _tag: "StepInTwoPlaces", step: into });
    }
  }

  return Result.succeed({
    main: main.steps,
    failurePaths: chains.flatMap((steps): Array<FailurePath> => {
      const [head, ...rest] = steps;
      return head === undefined
        ? []
        : [{ steps: [head, ...rest], from: main.steps.filter((step) => failsTo(step) === head) }];
    }),
    finally: recipe.finally,
  });
};
