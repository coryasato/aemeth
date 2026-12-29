# Quality rails

Most code in this repository is written by coding agents, so correctness has to be checked by machines. A person owns the invariants; the rails check the implementation against them. All rails are set up in M0, before feature work.

| Layer | Tool | Scope |
|---|---|---|
| Types | TypeScript 7, `strict` | Everything |
| Effect diagnostics | `@effect/tsgo` | Everything |
| Lint | Oxlint, type-aware | Everything |
| Format | Oxfmt | Everything |
| Unit and Effect tests | Vitest 5 with `@effect/vitest` | Everything |
| Property tests | Inputs generated from the app's own Schemas | `packages/core` |
| Path checking | The recipe validator, run against the six recipe fixtures | `packages/core` |
| Run state machine | State-guided random event sequences against `transition`, invariants checked after each event | `packages/core` |
| UI logic | Effect UI Story, Scene and Play tests ([decision 0011](decisions/0011-effect-ui.md)), and property tests of the pure functions in `apps/web/src/domain`. In `bun run test` since M3 Part D | `apps/web` |
| Test quality | Stryker mutation testing | `packages/core` |
| Dead code and dependencies | knip | Everything |
| Import boundary | A check that `packages/core` imports no other workspace package, and that the layout in `packages/spine/src` imports `packages/core` alone (M3 decision 10) | `packages/core`, `packages/spine` |
| Git hooks | lefthook | Lint, format, types on commit |
| CI | GitHub Actions | All of the above on every push |
| Engine decisions | `decide` played against scripted outcomes over generated recipes and over the six recipe files, each log checked by `transition` and by `followsRecipe` against the validator's paths | `packages/core`, `packages/recipes` |
| Recipes' results | What validating each recipe file gives, every path or the failure, kept as a generated file that a test holds: a block's declaration cannot move a result unseen (M3 decision 9) | `packages/recipes`, `packages/blocks` |
| Block services | A block's code is typed to need exactly the services it lists; a use of another is kept in a test as an expected compile error, and at run time the engine withholds it | `packages/blocks`, `apps/engine` |
| Integration | A temporary Alchemy stack per pull request, destroyed afterward: `bun run test:integration` deploys a stage, drives the deployed engine over HTTP through Access, and destroys the stage | `apps/engine`, `infra` |
| Archive | A finished run has one object in the archive, its whole log, which replays through `transition` to the state the index records; checked at the end of every engine test, and on the deployed stage | `apps/engine` |
| Log storage | The log's tests run against the in-memory log and against the SQL log the Worker uses, on Node's SQLite | `apps/engine` |
| Recipe storage | The tests of the recipes' tables run against the tables in memory and against the SQL the Worker runs on D1, on SQLite with the same migrations (M4 Part C) | `apps/engine` |
| Fake engine | One script of the builder's requests and the answers they must get (`builderScript` in `packages/core/src/testing`), played to the engine's API and to the app's fake engine, so the fake answers as the engine does (M4 Part C) | `apps/engine`, `apps/web` |
| Tracing | Effect spans recorded in Cloudflare's trace of each invocation, which Cloudflare can export over OTLP; one span per execution of a block, checked with an in-memory tracer at the end of every engine test | `apps/engine` |

## Property tests

Found in M1 Part A ([milestones/m1.md](milestones/m1.md)):

- **Build generators constructively.** `Arbitrary.filter` that rejects small values stalls, so use `minLength`, bounded ranges, and add the wanted shape (a cycle, a back edge) by construction.
- **Guide event sequences by state.** Uniform random events end a run within a few events and missed a planted bug; picking among the events that could arrive in the current state found and shrank it.
- **Assert coverage.** Each property test over a generator counts the shapes or states it reached, and a following test fails if a required one was never reached, so a property cannot pass vacuously.
- **Give a large Struct a larger `size`.** The derived generator gives a Struct at most `size` properties, so optional keys of a Struct with many required fields are never generated at the default. Found by a coverage test in M1 Part B.
- **Decode a fixed document for each Schema, with unknown fields rejected.** A property over a derived generator follows the Schema, so it cannot see a field that a mutant removed. One document that uses every tag does.

