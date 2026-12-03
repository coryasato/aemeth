import type { Recipe } from "@aemeth/core";
import { BlockCatalog, RecipesResponse, RunId } from "@aemeth/core";
import type { Asked } from "@aemeth/core/testing";
import { block, builderScript, edge, failed, playScript, recipe, step } from "@aemeth/core/testing";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { TestClock } from "effect/testing";
import { RecipeStore, storeOf } from "./RecipeStore";
import { IndexFailed } from "./RunIndex";
import { Blocks, Catalog } from "./services";
import { call } from "./testing/call";
import { finished, indexed, waiting, withEngine } from "./testing/kit";
import { makeMemoryRecipes, noRecipes } from "./testing/memoryRecipes";

// The builder's routes (M4 Part C, C2): drafts, versions and publishing, and a run that keeps
// the version it started on.

const ada = "ada@example.com";
const bo = "bo@example.com";
const at = 1_795_000_000_000;

/** `a` → gate `ok` → `b`. */
const gated: Recipe = recipe({
  id: "gated",
  title: "Gated, as first written",
  start: "a",
  nodes: [step("a", "t.act"), step("ok", "t.gate"), step("b", "t.act")],
  edges: [
    edge("a", "Succeeded", "ok"),
    edge("ok", "Approved", "b"),
    edge("ok", "Denied", failed("Run")),
  ],
});

const decode = <A, I>(schema: Schema.Codec<A, I>, body: unknown) =>
  Effect.orDie(Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(body));

const as = (by: string) => (method: string, path: string, body?: unknown) =>
  call(method, path, { as: by, body });

/** Makes `document` the recipe's next version through the API: a draft, a save, a publish. */
const published = (document: Recipe, by = ada) =>
  Effect.gen(function* () {
    const ask = as(by);
    const path = `/api/recipes/${document.id}`;
    const made = yield* ask("POST", "/api/recipes", { id: document.id, title: document.title });
    const draft = made.status === 201 ? made : yield* ask("POST", `${path}/draft`);
    expect(draft.status).toBe(201);
    const saved = yield* ask("PUT", `${path}/draft`, {
      recipe: document,
      revision: draft.body.revision,
    });
    expect(saved.status).toBe(200);
    const answer = yield* ask("POST", `${path}/publish`, { revision: saved.body.revision });
    expect([answer.status, answer.body.error]).toEqual([201, undefined]);
    const version: unknown = answer.body.version;
    return version;
  });

const start = (body: unknown, by = ada) =>
  Effect.gen(function* () {
    const answer = yield* call("POST", "/api/runs", { as: by, body });
    expect([answer.status, answer.body.error]).toEqual([201, undefined]);
    return yield* Effect.orDie(Schema.decodeUnknownEffect(RunId)(answer.body.runId));
  });

