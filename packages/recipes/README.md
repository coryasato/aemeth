# packages/recipes

The six recipes of [docs/recipes.md](../../docs/recipes.md) as files, and the JSON Schema generated from the `Recipe` Schema in `packages/core`.

- `*.recipe.json`: one recipe each, named after its id. The engine is bundled with them and writes each as a published version of its stage when the file's `version` is higher than every version the stage holds, so a change reaches a stage at its next deploy only if the number is raised, and never writes over a version published in the UI ([M4 decision 1](../../docs/milestones/m4.md#decisions-made-in-this-spec)).
- `recipe.schema.json`: generated, for editors and outside tools. Each recipe points at it with `"$schema": "./recipe.schema.json"`. The Effect decoder stays the authority. Do not edit it by hand; after changing the `Recipe` Schema run `bun run --filter @aemeth/recipes generate`.

- `recipe.results.json`: generated, what validating each recipe file gives against the declared blocks: every path, one to a line, or the failure. A block's declaration may change without a new version only if this file does not move ([M3 decision 9](../../docs/milestones/m3.md#decisions-made-in-this-spec)). Do not edit it by hand. When a test says it is stale, read the diff first: it means a change to a block or a recipe moved a result. The same command writes it.

`bun run test` runs the validator from `packages/core` on every recipe file, against the blocks declared in `packages/blocks`: structure, size, cycles, types, every path and every invariant. It also fails if `recipe.schema.json` or `recipe.results.json` is stale.

Depends on `packages/core` and `packages/blocks`.