Found in M1 Part C:

- **Build a fixed-length array with `isMinLength` and `isMaxLength`,** then make every choice from it by index. It does not stall, and the property shrinks toward zeros.
- **Compare whole values at least once per shape.** A test that compared paths rendered as text missed a stray field that a test comparing the objects found.
- **Check the property's own oracle on a hand-written case.** The path-shape property first failed because its expectation was wrong, not the code.
- **A stage's tests look only at that stage,** but fail if an earlier stage rejected the recipe: otherwise "no errors here" passes for a recipe that never got there.
- **Read the surviving mutants of a rule.** A score above the threshold still hid twelve branches in the invariants that no test told apart.

Found in M1 Part D, on the run state machine:

- **Give the property two opinions.** The generator reads the state to list what could arrive next, so it cannot judge that state. The run invariants are checked by separate code that reads only the log.
- **Say which candidates must be rejected.** Each state lists good events and bad ones, and the property fails if a good one is rejected or a bad one accepted. Without the bad ones, a `transition` that accepts everything passes.
- **Count how often each rare case is reached, then choose the number of runs.** A coverage test that a case was reached at least once fails by chance if the case is rare. The rarest here were reached twice in a thousand runs at first. Weighting the generator toward them brought that to about fifteen, so a thousand runs are enough.
- **A coverage test from Part C failed by chance at the close.** The path tests asked for a generated recipe with more than 50 paths, which 300 runs gave about 4 times and, one run in fifty, not at all. It stopped `bun run mutate` at its first test run. The threshold is now 20, reached about 80 times.
- **The same happened to a coverage test written in Part D.** The round-trip test of `RunEvent` missed its rarest value, in one generated event in about a hundred, one run in twenty at 300 runs. When a coverage test is added, work out or count how often its rarest case comes up, and run the suite many times in a row before calling it done.
- **Weight choices by repeating them, never by a counter the sequence moves.** Offering an event "when `seq` is even" meant that dropping one event changed what every later number picked, and a failing sequence would not shrink.
- **Let a sequence shorten itself.** A turn may produce no event, and when a sequence fails the test drops every turn the failure does not need before it reports. The generator's own shrinking changes one number at a time and cannot drop a step, whose start and end are two turns.

Found in M2 Part B, on `decide`:

- **Derive a script from each path, and play every one.** "Every path is reached" is not left to chance: for each path the validator enumerates there is a script that follows it, and the run must arrive at exactly that path. A second property lets anything happen and asks only that the log follows some path.
- **Give the engine's decisions a second opinion that never calls them.** `followsRecipe` reads the log and the recipe; `decide` reads the state and the recipe. Two bugs were found by their disagreeing, one in each.
- **A value the generator can make empty will be empty.** Both of those bugs were about a for-each over an empty list, which leaves no event. Lists of zero to six items found them within a few hundred runs.
- **Read a redundant branch off the surviving mutants.** A special case in `decide` survived every mutation because the code after it did the same thing. It was removed, not tested.
- **Do a test's work inside the test, not where its file is loaded.** The new unit tests resolved their recipes in `describe` bodies. Stryker then could not tell which test covers a mutant of the validator, called it static, and ran the whole suite for each: the run went from ten minutes to 28, and about fifty mutants that used to survive were counted as detected because they timed out. The helper that resolves a recipe now works nothing out until a test reads it. When a mutation run slows down, look at the timeouts per file in the report before anything else.
- **Bound what a property does when the code under it is wrong.** A mutant of the path walk can give a recipe ten thousand paths, and a mutant of `decide` a run that never ends. The path property refuses a recipe with more than 1,000 paths, ten times the most seen, and the player stops after 400 decisions.
- **A test that walks a million items is a slow mutation run.** A test of the longest list a for-each can run over checked a million items twice, and the next mutation run had a hundred timeouts again. An array of that length with nothing in it tests the same bound in four milliseconds.
- **A test double that decides once is not a retry.** An effect built once and run twice makes the same choice twice. A fault meant to happen "the first time" has to be chosen when the effect runs.

Found in M2 Part C, on the deployed engine:

