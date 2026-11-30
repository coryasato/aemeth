import { recipeJsonSchemaText } from "../src/index";
import { recipeResultsText } from "../src/results";

// Rewrites the two generated files: `bun run --filter @aemeth/recipes generate`. A test fails
// while either committed file is stale.
//
// - recipe.schema.json, from the `Recipe` Schema. Run this after changing that Schema.
// - recipe.results.json, what validating each recipe file gives. A diff of it after a change to
//   a block's declaration means the change needed a new version of the block, or is a mistake
//   (M3 decision 9): read the diff before keeping it.
const files = [
  ["../recipe.schema.json", recipeJsonSchemaText()],
  ["../recipe.results.json", recipeResultsText()],
] as const;
for (const [name, text] of files) {
  const target = new URL(name, import.meta.url);
  const bytes = await Bun.write(target, text);
  process.stdout.write(`Wrote ${bytes} bytes to ${target.pathname}\n`);
}
