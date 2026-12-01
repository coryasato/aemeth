# apps/web

The Effect UI app ([decision 0011](../../docs/decisions/0011-effect-ui.md)): recipe list, recipe builder, run list, run timeline and approvals.

Depends on `packages/core` for schemas and the `transition` function. Talks to `apps/engine` over its typed API.

Until M3 Part D it is a placeholder: `index.html` and `src/main.ts`, one page with `packages/core` in its bundle. `bun run build` writes it to `dist/ui` with Vite; the stack in `infra` runs that build on deploy and gives the output to the engine's Worker as its static assets.
