# Versions

Verified on 2026-11-23 and re-checked in M1 Part A the same day, in M2 Part A on 2026-11-24 and in M2 Part C on 2026-11-25, with no change. Upgraded in the first weekly pass on 2026-11-26, when Effect UI replaced Foldkit, and Effect UI's snapshot verified again in M3 Part A on 2026-11-30 ([decision 0011](decisions/0011-effect-ui.md)). Upgraded again in the pass of 2026-12-01. Effect UI moved into `effect` 4.2.1 on 2026-12-17, in a session of its own, with every `@effect/*` package, and the pass of the same day moved Alchemy to beta.88. Upgraded again in the pass of 2026-12-29. Use the latest release that satisfies every constraint here, pin exact versions, and update this file when anything changes. `bun run deps` lists what has moved; the weekly pass is [decision 0012](decisions/0012-keeping-dependencies-current.md).

## Verified

| Package | Version | Notes |
|---|---|---|
| `effect` | 4.2.2 | Stable since 4.0.0 on 2026-10-01. Holds Effect UI as `effect/ui` since 4.2.0 (2026-12-02) |
| `alchemy` | 2.0.0-beta.88 | Beta, breaking changes expected. Peer: `effect ~4.2.0`. Needs the account's state store at v9 (see "Constraints") |
| `@alchemy.run/cloudflare` | 2.0.0-beta.88 | Alchemy's Cloudflare provider, a separate package. Peers: `alchemy` at the same version, `effect ~4.2.0`, `@effect/platform-bun`, `@effect/platform-node`, `vite ^7 \|\| ^8`. A dependency of `apps/engine` and `infra` since M2 Part C |
| `@alchemy.run/test` | 2.0.0-beta.88 | Alchemy's test harness: deploys a stack to a stage, runs a suite, destroys it. Used through its Vitest adapter, on Node. Dev dependency of `infra` |
| `@effect/platform-bun`, `@effect/platform-node` | 4.2.2 | Peers of the Alchemy provider; nothing here imports them. `@effect/platform-node` is also a dev dependency of `apps/web`, for Effect UI's DevTools server |
| `@effect/sql-sqlite-node` | 4.2.2 | SQLite through Node's own `node:sqlite`, no native build. Dev dependency of `apps/engine`: the engine's SQL log is tested on it |
| `@cloudflare/workers-types` | 5.20261225.1 | The Workers runtime's global types, for `apps/engine`, `packages/blocks` and `infra`. The packages that bring it in ask for a caret range, so one copy is installed |
| `@distilled.cloud/cloudflare` | 1.0.0-rc.23 | An Effect client for the Cloudflare REST API, a dependency of the provider. The integration suite lists and deletes D1 databases with it (`infra`, dev only); the D1 blocks use a client of Aemeth's own (M2 decision 36). Held at the version the provider pins: see "Constraints" |
| `@effect/ui-devtools` | 4.2.2 | Effect UI's DevTools, released from the Effect monorepo with every `@effect/*` package. Peers: `effect ^4.2.2`, `@effect/platform-node ^4.2.2`. Dev dependency of `apps/web`: `@effect/ui-devtools/node`'s Vite plugin serves the inspector and the workbench. Effect UI itself is `effect/ui` ([decision 0011](decisions/0011-effect-ui.md)); the archived `Effect-TS/ui` snapshots (`@effect/ui`, `@effect/ui-kit`, last at `9a74c82`) were removed on 2026-12-17 |
| `happy-dom` | 21.0.4 | For Effect UI's `ssr` tests only; Story, Scene and Play tests run in Node without it. Not yet a dependency |
| `@effect/platform-cloudflare` | 4.2.2 | Experimental: may break in patch releases. Optional peer: `@alchemy.run/cloudflare >=2.0.0-beta.85 <3` |
| `@effect/sql-d1`, `@effect/sql-sqlite-do`, `@effect/sql-pg` | 4.2.2 | |
| `@effect/vitest` | 4.2.2 | Requires Vitest 5 |
| `@effect/tsgo` | 0.81.1 | Replaces the Effect language service on TypeScript 7. Run as `effect-tsgo tsc` |
| `typescript` | 7.1.2 | The latest stable release, and one `@effect/tsgo` 0.81.1 supports |
| `oxlint` | 1.100.0 | The highest `@effect/tsgo` 0.81.1 supports, and the latest release |
| `tsrs` | 7.1.0 | Oxlint's type-aware backend. The first stable release, and the highest `@effect/tsgo` 0.81.1 supports |
| `@cloudflare/oxlint-config` | 0.4.0 | Trial passed in M0 Part A, see [quality-rails.md](quality-rails.md). Turns `no-console` off since 0.4.0; `oxlint.config.ts` keeps it on |
| `oxfmt` | 0.85.0 | |
| `vitest` | 5.1.2 | Runs on Node, not on the Bun runtime |
| `vite` | 8.4.6 | A dev dependency of `apps/web` since M3 Part C, which builds the UI with it. Since M3 Part D its dev server runs Effect UI's DevTools plugin; Vitest runs `apps/web` with a config of its own, without that plugin |
| Helix Mono, IBM Plex Sans | Helix Mono at commit `3b8e6d6` of `helixdb/helix-mono`; IBM Plex Sans 2.0.0 of `@ibm/plex-sans` | Not dependencies: four WOFF2 files in `apps/web/src/styles/fonts`, regular and medium of each, with their SIL Open Font Licenses (M3 decision 17). Helix Mono's are the bytes the design board was drawn with |
| `@stryker-mutator/core`, `@stryker-mutator/vitest-runner` | 10.3.0 | Needs an explicit `plugins` entry and to run from the repository root, see [milestones/m0.md](milestones/m0.md) |
| `knip` | 6.59.0 | Parses with oxc, independent of TypeScript |
| `lefthook` | 2.3.3 | |
| `@types/bun` | 1.5.0 | Types for the Claude Code hook in `.claude/hooks` and `scripts/`. Local runtime and CI are Bun 1.5.0 |

