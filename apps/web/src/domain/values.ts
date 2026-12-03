import { namesOf } from "@aemeth/core";
import type { Binding, ListShape, Recipe, StepId } from "@aemeth/core";

// The values lane (M4 Part E, E2; design decision 70): the recipe's data in one view, a column
// a value, in line with the cards. Read from the draft's bindings alone, so it is drawn whether
// or not the checks hold.

/** A step that takes a value, and whether it takes it only if it was made (a Finally step's). */
type Taker = { readonly step: StepId; readonly ifMade: boolean };

/**
 * One column: a recipe input, or what one step gives that other steps take. Its key cannot be
 * another column's: an input's starts `in/`, an output's `out/`, whatever the names.
 */
export type ValueColumn =
  | {
      readonly _tag: "Input";
      readonly key: string;
      readonly name: string;
      readonly takers: ReadonlyArray<Taker>;
    }
  | {
      readonly _tag: "Output";
      readonly key: string;
      readonly giver: StepId;
      /** A step's outputs that the same steps take are one column. */
      readonly names: ReadonlyArray<string>;
      readonly takers: ReadonlyArray<Taker>;
    };

const bindingsOf = (draft: Recipe, step: StepId): ReadonlyArray<Binding> => {
  const node = draft.nodes.find((each) => each.id === step);
  return node === undefined
    ? []
    : [...Object.values(node.inputs), ...(node.forEach === undefined ? [] : [node.forEach.over])];
};

/** The steps in the order the spine draws them: the main path, each failure path, then Finally. */
const orderOf = (shape: ListShape): ReadonlyArray<StepId> => [
  ...shape.main,
  ...shape.failurePaths.flatMap((path) => path.steps),
  ...shape.finally,
];

/**
 * The columns of the values lane. Every recipe input is one, taken or not, in the recipe's
 * order. Then each step's outputs that some step takes, in the spine's order; outputs of one
 * step taken by the same steps share a column.
 */
export const valueColumnsOf = (draft: Recipe, shape: ListShape): ReadonlyArray<ValueColumn> => {
  const order = orderOf(shape);
  const takersOf = (matches: (binding: Binding) => boolean): ReadonlyArray<Taker> =>
    order.flatMap((step) => {
      const found = bindingsOf(draft, step).filter(matches);
      return found.length === 0
        ? []
        : [{ step, ifMade: found.every((binding) => binding._tag === "OptionalStepOutput") }];
    });

  const inputs = namesOf(draft.inputs).map(([name]): ValueColumn => ({
    _tag: "Input",
    key: `in/${name}`,
    name,
    takers: takersOf((binding) => binding._tag === "RecipeInput" && binding.name === name),
  }));

  const outputs = order.flatMap((giver) => {
    const taken = new Map<string, ReadonlyArray<Taker>>();
    for (const step of order) {
      for (const binding of bindingsOf(draft, step)) {
        if (
          (binding._tag === "StepOutput" || binding._tag === "OptionalStepOutput") &&
          binding.step === giver &&
          !taken.has(binding.output)
        ) {
          taken.set(
            binding.output,
            takersOf(
              (each) =>
                (each._tag === "StepOutput" || each._tag === "OptionalStepOutput") &&
                each.step === giver &&
                each.output === binding.output,
            ),
          );
        }
      }
    }
    const columns: Array<{ names: Array<string>; takers: ReadonlyArray<Taker> }> = [];
    for (const [output, takers] of taken) {
      const same = columns.find(
        (column) => JSON.stringify(column.takers) === JSON.stringify(takers),
      );
      if (same === undefined) {
        columns.push({ names: [output], takers });
      } else {
        same.names.push(output);
      }
    }
    return columns.map((column): ValueColumn => ({
      _tag: "Output",
      key: `out/${giver}/${column.names.join(",")}`,
      giver,
      names: column.names,
      takers: column.takers,
    }));
  });

  return [...inputs, ...outputs];
};