describe("the builder's routes", () => {
  it.effect("follow the script the fake engine is held to", () =>
    withEngine(() =>
      Effect.gen(function* () {
        yield* TestClock.setTime(at);
        const made = recipe({
          id: "made-here",
          start: "a",
          nodes: [step("a", "t.act"), step("b", "t.act")],
          edges: [edge("a", "Succeeded", "b")],
        });
        const script = builderScript({ at, by: ada, recipe: made });
        const problems = yield* playScript(script, ({ body, method, path }: Asked) =>
          call(method, path, { as: ada, body }),
        );
        expect(problems).toEqual([]);
      }),
    ),
  );

  it.effect("keep a run on the version it started on, whatever is published after", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        expect(yield* published(gated)).toBe(1);
        const first = yield* start({ recipe: "gated", version: 1 });
        yield* waiting(first);

        const second = { ...gated, title: "Gated, as written again" };
        expect(yield* published(second, bo)).toBe(2);
        // The version the first run's starter was shown is no longer the latest.
        const stale = yield* call("POST", "/api/runs", {
          as: ada,
          body: { recipe: "gated", version: 1 },
        });
        expect([stale.status, stale.body]).toEqual([
          409,
          { error: "RunRefused", reason: "VersionChanged", latest: 2 },
        ]);
        // With no version, as a script starts a run, or with the latest: the latest.
        const next = yield* start({ recipe: "gated" });
        const named = yield* start({ recipe: "gated", version: 2 });

        const approved = yield* call("POST", `/api/runs/${first}/gates/ok/approve`, { as: ada });
        expect(approved.status).toBe(200);
        const events = yield* finished(first);
        expect(events.at(-1)?._tag).toBe("RunSucceeded");
        expect(events.every((event) => event.recipe.version === 1)).toBe(true);
        const ran = yield* call("GET", `/api/runs/${first}/recipe`, { as: ada });
        expect([ran.body.recipe.version, ran.body.recipe.title]).toEqual([1, gated.title]);
        expect((yield* indexed(kit, first)).recipe).toEqual({ id: "gated", version: 1 });

        for (const later of [next, named]) {
          yield* waiting(later);
          const runs = yield* call("GET", `/api/runs/${later}/recipe`, { as: ada });
          expect([runs.body.recipe.version, runs.body.recipe.title]).toEqual([2, second.title]);
          yield* call("POST", `/api/runs/${later}/gates/ok/deny`, { as: ada });
          yield* finished(later);
        }
        // What the first run ran is still there to read.
        const kept = yield* call("GET", "/api/recipes/gated/versions/1", { as: ada });
        expect(kept.body.recipe).toEqual({ ...gated, version: 1 });
      }),
    ),
  );

  it.effect("list a recipe as published, published with a draft, or only a draft", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        yield* TestClock.setTime(at);
        const filed = recipe({ id: "filed", version: 3, start: "a", nodes: [step("a", "t.act")] });
        // The stage holds another document under the number of one of its files.
        const disputed = recipe({ id: "disputed", start: "a", nodes: [step("a", "t.act")] });
        kit.recipeFiles = [filed, { ...disputed, title: "As the file has it" }, { format: 9 }];
        kit.recipes.set("disputed", disputed);
        yield* published(gated);
        const begun = yield* call("POST", "/api/recipes/gated/draft", { as: bo });
        expect(begun.status).toBe(201);
        const made = yield* call("POST", "/api/recipes", {
          as: bo,
          body: { id: "sketch", title: "Only a draft" },
        });
        expect(made.status).toBe(201);

        const listed = yield* decode(
          RecipesResponse,
          (yield* call("GET", "/api/recipes", { as: ada })).body,
        );
        expect(
          listed.recipes.map((each) =>
            each._tag === "DraftOnly"
              ? [each.id, each._tag, each.title, each.draft]
              : [
                  each.id,
                  each._tag,
                  each.version,
                  each.fileConflict,
                  each.runnable,
                  each._tag === "PublishedWithDraft" ? each.draft : null,
                ],
          ),
        ).toEqual([
          ["disputed", "Published", 1, true, true, null],
          ["filed", "Published", 3, false, true, null],
          [
            "gated",
            "PublishedWithDraft",
            1,
            false,
            true,
            { revision: 2, savedBy: bo, savedAt: at, basedOn: 1 },
          ],
          ["sketch", "DraftOnly", "Only a draft", { revision: 0, savedBy: bo, savedAt: at }],
        ]);
        // A recipe that is only a draft has nothing to start.
        const refused = yield* call("POST", "/api/runs", { as: ada, body: { recipe: "sketch" } });
        expect([refused.status, refused.body.reason]).toEqual([404, "RecipeNotFound"]);
        // A file is a version like any other: who published it is the deploy.
        const versions = yield* call("GET", "/api/recipes/filed/versions", { as: ada });
        expect(versions.body).toEqual({
          versions: [{ version: 3, publishedBy: "deploy", publishedAt: at }],
        });
      }),
    ),
  );

  it.effect("refuse a publish over a version the draft was not made from", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        yield* published(gated);
        const begun = yield* call("POST", "/api/recipes/gated/draft", { as: ada });
        // A deploy brings the recipe's file at a raised number while the draft is open.
        kit.recipes.set("gated", { ...gated, version: 2 });
        const answer = yield* call("POST", "/api/recipes/gated/publish", {
          as: ada,
          body: { revision: begun.body.revision },
        });
        expect([answer.status, answer.body]).toEqual([409, { error: "VersionChanged", latest: 2 }]);
        const draft = yield* call("GET", "/api/recipes/gated/draft", { as: ada });
        expect([draft.status, draft.body.basedOn]).toEqual([200, 1]);
        const versions = yield* call("GET", "/api/recipes/gated/versions", { as: ada });
        expect(versions.body.versions).toHaveLength(2);

        // The same for a recipe never published, whose id a file has since taken.
        yield* call("POST", "/api/recipes", { as: ada, body: { id: "sketch", title: "A sketch" } });
        kit.recipes.set("sketch", { ...gated, id: "sketch" });
        const first = yield* call("POST", "/api/recipes/sketch/publish", {
          as: ada,
          body: { revision: 0 },
        });
        expect([first.status, first.body]).toEqual([409, { error: "VersionChanged", latest: 1 }]);
      }),
    ),
  );

  it.effect("publish a draft whose blocks are declared and not built, as not runnable", () =>
    withEngine(() =>
      Effect.gen(function* () {
        const registry = yield* Blocks;
        // The catalog has a declaration the engine has no code for, as it has of four recipes'.
        const declared = Catalog.of({ specs: [...registry.specs, block("t.unbuilt")] });
        const ask = (method: string, path: string, body?: unknown) =>
          Effect.provideService(call(method, path, { as: ada, body }), Catalog, declared);
        const later = recipe({ id: "later", start: "a", nodes: [step("a", "t.unbuilt")] });
        yield* ask("POST", "/api/recipes", { id: "later", title: later.title });
        yield* ask("PUT", "/api/recipes/later/draft", { recipe: later, revision: 0 });
        const answer = yield* ask("POST", "/api/recipes/later/publish", { revision: 1 });
        expect([answer.status, answer.body]).toEqual([201, { version: 1 }]);
        const one = yield* ask("GET", "/api/recipes/later");
        expect([one.body.runnable, one.body.blocks]).toEqual([
          false,
          [expect.objectContaining({ id: "t.unbuilt" })],
        ]);
        const refused = yield* ask("POST", "/api/runs", { recipe: "later", version: 1 });
        expect([refused.status, refused.body.reason]).toEqual([422, "RecipeInvalid"]);
        // A start naming a version before it is told of the latest first, runnable or not.
        yield* ask("POST", "/api/recipes/later/draft");
        yield* ask("PUT", "/api/recipes/later/draft", { recipe: later, revision: 2 });
        yield* ask("POST", "/api/recipes/later/publish", { revision: 3 });
        const behind = yield* ask("POST", "/api/runs", { recipe: "later", version: 1 });
        expect([behind.status, behind.body]).toEqual([
          409,
          { error: "RunRefused", reason: "VersionChanged", latest: 2 },
        ]);

        // A block nothing declares is the validator's to refuse, with the stage and the failure.
        const nowhere = recipe({ id: "nowhere", start: "a", nodes: [step("a", "t.nowhere")] });
        yield* ask("POST", "/api/recipes", { id: "nowhere", title: nowhere.title });
        yield* ask("PUT", "/api/recipes/nowhere/draft", { recipe: nowhere, revision: 0 });
        const unknown = yield* ask("POST", "/api/recipes/nowhere/publish", { revision: 1 });
        expect([unknown.status, unknown.body.error, unknown.body.stage]).toEqual([
          422,
          "PublishRefused",
          "Structure",
        ]);
        expect(JSON.parse(unknown.body.detail)._tag).toBe("Structure");
        expect((yield* ask("GET", "/api/recipes/nowhere/draft")).body.revision).toBe(1);

        const catalog = yield* decode(BlockCatalog, (yield* ask("GET", "/api/blocks")).body);
        const implemented = (id: string) =>
          catalog.blocks.find((each) => each.spec.id === id)?.implemented;
        expect(catalog.blocks).toHaveLength(registry.specs.length + 1);
        expect([implemented("t.act"), implemented("t.gate"), implemented("t.unbuilt")]).toEqual([
          true,
          true,
          false,
        ]);
      }),
    ),
  );

  it.effect("record who saved a draft and who published it, a service token included", () =>
    withEngine(() =>
      Effect.gen(function* () {
        yield* TestClock.setTime(at);
        const ci = "service:8f2c.access";
        yield* call("POST", "/api/recipes", { as: ada, body: { id: "gated", title: "Gated" } });
        yield* TestClock.setTime(at + 1000);
        const saved = yield* call("PUT", "/api/recipes/gated/draft", {
          as: bo,
          body: { recipe: gated, revision: 0 },
        });
        expect(saved.body).toEqual({ revision: 1, savedAt: at + 1000 });
        const draft = yield* call("GET", "/api/recipes/gated/draft", { as: ada });
        expect([draft.body.savedBy, draft.body.savedAt]).toEqual([bo, at + 1000]);
        yield* TestClock.setTime(at + 2000);
        yield* call("POST", "/api/recipes/gated/publish", { as: ci, body: { revision: 1 } });
        const versions = yield* call("GET", "/api/recipes/gated/versions", { as: ada });
        expect(versions.body).toEqual({
          versions: [{ version: 1, publishedBy: ci, publishedAt: at + 2000 }],
        });
        for (const [method, path] of [
          ["POST", "/api/recipes"],
          ["GET", "/api/recipes/gated/draft"],
          ["PUT", "/api/recipes/gated/draft"],
          ["POST", "/api/recipes/gated/publish"],
          ["GET", "/api/blocks"],
        ] as const) {
          const anonymous = yield* call(method, path);
          expect([path, anonymous.status, anonymous.body]).toEqual([
            path,
            403,
            { error: "NoIdentity" },
          ]);
        }
      }),
    ),
  );

  it.effect("say the index is unavailable when the recipes cannot be read", () =>
    withEngine(() =>
      Effect.gen(function* () {
        const tables = makeMemoryRecipes(noRecipes());
        const away = yield* storeOf(
          {
            ...tables,
            importFiles: () => Effect.fail(new IndexFailed({ message: "The index is away." })),
          },
          Effect.succeed([]),
        );
        for (const [method, path, body] of [
          ["GET", "/api/recipes", undefined],
          ["GET", "/api/recipes/gated", undefined],
          ["GET", "/api/recipes/gated/versions", undefined],
          ["POST", "/api/recipes", { id: "gated", title: "Gated" }],
          ["POST", "/api/recipes/gated/draft", undefined],
          ["POST", "/api/recipes/gated/publish", { revision: 0 }],
        ] as const) {
          const answer = yield* Effect.provideService(
            call(method, path, { as: ada, body }),
            RecipeStore,
            away,
          );
          expect([path, answer.status, answer.body]).toEqual([
            path,
            503,
            { error: "IndexUnavailable" },
          ]);
        }
      }),
    ),
  );
});
