import {
  AttentionResponse,
  CountsResponse,
  EventsResponse,
  Me,
  RecipesResponse,
  Refusal,
  RunsPage,
} from "@aemeth/core";
import type { CountsQuery, ListRunsQuery, RunEvent, RunId } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { Context, Deferred, Effect, Layer, Stream } from "effect";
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
    readonly events: (runId: RunId) => Effect.Effect<ReadonlyArray<RunEvent>, ApiRefused>;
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

      return Api.of({
        me: get(Me, "/me"),
        runs: (query) => get(RunsPage, "/runs", searchOf(query)),
        counts: (query) => get(CountsResponse, "/runs/counts", searchOf(query)),
        attention: get(AttentionResponse, "/runs/attention"),
        recipes: get(RecipesResponse, "/recipes"),
        events: (runId) =>
          get(EventsResponse, `/runs/${encodeURIComponent(runId)}/events`).pipe(
            Effect.map(({ events }) => events),
          ),
        sessionEnded: Stream.fromEffect(Deferred.await(ended)),
      });
    }),
  );
}
