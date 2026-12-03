import type { BlockSpec, EventRejected, Recipe, Refusal, RunSummary } from "@aemeth/core";
import {
  AcknowledgedResponse,
  AcknowledgeRequest,
  Actor,
  ApproveRequest,
  AttentionResponse,
  CountsQuery,
  CountsResponse,
  decodeRecipe,
  EventResponse,
  EventsQuery,
  EventsResponse,
  ListRunsQuery,
  Me,
  RecipeResponse,
  RecipesResponse,
  RecipeWithBlocks,
  RunId,
  RunResponse,
  RunsPage,
  StartedResponse,
  StartRequest,
  StepId,
  validateDocument,
} from "@aemeth/core";
import type { Option } from "effect";
import { Clock, Context, Effect, Result, Schema } from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import type { ActorRefused, ApprovalRefused, RunRefused } from "./Engine";
import { Engine } from "./Engine";
import type { RunRow } from "./RunIndex";
import { cursorOf, cursorText, IndexFailed, RunIndex, summaryOf } from "./RunIndex";
import type { RunNotFound } from "./RunLog";
import { Blocks, Catalog, Own, Recipes } from "./services";

/**
 * Who is asking, as Cloudflare Access established it: a person's email, or `service:<client id>`
 * for a service token (decision 0006). `None` when the request carries no Access identity.
 */
export class Caller extends Context.Service<
  Caller,
  { readonly identity: Effect.Effect<Option.Option<string>> }
>()("@aemeth/engine/Caller") {}

const decodeRunId = Schema.decodeUnknownOption(RunId);
const decodeStepId = Schema.decodeUnknownOption(StepId);
const decodeActor = Schema.decodeUnknownOption(Actor);
const strict = { onExcessProperty: "error" } as const;

/** A refusal, as JSON: what kind, and whatever says why. Its shape is core's `Refusal`. */
const refuse = (status: number, refusal: Refusal) =>
  HttpServerResponse.jsonUnsafe(refusal, { status });

const notFound = refuse(404, { error: "NotFound" });
const badRequest = refuse(400, { error: "BadRequest" });

/** The path of a request's URL, whether it came with an origin or not, without its query. */
export const pathOf = (url: string): string =>
  url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/iu, "").split(/[?#]/u)[0] ?? "";

/** The path's segments, without the empty ones a leading or doubled `/` leaves. */
export const segmentsOf = (url: string): ReadonlyArray<string> =>
  pathOf(url)
    .split("/")
    .filter((segment) => segment !== "");

// A body the Schema cannot encode is the engine's own fault, never the caller's.
const reply = <A, I>(schema: Schema.Codec<A, I>, body: A, status = 200) =>
  Effect.orDie(HttpServerResponse.schemaJson(schema)(body, { status }));

/** The request's body against a Schema. An empty body reads as `{}`, a bad one as `undefined`. */
const bodyOf = <A, I>(schema: Schema.Codec<A, I>) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const text = yield* request.text;
    return yield* Schema.decodeEffect(
      Schema.fromJsonString(schema),
      strict,
    )(text.trim() === "" ? "{}" : text);
  }).pipe(
    Effect.map((body): A | undefined => body),
    // A body that cannot be read, is not JSON or does not fit is one answer: 400.
    Effect.catch(() => Effect.undefined),
  );

/** One field of a URL's search: its text, a number, or each value of a name given twice. */
type SearchField = string | number | ReadonlyArray<string | number>;

/** A URL's search, by name. */
type Search = { readonly [name: string]: SearchField };

/**
 * A URL's search as the fields of a query: each name once, and the named fields read as
 * numbers. A name given twice, or a number that is not one, gives what its Schema refuses.
 */
const searchOf = (url: string, numbers: ReadonlyArray<string>): Search => {
  const query = url.split("#")[0]?.split("?").slice(1).join("?") ?? "";
  const fields = new Map<string, Array<string | number>>();
  for (const [name, value] of new URLSearchParams(query)) {
    const read = numbers.includes(name) && /^[0-9]{1,15}$/u.test(value) ? Number(value) : value;
    fields.set(name, [...(fields.get(name) ?? []), read]);
  }
  // Twice is no value: the Schema refuses a list where it wants one.
  return Object.fromEntries(
    [...fields].map(([name, values]) => [name, values.length === 1 ? (values[0] ?? "") : values]),
  );
};

