import type { BlockSpec, Recipe as RecipeDocument } from "@aemeth/core";
import {
  BlockCatalog,
  CreateRequest,
  decodeRecipe,
  DiscardDraftQuery,
  Draft,
  DraftSaved,
  DraftSummary,
  emptyRecipe,
  Published,
  PublishRequest,
  Recipe,
  RecipeResponse,
  RecipesResponse,
  SaveDraftRequest,
  validateDocument,
  Version,
  VersionsResponse,
} from "@aemeth/core";
import { Clock, Effect, Option, Result, Schema } from "effect";
import type { HttpServerRequest } from "effect/http";
import { HttpServerResponse } from "effect/http";
import { badRequest, bodyOf, notFound, refuse, reply, searchFor, strict } from "./http";
import type { StoredDraft, StoredVersion } from "./RecipeStore";
import { numbered, RecipeStore } from "./RecipeStore";
import { IndexFailed, RunIndex, summariesOf } from "./RunIndex";
import { Blocks, Catalog } from "./services";

// The routes under `/api/recipes`, and `GET /api/blocks`: the recipe list and a recipe's page
// (M3), and the builder's drafts, versions and publishing (M4, "The API").

type Services = RunIndex | RecipeStore | Blocks | Catalog | HttpServerRequest.HttpServerRequest;

type Route = Effect.Effect<HttpServerResponse.HttpServerResponse, IndexFailed, Services>;

/** The declarations of every block a recipe names, undo blocks among them, from the catalog. */
export const blocksOf = (
  recipe: RecipeDocument,
  catalog: ReadonlyArray<BlockSpec>,
): ReadonlyArray<BlockSpec> => {
  const named = (id: string, version: number) =>
    catalog.find((spec) => spec.id === id && spec.version === version);
  const steps = recipe.nodes.flatMap((node) => {
    const spec = named(node.block, node.version);
    return spec === undefined ? [] : [spec];
  });
  const undos = steps.flatMap((spec) => {
    const undo = spec.undo._tag === "Undo" ? named(spec.undo.block, spec.undo.version) : undefined;
    return undo === undefined ? [] : [undo];
  });
  const seen = new Set<string>();
  return [...steps, ...undos].filter((spec) => {
    const key = `${spec.id}@${spec.version}`;
    const fresh = !seen.has(key);
    seen.add(key);
    return fresh;
  });
};

/**
 * What the tables hold, read as the API's Schema has it. A row the engine did not write so is
 * a store that cannot be read, and is refused as one.
 */
const held = <A, I>(schema: Schema.Codec<A, I>, value: unknown, what: string) =>
  Effect.mapError(
    Schema.decodeUnknownEffect(schema, strict)(value),
    (issue) => new IndexFailed({ message: `${what} does not read: ${issue}` }),
  );

const draftOf = (stored: StoredDraft) =>
  held(
    Draft,
    {
      recipe: stored.document,
      revision: stored.revision,
      savedBy: stored.savedBy,
      savedAt: stored.savedAt,
      basedOn: stored.basedOn,
    },
    `The draft of ${stored.id}`,
  );

const noDraft = (id: string) => refuse(404, { error: "NoDraft", id });
const noRecipe = (id: string) => refuse(404, { error: "RecipeNotFound", id });
const draftChanged = (changed: { readonly revision: number; readonly savedBy: string }) =>
  refuse(409, { error: "DraftChanged", revision: changed.revision, savedBy: changed.savedBy });
const versionChanged = (latest: number) =>
  Effect.map(held(Version, latest, "The latest version"), (version) =>
    refuse(409, { error: "VersionChanged", latest: version }),
  );

/** `GET /api/recipes`: every recipe that has a version or a draft, with what the index knows of its runs. */
const listRecipes: Route = Effect.gen(function* () {
  const store = yield* RecipeStore;
  const blocks = yield* Blocks;
  const index = yield* RunIndex;
  const figures = yield* index.recipeFigures;
  const conflicts = yield* store.fileConflicts;
  const listed = yield* Effect.forEach(yield* store.list, ({ draft, id, latest }) =>
    Effect.gen(function* () {
      // A document that is no recipe cannot be listed; the recipes' own tests keep every file
      // decoding, and the engine saves and publishes only what decodes.
      const decoded = decodeRecipe(latest === null ? draft.document : latest.document);
      if (Result.isFailure(decoded)) {
        return [];
      }
      const recipe = decoded.success;
      const common = {
        id: recipe.id,
        title: recipe.title,
        description: recipe.description,
        inputs: recipe.inputs,
      };
      if (latest === null) {
        const { revision, savedAt, savedBy } = draft;
        return [{ _tag: "DraftOnly" as const, ...common, draft: { revision, savedAt, savedBy } }];
      }
      const known = figures.find((each) => each.recipe === recipe.id);
      const lastRun = known === undefined ? null : (yield* summariesOf([known.lastRun]))[0];
      const published = {
        ...common,
        version: recipe.version,
        fileConflict: conflicts.some((file) => file.id === id),
        runnable: Result.isSuccess(validateDocument(latest.document, blocks.specs)),
        runs: known?.runs ?? 0,
        lastRun: lastRun ?? null,
        lastSucceededAt: known?.lastSucceededAt ?? null,
      };
      if (draft === null) {
        return [{ _tag: "Published" as const, ...published }];
      }
      const summary = yield* held(
        DraftSummary,
        {
          revision: draft.revision,
          savedBy: draft.savedBy,
          savedAt: draft.savedAt,
          basedOn: draft.basedOn,
        },
        `The draft of ${id}`,
      );
      return [{ _tag: "PublishedWithDraft" as const, ...published, draft: summary }];
    }),
  );
  return yield* reply(RecipesResponse, { recipes: listed.flat() });
});

