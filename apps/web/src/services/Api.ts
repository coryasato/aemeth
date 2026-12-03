import {
  AcknowledgedResponse,
  AttentionResponse,
  BlockCatalog,
  CountsResponse,
  Draft,
  DraftSaved,
  EventResponse,
  EventsResponse,
  Me,
  Published,
  Recipe,
  RecipeResponse,
  RecipesResponse,
  RecipeWithBlocks,
  Refusal,
  RunsPage,
  StartedResponse,
  VersionsResponse,
} from "@aemeth/core";
import type {
  Acknowledgment,
  Prose,
  CountsQuery,
  ListRunsQuery,
  RecipeId,
  Revision,
  RunEvent,
  RunId,
  RunSummary,
  StepId,
  Version,
} from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { Context, Deferred, Effect, Layer, Schema as EffectSchema, Stream } from "effect";
import type { Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

/** A query whose fields may also be `undefined`, which leaves them out of the search. */
type Loose<T> = { readonly [K in keyof T]?: T[K] | undefined };

/** A search as the engine reads it: every value written, and an absent one left out. */
const searchOf = (query: Record<string, string | number | undefined>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(query).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, String(value)]],
    ),
  );

/** A recipe's own routes, under `/api`. */
const recipePath = (id: RecipeId) => `/recipes/${encodeURIComponent(id)}`;

/** A run's own routes, under `/api`. */
const runPath = (runId: RunId) => `/runs/${encodeURIComponent(runId)}`;

/**
 * The UI's one door to the engine (M3, "The web app"). Every answer is read with core's Schema,
 * and every answer that is not a success with core's `Refusal`: one that cannot be read, or no
 * answer at all, is `Unreachable`. A refusal for lack of identity, or Access sending the request
 * to its sign-in page, also ends the session, which `sessionEnded` reports once.
 */
export class Api extends Context.Service<
  Api,
  {
    readonly me: Effect.Effect<Me, ApiRefused>;
    readonly runs: (query: Loose<ListRunsQuery>) => Effect.Effect<RunsPage, ApiRefused>;
    readonly counts: (query: Loose<CountsQuery>) => Effect.Effect<CountsResponse, ApiRefused>;
    readonly attention: Effect.Effect<AttentionResponse, ApiRefused>;
    readonly recipes: Effect.Effect<typeof RecipesResponse.Type, ApiRefused>;
    /** One recipe file, with the declaration of every block it names and whether it can be run. */
    readonly recipe: (id: RecipeId) => Effect.Effect<RecipeResponse, ApiRefused>;
    /**
     * A run's whole log. The engine is asked only for the events after the last one already
     * read, and the log is kept for as long as this service is (M3 decision 7).
     */
    readonly events: (runId: RunId) => Effect.Effect<ReadonlyArray<RunEvent>, ApiRefused>;
    /** The recipe document a run started with, and the declaration of every block it names. */
    readonly runRecipe: (runId: RunId) => Effect.Effect<RecipeWithBlocks, ApiRefused>;
    /** A run's row in the index, or `null` if the index has no run by that id. */
    readonly run: (runId: RunId) => Effect.Effect<RunSummary | null, ApiRefused>;
    readonly approve: (
      runId: RunId,
      step: StepId,
      outputs: { readonly [name: string]: Schema.Json },
    ) => Effect.Effect<RunEvent, ApiRefused>;
    /**
     * Starts a run of a recipe with its inputs, as values; the engine checks them again. It
     * starts `version` only if that is still the latest, and refuses with `VersionChanged` if
     * not (M4 decision 6).
     */
    readonly start: (
      recipe: RecipeId,
      version: Version,
      inputs: { readonly [name: string]: Schema.Json },
    ) => Effect.Effect<RunId, ApiRefused>;
    /** A recipe's published versions, newest first. */
    readonly versions: (id: RecipeId) => Effect.Effect<VersionsResponse, ApiRefused>;
    /** One published version, with the declaration of every block it names. */
    readonly version: (id: RecipeId, version: Version) => Effect.Effect<RecipeResponse, ApiRefused>;
    /** Starts a recipe as a draft with no steps; its id is fixed from here on. */
    readonly create: (id: RecipeId, title: typeof Prose.Type) => Effect.Effect<Draft, ApiRefused>;
    /** "Edit": a draft that is a copy of the latest version. */
    readonly begin: (id: RecipeId) => Effect.Effect<Draft, ApiRefused>;
    /** Throws the draft at `revision` away. */
    readonly discard: (id: RecipeId, revision: Revision) => Effect.Effect<void, ApiRefused>;
    /** Publishes the draft at `revision`, which the engine validates again. */
    readonly publish: (id: RecipeId, revision: Revision) => Effect.Effect<Published, ApiRefused>;
    /** Every block the engine has a declaration of: what a draft is validated against. */
    readonly blocks: Effect.Effect<BlockCatalog, ApiRefused>;
    /** A recipe's draft: it has at most one. */
    readonly draft: (id: RecipeId) => Effect.Effect<Draft, ApiRefused>;
    /** Saves a draft, if `revision` is the one the engine holds; refused with `DraftChanged` if not. */
    readonly saveDraft: (
      recipe: Recipe,
      revision: Revision,
    ) => Effect.Effect<DraftSaved, ApiRefused>;
    readonly deny: (runId: RunId, step: StepId) => Effect.Effect<RunEvent, ApiRefused>;
    readonly cancel: (runId: RunId) => Effect.Effect<RunEvent, ApiRefused>;
    readonly acknowledge: (runId: RunId, note: string) => Effect.Effect<Acknowledgment, ApiRefused>;
    /** Ends once, when the engine first says the caller has no identity. */
    readonly sessionEnded: Stream.Stream<void>;
  }
