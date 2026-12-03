import { Equal, Option, Result } from "effect";
import type { BlockSpec } from "../BlockSpec";
import type { DataType } from "../DataType";
import { sameType } from "../DataType";
import type { Name, ResourceKind, StepId } from "../ids";
import { namesOf, own } from "../ids";
import type { InvariantRef, Recipe, Step } from "../Recipe";
import type { Origin, ValidRecipe } from "../validate/index";
import { validate } from "../validate/index";
import { isSuccess } from "../validate/model";
import { failureTargetOf, sameCheck } from "./edits";
import { listShape } from "./shape";

// What changed between a published version and a draft (design decisions 52 and 71): what the
// publish drawer lists and the marks on the cards show. A step is the same step when it has the
// same id, so a renamed step is one removed and one added.

/** What of a step both versions have is different. */
export type StepDifference =
  | "Block"
  | "Inputs"
  | "ForEach"
  /** Where it leads when it fails. */
  | "Failure"
  /** How the run ends after it, for the last step of the main path or of a failure path. */
  | "End"
  /** Its place among the steps both versions have, or the part of the list it is in. */
  | "Moved";

export type StepChange = {
  readonly step: StepId;
  readonly differences: readonly [StepDifference, ...Array<StepDifference>];
};

/**
 * One kind of thing a run does to one kind of resource. `input` is the recipe input the resource
 * is, or is an item of; none for a resource the run made itself.
 */
export type RunTouch = {
  readonly effect: "Reads" | "Writes" | "Destroys" | "Creates";
  readonly kind: ResourceKind;
  readonly input: Option.Option<Name>;
};

export type Changes = {
  readonly steps: {
    readonly added: ReadonlyArray<StepId>;
    readonly removed: ReadonlyArray<StepId>;
    readonly changed: ReadonlyArray<StepChange>;
  };
  readonly checks: {
    readonly added: ReadonlyArray<InvariantRef>;
    /** A check removed weakens the recipe: the publish drawer names every one. */
    readonly removed: ReadonlyArray<InvariantRef>;
  };
  readonly inputs: {
    readonly added: ReadonlyArray<Name>;
    readonly removed: ReadonlyArray<Name>;
    /** Those whose type is another. */
    readonly changed: ReadonlyArray<Name>;
  };
  readonly details: ReadonlyArray<"Title" | "Description">;
  /**
   * What a run of the draft touches that no run of the published version did. Known only when
   * both pass the validator, since a touch is read from a recipe's paths.
   */
  readonly newlyTouched:
    | { readonly _tag: "NotCompared" }
    | { readonly _tag: "Compared"; readonly touches: ReadonlyArray<RunTouch> };
};

const kindsOf = (type: DataType | undefined): ReadonlyArray<ResourceKind> => {
  switch (type?._tag) {
    case "Resource": {
      return [type.kind];
    }
    case "List": {
      return kindsOf(type.item);
    }
    case "Struct": {
      return Object.values(type.fields).flatMap(kindsOf);
    }
    default: {
      return [];
    }
  }
};

/** The recipe input a value is or is an item of, if it is one; nothing at all for a value that is not there. */
const sourceOf = (origin: Origin): Option.Option<Option.Option<Name>> => {
  switch (origin._tag) {
    case "Nothing": {
      return Option.none();
    }
    case "ItemOf": {
      return sourceOf(origin.list);
    }
    case "RecipeInput": {
      return Option.some(Option.some(origin.name));
    }
    case "StepOutput":
    case "Literal": {
      return Option.some(Option.none());
    }
  }
};

const sameTouch = (a: RunTouch, b: RunTouch): boolean =>
  a.effect === b.effect &&
  a.kind === b.kind &&
  Option.getOrUndefined(a.input) === Option.getOrUndefined(b.input);

/** Everything a run of the recipe can touch, over all its paths, each once. */
export const touchesOf = (valid: ValidRecipe): ReadonlyArray<RunTouch> => {
  const all = valid.views.flatMap((view) =>
    view.entries.flatMap(({ block, creates, touches }): Array<RunTouch> => [
      ...touches.flatMap((touch) =>
        Option.match(sourceOf(touch.origin), {
          onNone: () => [],
          onSome: (input) =>
            kindsOf(own(block.inputs, touch.input)?.type).map((kind) => ({
              effect: touch.effect,
              kind,
              input,
            })),
        }),
      ),
      ...creates.flatMap((made) =>
        kindsOf(own(block.outputs, made.output)).map((kind) => ({
          effect: "Creates" as const,
          kind,
          input: Option.none(),
        })),
      ),
    ]),
  );
  return all.filter((touch, index) => all.findIndex((each) => sameTouch(each, touch)) === index);
};

/** The steps of a recipe in the list's order, each with the part of the list it is in. */
const placesOf = (recipe: Recipe): ReadonlyArray<readonly [StepId, string]> =>
  Result.match(listShape(recipe), {
    // A recipe that is no list is not edited, so nothing in it has moved.
    onFailure: () => [],
    onSuccess: (shape) => [
      ...shape.main.map((step) => [step, "Main"] as const),
      // Each failure path is a part of its own: a step that changes paths runs after other failures.
      ...shape.failurePaths.flatMap((path, index) =>
        path.steps.map((step) => [step, `Beside ${index}`] as const),
      ),
      ...shape.finally.map((step) => [step, "Finally"] as const),
    ],
  });

