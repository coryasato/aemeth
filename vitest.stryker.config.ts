import { defineConfig } from "vitest/config";

// Vitest as Stryker runs it on packages/core (`bun run mutate`); `vitest.dir` in
// packages/core/stryker.config.json keeps it to core's tests. Not used by `bun run test`.
//
// Stryker times each mutant against its own dry run of the same instrumented code, on the same
// machine, and calls a mutant that runs past that a Timeout. Vitest's own limit of 5 seconds a
// test is absolute: under load, the property tests that play 1,500 runs went past it with mutants
// that change nothing they check, and a test that fails by timing out counts as a kill (365
// mutants in one run, 39 of them survivors at M2's close). So Vitest waits, and Stryker decides.
export default defineConfig({
  test: {
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
});