>()("web/Api") {
  /** The engine at `/api` on the page's own origin, over the platform's HTTP client. */
  static readonly layer = Layer.effect(
    Api,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const ended = yield* Deferred.make<void>();

      const refused = (refusal: typeof ApiRefused.fields.refusal.Type) =>
        Effect.gen(function* () {
          if (refusal.error === "NoIdentity") {
            yield* Deferred.succeed(ended, undefined);
          }
          return yield* new ApiRefused({ refusal });
        });

      const unreachable = refused({ error: "Unreachable" });

      const read = <A>(
        schema: Schema.Codec<A, unknown>,
        request: HttpClientRequest.HttpClientRequest,
      ) =>
        client.execute(request).pipe(
          // Access answers a request whose session has ended by sending it to its sign-in page.
          // The redirect is not followed, so it arrives here as status 0 or 3xx.
          Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
          Effect.catch(() => unreachable),
          Effect.flatMap((response) => {
            // No content: only a schema that takes nothing reads it.
            if (response.status === 204) {
              return EffectSchema.decodeEffect(schema)(undefined).pipe(
                Effect.catch(() => unreachable),
              );
            }
            if (response.status >= 200 && response.status < 300) {
              return HttpClientResponse.schemaBodyJson(schema)(response).pipe(
                Effect.catch(() => unreachable),
              );
            }
            if (response.status === 0 || (response.status >= 300 && response.status < 400)) {
              return refused({ error: "NoIdentity" });
            }
            return HttpClientResponse.schemaBodyJson(Refusal)(response).pipe(
              Effect.matchEffect({
                onFailure: () =>
                  // Access's own refusal is a page, not JSON: it too means no identity.
                  response.status === 401 || response.status === 403
                    ? refused({ error: "NoIdentity" })
                    : unreachable,
                onSuccess: refused,
              }),
            );
          }),
        );

      // The page's own origin: the engine's Worker serves both the UI and the API (decision 0013).
      // Outside a browser, in a test, there is no page, and the fake engine answers any origin.
      const origin = typeof location === "undefined" ? "http://aemeth.invalid" : location.origin;

      const get = <A>(
        schema: Schema.Codec<A, unknown>,
        path: string,
        search: Record<string, string> = {},
      ) => read(schema, HttpClientRequest.get(`${origin}/api${path}`, { urlParams: search }));

      const post = <A>(schema: Schema.Codec<A, unknown>, path: string, body?: Schema.Json) =>
        read(
          schema,
          body === undefined
            ? HttpClientRequest.post(`${origin}/api${path}`)
            : HttpClientRequest.post(`${origin}/api${path}`).pipe(
                HttpClientRequest.bodyJsonUnsafe(body),
              ),
        );

      const put = <A>(schema: Schema.Codec<A, unknown>, path: string, body: Schema.Json) =>
        read(
          schema,
          HttpClientRequest.put(`${origin}/api${path}`).pipe(
            HttpClientRequest.bodyJsonUnsafe(body),
          ),
        );

      // A recipe document as the engine reads it. A draft always encodes (M4 decision 21).
      const encodeRecipe = EffectSchema.encodeEffect(Recipe);

      // Each run's log as far as it has been read. A log only grows, so what was read stays true.
      const logs = new Map<RunId, ReadonlyArray<RunEvent>>();
      const events = (runId: RunId) =>
        Effect.gen(function* () {
          const known = logs.get(runId) ?? [];
          const last = known.at(-1);
          const answer = yield* get(
            EventsResponse,
            `${runPath(runId)}/events`,
            last === undefined ? {} : { after: String(last.seq) },
          );
          // Two reads of one run may be in flight together: only events past the end are added.
          const now = logs.get(runId) ?? [];
          const from = now.at(-1)?.seq ?? -1;
          const grown = [...now, ...answer.events.filter((event) => event.seq > from)];
          logs.set(runId, grown);
          return grown;
        });

      return Api.of({
        me: get(Me, "/me"),
        runs: (query) => get(RunsPage, "/runs", searchOf(query)),
        counts: (query) => get(CountsResponse, "/runs/counts", searchOf(query)),
        attention: get(AttentionResponse, "/runs/attention"),
        recipes: get(RecipesResponse, "/recipes"),
        recipe: (id) => get(RecipeResponse, `/recipes/${encodeURIComponent(id)}`),
        events,
        runRecipe: (runId) => get(RecipeWithBlocks, `${runPath(runId)}/recipe`),
        run: (runId) =>
          get(RunsPage, "/runs", { id: runId }).pipe(
            Effect.map(({ runs }) => runs.find((run) => run.runId === runId) ?? null),
          ),
        approve: (runId, step, outputs) =>
          post(EventResponse, `${runPath(runId)}/gates/${encodeURIComponent(step)}/approve`, {
            outputs,
          }).pipe(Effect.map(({ event }) => event)),
        start: (recipe, version, inputs) =>
          post(StartedResponse, "/runs", { recipe, version, inputs }).pipe(
            Effect.map(({ runId }) => runId),
          ),
        versions: (id) => get(VersionsResponse, `${recipePath(id)}/versions`),
        version: (id, version) => get(RecipeResponse, `${recipePath(id)}/versions/${version}`),
        create: (id, title) => post(Draft, "/recipes", { id, title }),
        begin: (id) => post(Draft, `${recipePath(id)}/draft`),
        // A discard answers 204 with no body, so nothing is read from it.
        discard: (id, revision) =>
          read(
            EffectSchema.Undefined,
            HttpClientRequest.delete(`${origin}/api${recipePath(id)}/draft`, {
              urlParams: { revision: String(revision) },
            }),
          ).pipe(Effect.asVoid),
        publish: (id, revision) => post(Published, `${recipePath(id)}/publish`, { revision }),
        blocks: get(BlockCatalog, "/blocks"),
        draft: (id) => get(Draft, `/recipes/${encodeURIComponent(id)}/draft`),
        saveDraft: (recipe, revision) =>
          encodeRecipe(recipe).pipe(
            Effect.catch(() => refused({ error: "DraftNotWritable" })),
            Effect.flatMap((document) =>
              put(DraftSaved, `/recipes/${encodeURIComponent(recipe.id)}/draft`, {
                recipe: document,
                revision,
              }),
            ),
          ),
        deny: (runId, step) =>
          post(EventResponse, `${runPath(runId)}/gates/${encodeURIComponent(step)}/deny`).pipe(
            Effect.map(({ event }) => event),
          ),
        cancel: (runId) =>
          post(EventResponse, `${runPath(runId)}/cancel`).pipe(Effect.map(({ event }) => event)),
        acknowledge: (runId, note) =>
          post(AcknowledgedResponse, `${runPath(runId)}/acknowledge`, { note }).pipe(
            Effect.map(({ acknowledged }) => acknowledged),
          ),
        sessionEnded: Stream.fromEffect(Deferred.await(ended)),
      });
    }),
  );
}
