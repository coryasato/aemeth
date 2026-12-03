# Plan

Each milestone leaves something working. A milestone is complete when its acceptance criteria are met and every rail in [quality-rails.md](quality-rails.md) passes.

Milestones are named M0, M1, … and worked in parts, one session each, starting with Part A (research and spec). The upgrade pass's date comes first, then the active milestone, its parts and their checks, followed by the milestones still to do. A closed milestone is its row in "Status": its acceptance criteria, its spec and the record of how it closed are in its file in [milestones/](milestones/). The process is in [../.claude/skills/milestone/SKILL.md](../.claude/skills/milestone/SKILL.md).

## Dependencies

**Last upgrade pass: 2026-12-01.** Next due 2026-12-08. A session that starts on or after that date asks the owner whether to do the pass before its own work, and the owner may skip it ([decision 0012](decisions/0012-keeping-dependencies-current.md)). A pass that runs sets this line to its own date.

**Pending: Effect UI moves into `effect`.** `Effect-TS/ui` was archived on 2026-12-01 and Effect UI is becoming `effect/ui` inside the `effect` package. Until the owner says the Effect team has announced the move is ready, `apps/web` stays on the archived repository's snapshots (`@effect/ui`, `@effect/ui-kit`, `@effect/ui-devtools`). Once the owner approves it, one session of its own, before or between milestone parts, moves everything over: every import to `effect/ui...`, `effect` to the release that has it, `@effect/ui-devtools` to the monorepo's, the old packages and their knip entry removed, the experimental-API allowances updated, and `docs/versions.md`, decision 0011 and the Effect UI line in [CLAUDE.md](../CLAUDE.md) rewritten. The steps are under "Constraints" in [versions.md](versions.md).

## Status

