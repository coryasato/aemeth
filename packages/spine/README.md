# packages/spine

The spine's layout: a pure function from a recipe and its blocks' declarations to cards, a lane of ways out, endings and `finally`, as plain data with every position and size in it ([M3 decision 10](../../docs/milestones/m3.md#decisions-made-in-this-spec), design decisions 67, 68 and 78).

Its source imports `@aemeth/core` and nothing else, so the app, a script and a page with no engine can all draw the same picture. `apps/web` draws it with Effect UI (`components/Spine.ts`).

- `src/layout.ts`: `layoutOf(recipe, blocks, notes)`. It never fails: what it cannot place is listed in `unplaced`.
- `src/text.ts`: the monospaced face's advance, and the wrapping the layout sizes a note with.
- `test/`: every step of the seven recipe files placed once, every path of the validator ending at a terminal, and no two boxes overlapping.