- **Run a rail's check after every test, not in a test of its own.** The archive check runs at the end of each of the engine's tests, for every run the test started. Planted twice: archiving the log without its first event failed 45 tests, and archiving only failed runs failed 32.
- **One implementation of the rules, two stores.** `appendTo` decides an append for the in-memory log and for the SQL log, and the same six tests run against both, so the store the Worker uses is tested without a Worker.
- **Make a test double answer what the real thing answers.** The fixture recipe first gave a step a literal `Duration`, which the validator refuses; a unit test that validates the fixture found it before any deploy did.
- **A deployed test must be able to tell the engine's "no" from the platform's.** Alchemy's `executeWhenReady` retries every 404 as a cold start, and the engine answers 404 for a run it does not know: the suite hung for six minutes. The suite waits for the stage once, then retries nothing but the one answer that means "Access is not in front yet".
- **Let the thing under test say how often it ran.** The fake block counts its executions in the run's secrets and returns the count, so "the step ran twice and the log shows one attempt" is read off the log, with no second channel.
- **Do not trust a propagation delay to be over.** Access was seen missing in front of the Worker seconds after a stage was created and again after a redeploy. The engine refuses a request with no identity by itself, and the suite checks that a stranger is never served either way.

Found in M3 Part B, on `progressOf` and the gate's rule:

- **Two functions over one walk cannot judge each other.** `followsRecipe` and `progressOf` share an implementation so that they cannot disagree, which also means neither is the other's second opinion. The check of `progressOf` reads the events alone: which entries have begun, and whether anything starts again for one that was called over.
- **Check every prefix, not only the whole.** Both faults of the spike's `progressOf` were about a log that had not ended: an empty one, and one between two undos. A test of finished runs passes with either.
- **Count a rare case by the run, not by the prefix.** A situation that lasts for many prefixes of one log looked common, 12 to 28 times, and came up in 0 to 3 runs of 600. Cases that rare are written out by hand, and the coverage test asks only for those a property reaches often.
- **Add to a generator without spending its numbers.** Every other generated gate now approves a part of a list, chosen by the gate's place and not by a pick, so the graphs the other property tests are counted over did not move. The script does spend numbers on what to approve, and the rarest counted case went from fifteen to twenty in 1,500 runs to ten to twenty-eight.
- **A name no test reads costs a whole suite per mutant.** An `identifier` annotation is static code, so Stryker runs every test for each of its mutants, and nothing fails. Of the 56 static survivors of one run, 55 were identifiers, each after about 1,040 tests; at M2's close the same ones had timed out and been counted as detected. The ones no test reads carry a `Stryker disable` comment now (below), and the API's were dropped. Before giving a Schema an identifier, say which test reads it.
- **A test that times out is counted as a kill.** Vitest stops a test after 5 seconds, and Stryker counts that failure as the mutant detected. Under load, the property tests that play 1,500 runs went past it with mutants that change nothing they check: 365 mutants in one run, 39 of them survivors at M2's close. Under Stryker, Vitest now waits and Stryker's own timeout decides. When the score moves, count the kills whose reason is "Test timed out" as well as the timeouts.
- **A mutant's cost is loading, not testing** (2026-11-30, a session of its own after M3 Part B). The tests of a full run added up to 2.9 of its 6.4 worker-hours; the rest was Vitest loading every test file again, Effect included, for each mutant, about 1.5 seconds against 0.1 of testing. Stryker activates a mutant through a global, so under Stryker Vitest's `isolate` is off: a benchmark of 104 mutants went from 81 seconds to 40. Static mutants, half the test time, run every related test until the first failure, and Vitest runs the slowest files first; the Stryker config's sequencer runs the fastest first, and the benchmark took 25 seconds. The full run went from 2 hours 7 minutes to 10 minutes 19 seconds, the score 96.66 both times and no mutant's status changed. Before changing either setting, run a few files both ways and compare every mutant's status, not only the score.
- **A generated file is a rail when a test holds it.** `packages/recipes/recipe.results.json` is what validating each recipe file gives. A change to a block's declaration that moves a result fails its test, and the diff is where it is read (M3 decision 9).

