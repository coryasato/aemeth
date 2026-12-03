import type { Recipe } from "../Recipe";
import {
  database,
  each,
  edge,
  failed,
  fromRecipe,
  fromStep,
  item,
  list,
  maybeFromStep,
  recipe,
  step,
  succeeded,
} from "./build";
import type { Json, Parts } from "./build";

// Recipes that are lists, for the tests of the builder's edits (M4 B2): one written out, which
// passes the validator against `generatedCatalog`, and a generator.

/**
 * A release as a list: a main path with a gate, a failure path of two steps that two steps
 * share and that ends without undoing, a gate whose denial ends the run, and two `finally`
 * steps. Its inputs are bound to recipe inputs and to steps' outputs, and it declares a check of
 * every kind that names a step.
 */
export const release: Recipe = recipe({
  id: "release",
  start: "plan",
  inputs: { things: { type: list(database) }, target: { type: database } },
  nodes: [
    step("plan", "t.make"),
    step("approve", "t.gate"),
    step("shift", "t.write", { target: fromRecipe("target") }),
    step("check", "t.check"),
    step("rollBack", "t.write", { target: fromRecipe("target") }),
    step("tidy", "t.write", { target: fromStep("plan", "database") }),
    step("drop", "t.drop", { database: maybeFromStep("plan", "database") }),
    step("look", "t.eachPlain", { thing: item }, each(fromRecipe("things"), "Stop")),
  ],
  edges: [
    edge("plan", "Succeeded", "approve"),
    edge("approve", "Approved", "shift"),
    edge("shift", "Succeeded", "check"),
    edge("approve", "Denied", failed("Run")),
    edge("shift", "Failed", "rollBack"),
    edge("check", "Failed", "rollBack"),
    edge("rollBack", "Succeeded", "tidy"),
    edge("tidy", "Succeeded", failed("Skip")),
  ],
  finally: ["drop", "look"],
  invariants: [
    { rule: "NeverWritten", input: "things" },
    { rule: "NoWriteBeforeApproval", input: "target" },
    { rule: "CleanedUp", step: "plan", output: "database" },
    { rule: "RequiredForSuccess", step: "check" },
    { rule: "AfterFailure", step: "shift", then: "rollBack" },
    { rule: "OnlyAfter", step: "check", requires: ["approve", "shift"] },
  ],
});

const blocks = ["t.act", "t.check", "t.gate", "t.make", "t.write", "t.undoable"] as const;

/**
 * A recipe that is a list, built from numbers as `generate` builds its graphs: up to five
 * main-path steps, up to two failure paths of one or two steps, some with nothing leading to
 * them, and up to two `finally` steps. It need not pass the validator: an edit never asks.
 */
export const generateList = (picks: ReadonlyArray<number>): Recipe => {
  let cursor = 0;
  const next = (choices: number): number => {
    const pick = picks[cursor % picks.length] ?? 0;
    cursor += 1;
    return pick % choices;
  };
  const node = (id: string, made: string | undefined) => {
    const block = blocks[next(blocks.length)] ?? "t.act";
    if (block === "t.write") {
      return step(id, block, {
        target:
          made === undefined || next(2) === 0 ? fromRecipe("target") : fromStep(made, "database"),
      });
    }
    return next(5) === 0
      ? step(id, "t.eachPlain", { thing: item }, each(fromRecipe("things"), "Stop"))
      : step(id, block);
  };

  const main = Array.from({ length: next(6) }, (_, index) => `m${index}`);
  const paths = Array.from({ length: next(3) }, (_, path) =>
    Array.from({ length: 1 + next(2) }, (_unused, index) => `p${path}x${index}`),
  );
  const last = Array.from({ length: next(3) }, (_, index) => `f${index}`);

  const nodes: Array<Json> = [];
  let made: string | undefined;
  for (const id of [...main, ...paths.flat()]) {
    const built = node(id, made);
    nodes.push(built);
    made = made ?? (built.block === "t.make" && main.includes(id) ? id : undefined);
  }
  for (const id of last) {
    nodes.push(
      made !== undefined && next(2) === 0
        ? step(id, "t.drop", { database: maybeFromStep(made, "database") })
        : step(id, "t.act"),
    );
  }
  const isGate = (id: string) =>
    nodes.some(
      (each) =>
        typeof each === "object" && "id" in each && each.id === id && each.block === "t.gate",
    );
  const onward = (id: string) => (isGate(id) ? "Approved" : "Succeeded");
  const failure = (id: string) => (isGate(id) ? "Denied" : "Failed");

  const chain = (steps: ReadonlyArray<string>, end: Parts | undefined) => [
    ...steps.slice(1).map((to, index) => edge(steps[index] ?? to, onward(steps[index] ?? to), to)),
    ...(end === undefined || steps.length === 0
      ? []
      : [edge(steps.at(-1) ?? "", onward(steps.at(-1) ?? ""), end)]),
  ];
  const ends: ReadonlyArray<Parts | undefined> = [
    undefined,
    failed("Run"),
    failed("Skip"),
    succeeded,
  ];
  const edges = [
    ...chain(main, next(3) === 0 ? succeeded : undefined),
    ...main.flatMap((id) => {
      // Nothing, an end, or one of the failure paths.
      const choice = next(3 + paths.length);
      if (choice === 0) {
        return [];
      }
      if (choice < 3) {
        return [edge(id, failure(id), ends[choice + next(2)] ?? succeeded)];
      }
      return [edge(id, failure(id), paths[choice - 3]?.[0] ?? id)];
    }),
    ...paths.flatMap((path) => [
      ...chain(path, ends[next(ends.length)]),
      ...path.flatMap((id) => (next(4) === 0 ? [edge(id, failure(id), failed("Run"))] : [])),
    ]),
  ];

  const all = [...main, ...paths.flat(), ...last];
  const any = () => all[next(all.length)] ?? "m0";
  const checks = [
    () => ({ rule: "RequiredForSuccess", step: any() }),
    () => ({ rule: "AfterFailure", step: any(), then: any() }),
    () => ({ rule: "OnlyAfter", step: any(), requires: [any(), any()] }),
    () => ({ rule: "CleanedUp", step: any(), output: "database" }),
    () => ({ rule: "DestroysOnlyApproved", gate: any() }),
    () => ({ rule: "NeverWritten", input: "things" }),
    () => ({ rule: "NoWriteBeforeApproval", input: "target" }),
  ];
  return recipe({
    // With no main path, `start` names no step, as a new draft's does.
    start: main[0] ?? (next(2) === 0 ? "step1" : "first"),
    inputs: { things: { type: list(database) }, target: { type: database } },
    nodes,
    edges,
    finally: last,
    invariants:
      all.length === 0
        ? []
        : Array.from({ length: next(4) }, () =>
            (checks[next(checks.length)] ?? (() => ({ rule: "NeverWritten", input: "things" })))(),
          ),
  });
};