/** The longest run of steps that are in both lists in the same order. */
const kept = (a: ReadonlyArray<StepId>, b: ReadonlyArray<StepId>): ReadonlyArray<StepId> => {
  // `longest[i][j]` is the length of the longest for `a` from `i` and `b` from `j`.
  const longest = Array.from({ length: a.length + 1 }, () =>
    Array.from({ length: b.length + 1 }, () => 0),
  );
  const at = (i: number, j: number): number => longest[i]?.[j] ?? 0;
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      const row = longest[i];
      if (row !== undefined) {
        row[j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
      }
    }
  }
  const steps: Array<StepId> = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const step = a[i];
    if (step !== undefined && step === b[j]) {
      steps.push(step);
      i += 1;
      j += 1;
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return steps;
};

type Placed = ReadonlyArray<readonly [StepId, string]>;

/** The steps of one version that the other has too, in the first's order. */
const common = (places: Placed, other: Placed): ReadonlyArray<StepId> =>
  places.flatMap(([step]) => (other.some(([each]) => each === step) ? [step] : []));

/** The steps both versions have that are not where they were. */
const movedSteps = (published: Recipe, draft: Recipe): ReadonlyArray<StepId> => {
  const before = placesOf(published);
  const now = placesOf(draft);
  const partBefore = new Map(before);
  const still = kept(common(before, now), common(now, before));
  return now.flatMap(([step, part]) => {
    const was = partBefore.get(step);
    return was !== undefined && (was !== part || !still.includes(step)) ? [step] : [];
  });
};

/** Where a step's edge for success leads, if it ends the run. */
const endOf = (recipe: Recipe, step: StepId) => {
  const to = recipe.edges.find((edge) => edge.from === step && isSuccess(edge.on))?.to;
  return to?._tag === "End" ? to : undefined;
};

const differencesOf = (
  published: Recipe,
  draft: Recipe,
  was: Step,
  now: Step,
  moved: ReadonlyArray<StepId>,
): ReadonlyArray<StepDifference> => [
  ...(was.block === now.block && was.version === now.version ? [] : ["Block" as const]),
  ...(Equal.equals(was.inputs, now.inputs) ? [] : ["Inputs" as const]),
  ...(Equal.equals(was.forEach, now.forEach) ? [] : ["ForEach" as const]),
  ...(Equal.equals(failureTargetOf(published, was.id), failureTargetOf(draft, now.id))
    ? []
    : ["Failure" as const]),
  ...(Equal.equals(endOf(published, was.id), endOf(draft, now.id)) ? [] : ["End" as const]),
  ...(moved.includes(now.id) ? ["Moved" as const] : []),
];

/**
 * What a draft changes of the published version it would replace. `blocks` is the catalog both
 * are validated against, for what a run would newly touch.
 */
export const changesOf = (
  published: Recipe,
  draft: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
): Changes => {
  const moved = movedSteps(published, draft);
  const before = validate(published, blocks);
  const now = validate(draft, blocks);
  const touched =
    Result.isSuccess(before) && Result.isSuccess(now) ? touchesOf(before.success) : undefined;
  return {
    steps: {
      added: draft.nodes
        .filter((node) => !published.nodes.some((each) => each.id === node.id))
        .map((node) => node.id),
      removed: published.nodes
        .filter((node) => !draft.nodes.some((each) => each.id === node.id))
        .map((node) => node.id),
      changed: draft.nodes.flatMap((node): Array<StepChange> => {
        const was = published.nodes.find((each) => each.id === node.id);
        const [first, ...rest] =
          was === undefined ? [] : differencesOf(published, draft, was, node, moved);
        return first === undefined ? [] : [{ step: node.id, differences: [first, ...rest] }];
      }),
    },
    checks: {
      added: draft.invariants.filter(
        (check) => !published.invariants.some((each) => sameCheck(each, check)),
      ),
      removed: published.invariants.filter(
        (check) => !draft.invariants.some((each) => sameCheck(each, check)),
      ),
    },
    inputs: {
      added: namesOf(draft.inputs).flatMap(([name]) =>
        own(published.inputs, name) === undefined ? [name] : [],
      ),
      removed: namesOf(published.inputs).flatMap(([name]) =>
        own(draft.inputs, name) === undefined ? [name] : [],
      ),
      changed: namesOf(draft.inputs).flatMap(([name, input]) => {
        const was = own(published.inputs, name);
        return was === undefined || sameType(was.type, input.type) ? [] : [name];
      }),
    },
    details: [
      ...(published.title === draft.title ? [] : ["Title" as const]),
      ...(published.description === draft.description ? [] : ["Description" as const]),
    ],
    newlyTouched:
      touched === undefined || Result.isFailure(now)
        ? { _tag: "NotCompared" }
        : {
            _tag: "Compared",
            touches: touchesOf(now.success).filter(
              (touch) => !touched.some((each) => sameTouch(each, touch)),
            ),
          },
  };
};

/** Whether a draft changes anything of the published version. */
export const hasChanges = (changes: Changes): boolean =>
  [
    changes.steps.added,
    changes.steps.removed,
    changes.steps.changed,
    changes.checks.added,
    changes.checks.removed,
    changes.inputs.added,
    changes.inputs.removed,
    changes.inputs.changed,
    changes.details,
  ].some((each) => each.length > 0);