/** A published version as a recipe's page reads it. One that is no recipe is not there. */
const versionAnswer = (version: StoredVersion | undefined): Route =>
  Effect.gen(function* () {
    const blocks = yield* Blocks;
    const catalog = yield* Catalog;
    const decoded =
      version === undefined ? undefined : Result.getOrUndefined(decodeRecipe(version.document));
    if (version === undefined || decoded === undefined) {
      return notFound;
    }
    return yield* reply(RecipeResponse, {
      recipe: decoded,
      blocks: blocksOf(decoded, catalog.specs),
      runnable: Result.isSuccess(validateDocument(version.document, blocks.specs)),
    });
  });

/** `GET /api/blocks`: every declaration, and whether the engine has the code to run it. */
export const blockCatalog: Route = Effect.gen(function* () {
  const blocks = yield* Blocks;
  const catalog = yield* Catalog;
  return yield* reply(BlockCatalog, {
    blocks: catalog.specs.map((spec) => {
      const code = blocks.find(spec.id, spec.version);
      return { spec, implemented: code !== undefined };
    }),
  });
});

/** `POST /api/recipes`: a new recipe, as a draft with no steps. */
const createRecipe = (by: string): Route =>
  Effect.gen(function* () {
    const store = yield* RecipeStore;
    const body = yield* bodyOf(CreateRequest);
    if (body === undefined) {
      return badRequest;
    }
    const made = yield* store.create({
      id: body.id,
      document: emptyRecipe(body.id, body.title),
      by,
      at: yield* Clock.currentTimeMillis,
    });
    return made === undefined
      ? refuse(409, { error: "RecipeExists", id: body.id })
      : yield* reply(Draft, yield* draftOf(made), 201);
  });

const decodeVersion = Schema.decodeUnknownOption(Version);

/** `GET /api/recipes/:id/versions` and `/versions/:version`. */
const versionsRoute = (id: string, number: string | undefined): Route =>
  Effect.gen(function* () {
    const store = yield* RecipeStore;
    const noVersions = Effect.map(store.draft(id), (draft) => draft === undefined);
    if (number === undefined) {
      const versions = yield* store.versions(id);
      // A recipe that is only a draft is there, and has none.
      return versions.length === 0 && (yield* noVersions)
        ? noRecipe(id)
        : yield* reply(
            VersionsResponse,
            yield* held(VersionsResponse, { versions }, `The versions of ${id}`),
          );
    }
    const version = decodeVersion(/^[0-9]{1,9}$/u.test(number) ? Number(number) : number);
    if (Option.isNone(version)) {
      return badRequest;
    }
    const found = yield* store.version(id, version.value);
    if (found !== undefined) {
      return yield* versionAnswer(found);
    }
    return (yield* store.latest(id)) === undefined && (yield* noVersions)
      ? noRecipe(id)
      : refuse(404, { error: "VersionNotFound", id, version: version.value });
  });

const encodeRecipe = Schema.encodeEffect(Recipe);

/** `POST /api/recipes/:id/draft`: "Edit" on a recipe with no draft, a copy of its latest version. */
const beginDraft = (id: string, by: string): Route =>
  Effect.gen(function* () {
    const store = yield* RecipeStore;
    const begun = yield* store.begin({ id, by, at: yield* Clock.currentTimeMillis });
    switch (begun._tag) {
      case "Begun": {
        return yield* reply(Draft, yield* draftOf(begun.draft), 201);
      }
      case "RecipeNotFound": {
        return noRecipe(id);
      }
      case "DraftExists": {
        return refuse(409, { error: "DraftExists", id });
      }
    }
  });

