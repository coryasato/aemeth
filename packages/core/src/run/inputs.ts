import { Schema } from "effect";
import { DataType } from "../DataType";
import { Name, namesOf, own } from "../ids";
import type { Recipe } from "../Recipe";
import { valueFits } from "../Value";

/**
 * What is wrong with the values a run was asked to start with. The engine's `InputsInvalid`
 * refusal carries a list of these as JSON text, which the start panel reads to put each one
 * beside its input.
 */
export const InputProblem = Schema.Union([
  Schema.TaggedStruct("InputMissing", { name: Name }),
  Schema.TaggedStruct("InputUnknown", { name: Schema.String }),
  Schema.TaggedStruct("InputDoesNotFit", { name: Name, expected: DataType }),
]);
export type InputProblem = typeof InputProblem.Type;

/** The detail of an `InputsInvalid` refusal, read from its JSON text. */
export const InputProblems = Schema.fromJsonString(Schema.Array(InputProblem));

/**
 * Checks the values a run is started with against the recipe's inputs: every input is given, each
 * value fits its type, and nothing else is given. Returns every problem; an empty list means the
 * run may start with them.
 */
export const inputProblems = (
  recipe: Recipe,
  inputs: { readonly [name: string]: Schema.Json },
): ReadonlyArray<InputProblem> => [
  ...namesOf(recipe.inputs).flatMap(([name, { type }]): Array<InputProblem> => {
    const given = own(inputs, name);
    if (given === undefined) {
      return [{ _tag: "InputMissing", name }];
    }
    return valueFits(type, given) ? [] : [{ _tag: "InputDoesNotFit", name, expected: type }];
  }),
  ...Object.keys(inputs).flatMap((name): Array<InputProblem> =>
    Object.hasOwn(recipe.inputs, name) ? [] : [{ _tag: "InputUnknown", name }],
  ),
];
