import { blockSpecs } from "@aemeth/blocks";
import type { DecodeFailure, Path, ValidationFailure } from "@aemeth/core";
import { validateDocument } from "@aemeth/core";
import { Result } from "effect";
import { recipeFiles } from "./files";

// What validating each recipe file gives, kept in `recipe.results.json` (M3 decision 9). A
// block's declaration may change without a new version only if every recipe still validates to
// the same result; a change to the catalog that moves one shows as a diff of that file.

const marks = { Main: "", Undo: "undo ", Finally: "finally " } as const;

/** `"export:Succeeded restore:Failed undo export:Succeeded finally record:Succeeded => Failed (main Failed)"` */
const lineOf = (path: Path): string =>
  [
    ...path.entries.map((entry) => `${marks[entry.phase]}${entry.step}:${entry.outcome}`),
    `=> ${path.result}`,
    `(main ${path.main.result}${path.main.result === "Failed" && path.main.undo === "Skip" ? ", undo skipped" : ""})`,
  ].join(" ");

type RecipeResult =
  | { readonly paths: ReadonlyArray<string> }
  /** Why the recipe cannot be published, as the validator reports it. */
  | { readonly failure: DecodeFailure | ValidationFailure };

/** Every recipe file's result against the declared blocks, by recipe id. */
export const recipeResults = (): { readonly [recipe: string]: RecipeResult } => {
  // A catalog that does not decode is the result, in place of every recipe failing for want of
  // its blocks with no word of why.
  if (Result.isFailure(blockSpecs)) {
    const failure: RecipeResult = {
      failure: { _tag: "Decode", message: String(blockSpecs.failure) },
    };
    return Object.fromEntries([["(block declarations)", failure]]);
  }
  const blocks = blockSpecs.success;
  return Object.fromEntries(
    recipeFiles
      .toSorted((a, b) => a.id.localeCompare(b.id))
      .map((document): [string, RecipeResult] => {
        const result = validateDocument(document, blocks);
        return [
          document.id,
          Result.isFailure(result)
            ? { failure: result.failure }
            : { paths: result.success.paths.map(lineOf) },
        ];
      }),
  );
};

/** The text of `recipe.results.json`. */
export const recipeResultsText = (): string => `${JSON.stringify(recipeResults(), null, 2)}\n`;
