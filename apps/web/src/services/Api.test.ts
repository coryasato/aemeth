import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Result, Stream } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { Api } from "./Api";

/** An engine that answers every request with one response. */
const answering = (response: () => Response) =>
  Api.layer.pipe(
    Layer.provide(
      Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request) =>
          Effect.sync(() => HttpClientResponse.fromWeb(request, response())),
        ),
      ),
    ),
  );

const refusalOf = (layer: Layer.Layer<Api>) =>
  Effect.gen(function* () {
    const api = yield* Api;
    const result = yield* Effect.result(api.me);
    return Result.isFailure(result) ? result.failure.refusal : null;
  }).pipe(Effect.provide(layer));

describe("Api", () => {
  it.effect("reads an answer with core's Schema", () =>
    Effect.gen(function* () {
      const api = yield* Api;
      assert.deepStrictEqual(yield* api.me, { actor: "ana@example.com", kind: "Person", own: [] });
    }).pipe(
      Effect.provide(
        answering(() => Response.json({ actor: "ana@example.com", kind: "Person", own: [] })),
      ),
    ),
  );

  it.effect("reads a refusal with core's Refusal", () =>
    Effect.gen(function* () {
      const refusal = yield* refusalOf(
        answering(() => Response.json({ error: "RunNotFound", runId: "x" }, { status: 404 })),
      );
      assert.deepStrictEqual(refusal, { error: "RunNotFound", runId: "x" });
    }),
  );

  it.effect("calls an answer it cannot read Unreachable, success or not", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* refusalOf(answering(() => Response.json({ actor: 7 }))), {
        error: "Unreachable",
      });
      assert.deepStrictEqual(
        yield* refusalOf(answering(() => new Response("<html>", { status: 502 }))),
        {
          error: "Unreachable",
        },
      );
    }),
  );

  it.effect(
    "takes Access's sign-in redirect and its own refusal page as the end of the session",
    () =>
      Effect.gen(function* () {
        for (const response of [
          () =>
            new Response(null, {
              status: 302,
              headers: { location: "https://team.cloudflareaccess.com/" },
            }),
          () => new Response("Forbidden", { status: 403 }),
          () => Response.json({ error: "NoIdentity" }, { status: 403 }),
        ]) {
          const layer = answering(response);
          const ended = yield* Effect.gen(function* () {
            const api = yield* Api;
            const refusal = yield* Effect.flip(api.me);
            // The session's end is reported once, after the refusal.
            yield* Stream.runDrain(api.sessionEnded);
            return refusal.refusal;
          }).pipe(Effect.provide(layer));
          assert.deepStrictEqual(ended, { error: "NoIdentity" });
        }
      }),
  );
});
