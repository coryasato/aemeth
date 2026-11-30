import { describe, expect, it } from "@effect/vitest";
import { Option, Schema } from "effect";
import type { StepInputs } from "../index";
import { BlockSpec, notAmongShown } from "../index";

// The rule of a gate that approves a choice (M3 decision 8), on its own: the engine and
// `followsRecipe` both call it, and each has tests of what it does with the answer.

const drawsOf = Schema.decodeSync(BlockSpec.fields.draws);
const draws = drawsOf({
  approved: "stacks",
  also: "stacks",
  orphans: "orphans",
});
const stack = (id: string) => ({ kind: "alchemy.stack", id });
const shown: StepInputs = {
  stacks: Option.some([stack("pr-1"), stack("pr-2"), stack("pr-2")]),
  orphans: Option.none(),
  count: Option.some(3),
};

/** What breaks the rule, as `"approved <- stacks: {...}"`. */
const broken = (approved: { readonly [name: string]: Schema.Json }): ReadonlyArray<string> =>
  notAmongShown(draws, shown, approved).map(
    ({ input, output, value }) => `${output} <- ${input}: ${JSON.stringify(value)}`,
  );

describe("notAmongShown", () => {
  it("holds for what was shown: all of it, a part, or nothing", () => {
    expect(broken({ approved: [stack("pr-1"), stack("pr-2"), stack("pr-2")] })).toEqual([]);
    expect(broken({ approved: [stack("pr-2"), stack("pr-1")] })).toEqual([]);
    expect(broken({ approved: [] })).toEqual([]);
    expect(broken({})).toEqual([]);
  });

  it("names each value that was not shown, with the output it is in", () => {
    expect(broken({ approved: [stack("pr-1"), stack("pr-9"), stack("pr-8")] })).toEqual([
      'approved <- stacks: {"kind":"alchemy.stack","id":"pr-9"}',
      'approved <- stacks: {"kind":"alchemy.stack","id":"pr-8"}',
    ]);
    expect(broken({ orphans: [stack("pr-1")] })).toEqual([
      'orphans <- orphans: {"kind":"alchemy.stack","id":"pr-1"}',
    ]);
  });

  it("counts: a value holds as often as it was shown, for each output by itself", () => {
    expect(broken({ approved: [stack("pr-1"), stack("pr-1")] })).toEqual([
      'approved <- stacks: {"kind":"alchemy.stack","id":"pr-1"}',
    ]);
    expect(
      broken({ approved: [stack("pr-2"), stack("pr-2"), stack("pr-2"), stack("pr-2")] }),
    ).toEqual([
      'approved <- stacks: {"kind":"alchemy.stack","id":"pr-2"}',
      'approved <- stacks: {"kind":"alchemy.stack","id":"pr-2"}',
    ]);
    // Two outputs drawn from one input are each held to what it showed.
    expect(broken({ approved: [stack("pr-1")], also: [stack("pr-1")] })).toEqual([]);
  });

  it("compares a value whole, whatever order its fields were written in", () => {
    expect(broken({ approved: [{ id: "pr-1", kind: "alchemy.stack" }] })).toEqual([]);
    expect(broken({ approved: [{ kind: "alchemy.orphan", id: "pr-1" }] })).toHaveLength(1);
    expect(broken({ approved: [{ kind: "alchemy.stack", id: "pr-1", more: null }] })).toHaveLength(
      1,
    );
    expect(broken({ approved: [{ kind: "alchemy.stack" }] })).toHaveLength(1);
    expect(broken({ approved: ["pr-1"] })).toHaveLength(1);
    expect(broken({ approved: [[stack("pr-1")]] })).toHaveLength(1);
    expect(broken({ approved: [null] })).toHaveLength(1);
  });

  it("tells values of every written form apart, and nested ones by their fields", () => {
    const nested = { a: [1, { b: "x", c: [true, null] }], d: "1" };
    const held = (values: ReadonlyArray<Schema.Json>, approved: ReadonlyArray<Schema.Json>) =>
      notAmongShown(draws, { stacks: Option.some(values) }, { approved }).length === 0;
    expect(held([nested], [{ d: "1", a: [1, { c: [true, null], b: "x" }] }])).toBe(true);
    // A list is in its order: the same items another way round are another value.
    expect(held([nested], [{ d: "1", a: [{ b: "x", c: [true, null] }, 1] }])).toBe(false);
    expect(held([nested], [{ d: "1", a: [1, { b: "x", c: [null, true] }] }])).toBe(false);
    expect(held([nested], [{ d: 1, a: [1, { b: "x", c: [true, null] }] }])).toBe(false);
    expect(held([1], ["1"])).toBe(false);
    expect(held([true], ["true"])).toBe(false);
    expect(held([null], ["null"])).toBe(false);
    expect(held([[]], [{}])).toBe(false);
    expect(held([["a", "b"]], [["a,b"]])).toBe(false);
    expect(held([[1, 2]], [[12]])).toBe(false);
    expect(held([{ a: "b" }], [{ "a:b": "" }])).toBe(false);
    expect(held([{ a: 1, b: 2 }], [{ a: 1 }])).toBe(false);
    expect(held(["a", 1, true, null, {}, []], [[], {}, null, true, 1, "a"])).toBe(true);
  });

  it("takes an input that was given nothing, or something that is no list, as showing nothing", () => {
    expect(broken({ orphans: [] })).toEqual([]);
    const number = drawsOf({ approved: "count" });
    expect(notAmongShown(number, shown, { approved: [3] })).toHaveLength(1);
    const missing = drawsOf({ approved: "nowhere" });
    expect(notAmongShown(missing, shown, { approved: [stack("pr-1")] })).toHaveLength(1);
    expect(notAmongShown(missing, shown, { approved: [] })).toEqual([]);
  });

  it("holds an output that is not a list to the rule as one value", () => {
    expect(broken({ approved: stack("pr-1") })).toEqual([]);
    expect(broken({ approved: stack("pr-9") })).toEqual([
      'approved <- stacks: {"kind":"alchemy.stack","id":"pr-9"}',
    ]);
  });

  it("looks at nothing the gate does not draw, and at no inherited name", () => {
    expect(broken({ note: [stack("pr-9")], toString: [stack("pr-9")] })).toEqual([]);
    const inherited = drawsOf({ approved: "toString" });
    expect(notAmongShown(inherited, shown, { approved: [] })).toEqual([]);
    expect(notAmongShown({}, shown, { approved: [stack("pr-9")] })).toEqual([]);
  });
});
