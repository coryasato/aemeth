import type { RecipeResponse } from "@aemeth/core";
import { recipeFiles } from "@aemeth/recipes";
import { engineState } from "./fakeEngine";
import type { EngineState } from "./fakeEngine";
import { recipeResponse } from "./logs";
import { recipes, summary } from "./runs";

// What the fake engine holds for a recipe's page: every recipe file as the engine would answer
// it, and three runs of the restore drill started before `at`, for the rail.

const minute = 60_000;

/** Every recipe file's answer, by its id. */
const recipeAnswers = (): Map<string, RecipeResponse> =>
  new Map(recipeFiles.map((file) => [file.id, recipeResponse(file.id)]));

const idOf = (tail: string) => `01kb2${"0".repeat(15)}${tail.padStart(6, "0")}`;

export const engineWithRecipes = (
  at: number,
  overrides: Partial<EngineState> = {},
): EngineState => {
  const drill = { id: "restore-drill", version: 3 };
  const base = { recipe: drill, startedBy: "cory@example.com" };
  return engineState({
    recipes: recipes.map((each) =>
      each.id === "restore-drill" ? { ...each, lastSucceededAt: at - 150 * minute } : each,
    ),
    recipeFiles: recipeAnswers(),
    runs: [
      summary({
        ...base,
        runId: idOf("rec003"),
        state: "NeedsAttention",
        startedAt: at - 20 * minute,
        endedAt: at - 18 * minute,
        acknowledged: null,
      }),
      summary({
        ...base,
        runId: idOf("rec002"),
        state: "Failed",
        startedAt: at - 90 * minute,
        endedAt: at - 88 * minute,
      }),
      summary({
        ...base,
        runId: idOf("rec001"),
        state: "Succeeded",
        startedAt: at - 152 * minute,
        endedAt: at - 150 * minute,
      }),
    ],
    ...overrides,
  });
};
