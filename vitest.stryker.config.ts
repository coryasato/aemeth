import { statSync } from "node:fs";
import { defineConfig } from "vitest/config";
import type { TestSpecification } from "vitest/node";
import { BaseSequencer } from "vitest/node";

// Vitest as Stryker runs it on packages/core (`bun run mutate`); `vitest.dir` in
// packages/core/stryker.config.json keeps it to core's tests. Not used by `bun run test`.
//
// Stryker times each mutant against its own dry run of the same instrumented code, on the same
// machine, and calls a mutant that runs past that a Timeout. Vitest's own limit of 5 seconds a
// test is absolute: under load, the property tests that play 1,500 runs went past it with mutants
// that change nothing they check, and a test that fails by timing out counts as a kill (365
// mutants in one run, 39 of them survivors at M2's close). So Vitest waits, and Stryker decides.

// Vitest runs the files that failed last time first, then the slowest. A static mutant (a Schema,
// built when its file is loaded) runs every related test until the first failure, so that order
// put the slow property tests before the fast tests that kill most of them. Fastest first: the
// files Vitest has timed by their time, before them any it has not, by size.
class FastestFirst extends BaseSequencer {
  override async sort(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
    const key = (spec: TestSpecification): readonly [number, number] => {
      const duration = this.ctx.cache.getTestSpecificationResult(spec)?.duration;
      return duration === undefined ? [0, statSync(spec.moduleId).size] : [1, duration];
    };
    return [...files].sort((a, b) => {
      const [aKnown, aValue] = key(a);
      const [bKnown, bValue] = key(b);
      return aKnown - bKnown || aValue - bValue;
    });
  }
}

export default defineConfig({
  test: {
    testTimeout: 600_000,
    hookTimeout: 600_000,
    // Stryker switches mutants with a global, so a test file need not be loaded again for each
    // one; Vitest's isolation did, and its imports (Effect's included) cost more than the tests of
    // most mutants. Off, a run of 104 mutants took half the time, every result unchanged.
    isolate: false,
    sequence: { sequencer: FastestFirst },
  },
});
