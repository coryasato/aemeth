# apps/web

The Effect UI app ([decision 0011](../../docs/decisions/0011-effect-ui.md), [decision 0013](../../docs/decisions/0013-ui-architecture-and-visual-system.md)): the run list, a run's page, the recipes and starting a run. M3 builds it in parts; the spec is [docs/milestones/m3.md](../../docs/milestones/m3.md).

It imports `packages/core` for the API's Schemas and for `replay`, `validate` and the rest, so it restates no rule of a recipe. It talks to the engine under `/api` on its own origin: the engine's Worker serves both.

Laid out as Effect UI's guide says (`node_modules/effect/AGENTS.md`, "Building user interfaces with `effect/ui`"): `routes.ts` and `App.ts`; `domain/` for pure functions over core's types; `services/Api.ts`, the one door to the engine; `queries/`; `components/` shared by pages; `pages/` by URL; `runs/` for the run list's view functions; `styles/` for the tokens, the stylesheet and the fonts; `testing/` for fixtures and a fake engine.

| Command, from this folder | What it does |
|---|---|
| `bun run build` | Builds the UI to `dist/ui`, and `dist/ui/files.json`, which the engine's Worker bundles and serves |
| `bun run dev` | Vite's dev server, with Effect UI's DevTools and the workbench of cases at `/__workbench/` (each `*.cases.ts`). With `AEMETH_DEV_ENGINE=http://localhost:1337`, `/api` goes to the Worker `alchemy dev` runs (see [infra](../../infra/README.md)); without it the app says the engine did not answer, and the workbench's cases still work, on a fake engine |
| `bun run dev:fake` | The whole app against the fake engine, with nothing deployed: every run and recipe the workbench draws, over two days and with a second page of older runs, on every page. Approvals, cancels and starts change only the fake engine's memory, and a reload starts it again. Its states are in `src/testing/fakeApp.ts`; an empty list, a refusal or a signed-out session stay in the workbench |

The tests run with the workspace's `bun run test`, under this folder's `vitest.config.ts`.
