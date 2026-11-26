# apps/web

The Effect UI app ([decision 0011](../../docs/decisions/0011-effect-ui.md)): recipe list, recipe builder, run list, run timeline and approvals.

Depends on `packages/core` for schemas and the `transition` function. Talks to `apps/engine` over its typed API.