| Milestone | Title | Status |
|---|---|---|
| M0 | Workspace and rails | Done 2026-11-23 ([spec](milestones/m0.md)) |
| M1 | Core | Done 2026-11-23 ([spec](milestones/m1.md)) |
| M2 | Engine and the restore drill | Done 2026-11-26 ([spec](milestones/m2.md)) |
| Design | The UI design session | Done 2026-11-29 ([spec](milestones/design.md)) |
| M3 | Run UI | Done 2026-12-02 ([spec](milestones/m3.md)) |
| M4 | Builder, list view | Done 2026-12-03 ([spec](milestones/m4.md)) |
| M5 | Recipe 2: environment cleanup | Active: Part A next ([below](#active-milestone-m5-recipe-2-environment-cleanup)) |
| M6 | Recipe 3: gradual release | Not started |
| M7 | Recipe 4: schema migration | Not started |
| M8 | Recipe 5: secret rotation | Not started |
| M9 | Recipe 6: Artifacts pipeline | Not started |

## Active milestone: M5, recipe 2: environment cleanup

Opened 2026-12-03, after M4 closed. Part A sets the number of parts. The acceptance criteria are under [M5 to M9](#m5-to-m9-the-remaining-recipes) below; the spec will be `milestones/m5.md`, written by Part A.

**First, the owner's review of the builder.** The owner holds a list of changes and bugs from reviewing M4's editor, some reaching past it and some needing design sessions ([M4 D3](milestones/m4.md#closed)). It is worked in sessions of their own, before Part A or between its parts, as the owner chooses.

**Why:** only the restore drill's blocks are built, so it is the only recipe a run can start. The environment cleanup removes stale preview stacks and orphaned resources ([recipes.md](recipes.md#2-environment-cleanup)), and is the first recipe with a block that cannot run in a Worker, so M5 settles where such blocks run ([decision 0005](decisions/0005-where-steps-run.md)).

**What it sets up:** where non-Worker steps run; the cleanup's blocks, built against their declarations in `packages/blocks`; the recipe run against its Aemeth target, production against staging first.

**Left out:** the remaining recipes (M6 to M9), and anything of the owner's review that Part A does not take.

**Split into parts,** one session each:

- **Part A: research and spec.** The libraries M5 touches at their current versions, decision 0005's candidates tried, and the later parts with their groups added here. Closes A1. *The owner answers the spec's flagged decisions.*

**Done when:**

- [ ] **A1. The spec is written,** with its findings, decisions flagged for the owner, and the later parts with their groups added here.

## M5 to M9: the remaining recipes

One milestone per recipe, in the order given in [recipes.md](recipes.md). Each adds the primitives listed there. M5 also settles where non-Worker steps run ([decision 0005](decisions/0005-where-steps-run.md)).

Accepted, for each recipe, when:
- It runs against its Aemeth target named in [recipes.md](recipes.md).
- Production Aemeth has run it against staging Aemeth successfully before it is ever run against production.
- Aemeth can still be deployed and rolled back without Aemeth ([decision 0008](decisions/0008-out-of-band-path.md)).

## Later

- A drag-and-drop canvas editor over the same recipe graph.
- A run's flow on the spine, lit by its event log, with a replay of a finished run; and a map of every resource Aemeth touches, joined to the recipes that touch it ([design decision 76](milestones/design.md#decisions-made-in-this-spec)).
- A picture for the README of how Aemeth fits together: a recipe file on one side, and on the other what is done with it (checked on every path, then run; what it touches; gates; the event log; the run view), each tied to the lines of the file it comes from. Generated by a script from `restore-drill.recipe.json` and the block declarations, so that it cannot drift, and drawn once the spine exists so that it matches it. Not a screen of the app. The owner has a first sketch of it from a planning conversation on 2026-11-28.
- A page with no login where a recipe can be edited, checked and played in the browser, on core alone: a front door for recipe templates. After M4, and a product decision of its own ([the design session's review](milestones/design.md#more-from-the-references)).
- A history for each resource, and two runs of one recipe compared on one spine (the same review).
- A recipe drafted from a description by an agent, for a person to review on the spine once the validator has checked it. After the API for agents.
- Compact cards on the spine, for recipes of more than ten steps (design decision 76; drawn, and parked on the board's "Proposals" page).
- Each recipe's spine generated into the repository as an SVG, with a test that fails when one is stale ([design decision 79](milestones/design.md#decisions-made-in-this-spec)). It needs a second way to draw the layout of `packages/spine`, and the README's picture above wants the same script ([M3 decision 11](milestones/m3.md#decisions-made-in-this-spec)).
- A path played with a moving dot on a recipe's page (design decision 75; two outlines are kept on the board's "Proposals" page). M3 builds stepping through.
- How long each step usually takes and how often it fails, on a recipe's cards: a table of figures written as each run is archived, and a backfill ([M3 decision 13](milestones/m3.md#decisions-made-in-this-spec)).
- **The "Needs you" card past a few dozen runs** (the owner's review of M3 Part D): it shows five and then all of them, from one answer capped at 200. With dozens or more it wants to scroll inside itself and load more as it goes, or be paged with numbers, and `GET /api/runs/attention` a cursor. Design decision 61 has it never scroll; this is the follow-up that revisits it.
- Recipe templates that other Alchemy users can adopt.
- An MCP server over the engine API, so agents can list recipes, start runs and read events.
- Capability limits per block, enforced by Effect's types and by Alchemy's typed permissions.
- **A performance and hardening session: the UI in the engine's Worker.** Since M3 Part C the engine's Worker bundles the UI and serves its files from its own code, because Cloudflare gives a Worker with static assets no `ctx.access` ([M3 decision 1](milestones/m3.md#decisions-made-in-this-spec)). Measure what that costs, with the app built (Parts D to F): the script's size against Cloudflare's limit, the time an isolate takes to start and to read the build, the CPU and the requests the Worker spends on files, and what a deploy of a change to the UI alone costs. Then decide whether to move the UI out, to a Worker with static assets of its own or to Cloudflare forwarding `ctx.access` through the assets router ([workers-sdk discussion #15626](https://github.com/cloudflare/workers-sdk/discussions/15626)). Not urgent, and not part of a milestone: asked for by the owner on 2026-12-01.
- A sliding window for the items of a for-each: start the next item as soon as one ends, in place of batches of four ([M2 decision 22](milestones/m2.md#decisions-made-in-this-spec)). It needs `decide` and the workflow loop to act while work is in flight. It would also stop a retry's delay from holding back new items (M2 gap 15).
- **A step started twice in a run's log after a restart** ([M4 gap 1](milestones/m4.md#gaps-found)): read how `RunWorkflow` resumes a step in flight when Cloudflare restarts its Durable Object, whether the block runs again and its start is appended again, and make the kill test say which. Seen once, in M4 G1.

## Open questions

- **The Artifacts pipeline (recipe 6)** needs a fuller idea before it is scheduled. See [recipes.md](recipes.md).
