import type {
  DecodeFailure,
  Path,
  RuleName,
  SizeError,
  StructureError,
  ValidationFailure,
  WiringError,
} from "../validate/index";
import type { StepId } from "../ids";

// A validation failure as the rows of the builder's checks drawer (design decision 49). A later
// stage runs only when the earlier ones passed, so a failure is of one stage, and the drawer
// says of every stage after it that it has not run.

/** The validator's stages, in the order they run. `Decode` is the engine's only: a draft in the editor is a recipe already. */
export const stages = [
  "Decode",
  "Size",
  "Structure",
  "Cycle",
  "Wiring",
  "TooManyPaths",
  "Invariants",
] as const;

/** One row of the drawer. */
export type CheckRow =
  | { readonly _tag: "Decode"; readonly message: string }
  | { readonly _tag: "Size"; readonly error: SizeError }
  | { readonly _tag: "Structure"; readonly error: StructureError }
  | { readonly _tag: "Cycle"; readonly steps: ReadonlyArray<StepId> }
  | { readonly _tag: "Wiring"; readonly error: WiringError }
  | { readonly _tag: "TooManyPaths"; readonly cap: number }
  | {
      /**
       * A rule that does not hold, with what it says. A violation comes per path and a recipe may
       * have thousands, so a row is every path one rule says one thing of, the shortest first.
       */
      readonly _tag: "Invariant";
      readonly rule: RuleName;
      readonly message: string;
      readonly paths: readonly [Path, ...Array<Path>];
    };

/**
 * The rows of a failure: one per error of its stage, and for the invariants one per rule and
 * message, in the order the validator found them.
 */
export const rowsOf = (failure: DecodeFailure | ValidationFailure): ReadonlyArray<CheckRow> => {
  switch (failure._tag) {
    case "Decode": {
      return [{ _tag: "Decode", message: failure.message }];
    }
    case "Size": {
      return failure.errors.map((error) => ({ _tag: "Size", error }));
    }
    case "Structure": {
      return failure.errors.map((error) => ({ _tag: "Structure", error }));
    }
    case "Cycle": {
      return [{ _tag: "Cycle", steps: failure.steps }];
    }
    case "Wiring": {
      return failure.errors.map((error) => ({ _tag: "Wiring", error }));
    }
    case "TooManyPaths": {
      return [{ _tag: "TooManyPaths", cap: failure.cap }];
    }
    case "Invariants": {
      const rows: Array<Extract<CheckRow, { readonly _tag: "Invariant" }>> = [];
      for (const { message, path, rule } of failure.violations) {
        const at = rows.findIndex((row) => row.rule === rule && row.message === message);
        const row = rows[at];
        if (row === undefined) {
          rows.push({ _tag: "Invariant", rule, message, paths: [path] });
        } else {
          // The first of the shortest stays first: a path goes after those no longer than it.
          const before = row.paths.filter((each) => each.entries.length <= path.entries.length);
          const [first = path, ...rest] = [...before, path, ...row.paths.slice(before.length)];
          rows[at] = { ...row, paths: [first, ...rest] };
        }
      }
      return rows;
    }
  }
};
