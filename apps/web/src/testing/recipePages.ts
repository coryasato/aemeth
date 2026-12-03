import type { RecipeResponse } from "@aemeth/core";
import { recipeFiles } from "@aemeth/recipes";
import { engineState } from "./fakeEngine";
import type { EngineState } from "./fakeEngine";
import { catalog, recipeResponse, recipeWithBlocks } from "./logs";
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
    catalog: { blocks: catalog.map((spec) => ({ spec, implemented: true })) },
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

/** The recipes whose blocks have code, as the board draws them: the rest cannot run yet. */
const built = new Set(["aemeth-restore-drill", "environment-cleanup", "restore-drill"]);

/**
 * The engine with all seven recipe files listed, as a deployed engine lists them: the three that
 * can run with their figures, and four whose blocks are not built.
 */
export const engineWithAllRecipes = (at: number): EngineState => {
  const state = engineWithRecipes(at);
  const listed = new Map<string, (typeof state.recipes)[number]>(
    state.recipes.map((each) => [each.id, each]),
  );
  state.recipes = recipeFiles.map((file) => {
    const found = listed.get(file.id);
    if (found !== undefined) {
      return found;
    }
    const { recipe } = recipeResponse(file.id);
    return {
      _tag: "Published" as const,
      id: recipe.id,
      version: recipe.version,
      fileConflict: false,
      title: recipe.title,
      description: recipe.description,
      inputs: recipe.inputs,
      runnable: false,
      runs: 0,
      lastRun: null,
      lastSucceededAt: null,
    };
  });
  for (const [id, answer] of state.recipeFiles) {
    state.recipeFiles.set(id, { ...answer, runnable: built.has(id) });
  }
  // A block has code if a recipe that can run names it.
  const coded = new Set([...built].flatMap((id) => recipeWithBlocks(id).blocks));
  state.catalog = { blocks: catalog.map((spec) => ({ spec, implemented: coded.has(spec) })) };
  return state;
};