/** The request's search against a Schema, or `undefined` if it does not fit. */
const searchFor = <A, I>(schema: Schema.Codec<A, I>, numbers: ReadonlyArray<string> = []) =>
  Effect.map(HttpServerRequest.HttpServerRequest, (request) =>
    Result.getOrUndefined(
      Schema.decodeUnknownResult(schema, strict)(searchOf(request.url, numbers)),
    ),
  );

type Refused =
  | RunRefused
  | RunNotFound
  | EventRejected
  | ApprovalRefused
  | ActorRefused
  | IndexFailed;

const statusOfApprovalRefused = {
  NotAGate: 404,
  OutputsDoNotFit: 422,
  NotAmongShown: 422,
  AlreadyAnswered: 409,
} as const;

/** Every way the engine says no, as a response. None of them is a server error. */
const refusal = (error: Refused): HttpServerResponse.HttpServerResponse => {
  switch (error._tag) {
    case "RunRefused": {
      return refuse(error.reason === "RecipeNotFound" ? 404 : 422, {
        error: error._tag,
        reason: error.reason,
        detail: error.detail,
      });
    }
    case "RunNotFound": {
      return refuse(404, { error: error._tag, runId: error.runId });
    }
    case "EventRejected": {
      // The run is not in a state that takes this: a gate that is not open, a run that is over.
      return refuse(409, { error: error._tag, rejected: error });
    }
    case "ApprovalRefused": {
      return refuse(statusOfApprovalRefused[error.reason], {
        error: error._tag,
        reason: error.reason,
        step: error.step,
      });
    }
    case "ActorRefused": {
      return refuse(403, { error: error._tag });
    }
    case "IndexFailed": {
      // The engine's own trouble, and a passing one: the caller may ask again.
      return refuse(503, { error: "IndexUnavailable" });
    }
  }
};

/** The most runs a page of the list holds when the search does not say. */
const defaultPageSize = 50;

/**
 * A row of the index as a list shows it. A row whose fields do not fit its state is an index
 * that cannot be read, and is refused as one.
 */
const summaries = (rows: ReadonlyArray<RunRow>) =>
  Effect.forEach(rows, (row) =>
    Result.match(summaryOf(row), {
      onSuccess: Effect.succeed<RunSummary>,
      onFailure: (message) => Effect.fail(new IndexFailed({ message })),
    }),
  );

