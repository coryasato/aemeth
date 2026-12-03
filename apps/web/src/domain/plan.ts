import type { Origin, PathEntry, PathView, ValidRecipe } from "@aemeth/core";
import { StepId } from "@aemeth/core";
import { Schema } from "effect";
import { plural } from "./preview";
import type { Op } from "./resources";
import { opSymbol } from "./resources";

// The plan of a run (design decision 40): what it reads, creates, writes, destroys and records,
// in the order its path does them, with the symbols a plan of infrastructure uses. It is read
// from core's view of one path, the one the invariants check, so it says what the validator saw
// and nothing the UI guessed. The start panel shows the path on which every step succeeds; a
// gate's "Show plan" shows the rest of the path its approval would start.

/** One thing one step does, as a line of the plan. */
export const PlanLine = Schema.Struct({
  key: Schema.String,
  step: StepId,
  phase: Schema.Literals(["Main", "Undo", "Finally"]),
  op: Schema.Literals(["read", "create", "write", "destroy", "record"]),
  symbol: Schema.String,
  /** What it does it to: "read production", "create createTemp.database (temporary)". */
  says: Schema.String,
  /**
   * The recipe input whose value it does it to, an item of it included, so that a view that has
   * the value can mark it as one of Aemeth's own; null for what the run makes or records.
   */
  input: Schema.NullOr(Schema.String),
});
export type PlanLine = typeof PlanLine.Type;

const lifetimeWords = { Temporary: " (temporary)", Expiring: " (expiring)", Durable: "" } as const;

/** A value by where it came from, as the recipe names it; nothing for a value with no name. */
const nameOf = (origin: Origin): string | undefined => {
  switch (origin._tag) {
    case "RecipeInput":
      return origin.name;
    case "StepOutput":
      return `${origin.step}.${origin.output}`;
    case "ItemOf": {
      const list = nameOf(origin.list);
      return list === undefined ? undefined : `each of ${list}`;
    }
    case "Literal":
      return "a fixed value";
    case "Nothing":
      return undefined;
  }
};

const opOf = { Reads: "read", Writes: "write", Destroys: "destroy" } as const;

/** Where a value began: an item of a list is its list's. */
const rootOf = (origin: Origin): Origin =>
  origin._tag === "ItemOf" ? rootOf(origin.list) : origin;

/**
 * The plan of a path from its entry `from` on: a line for each effect of each entry, reads first,
 * then what it creates, writes, destroys and records. A gate touches nothing and has no line. As
 * the board draws it, a read has a line only the first time something from outside the run is
 * read: reading what the run itself made, or reading a thing again, changes nothing.
 */
export const planOf = (view: PathView, from = 0): ReadonlyArray<PlanLine> => {
  // What the path read before `from` was read already: it is not read again by what follows.
  const read = new Set<string>(
    view.entries.slice(0, from).flatMap(({ touches }) =>
      touches.flatMap((touch) => {
        const name = touch.effect === "Reads" ? nameOf(touch.origin) : undefined;
        return name === undefined || rootOf(touch.origin)._tag === "StepOutput" ? [] : [name];
      }),
    ),
  );
  return view.entries.slice(from).flatMap(({ entry, block, touches, creates }, index) => {
    const line = (op: Op, says: string, n: number, origin?: Origin): PlanLine => {
      const root = origin === undefined ? undefined : rootOf(origin);
      return {
        key: `${from + index}/${op}/${n}`,
        step: entry.step,
        phase: entry.phase,
        op,
        symbol: opSymbol[op],
        says: `${op} ${says}`,
        input: root?._tag === "RecipeInput" ? root.name : null,
      };
    };
    const touched = (effect: keyof typeof opOf) =>
      touches.flatMap((touch, n) => {
        const name = touch.effect === effect ? nameOf(touch.origin) : undefined;
        if (name === undefined) {
          return [];
        }
        if (effect === "Reads") {
          if (rootOf(touch.origin)._tag === "StepOutput" || read.has(name)) {
            return [];
          }
          read.add(name);
        }
        return [line(opOf[effect], name, n, touch.origin)];
      });
    return [
      ...touched("Reads"),
      ...creates.map(({ output, lifetime }, n) =>
        line("create", `${entry.step}.${output}${lifetimeWords[lifetime]}`, n),
      ),
      ...touched("Writes"),
      ...touched("Destroys"),
      ...block.effects.flatMap((effect, n) =>
        effect._tag === "Records" ? [line("record", "the run, in Aemeth", n)] : [],
      ),
    ];
  });
};

const succeeds = (entry: PathEntry): boolean =>
  entry.outcome === "Succeeded" || entry.outcome === "Approved";

/** The path on which every step succeeds and every gate is approved: what a run will do if all goes well. */
export const allSucceed = (valid: ValidRecipe): PathView | undefined =>
  valid.views.find((view) => view.path.result === "Succeeded" && view.path.entries.every(succeeds));

/** Whether a path's entry touches a recipe input in a way that changes it. */
const changes = (view: PathView, input: string): boolean =>
  view.entries.some(({ touches }) =>
    touches.some((touch) => {
      if (touch.effect === "Reads") {
        return false;
      }
      let origin = touch.origin;
      while (origin._tag === "ItemOf") {
        origin = origin.list;
      }
      return origin._tag === "RecipeInput" && origin.name === input;
    }),
  );

/**
 * What holds whatever happens, said under the plan: each input that no path writes or destroys,
 * and which steps wait for a person.
 */
export const factsOf = (valid: ValidRecipe): ReadonlyArray<string> => {
  const paths = valid.views.length;
  const untouched = Object.entries(valid.recipe.inputs)
    .filter(
      ([name, { type }]) =>
        type._tag === "Resource" && !valid.views.some((view) => changes(view, name)),
    )
    .map(([name]) => `${name} is never written, on any of the ${plural(paths, "path", "paths")}.`);
  const gates = valid.resolved.main.filter((step) => step.block.kind === "Gate");
  return [
    ...untouched,
    gates.length === 0
      ? "No step waits for an approval."
      : `${gates.map(({ step }) => step.id).join(" and ")} ${gates.length === 1 ? "waits" : "each wait"} for a person to approve before the run goes on.`,
  ];
};