## Invariants

- Invariants live in `packages/core/src/invariants/`.
- They are written and reviewed by a person.
- A coding agent may add one. Changing or removing one needs the owner's explicit approval.
- A Claude Code hook flags any edit in that folder.

## Lint preset

M0 trials `@cloudflare/oxlint-config` (0.2.0, first published 2026-11-20) as the base Oxlint config, pinned exactly, with overrides for Effect-style code.

**Trial result (M0 Part A, 2026-11-23): adopted.** Three overrides were needed. Type-aware rules work through `tsrs` without `oxlint-tsgolint`. Details in [milestones/m0.md](milestones/m0.md).

- **Why try it:** every rule is listed explicitly at error level, and it includes the strict type-aware rules this project wants: no `any`, the `no-unsafe-*` family, exhaustive switches, no floating or misused promises, and no unused disable comments.
- **What it is:** `@nkzw/oxlint-config` 4.1.0 plus about 19 Cloudflare additions, about 228 rules in total. Published by Cloudflare with provenance. It is 0.x with no stated stability policy, and nothing in it is specific to Workers.
- **What it does not cover:** a discarded Effect value. `@effect/tsgo` covers that, so both tools are needed.
- **Fallback (agreed):** if the trial needs more than about ten overrides or produces false positives on Effect code, write our own config and copy the strict type-aware rules we want.
- **Requirements (confirmed):** it needs type-aware linting through `tsrs`, currently a 7.1 beta, and is configured in `oxlint.config.ts`, not `.oxlintrc.json`.

### Known conflicts

These were inferred from the rule list on 2026-11-23, then run against Effect-style code in M0 Part A. The first three fired and are turned off. `curly` also fired and is kept. The rest did not fire on the sample.

| Rule | Conflict | Planned action |
|---|---|---|
| `import-x/no-namespace` | Bans `import * as X`, which Effect and Alchemy code uses | Off |
| `@nkzw/no-instanceof` | Blocks `instanceof` checks on tagged error classes | Off |
| `require-yield` | Flags an `Effect.gen` generator with no `yield` | Off |
| `typescript/unbound-method` | May fire on class-based services and destructured methods | Adjust if it fires |
| `quality/no-unknown-returns`, `quality/no-unknown-type-aliases` | Flag explicit `unknown`, which decoders return | Adjust if they fire |
| `typescript/no-unsafe-type-assertion`, `no-unsafe-*`, `no-explicit-any` | Friction in generic-heavy code | Keep. Fix the code, or disable per line with a reason |
| `unicorn/consistent-function-scoping` | Style only | Off for `**/*.test.ts` since M1 Part C: it fired on every helper kept inside its `describe`. On elsewhere |
| `unicorn/prefer-top-level-await` | Style only; Effect programs are run through a runtime | Adjust if noisy |
| `typescript/array-type` (forces `Array<T>`) | Style only | Keep unless it clashes with generated code |
| `no-console` | Applies everywhere, including scripts | Keep. Use Effect's logger. Set in `oxlint.config.ts` since the preset turned it off in 0.4.0 |
| React and `jsx-a11y` rules (about 40) | Do not apply to Effect UI, which has no JSX | Leave on; they should never fire |

`reportUnusedDisableDirectives` is an error in this preset, so every disable comment must still be needed.

## Tools confirmed in M0

Every tool above that M0 sets up works with the current stack, and none was replaced. The workarounds:

- **Stryker** runs from the repository root, so relative tsconfig `extends` still resolve in its sandbox. Its tsconfig rewrite was skipped until 10.2.0, which no longer needs TypeScript's JS API ([versions.md](versions.md)). `@stryker-mutator/typescript-checker` is not used. How M0 found this is in [milestones/m0.md](milestones/m0.md).
- **Vitest and Stryker run on Node,** not on the Bun runtime.
- **The mutation run is a CI job of its own, in Stryker's incremental mode** (M2 decision 35). The `check` job of the first pull request timed out at its 30 minutes inside `bun run mutate` on 2026-11-25. Since M2 Part D, `mutate` runs beside `check` in incremental mode: Stryker tests again only the mutants whose code or tests changed since the results it is given, kept by `actions/cache` per branch and taken from master's when a branch has none. A run with nothing to start from is a full one; the job allows 60 minutes. A full run takes about ten minutes since a session of its own on 2026-11-30 (below). Since then `bun run mutate` is incremental on the owner's machine too, keeping its results in `reports/stryker-incremental.json`, and `bun run mutate --force` is a full run that writes them again. Incremental mode sees only changes to the mutated files and the test files: after a change to a test helper, a config or a dependency, run with `--force`.
- **Test helpers are not mutated.** `packages/core/src/testing/` is left out of Stryker's `mutate` globs (M1 Part C). A full run on `packages/core` took five to seven minutes at the end of M1 Part C, nine to eleven after Part D, took about thirteen after M2 Part B, which added `decide` and `followsRecipe`, and 2 hours 7 minutes at M3 Part B's close, as background work; since the changes below, 10 minutes 19 seconds at concurrency 3. CI runs it as a job of its own (below).
- **A brand name is invisible at runtime,** so Stryker's mutant of `Schema.brand("X")` cannot be killed, and neither can an `identifier` that no test reads (M3 Part B). Mark it with `// Stryker disable next-line` and the mutators, then a colon and the reason; for an identifier, the `{ identifier: … }` object goes on a line of its own so that nothing else is hidden. Never raise `ignoreStatic` to hide them, since Schemas are static code. `bun run disables`, part of `bun run check`, reads every comment as Stryker does and fails on a directive that is not `disable next-line`, on one with no reason after a colon, and on any file whose number of directives differs from the one recorded in `scripts/disables.ts`, so adding or removing one changes that file in the same change. When a name becomes something a test can read, such as the API's OpenAPI document, take its disable away.
- **Stryker runs Vitest with `vitest.stryker.config.ts`** (M3 Part B), whose test timeout of ten minutes leaves timing to Stryker (above). `bun run mutate` is `scripts/mutate.ts`: it starts Stryker under `nice -n 10`, so other work on the machine comes first while the run still has every core. `taskpolicy -b`, macOS's background work, kept it to the efficiency cores and was too slow: the dry run took 53 seconds against 8, and a full run 2 hours 7 minutes; `STRYKER_CONCURRENCY` overrides the `concurrency` of 3 in `packages/core/stryker.config.json`. A Stryker worker is two processes, its own and Vitest's single worker, so four of them filled eight cores. The script sends any signal it gets to Stryker's whole process group as SIGINT: Stryker stops on SIGTERM without stopping its workers, which ran on at full speed. `timeoutMS` is 10 seconds, against Stryker's default of 5, since a run slowed by other work after its dry run would count harmless mutants as timeouts. The same config turns Vitest's `isolate` off and runs the fastest test files first; see "A mutant's cost is loading, not testing" above. CI's cache key carries a version (`stryker-v2-…`), raised when a change to the config moves results, since incremental mode reuses a result whatever the config says.

Story and Scene tests arrive with M3. The integration rail and tracing were built in M2 Part C: the suite is `infra/test/engine.integ.ts`, CI runs it in `.github/workflows/integration.yml` for each pull request, and it is not part of `bun run check`, since it needs a Cloudflare account and takes about nine minutes: since M2 Part D it also runs the restore drill on the stage's sample database, a failure for good at each of its steps, a kill at each step by one immediate deploy, a write before the export and a create whose answer is lost; since Part E, the drill of the stage's own index with its archive check, passing and then failing on an archive planted that does not replay to its row. Since M3 Part C the API is under `/api`, and the suite also checks how the Worker serves the UI it is bundled with (a stranger gets none of it; the service token gets the page at any address of the app, the bundle cached for a year, a 404 for a missing file and a redirect from `/index.html`) and that the lists say a run waits at its gate and who started it; since M3 Part G1, that the timeline the UI computes from a deployed run's events is the path `followsRecipe` gives, approved and denied. After the stage is destroyed it deletes any D1 database named for a run it started. How M2 builds its rails is in [milestones/m2.md](milestones/m2.md). Items still to verify are under "Not yet verified" in [versions.md](versions.md).