/** `PUT /api/recipes/:id/draft`: saved only at the revision the caller read. */
const saveDraft = (id: string, by: string): Route =>
  Effect.gen(function* () {
    const store = yield* RecipeStore;
    const body = yield* bodyOf(SaveDraftRequest);
    // A recipe's id is fixed when it is created (M4 decision 12).
    if (body === undefined || body.recipe.id !== id) {
      return badRequest;
    }
    const at = yield* Clock.currentTimeMillis;
    const saved = yield* store.save({
      id,
      // What decoded encodes.
      document: yield* Effect.orDie(encodeRecipe(body.recipe)),
      revision: body.revision,
      by,
      at,
    });
    switch (saved._tag) {
      case "Saved": {
        return yield* reply(DraftSaved, { revision: saved.revision, savedAt: at });
      }
      case "NoDraft": {
        return noDraft(id);
      }
      case "DraftChanged": {
        return draftChanged(saved);
      }
    }
  });

/** `DELETE /api/recipes/:id/draft?revision=`. */
const discardDraft = (id: string): Route =>
  Effect.gen(function* () {
    const store = yield* RecipeStore;
    const query = yield* searchFor(DiscardDraftQuery, ["revision"]);
    if (query === undefined) {
      return badRequest;
    }
    const discarded = yield* store.discard({ id, revision: query.revision });
    switch (discarded._tag) {
      case "Discarded": {
        return HttpServerResponse.empty({ status: 204 });
      }
      case "NoDraft": {
        return noDraft(id);
      }
      case "DraftChanged": {
        return draftChanged(discarded);
      }
    }
  });

/** The routes of `/api/recipes/:id/draft`. */
const draftRoute = (method: string, id: string, by: string): Route =>
  Effect.gen(function* () {
    if (method === "GET") {
      const draft = yield* (yield* RecipeStore).draft(id);
      return draft === undefined ? noDraft(id) : yield* reply(Draft, yield* draftOf(draft));
    }
    return yield* method === "POST"
      ? beginDraft(id, by)
      : method === "PUT"
        ? saveDraft(id, by)
        : method === "DELETE"
          ? discardDraft(id)
          : Effect.succeed(notFound);
  });

/**
 * `POST /api/recipes/:id/publish`: the draft at the revision the caller read becomes the next
 * version, if it was made from the latest one and the engine's own validation passes it. It is
 * validated against every declaration, built or not (M4 decision 3): a version whose blocks
 * have no code is listed as not runnable.
 */
const publishRoute = (id: string, by: string): Route =>
  Effect.gen(function* () {
    const store = yield* RecipeStore;
    const catalog = yield* Catalog;
    const body = yield* bodyOf(PublishRequest);
    if (body === undefined) {
      return badRequest;
    }
    const draft = yield* store.draft(id);
    if (draft === undefined) {
      return noDraft(id);
    }
    if (draft.revision !== body.revision) {
      return draftChanged(draft);
    }
    const latest = yield* store.latest(id);
    if (latest !== undefined && latest.version !== draft.basedOn) {
      return yield* versionChanged(latest.version);
    }
    const valid = validateDocument(
      numbered(draft.document, (draft.basedOn ?? 0) + 1),
      catalog.specs,
    );
    if (Result.isFailure(valid)) {
      return refuse(422, {
        error: "PublishRefused",
        stage: valid.failure._tag,
        detail: JSON.stringify(valid.failure),
      });
    }
    // The tables write only if the draft and the latest version are still the ones read above.
    const published = yield* store.publish({
      id,
      revision: body.revision,
      by,
      at: yield* Clock.currentTimeMillis,
    });
    switch (published._tag) {
      case "Published": {
        return yield* reply(
          Published,
          yield* held(Published, { version: published.version }, `The new version of ${id}`),
          201,
        );
      }
      case "NoDraft": {
        return noDraft(id);
      }
      case "DraftChanged": {
        return draftChanged(published);
      }
      case "VersionChanged": {
        return yield* versionChanged(published.latest);
      }
    }
  });

/**
 * The routes under `/api/recipes`, for a caller the API has named. `rest` is the path after
 * the recipe's id.
 */
export const recipeRoute = (
  method: string,
  id: string | undefined,
  rest: ReadonlyArray<string>,
  by: string,
): Route =>
  Effect.gen(function* () {
    if (id === undefined) {
      return yield* method === "GET"
        ? listRecipes
        : method === "POST"
          ? createRecipe(by)
          : Effect.succeed(notFound);
    }
    const [part, number, ...beyond] = rest;
    if (beyond.length > 0) {
      return notFound;
    }
    if (part === undefined) {
      return method === "GET"
        ? yield* versionAnswer(yield* (yield* RecipeStore).latest(id))
        : notFound;
    }
    if (part === "versions" && method === "GET") {
      return yield* versionsRoute(id, number);
    }
    if (number !== undefined) {
      return notFound;
    }
    if (part === "draft") {
      return yield* draftRoute(method, id, by);
    }
    if (part === "publish" && method === "POST") {
      return yield* publishRoute(id, by);
    }
    return notFound;
  });