/** The declarations of every block a recipe names, undo blocks among them, from the catalog. */
const blocksOf = (recipe: Recipe, catalog: ReadonlyArray<BlockSpec>): ReadonlyArray<BlockSpec> => {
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

type Services =
  | Engine
  | RunIndex
  | Recipes
  | Blocks
  | Catalog
  | Own
  | HttpServerRequest.HttpServerRequest;

type Route = Effect.Effect<HttpServerResponse.HttpServerResponse, Refused, Services>;

/** `GET /api/runs`: a page of the list. */
const listRuns: Route = Effect.gen(function* () {
  const index = yield* RunIndex;
  const query = yield* searchFor(ListRunsQuery, ["limit"]);
  const before = query?.before === undefined ? undefined : cursorOf(query.before);
  if (query === undefined || before?._tag === "None") {
    return badRequest;
  }
  const page = yield* index.list({
    state: query.state,
    recipe: query.recipe,
    id: query.id,
    before: before?.value,
    limit: query.limit ?? defaultPageSize,
  });
  return yield* reply(RunsPage, {
    runs: yield* summaries(page.rows),
    next: page.next === null ? null : cursorText(page.next),
  });
});

/** `GET /api/runs/counts`. */
const countRuns: Route = Effect.gen(function* () {
  const index = yield* RunIndex;
  const query = yield* searchFor(CountsQuery);
  if (query === undefined) {
    return badRequest;
  }
  const counts = yield* index.counts({ recipe: query.recipe });
  return yield* reply(CountsResponse, { counts });
});

/** `GET /api/runs/attention`. */
const attention: Route = Effect.gen(function* () {
  const index = yield* RunIndex;
  const { more, rows } = yield* index.attention;
  return yield* reply(AttentionResponse, { runs: yield* summaries(rows), more });
});

/** `GET /api/recipes`: every recipe file, with what the index knows of its runs. */
const listRecipes: Route = Effect.gen(function* () {
  const recipes = yield* Recipes;
  const blocks = yield* Blocks;
  const index = yield* RunIndex;
  const figures = yield* index.recipeFigures;
  const documents = yield* recipes.list;
  const listed = yield* Effect.forEach(
    // A file that is no recipe cannot be listed; the recipes' own tests keep every one decoding.
    documents.flatMap((document) =>
      Result.match(decodeRecipe(document), {
        onSuccess: (recipe) => [{ document, recipe }],
        onFailure: () => [],
      }),
    ),
    ({ document, recipe }) =>
      Effect.gen(function* () {
        const known = figures.find((each) => each.recipe === recipe.id);
        const lastRun = known === undefined ? null : (yield* summaries([known.lastRun]))[0];
        return {
          _tag: "Published" as const,
          id: recipe.id,
          version: recipe.version,
          // Every recipe is a file until the engine holds versions (M4 Part C).
          fileConflict: false,
          title: recipe.title,
          description: recipe.description,
          inputs: recipe.inputs,
          runnable: Result.isSuccess(validateDocument(document, blocks.specs)),
          runs: known?.runs ?? 0,
          lastRun: lastRun ?? null,
          lastSucceededAt: known?.lastSucceededAt ?? null,
        };
      }),
  );
  return yield* reply(RecipesResponse, { recipes: listed });
});

/** `GET /api/recipes/:id`. */
const oneRecipe = (id: string): Route =>
  Effect.gen(function* () {
    const recipes = yield* Recipes;
    const blocks = yield* Blocks;
    const catalog = yield* Catalog;
    const document = yield* recipes.find(id);
    const decoded =
      document === undefined ? undefined : Result.getOrUndefined(decodeRecipe(document));
    if (decoded === undefined) {
      return notFound;
    }
    return yield* reply(RecipeResponse, {
      recipe: decoded,
      blocks: blocksOf(decoded, catalog.specs),
      runnable: Result.isSuccess(validateDocument(document, blocks.specs)),
    });
  });

/** The routes under `/runs/:id`. */
const runRoute = (method: string, runId: RunId, rest: ReadonlyArray<string>, by: string): Route =>
  Effect.gen(function* () {
    const engine = yield* Engine;
    const [third, step, verb, ...beyond] = rest;
    if (beyond.length > 0) {
      return notFound;
    }
    if (third === undefined) {
      if (method !== "GET") {
        return notFound;
      }
      const { state } = yield* engine.read(runId);
      return yield* reply(RunResponse, { runId, state });
    }
    if (step === undefined && method === "GET" && third === "events") {
      const query = yield* searchFor(EventsQuery, ["after"]);
      if (query === undefined) {
        return badRequest;
      }
      const { events } = yield* engine.read(runId);
      const after = query.after;
      return yield* reply(EventsResponse, {
        events: after === undefined ? events : events.filter((event) => event.seq > after),
      });
    }
    if (step === undefined && method === "GET" && third === "recipe") {
      const catalog = yield* Catalog;
      const recipe = yield* engine.recipe(runId);
      return yield* reply(RecipeWithBlocks, { recipe, blocks: blocksOf(recipe, catalog.specs) });
    }
    if (step === undefined && method === "POST" && third === "cancel") {
      const event = yield* engine.cancel(runId, by);
      return yield* reply(EventResponse, { event });
    }
    if (step === undefined && method === "POST" && third === "acknowledge") {
      const body = yield* bodyOf(AcknowledgeRequest);
      if (body === undefined) {
        return badRequest;
      }
      const index = yield* RunIndex;
      const at = yield* Clock.currentTimeMillis;
      const answer = yield* index.acknowledge({ runId, by, at, note: body.note });
      switch (answer._tag) {
        case "Acknowledged": {
          return yield* reply(AcknowledgedResponse, { acknowledged: answer.acknowledgment });
        }
        case "NoSuchRun": {
          return refuse(404, { error: "RunNotFound", runId });
        }
        case "NotNeedsAttention": {
          return refuse(409, { error: "AcknowledgmentRefused", reason: "NotNeedsAttention" });
        }
      }
    }
    const gate = decodeStepId(step);
    if (third !== "gates" || gate._tag === "None" || method !== "POST") {
      return notFound;
    }
    if (verb === "deny") {
      const event = yield* engine.deny(runId, gate.value, by);
      return yield* reply(EventResponse, { event });
    }
    if (verb === "approve") {
      const body = yield* bodyOf(ApproveRequest);
      if (body === undefined) {
        return badRequest;
      }
      const event = yield* engine.approve(runId, gate.value, by, body.outputs ?? {});
      return yield* reply(EventResponse, { event });
    }
    return notFound;
  });

const route = (method: string, segments: ReadonlyArray<string>, by: string): Route =>
  Effect.gen(function* () {
    const [root, collection, id, ...rest] = segments;
    if (root !== "api") {
      return notFound;
    }
    if (collection === "me" && id === undefined) {
      if (method !== "GET") {
        return notFound;
      }
      const own = yield* Own;
      return yield* reply(Me, {
        actor: by,
        kind: by.startsWith("service:") ? "ServiceToken" : "Person",
        own: own.resources,
      });
    }
    if (collection === "recipes" && rest.length === 0 && method === "GET") {
      return yield* id === undefined ? listRecipes : oneRecipe(id);
    }
    if (collection !== "runs") {
      return notFound;
    }
    if (id === undefined) {
      if (method === "GET") {
        return yield* listRuns;
      }
      if (method !== "POST") {
        return notFound;
      }
      const body = yield* bodyOf(StartRequest);
      if (body === undefined) {
        return badRequest;
      }
      // M4 decision 6: a start that names a version runs only if that is the version the engine
      // would start. A recipe that is not there, or is no recipe, is the engine's to refuse.
      if (body.version !== undefined) {
        const held = decodeRecipe(yield* (yield* Recipes).find(body.recipe));
        if (Result.isSuccess(held) && held.success.version !== body.version) {
          return refuse(409, {
            error: "RunRefused",
            reason: "VersionChanged",
            latest: held.success.version,
          });
        }
      }
      const engine = yield* Engine;
      const runId = yield* engine.start(body.recipe, body.inputs ?? {}, by);
      return yield* reply(StartedResponse, { runId }, 201);
    }
    // Two words a run's id could be, and never is: the engine makes ids that are not words.
    if (rest.length === 0 && method === "GET" && id === "counts") {
      return yield* countRuns;
    }
    if (rest.length === 0 && method === "GET" && id === "attention") {
      return yield* attention;
    }
    const runId = decodeRunId(id);
    if (runId._tag === "None") {
      return notFound;
    }
    return yield* runRoute(method, runId.value, rest, by);
  });

/**
 * The engine's API, under `/api` (M3, "The API"), for a caller Access has named:
 *
 * - `GET /api/me`
 * - `GET /api/runs?state=&recipe=&id=&before=&limit=`, `GET /api/runs/counts?recipe=` and
 *   `GET /api/runs/attention`
 * - `POST /api/runs`, which records the caller as who started the run
 * - `GET /api/runs/:id`, `GET /api/runs/:id/events?after=` and `GET /api/runs/:id/recipe`
 * - `POST /api/runs/:id/gates/:step/approve` and `/deny`, `POST /api/runs/:id/cancel` and
 *   `POST /api/runs/:id/acknowledge`
 * - `GET /api/recipes` and `GET /api/recipes/:id`
 *
 * A request with no identity is refused before anything is read. Whoever the caller is goes
 * into the log as who started a run, or as the `by` of an approval, a denial or a cancel, and
 * onto the index's row as who acknowledged it.
 */
export const api: Effect.Effect<HttpServerResponse.HttpServerResponse, never, Caller | Services> =
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const caller = yield* Caller;
    const identity = yield* caller.identity;
    if (identity._tag === "None") {
      return refuse(403, { error: "NoIdentity" });
    }
    // A caller the log cannot name can read nothing either.
    const by = decodeActor(identity.value);
    if (by._tag === "None") {
      return refuse(403, { error: "ActorRefused" });
    }
    return yield* route(request.method, segmentsOf(request.url), by.value).pipe(
      Effect.catch((error) => Effect.succeed(refusal(error))),
    );
  });
