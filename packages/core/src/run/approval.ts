import type { Schema } from "effect";
import { Option } from "effect";
import type { BlockSpec } from "../BlockSpec";
import type { Name } from "../ids";
import { namesOf, own } from "../ids";
import type { StepInputs } from "./values";

type Json = Schema.Json;

// `Array.isArray` does not narrow a readonly array out of a union.
const isList = (json: Json): json is ReadonlyArray<Json> => Array.isArray(json);

/**
 * A JSON value as text that is the same for the same value, whatever order its fields were
 * written in: two values are the same exactly when their texts are.
 */
const written = (json: Json): string => {
  if (isList(json)) {
    return `[${json.map(written).join(",")}]`;
  }
  if (typeof json !== "object" || json === null) {
    return JSON.stringify(json);
  }
  return `{${Object.keys(json)
    .toSorted()
    .map((key) => `${JSON.stringify(key)}:${written(json[key] ?? null)}`)
    .join(",")}}`;
};

/** A value an approval holds that its gate did not show, or holds more often than it was shown. */
export type NotShown = { readonly output: Name; readonly input: Name; readonly value: Json };

/**
 * The rule of a gate that approves a choice (M3 decision 8): every value of an output is one of
 * the values the input it is drawn from was given, no more times than the input holds it. A
 * value is compared whole. Returns each value that breaks the rule; an empty list means the
 * approval holds only what was shown.
 *
 * `draws` is the gate's declaration, `shown` what its inputs were given (`inputsOf`), and
 * `approved` the outputs of the approval. Approving nothing always holds. An input that was given
 * nothing showed nothing, and an output that is not drawn is not looked at.
 *
 * One function for the engine, which refuses such an approval, and for `followsRecipe`, which
 * finds one in a log.
 */
export const notAmongShown = (
  draws: BlockSpec["draws"],
  shown: StepInputs,
  approved: { readonly [name: string]: Json },
): ReadonlyArray<NotShown> =>
  namesOf(draws).flatMap(([output, input]) => {
    const offered = Option.getOrElse(own(shown, input) ?? Option.none(), (): Json => []);
    const left = new Map<string, number>();
    for (const value of isList(offered) ? offered : []) {
      left.set(written(value), (left.get(written(value)) ?? 0) + 1);
    }
    const chosen = own(approved, output);
    // The types say a drawn output is a list. One that is not is held to the rule as it stands.
    const values = chosen === undefined ? [] : isList(chosen) ? chosen : [chosen];
    return values.flatMap((value): Array<NotShown> => {
      const count = left.get(written(value)) ?? 0;
      left.set(written(value), count - 1);
      return count > 0 ? [] : [{ output, input, value }];
    });
  });
