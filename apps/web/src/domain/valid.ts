import type { RecipeWithBlocks, ValidationFailure, ValidRecipe } from "@aemeth/core";
import { validate } from "@aemeth/core";
import type { Result } from "effect";

const validated = new WeakMap<RecipeWithBlocks, Result.Result<ValidRecipe, ValidationFailure>>();

/**
 * The recipe a run started with, validated in the browser by core's own `validate` (decision
 * 0013): its steps resolved, and every path a run of it can take. Kept by the answer it was read
 * from, so a page that draws every second validates once.
 */
export const validOf = (
  answer: RecipeWithBlocks,
): Result.Result<ValidRecipe, ValidationFailure> => {
  const found = validated.get(answer);
  if (found !== undefined) {
    return found;
  }
  const result = validate(answer.recipe, answer.blocks);
  validated.set(answer, result);
  return result;
};