## Constraints

- **`effect` and every `@effect/*` package move together, at one exact version,** `@effect/ui-devtools` among them. Since 4.2.2 the `@effect/*` packages need `effect ^4.2.2`. Alchemy beta.88 asks for `~4.2.0`, so `effect` 4.3 waits for an Alchemy release that accepts it.
- **Effect UI is part of `effect`,** since 4.2.0: the modules `effect/ui`, `effect/ui/html`, `effect/ui/kit`, `effect/ui/testing` and `effect/ui/html/testing` ([Effect-TS/effect#11180](https://github.com/Effect-TS/effect/pull/11180) moved them from the archived `Effect-TS/ui`). It moves when `effect` moves, and its hosts are `@effect/*` packages of their own: `@effect/ui-devtools` here. Every module is marked experimental and may break in any release, so a move of `effect` reads what changed in `packages/effect/src/ui` first. A production build takes `effect`'s `production` import condition, which leaves Effect UI's development checks out.
- **Effect UI's Router reads each history entry's place from its state** (`{ "effect/ui": { index } }`). An entry with none is taken for a push it did not make, so a test that builds a `Router.memoryHistory` by hand gives every entry its place, as the Router gives it in a browser.
- **`Locator.text` matches an element's whole trimmed text,** since `effect` 4.2.2 ([Effect-TS/effect#12118](https://github.com/Effect-TS/effect/pull/12118)); before, it matched any part of it. For a part, pass `{ exact: false }` or a regular expression. A check that a text is absent (`toBeAbsent()`, `toHaveCount(0)`) needs `{ exact: false }` unless the whole text is given: without it, it passes when the text is there inside a longer one.
- **The npm package `effect-ui` is not Effect UI.** It is an unrelated package from 2022. Effect UI is `effect/ui`, in `effect`.
- **Effect UI needs `strict` and `exactOptionalPropertyTypes`,** which `tsconfig.base.json` already sets, and the DOM in `lib` for `apps/web`.
- **`@effect/tsgo` reports every Effect UI API as experimental** (`experimentalApiUsage`, a warning). `apps/web` allows `effect/ui` and `@effect/ui-devtools` by name in `allowedExperimentalApis`; `effect/ui` needs no unstable-API allowance.
- **Foldkit 0.x** gets critical fixes only, until Effect UI ships with an upgrade guide. It is not used here.
- **Several Effect modules are marked unstable** and may break in minor releases: `effect/rpc`, `effect/http`, `effect/http-api`, `effect/workflow`, `effect/cluster`, `effect/sql`, `effect/cli`, `effect/ai`. The paths are not under `effect/unstable/`.
- **Alchemy does not run inside a Worker.** Its plan and apply functions need Node or Bun.
- **`@effect/tsgo` sets the ceiling for Oxlint and tsrs.** Check its "Supported Package Versions" table (its `README.md` on npm) before moving either. 0.81.1 supports Oxlint 1.98.0 to 1.100.0, tsrs `7.1.0-rc.5` and `7.1.0`, and TypeScript 7.0.2 and 7.1.2.
- **CI's Bun matches the local Bun,** 1.5.0 on both since the pass of 2026-12-29: CI moves when the owner upgrades the local runtime (`bun upgrade`). CI's Node is 26.15.1; the local Node is 26.12.1.
- **`@distilled.cloud/cloudflare` in `infra` stays at the exact version `@alchemy.run/cloudflare` pins** (1.0.0-rc.23 for beta.88). The integration suite and the drill run its D1 client on the provider's Cloudflare credentials; a second copy at another version has services of its own, which the provider's layer does not provide. rc.21 was held back for this in the pass of 2026-12-01, rc.24 in the pass of 2026-12-17, and rc.25 in the pass of 2026-12-29; it moves with Alchemy.
- **Vitest and Stryker run on Node.** `bun --bun vitest` fails to start its workers. Node 22.18 or later is required (the Oxlint preset loads `oxlint.config.ts` with Node); Node 26 is used.
- **`alchemy` and `@alchemy.run/cloudflare` move together,** at the same exact version, inside the range `@effect/platform-cloudflare` accepts.
- **The account's Alchemy state store is at v9** since 2026-12-17 (the `alchemy-state-store` Worker, shared by CI, the drill and every deploy by hand). Alchemy beta.88 refuses a v8 store, and in CI, or under `--no-input`, does not upgrade it; once at v9, Alchemy before beta.88 refuses it in turn. An Alchemy release that asks for a newer version is upgraded with `bunx alchemy state bootstrap --backend cloudflare` in `infra`, which redeploys the store's Worker in place and keeps its records; ask the owner first, since older checkouts then lose the store.
- **Alchemy's Cloudflare login is its own.** A profile in `~/.alchemy`, or `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` under `CI=true`. Wrangler's login is not used.
- **`@effect/platform-cloudflare` is imported by module, never by its index,** in anything the stack loads. The index also loads `CloudflareTracer`, which imports `cloudflare:workers` and so fails wherever the stack is planned (Bun or Node). That tracer is loaded with a dynamic `import()` inside the deployed Worker.
- **Alchemy's OAuth login cannot be made from a command without a terminal** (`NonInteractiveTerminal`), and `profile edit --add` refuses a provider that is already connected: use `--reconfigure`, in a real terminal. Access needs the Cloudflare One / Zero Trust scopes.
- **TypeScript 7 does not have TypeScript 6's JS API.** 7.0 had none; 7.1 has a new one, under `typescript/sync` and `typescript/async`, and `typescript` itself exports only the version. A tool must support the new one. Stryker needs none for its tsconfig rewrite since 10.2.0, which parses the files itself, so the `tsconfigFile` workaround of M0 is gone (2026-12-29). `@stryker-mutator/typescript-checker` supports TypeScript 7 since 10.3.0 and is not used here.

## Verified in M0 Part A (2026-11-23)

- Effect's `Arbitrary` is Effect's own generator, not fast-check. `effect` has no dependencies. The module is marked unstable. `@effect/vitest`'s `it.prop` takes Schemas directly.
- Stryker works with Vitest 5 under Bun with the `tsconfigFile` workaround. knip and lefthook work with TypeScript 7.
- The Foldkit Vite plugin builds under Bun, and a Foldkit Story test passes under Vitest 5.

## Verified in M0 Part C (2026-11-23)

- Stryker runs `packages/core` with Vitest 5 under Bun's isolated linker. Its sandbox breaks a relative tsconfig `extends` unless the sandbox copies the repository from its root, so `bun run mutate` runs Stryker from the root.
- GitHub Actions: `actions/checkout@v7.0.1`, `oven-sh/setup-bun@v2.2.0`, `actions/setup-node@v7.1.0` are the latest releases. CI pins Bun 1.4.4 and Node 26.12.1. `actions/cache@v6.1.0` (its `restore` and `save` actions) keeps the mutation run's incremental results; latest release on 2026-11-25 (M2 Part D).
- **`effect` 4.1.5 has JOSE and crypto modules,** `effect/jose` and `effect/crypto`, both marked unstable. The engine checks Access tokens with `Jwt.verifyWithKeySet` and `Jwks.layerRemote`; the drill's blocks hash with `Digest` (SHA-256, and a pure MD5 for D1's import etag). They are allowed by name in `tsconfig.base.json` (M2 Part D).

## Verified in M1 Part A (2026-11-23)

- `Schema.toJsonSchemaDocument` (stable) generates draft 2020-12 JSON Schema. It returns `{ dialect, schema, definitions }`; a standalone file adds `$schema` and renames `definitions` to `$defs`. `isPattern` is emitted only for a RegExp with the `u` flag. `Schema.Number` also admits the strings `"Infinity"`, `"-Infinity"` and `"NaN"`; use `Finite` or `Int` in documents.
- `Arbitrary.filter` on an array stalls under `it.prop` (every value discarded). Build generators constructively. `it.prop` takes run counts as `{ arbitrary: { runs } }`.
- `effect/Graph` is marked unstable throughout; M1 does not use it.
- Oxlint 1.94.0 has `require-unicode-regexp`.
- `ajv` 8.20.0 was used in the scratch project only, to check the generated JSON Schema. It is not a dependency.

## Verified in M1 Part B (2026-11-23)

- The generator derived from a Schema gives a Struct at most `size` properties, so a Struct with that many required fields never gets its optional keys. Pass a larger `size` to `it.prop` (`{ arbitrary: { runs, size } }`).
- A derived generator supports `isPattern`, so branded ids with patterns need no hand-written generator.
- `Schema.Finite` admits `-0`, which JSON text writes as `0`.
- `Schema.Record` with a branded, pattern-checked key rejects other keys under `onExcessProperty: "error"`, and becomes `propertyNames` in the JSON Schema.
- `Schema.decodeResult` is what `@effect/tsgo` asks for (`preferTypedSchemaDecoder`) when the input already has the Schema's `Encoded` type.
- `@types/bun` 1.4.5 is now also a dev dependency of `packages/recipes`, for its `generate` script.

## Verified in M1 Part C (2026-11-23)

- No version changed. M1 still adds no runtime dependency to `packages/core`.
- `Schema.isMinLength` and `Schema.isMaxLength` apply to arrays, and the derived generator honors them constructively: a 64-number array ran 500 times under `it.prop` with no discards.
- `Result.succeed`, `Result.fail`, `Result.isFailure`, `Result.getOrThrow`, `Option.match` and `Option.map` are used as documented in 4.1.5.
- `Array.isArray` does not narrow a `ReadonlyArray` member out of a union in TypeScript 7.0.2; use a type guard.

## Verified in M1 Part D (2026-11-23)

- No version changed, and M1 closes with `effect` as the only runtime dependency of `packages/core`.
- `Schema.Json` has a derived generator and round-trips through `Schema.toCodecJson` and JSON text. It admits `null`.
- A `Schema.TaggedUnion` exposes its cases by tag as `.cases`, and a `Schema.Literals` its values as `.literals`. Tests use both to check that every tag was reached.
- `Result.map`, `Result.mapError` and `Result.flatMap` are used as documented in 4.1.5.
- `it.prop` stops shrinking after 100 candidates by default (`maxShrinks`), and on a fixed-length array it changes one number at a time.

## Verified in M2 Part A (2026-11-24)

Details and what was run are in [milestones/m2.md](milestones/m2.md).

- `effect/workflow` on `CloudflareWorkflowEngine` holds a run at a gate across deploys and restarts a run killed mid-step, deployed with Wrangler and with Alchemy (`AlchemyCloudflareCluster`). The same workflow runs on `WorkflowEngine.layerMemory`.
- A workflow cannot use its Durable Object's SQLite; an entity can, through `CloudflareCluster.DurableObjectSqlClient`.
- A deploy leaves a busy Durable Object on its old code for up to 300 seconds by default. `code_update_strategy` (`codeUpdateStrategy` in Alchemy) can make it immediate.
- SQLite-backed Durable Objects have point-in-time recovery for 30 days, from inside the object only. Nothing exports an object's storage from outside.
- A D1 export is taken at one bookmark while the database is unavailable to queries. It returns no row count and no checksum, and D1 SQL has no hash function, so both are computed by the caller.
- A D1 database has a name and no tags. A 75-character name was accepted.
- An R2 `put` from the Worker binding with `onlyIf: new Headers({ "If-None-Match": "*" })` writes an object once.
- Alchemy's binding clients need a `RuntimeContext`, which a workflow's layer does not have; reading it at init with `Effect.serviceOption` and providing it works.
- `wrangler` 4.168.0 was used in the scratch projects only. It is not a dependency.

## Verified in M2 Part B (2026-11-24)

No version changed, and nothing was added: `packages/core` still depends on `effect` alone, and `apps/engine` on `effect` and the two workspace packages. Read from the installed source of `effect` 4.1.5 and run in the engine's tests.

- `effect/workflow` on `WorkflowEngine.layerMemory` runs the engine's whole test suite: `Workflow.make` and `toLayer`, `execute` with `discard: true` to start a run and return, `poll` to read how it ended, `Activity.make`, `DurableDeferred.await` and `succeed` with `tokenFromExecutionId`, and `DurableClock.sleep`.
- A `DurableClock.sleep` of 60 seconds or less is an ordinary activity that sleeps on `Clock` (`InMemoryThreshold`), so the retry delays of 5 and 30 seconds move with `TestClock.adjust`.
- An activity whose body is interrupted is run again by the activity itself, on a schedule that starts at 400 ms, under the same name and attempt. That is the in-memory stand-in for a Worker killed mid-step.
- An activity's `execute` is an effect built once. Whatever must differ between its first run and a re-run has to be decided when it runs (`Effect.suspend`).
- Completing a `DurableDeferred` a second time does nothing on the in-memory engine: the first result is kept.
- `Effect.updateContext` with `Context.omit` takes services out of the context an effect runs in; `Effect.provideContext` only adds. Together they give a block the services it declared and none of the engine's.
- `Schema.TaggedError<Self, { readonly brand: unique symbol }>()` is what `@effect/tsgo` asks for (`schemaClassMissingBrand`), and a payload field called `name` shadows the error's own (`errorPayloadShadowsName`).
- `@effect/tsgo` reports a missing service as its own error beside TypeScript's, so `@ts-expect-error` alone does not cover a line that is meant not to compile. One comment line with both `@ts-expect-error` and `@effect-diagnostics-next-line missingEffectContext:off` does.
- `@effect/tsgo` warns on every use of `effect/workflow` (`unstableApiUsage`). `allowedUnstableApis` in `tsconfig.base.json` allows it for `apps/engine` only, which is also the only package meant to import it.
- `TestClock.withLive` runs an effect on the real clock inside an `it.effect` test. The workspace's `lib` has no `setTimeout`.

## Verified in M2 Part C (2026-11-25)

Run against the owner's Cloudflare account on a stage that was destroyed afterward; details in [milestones/m2.md](milestones/m2.md).

- The Worker bundles from this workspace's packages (`workspace:*`, TypeScript sources, JSON recipe files) with `main: import.meta.url` in `apps/engine` and the stack in `infra`. A first deploy of the whole stage takes about 15 seconds, a redeploy about 8.
- The class form `Cloudflare.Worker<Self>()(id, props, init)` takes props as an Effect that needs `Stack` and yields other resources; the plain call form does not. `env` on the props binds plain variables, read at run time from `Cloudflare.WorkerEnvironment`. A resource's props may be an Effect too.
- `@alchemy.run/test/Vitest` works with Vitest 5 on Node: `deploy(Stack)` in `beforeAll`, again inside a test, and `destroy(Stack)` in `afterAll`. Its `executeWhenReady` retries every 404, so it is no use against an API whose own answers include 404.
- The Worker's `access` prop with an email policy and a `non_identity` policy for a `Cloudflare.Access.ServiceToken` works. **Access is not in force the moment it is deployed:** for some seconds after a stage is created, and once seen just after a redeploy, a request reaches the Worker with `ctx.access` undefined.
- `ctx.access.getIdentity()` returns nothing for a service token. Its client id is the `common_name` claim of the `Cf-Access-Jwt-Assertion` header.
- An entity on `DurableObjectSqlClient` keeps a run's log across deploys and a kill; `Schema.Option` and a `Schema.Union` of errors travel through an entity's RPCs.
- `Cloudflare.Telemetry()` records Effect spans of a request only. Spans from the cluster's Durable Objects are recorded once `CloudflareTracer.layer` of `@effect/platform-cloudflare` is provided to the cluster's layer. They are in the `otel` dataset of the Workers Observability query API (`.../workers/observability/telemetry/query`), beside the platform's own (`sqlite`, `d1_run`, `r2_put`).
- `RemovalPolicy.retain` and `forceDestroy` take the stage through `Effect.map(Stack, ...)`. Not yet seen at work: nothing has been deployed to `production`.
- `@effect/tsgo` reported `import.meta.url` as unknown only where it was written inside a resource's props; the same expression in a `const` above it is accepted.
- `alchemy state ls --backend cloudflare` creates the state store if there is none. It is not a read.
- **Read in the installed source, not yet run** (M3 Part F4, beta.87): `Output.stackRef(stack, { stage })` from `alchemy/Output` is another stage's persisted outputs, read when the stack is planned; `Apply` saves each stage's evaluated outputs, and a reference to a stage that has none stops the deploy. `Output.map` reads a field of it, and a property of the `Output` is not typed. Every Worker gets `ALCHEMY_STAGE`, `ALCHEMY_WORKER_NAME`, `ALCHEMY_STACK_NAME`, `ALCHEMY_PHASE` and `ALCHEMY_CLOUDFLARE_ACCOUNT_ID` as variables. A Worker's default name is the stack, its id and the stage with a random suffix, so its props cannot name it. Part G's deploys run all of it.
- The D1 REST calls the drill makes work from Bun and from inside a Worker (M2 Part D, 2026-11-26): `PRAGMA table_info` through the query API, text parameters, the export's polling and signed R2 link, the import's four calls. D1 exports a database once at a time and fails its queries meanwhile (M2 gap 22).
- Why a block's span is missing from Cloudflare's traces is answered by M2 gap 16 and decision 34: `@effect/platform-cloudflare`'s workflow runtime runs an attempt outside the invocation that started it.
- The integration workflow passed in GitHub Actions on the first pull request, in about four minutes, with `CLOUDFLARE_ACCOUNT_ID` and an API token as repository secrets under `CI=true`. The permissions the token is thought to need are in [../infra/README.md](../infra/README.md).

## Verified in the first upgrade pass (2026-11-26)

Run in the scratchpad and in this workspace; nothing was deployed except the integration suite's own stage, destroyed afterward.

- **Moved:** `effect` and every `@effect/*` package 4.1.5 to 4.1.6, `@effect/tsgo` 0.73.4 to 0.73.7, `oxlint` 1.94.0 to 1.95.0, `tsrs` `tsrs4` to `tsrs5`, `vitest` 5.1.1 to 5.1.2, `lefthook` 2.2.2 to 2.2.4, and CI's Node 26.12.1 to 26.13.1. `bun run check` passed (1,156 tests), and `bun run mutate --incremental` scored 96.32 against a break threshold of 80. `bun run test:integration` passed its 11 tests on a `test_` stage in about nine minutes, and destroyed the stage. `staging` and `production` were not redeployed: they take 4.1.6 at their next deploy.
- **Held:** CI's Bun at 1.4.4 (see "Constraints"), and TypeScript at 7.0.2, the latest stable release.
- **Effect UI installs and runs with this workspace's toolchain.** In a scratch project on Bun 1.4.4: `@effect/ui`, `@effect/ui-kit` and `@effect/ui-devtools` at snapshot `e747c0d` beside `effect` 4.1.6, installed from their pkg.pr.new URLs with no peer warning. The README's counter type-checked with `effect-tsgo tsc` under `tsconfig.base.json`'s options with the DOM added to `lib`, reporting only `experimentalApiUsage` warnings and a `schemaNumber` suggestion. It built with Vite 8.4.0 and no plugin (174 kB, 60 kB gzipped), and its Story test (`@effect/ui/testing`) passed under Vitest 5.1.2 on Node.
- **Effect UI ships its guide as `AGENTS.md` and `CLAUDE.md`** in `node_modules/@effect/ui`, beside `src/` and `dist/`.
- **Effect UI's `main` moves fast:** 11 commits landed in the few hours between the snapshot installed at the start of this session and the check at its end, each with its own snapshot.
- `@effect/ui-devtools` has a `bin`, `effect-ui-devtools`: its MCP server for agents, which needs `@effect/platform-node`.

## Verified in the design session, Part A (2026-11-28)

Run in the scratchpad; details in [milestones/design.md](milestones/design.md). No dependency of the workspace changed.

- **Effect UI at snapshot `ce02e79`** installs beside `effect` 4.1.6 with no peer warning. `e747c0d` was the snapshot of the first upgrade pass.
- **A Component, a polled `Query.Service` and a `Command.Service` over `packages/core`** type-check with `effect-tsgo tsc` under this workspace's options with the DOM in `lib`. Beside `@effect/ui`, the view's `AsyncResult` is `effect/reactivity`, which `@effect/tsgo` reports as unstable: `apps/web` allows both by name when it adds the dependency.
- **Story, Scene and Play tests** (`@effect/ui/testing`, `@effect/ui/html/testing`) pass under Vitest 5.1.2 on Node with no DOM environment. A Play's `TestClock` drives a query's `refetchInterval`.
- **`refetchInterval` takes a function of the last result** and stops polling when it returns `undefined`. A `Command.Service`'s `invalidates` refetches a watched query at once.
- **`@effect/ui-kit` is unstyled:** no theme, tokens, CSS or icons.
- **The local Bun is 1.4.5;** CI still pins 1.4.4, for the next upgrade pass.

## Verified in M3 Part A (2026-11-30)

Run in the scratchpad; details in [milestones/m3.md](milestones/m3.md). No dependency of the workspace changed.

- **Effect UI at snapshot `7c0728e`,** 89 commits after `ce02e79`, installs beside `effect` 4.1.6 with no peer warning, and the design session's Component, query and Command shapes still compile. `d7cbd63` had a snapshot by the end of the session.
- **`Route.union` has no search shared by its routes:** a field every page reads is declared on each route. A bare `?start` decodes as the empty string and prints as `?start=`.
- **`Router.memory({ routes, url })` is the Router of a Play,** with `Router.props(AppRoute)` for the root's first route. `Router.patchSearch` replaces the history entry unless given `{ history: "push" }`.
- **A Play's locators are `Locator.text` (`@effect/ui/testing`) and `HtmlLocator.role`,** and its expectations `toExist`, `toBeAbsent` and `toHaveText`. There is no `HtmlLocator.text` and no `toBeVisible`.
- **`vite build` 8.4.0 with no plugin and no configuration** bundles an Effect UI app with `packages/core` in it: 409 kB, 138 kB gzipped, for a spike of one page.
- **`apps/web` needs `effect/http` allowed as unstable,** beside `effect/reactivity` and `@effect/ui`: its HTTP client is `effect/http`.
- **A Worker's `assets` takes `runWorkerFirst: true` and `notFoundHandling: "single-page-application"`** in the class form the engine uses, and the Worker reads the `ASSETS` binding from `Cloudflare.WorkerEnvironment`; the provider has no typed client for it. Under `alchemy dev` every request reached the Worker's code first, a file's own path included. Through the binding, a path that is no file answers `index.html` with 200, a missing file under `/assets/` too, and `/index.html` answers a 307 to `/`.
- **`alchemy deploy --no-input` changes nothing without `--yes`.**
- **Alchemy has a `Command.Build` resource** (`alchemy/Command/Build.ts`): it runs a build and returns its output folder with a hash, which a Worker's `assets` accepts. Read, not run.

## Verified in the upgrade pass of 2026-12-01

Run in this workspace; nothing was deployed except the integration suite's own stage, destroyed afterward.

- **Moved:** `effect` and every `@effect/*` package 4.1.6 to 4.1.7, `@effect/tsgo` 0.73.7 to 0.74.1, `@cloudflare/workers-types` 5.20261125.1 to 5.20261129.1, `knip` 6.48.0 to 6.49.0, `oxfmt` 0.80.0 to 0.81.0, CI's Bun 1.4.4 to 1.4.5 (the local Bun) and CI's Node 26.13.1 to 26.14.0. `bun run check` passed (1,275 tests) with no change to the code and no file reformatted.
- **Held:** `oxlint` at 1.95.0 and `tsrs` at `tsrs5`, the highest `@effect/tsgo` 0.74.1 supports (1.96.0 and `tsrs7` are out); `@distilled.cloud/cloudflare` at 1.0.0-rc.20, the version the Alchemy provider pins (see "Constraints"). TypeScript stays at 7.0.2, the latest stable release.
- **`bun run test:integration` passed** its 11 tests on a `test_` stage in about ten minutes, and destroyed the stage; the Alchemy login renewed itself from its refresh token. `staging` and `production` take 4.1.7 at their next deploy. **No full mutation run:** an `effect` patch release does not call for one under the rule the owner set that day ([decision 0012](decisions/0012-keeping-dependencies-current.md)).
- `@effect/tsgo` 0.74.0 adds `sqlTaggedRowTypeToSqlSchema`, off by default. oxfmt 0.81.0's breaking changes are to Angular templates, TOML, and extension-less `README` files, none of which this workspace has.
- **Correction, the same day:** CI's mutation job is incremental too (`bun run mutate` with a cached result), so it does not run again the mutants a moved dependency could change. No full mutation run has been made against 4.1.7.
- **Effect UI installed in `apps/web`** at snapshot `9a74c82`, the newest of `Effect-TS/ui`, which was archived that day (see "Constraints"). Bun 1.4.5 installed the three URLs with no peer warning; `@effect/ui`, `@effect/ui/html`, `@effect/ui/testing`, `@effect/ui-kit` and `@effect/ui-devtools` load, and `AGENTS.md` ships in the package. `bun run check` passed with knip told to ignore the three until M3 Part D imports them. `7c0728e` had been verified in M3 Part A; the shapes it checked were not compiled again against `9a74c82`.

## Verified in M3 Part D (2026-12-01)

- **Effect UI `9a74c82` builds the app:** the run list, the shell, queries (an infinite one among them), Commands, `HtmlSubscription.shortcuts`, the kit's `Combobox`, Router search, and Story, Scene, Play and Case tests under Vitest 5.1.2 on Node with no DOM. `effect-tsgo tsc` passes with `@effect/ui`, `@effect/ui-kit` and `@effect/ui-devtools` allowed as experimental and `effect/http` and `effect/reactivity` as unstable for `apps/web` (M3 decision 18).
- **Effect's `HttpClient` refuses a relative URL outside a browser** (`InvalidUrlError` in Node): `Api` resolves `/api` against the page's origin.
- **`DevToolsVite.plugin` serves the workbench** at `/__workbench/<Component>/<case>` from `*.cases.ts`, and starts DevTools' own server on port 4774 beside Vite's.

## Verified in M4 Part A (2026-12-02)

Read from the installed packages and run in the scratchpad; details in [milestones/m4.md](milestones/m4.md). No dependency of the workspace changed. `bun run deps` found `effect` 4.2.0 and 16 others out; the pass due on 2026-12-08 takes them.

- **`@effect/ui-kit`'s `SortableList` at `9a74c82`** is headless: `list`, `item({ element, id })`, `handle` and `status` parts over the consumer's own elements, emitting `Reordered { from, to }`. Drags are the browser's drag and drop on each item, so absolutely placed items work; the handle is a `<button>` moved by the keyboard.
- **The autosave pattern** is `Subscription.make(name, model.edits, () => Stream.fromEffect(Effect.as(Effect.sleep("2 seconds"), …)))`, from Effect UI's own note editor in `ai-docs`.
- **`@alchemy.run/cloudflare` beta.87's D1 client has `batch(statements)`,** which D1 runs as one transaction.

## Verified in the Effect UI move (2026-12-17)

Run in this workspace, in a session of its own before the upgrade pass, once the owner said the move was ready. Nothing was deployed.

- **Moved:** `effect` and every `@effect/*` package 4.1.7 to 4.2.1, the newest release (2026-12-06), whose `exports` have `./ui`, `./ui/html`, `./ui/kit`, `./ui/testing` and `./ui/html/testing`. `@effect/ui` and `@effect/ui-kit` at snapshot `9a74c82` were removed, and `@effect/ui-devtools` moved from that snapshot to its npm release 4.2.1. Bun 1.4.5 installed it with no peer warning; Alchemy stays at beta.87, which accepts `effect ^4.1.4`.
- **Imports:** `@effect/ui...` became `effect/ui...` and `@effect/ui-kit` became `effect/ui/kit`, with no export renamed. `effect/ui` is allowed as experimental for `apps/web`; its uses are reported as experimental, not unstable. `apps/web` has no `virtual:@effect/ui/document` and no `ssr.noExternal`, and knip had no entry for the old packages.
- **Changed APIs:** `h.keepAlive` is gone. A child that keeps its state while the view leaves it out is bound in the definition's `children` with `Component.child` and placed with `h.children.<name>()`: the run page's event log. `VirtualList`'s `Scrolled` event has `firstOffset`, how far the viewport's start is into `first`. `Router.blocked`, `Router.Retry` and `BrowserHost.mount` are unchanged.
- **The Router took a history entry with no state for a new push,** so a Back that a block held was reverted the wrong way in two Play tests whose memory history had an unmarked first entry. The browser marks its first entry when the Router starts; the tests now mark it as well (see "Constraints").
- **`bun run check` passed** (1,939 tests). `vite build` bundles 844 kB of JavaScript, 277 kB gzipped, against 827 and 269 at `17c7b71` built the same way, and none of Effect UI's development modules. `vite` serves the app and the workbench with the DevTools plugin from `@effect/ui-devtools` 4.2.1.
- **Not run: the full mutation run and `bun run test:integration`,** which a minor move of `effect` calls for ([decision 0012](decisions/0012-keeping-dependencies-current.md)). The owner left both to the next upgrade pass, which runs them once over everything it moves, 4.2.1 included, and needs the integration suite anyway for Alchemy beta.88. CI's incremental mutation job does not see the move, and `staging` and `production` take 4.2.1 at their next deploy.

## Verified in the upgrade pass of 2026-12-17

Run in this workspace, the same day as the Effect UI move. Nothing was deployed except the integration suite's own stages, destroyed afterward, and the account's state store, upgraded in place.

- **Moved:** `alchemy`, `@alchemy.run/cloudflare` and `@alchemy.run/test` beta.87 to beta.88, `@distilled.cloud/cloudflare` rc.20 to rc.23 (the provider's pin), `@effect/tsgo` 0.74.1 to 0.78.0, `oxlint` 1.95.0 to 1.97.0, `tsrs` `tsrs5` to `rc.3`, `@cloudflare/oxlint-config` 0.2.0 to 0.3.0, `oxfmt` 0.81.0 to 0.83.0, `knip` 6.49.0 to 6.56.2, `lefthook` 2.2.4 to 2.3.3, `vite` 8.4.0 to 8.4.4, `@cloudflare/workers-types` 5.20261129.1 to 5.20261216.1, `actions/setup-node` v7.1.0 to v7.2.0, and CI's Node 26.14.0 to 26.15.1. `bun run check` passed (1,939 tests) with no change to the source and no file reformatted. `@effect/tsgo` 0.78.0 made three new suggestions, all in tests, and they were followed: `preferTypedSchemaDecoder` twice in `packages/core/src/Value.test.ts` (`decodeResult` and `decodeSync`, the input being already of the schema's encoded type), and `schemaNumber` once in `apps/web/src/pages/recipes/drafts.play.test.ts` (`Schema.Finite` for a version number).
- **Held:** `oxlint` at 1.97.0 and `tsrs` at `rc.3`, the highest `@effect/tsgo` 0.78.0 supports (1.98.0 and `rc.5` are out); `@distilled.cloud/cloudflare` at rc.23, the version the provider pins (rc.24 is out). TypeScript stays at 7.0.2, the latest stable release.
- **Alchemy beta.88's breaking changes** ([release notes](https://github.com/alchemy-run/alchemy/releases/tag/v2.0.0-beta.88)) touch nothing here except the state store. The rest are for providers and modules not used (AI, AWS, GCP, Domain, Rivet, Fly Sprites, E2B, containers), `alchemy state read` masking secrets unless `--reveal`, and runtime `Config` reading env strings exactly as set (alchemy-run/alchemy#3518): the engine reads its env from `Cloudflare.WorkerEnvironment` as strings, which that does not touch. Beta.88 needs `effect ~4.2.0`, and its new peers (`@alchemy.run/frontend-frameworks`, `ws`, `@opentui/core`) are optional.
- **The state store moved from v8 to v9,** on the owner's word: beta.88 refused the v8 store, and `bunx alchemy state bootstrap --backend cloudflare` upgraded it in place, records kept. v9 marks records that may hold secrets encrypted by a client's `StateEncryption`, so that an Alchemy older than beta.88 refuses the store (see "Constraints").
- **`bun run test:integration`** failed its first run on one test, 15 of 16 passing: the run killed in the middle of a step got `500 EngineDefect` from `POST /api/runs`, 0.7 s into the test, right after the previous test had redeployed the stage. The stage was destroyed with its log, so the cause is not known. Run again with the stage kept, all 16 passed in 669 s; the Engine's log showed no error, and the stage was destroyed by hand. Earlier passes had not seen it; if it comes back, keep the stage (`NO_DESTROY=1`) and read `bunx alchemy logs -r Engine` before destroying. This run also covers `effect` 4.2.1, which the Effect UI move left to this pass.
- **The full mutation run** (`bun run mutate --force`) that `effect`'s minor move to 4.2 calls for ([decision 0012](decisions/0012-keeping-dependencies-current.md)) ran later the same day, in a session of its own, on the owner's word: 5,198 mutants in about 16 minutes, a score of 96.12 (96.32 on covered code) against a break threshold of 80.

## Verified in the upgrade pass of 2026-12-29

Run in this workspace.

- **Moved:** `effect` and every `@effect/*` package 4.2.1 to 4.2.2, `typescript` 7.0.2 to 7.1.2, `@effect/tsgo` 0.78.0 to 0.81.1, `oxlint` 1.97.0 to 1.100.0, `tsrs` `rc.3` to 7.1.0, `@cloudflare/oxlint-config` 0.3.0 to 0.4.0, `oxfmt` 0.83.0 to 0.85.0, `knip` 6.56.2 to 6.59.0, `@stryker-mutator/core` and `@stryker-mutator/vitest-runner` 10.1.1 to 10.3.0, `vite` 8.4.4 to 8.4.6, `@cloudflare/workers-types` 5.20261216.1 to 5.20261225.1, `@types/bun` 1.4.5 to 1.5.0, and CI's Bun 1.4.5 to 1.5.0, the local version.
- **Held:** `@distilled.cloud/cloudflare` at rc.23, the version Alchemy beta.88 pins (rc.25 is out). Nothing else is behind.
- **`Locator.text` matches the whole text by default** in `effect` 4.2.2 (see "Constraints"). It failed 13 tests of `apps/web`, and would have left absence checks passing without checking anything. Every `Locator.text` in an absence check, helpers included, and every one that failed now passes `{ exact: false }`, which is what it did before. The rest hold on the whole text and were left stricter. No source of the app needed a change for Effect UI.
- **`@cloudflare/oxlint-config` 0.4.0** turns `no-console` off; `oxlint.config.ts` turns it back on ([quality-rails.md](quality-rails.md)). Its `import/no-duplicates` found seven files that imported from one module twice, now merged. `@effect/tsgo` made one new suggestion (`optionMatchToCombinator`), followed in `apps/web/src/domain/changes.ts`.
- **Every part of `bun run check` passed** (1,939 tests). `vite build` bundles 849 kB of JavaScript, 279 kB gzipped, against 844 and 277 on 2026-12-17.
- **`bun run test:integration` passed** (16 tests, 721 s) on the first run, on a stage of its own.
- **The full mutation run passed** (`bun run mutate --force`, which Stryker's and `@effect/vitest`'s moves call for): 5,498 mutants in about 15 minutes, a score of 96.08 (96.28 on covered code) against a break threshold of 80, and 96.12 on 2026-12-17. Stryker 10.2.0's new bitwise mutants match nothing in `packages/core`.
- **The `tsconfigFile` workaround is removed.** Stryker 10.2.0 and later rewrite a tsconfig without TypeScript's API. Run from the repository root, no path in the 12 tsconfigs falls outside the sandbox, so the rewrite leaves the content of each as it was. A forced run without the option on five files of `packages/core` (295 mutants) gave every mutant the status it had in the full run above. Stryker's `--logLevel debug` crashes in the Vitest runner, which cannot print Vitest's config as JSON; that has nothing to do with the tsconfigs.

## Not yet verified

- A Worker's `assets` with its own code first, on Cloudflare itself: run under `alchemy dev` only in M3 Part A. Check C3 of M3.
- Alchemy's `Command.Build` feeding a Worker's `assets`, in M3 Part C.
- PlanetScale Postgres branching, before the Postgres variant of recipe 4.
- D1's point-in-time restore to a bookmark, which recipe 4's revert step assumes, before M7. Read in M2 Part A: it restores in place through REST or Wrangler, for 30 days on Workers Paid.
- Production's data kept on destroy, in M2 Part E.

## Documentation sources

- Effect: https://effect.website and https://github.com/Effect-TS/effect
- Alchemy: https://alchemy.run and https://alchemy.run/llms.txt
- Effect UI: "Building user interfaces with `effect/ui`" in `node_modules/effect/AGENTS.md` and the guides it links under `node_modules/effect/ai-docs/src/90_ui/` (they match the installed release); `packages/effect/src/ui` at the release's tag in https://github.com/Effect-TS/effect for what changed
- Foldkit 0.x, for comparison only: https://foldkit.dev/llms.txt, https://github.com/foldkit/foldkit
- Cloudflare Artifacts: https://developers.cloudflare.com/artifacts/
- Cloudflare Workers, Durable Objects, D1 and R2: https://developers.cloudflare.com/llms.txt
- `@effect/platform-cloudflare`: its `README.md` and `src/` in `node_modules`, which are ahead of the website
- Oxlint type-aware linting: https://oxc.rs/docs/guide/usage/linter/type-aware.html
