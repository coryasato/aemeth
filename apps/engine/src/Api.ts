import type { EventRejected } from "@aemeth/core";
import {
  AcknowledgedResponse,
  AcknowledgeRequest,
  Actor,
  ApproveRequest,
  AttentionResponse,
  CountsQuery,
  CountsResponse,
  EventResponse,
  EventsQuery,
  EventsResponse,
  ListRunsQuery,
  Me,
  RecipeWithBlocks,
  RunId,
  RunResponse,
  RunsPage,
  StartedResponse,
  StartRequest,
  StepId,
} from "@aemeth/core";
import type { Option } from "effect";
import { Clock, Context, Effect, Schema } from "effect";
import { HttpServerRequest } from "effect/http";
import type { HttpServerResponse } from "effect/http";
import type { ActorRefused, ApprovalRefused, RunRefused, VersionChanged } from "./Engine";
import { Engine } from "./Engine";
import { badRequest, bodyOf, notFound, refuse, reply, searchFor } from "./http";
import { blockCatalog, blocksOf, recipeRoute } from "./RecipeRoutes";
import type { RecipeStore } from "./RecipeStore";
import type { IndexFailed } from "./RunIndex";
import { cursorOf, cursorText, RunIndex, summariesOf } from "./RunIndex";
import type { RunNotFound } from "./RunLog";
import type { Blocks } from "./services";
import { Catalog, Own } from "./services";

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
/** The path of a request's URL, whether it came with an origin or not, without its query. */
export const pathOf = (url: string): string =>
  url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/iu, "").split(/[?#]/u)[0] ?? "";

/** The path's segments, without the empty ones a leading or doubled `/` leaves. */
export const segmentsOf = (url: string): ReadonlyArray<string> =>
  pathOf(url)
    .split("/")
    .filter((segment) => segment !== "");

type Refused =
  | RunRefused
  | VersionChanged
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
    case "VersionChanged": {
      return refuse(409, { error: "RunRefused", reason: error._tag, latest: error.latest });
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

type Services =
  | Engine
  | RunIndex
  | RecipeStore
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
    runs: yield* summariesOf(page.rows),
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
  return yield* reply(AttentionResponse, { runs: yield* summariesOf(rows), more });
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
    if (collection === "recipes") {
      return yield* recipeRoute(method, id, rest, by);
    }
    if (collection === "blocks") {
      return id === undefined && method === "GET" ? yield* blockCatalog : notFound;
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
      const engine = yield* Engine;
      // M4 decision 6: a start that names a version runs only if that is the latest.
      const runId = yield* engine.start(body.recipe, body.inputs ?? {}, by, body.version);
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
 * - `GET /api/recipes` and `GET /api/recipes/:id`, which read each recipe's latest version
 * - the builder's (M4, "The API"): `GET /api/blocks`, `POST /api/recipes`,
 *   `GET /api/recipes/:id/versions` and `/versions/:version`, `GET`, `POST`, `PUT` and `DELETE`
 *   on `/api/recipes/:id/draft`, and `POST /api/recipes/:id/publish`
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
