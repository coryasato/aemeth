# packages/core

The pure core: block and recipe schemas, the recipe validator, the run `transition` function, the engine's `decide` function and the invariants.

Imports no other workspace package and touches no infrastructure. Everything here can be tested in memory.

- `src/validate/`: the recipe validator, one module per stage. `validate(recipe, blocks)` returns a valid recipe with its names looked up, every path it can take and each path's view (what every entry touches and creates), or the stage that rejected it with its errors.
- `src/run/`: a run as a log of events. `RunEvent` and `RunState` are Schemas; `transition(state, event)` gives the next state or a typed rejection; `idempotencyKey` gives the key a block is re-run with. `decide(recipe, state, sizeOf)` says what a run does next, `followsRecipe(recipe, log)` says whether a log did what its recipe says, and `progressOf(recipe, log)` says how far along it an unfinished log is: the two are one walk. `values.ts` reads a step's inputs out of the log, and `approval.ts` holds the rule that a gate's approval names only what the gate showed (`notAmongShown`).
- `src/api/`: the Schemas of the engine's API, for the engine that serves it and the UI that calls it: each route's request and response, the builder's drafts and versions among them, and `Refusal`, every way the API says no.
- `src/edit/`: what the builder stands on. `listShape(recipe)` says whether a recipe is a list (a main path, failure paths that end, `finally`) or why not; the edits are pure functions over a recipe that never refuse and keep a list a list; `changesOf(published, draft, blocks)` says what a draft changes; `rowsOf(failure)` is a validation failure as the rows of the checks drawer.
- `src/Value.ts`: the written form of values, and `valueFits(type, value)`.
- `src/invariants/`: one rule per file. Owned by a person. See its README before editing.
- `src/testing/`: builders, a recipe generator, a guided generator of run events, a checker of the run invariants and a scripted player of `decide`, for the tests. Other packages' tests import them as `@aemeth/core/testing`; nothing else does.
