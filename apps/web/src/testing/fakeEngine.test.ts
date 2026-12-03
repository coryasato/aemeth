import { RecipesResponse } from "@aemeth/core";
import type { Asked } from "@aemeth/core/testing";
import {
  builderScript,
  edge,
  generatedCatalog,
  playScript,
  recipe,
  step,
} from "@aemeth/core/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { engineState, fakeEngine } from "./fakeEngine";
import { engineWithRecipes } from "./recipePages";
import { now } from "./runs";

// The fake engine's builder routes (M4 Part C, C2), held to the engine's own by the script the
// engine's API is played in `apps/engine/src/RecipeRoutes.test.ts`.

const origin = "https://engine.example";

/** One request through the HTTP client, as the app's `Api` service sends them. */
const call = ({ body, method, path }: Asked) =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const request = HttpClientRequest.make(method)(`${origin}${path}`);
    const response = yield* client.execute(
      body === undefined ? request : HttpClientRequest.bodyJsonUnsafe(request, body),
    );
    const text = yield* response.text;
    const answered: unknown = text === "" ? null : JSON.parse(text);
    return { status: response.status, body: answered };
  });

const catalog = { blocks: generatedCatalog.map((spec) => ({ spec, implemented: true })) };

const made = recipe({
  id: "made-here",
  start: "a",
  nodes: [step("a", "t.act"), step("b", "t.act")],
  edges: [edge("a", "Succeeded", "b")],
});

const get = (path: string) => call({ name: path, method: "GET", path, status: 200 });
const listOf = (body: unknown) =>
  Schema.decodeUnknownSync(RecipesResponse, { onExcessProperty: "error" })(body).recipes;

describe("the fake engine's builder routes", () => {
  it.effect("follow the script the engine's API is held to", () => {
    const state = engineState({ catalog });
    return Effect.gen(function* () {
      const script = builderScript({ at: state.now, by: state.me.actor, recipe: made });
      assert.deepStrictEqual(yield* playScript(script, call), []);
      // Every write is kept for a test to read, a save and a discard among them.
      assert.isAbove(state.posted.filter((each) => each.path.endsWith("/draft")).length, 8);
    }).pipe(Effect.provide(fakeEngine(state)));
  });

  it.effect("list a recipe made here with its draft, and then as published", () => {
    const state = engineState({ catalog });
    return Effect.gen(function* () {
      const post = (path: string, body?: unknown) =>
        call({ name: path, method: "POST", path, body, status: 201 });
      yield* post("/api/recipes", { id: "made-here", title: "Made here" });
      const first = listOf((yield* get("/api/recipes")).body);
      assert.deepStrictEqual(
        first.map((each) => [each.id, each._tag, each.title]),
        [["made-here", "DraftOnly", "Made here"]],
      );
      yield* call({
        name: "save",
        method: "PUT",
        path: "/api/recipes/made-here/draft",
        body: { recipe: made, revision: 0 },
        status: 200,
      });
      yield* post("/api/recipes/made-here/publish", { revision: 1 });
      yield* post("/api/recipes/made-here/draft");
      const second = listOf((yield* get("/api/recipes")).body);
      assert.deepStrictEqual(
        second.map((each) =>
          each._tag === "PublishedWithDraft"
            ? [each.id, each.version, each.runnable, each.draft.revision, each.draft.basedOn]
            : [each._tag],
        ),
        [[made.id, 1, true, 2, 1]],
      );
      // The version can be started, and a run of it keeps its document.
      const started = yield* post("/api/runs", { recipe: "made-here", version: 1 });
      assert.strictEqual(started.status, 200);
      assert.strictEqual([...state.runRecipes.values()][0]?.recipe.version, 1);
    }).pipe(Effect.provide(fakeEngine(state)));
  });

  it.effect("give a recipe a test listed one version, and make a draft of it", () => {
    const state = engineWithRecipes(now);
    return Effect.gen(function* () {
      const versions = yield* get("/api/recipes/restore-drill/versions");
      assert.deepStrictEqual(versions.body, {
        versions: [{ version: 3, publishedBy: "deploy", publishedAt: 0 }],
      });
      const begun = yield* call({
        name: "edit",
        method: "POST",
        path: "/api/recipes/restore-drill/draft",
        status: 201,
      });
      assert.strictEqual(begun.status, 201);
      const drill = listOf((yield* get("/api/recipes")).body).find(
        (each) => each.id === "restore-drill",
      );
      // Its runs and its last success are still the list's.
      assert.deepStrictEqual(
        drill?._tag === "PublishedWithDraft"
          ? [drill.draft.basedOn, drill.draft.revision, drill.runs > 0]
          : drill?._tag,
        [3, 0, true],
      );
      const refused = yield* call({
        name: "refused",
        method: "PUT",
        path: "/api/recipes/restore-drill/draft",
        body: { recipe: made, revision: 0 },
        status: 400,
      });
      assert.strictEqual(refused.status, 400);
      // A search the engine would not read is refused here too, and an id a test listed is taken.
      for (const search of ["revision=0&revision=0", "revision=0&force=1", "revision=x", ""]) {
        const unread = yield* call({
          name: search,
          method: "DELETE",
          path: `/api/recipes/restore-drill/draft?${search}`,
          status: 400,
        });
        assert.strictEqual(unread.status, 400, search);
      }
      const taken = yield* call({
        name: "taken",
        method: "POST",
        path: "/api/recipes",
        body: { id: "environment-cleanup", title: "Taken" },
        status: 409,
      });
      assert.strictEqual(taken.status, 409);
      // A draft discarded is no longer listed with its recipe.
      state.recipeFiles.delete("environment-cleanup");
      const discarded = yield* call({
        name: "discard",
        method: "DELETE",
        path: "/api/recipes/restore-drill/draft?revision=0",
        status: 204,
      });
      assert.strictEqual(discarded.status, 204);
      const after = listOf((yield* get("/api/recipes")).body);
      assert.deepStrictEqual(
        after.map((each) => each._tag),
        after.map(() => "Published"),
      );
      yield* call({
        name: "edit",
        method: "POST",
        path: "/api/recipes/restore-drill/draft",
        status: 201,
      });

      state.refuseWrites = { status: 503, body: { error: "IndexUnavailable" } };
      const away = yield* call({
        name: "away",
        method: "DELETE",
        path: "/api/recipes/restore-drill/draft?revision=1",
        status: 503,
      });
      assert.strictEqual(away.status, 503);
      assert.isTrue(state.drafts.has("restore-drill"));
    }).pipe(Effect.provide(fakeEngine(state)));
  });
});
