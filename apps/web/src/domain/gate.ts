import type { RunEvent, StepId, ValidRecipe } from "@aemeth/core";
import { inputsOf, namesOf, own, valuesOf } from "@aemeth/core";
import { Name } from "@aemeth/core";
import { Option, Schema } from "effect";

// What an open gate asks a person to approve (M3 decision 8): one list for each output the
// gate's declaration draws from an input, holding the values that input was given, read from the
// run's log by core's `inputsOf`. What is sent is always some of those values, whole.

type Json = Schema.Json;

/** One value a gate shows. `key` is its place in the list: two values may be the same. */
export const GateItem = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  hint: Schema.String,
  value: Schema.Json,
});
export type GateItem = typeof GateItem.Type;

/** One list to approve from: the output it fills, and the input it was shown. */
export const GateList = Schema.Struct({
  output: Name,
  input: Name,
  items: Schema.Array(GateItem),
});
export type GateList = typeof GateList.Type;

const isList = (json: Json): json is ReadonlyArray<Json> => Array.isArray(json);

/** How a value is named in a list: a resource by its id with its kind beside it, or as written. */
const itemOf = (value: Json, index: number): GateItem => {
  const key = String(index);
  if (typeof value === "string") {
    return { key, label: value, hint: "", value };
  }
  if (typeof value === "object" && value !== null && !isList(value)) {
    const id = value["id"] ?? value["name"];
    const kind = value["kind"];
    if (typeof id === "string") {
      return { key, label: id, hint: typeof kind === "string" ? kind : "", value };
    }
  }
  return { key, label: JSON.stringify(value), hint: "", value };
};

/** The lists the gate at `step` shows, in the order its declaration draws them; none if it is no gate. */
export const gateListsOf = (
  valid: ValidRecipe,
  events: ReadonlyArray<RunEvent>,
  step: StepId,
): ReadonlyArray<GateList> => {
  const gate = valid.resolved.main.find((each) => each.step.id === step);
  if (gate === undefined || gate.block.kind !== "Gate") {
    return [];
  }
  const shown = inputsOf(valid.resolved, gate, valuesOf(events), undefined);
  return namesOf(gate.block.draws).map(([output, input]) => {
    const given = Option.getOrElse(own(shown, input) ?? Option.none(), (): Json => []);
    return { output, input, items: (isList(given) ? given : []).map(itemOf) };
  });
};

/** How a checked item is kept: its list and its place in it. */
export const checkKey = (list: GateList, item: GateItem): string => `${list.output}/${item.key}`;

/** The items of a list that are checked. */
export const checkedOf = (
  list: GateList,
  checked: ReadonlyArray<string>,
): ReadonlyArray<GateItem> => list.items.filter((item) => checked.includes(checkKey(list, item)));

/** The outputs an approval sends: for each list, the values checked, in the order they were shown. */
export const approvedOutputs = (
  lists: ReadonlyArray<GateList>,
  checked: ReadonlyArray<string>,
): { readonly [output: string]: ReadonlyArray<Json> } =>
  Object.fromEntries(
    lists.map((list) => [list.output, checkedOf(list, checked).map((item) => item.value)]),
  );

/** A name as words: `approvedStacks` is "approved stacks". */
export const wordsOfName = (name: string): string =>
  name.replaceAll(/[A-Z]/gu, (letter) => ` ${letter.toLowerCase()}`);
