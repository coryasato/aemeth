import type { OwnResource } from "@aemeth/core";
import { Effect, Option } from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import { api, Caller } from "../Api";
import { Own } from "../services";

// A test reads whatever came back, field by field, as the tests' own files may.
// oxlint-disable-next-line typescript/no-explicit-any
type Answer = { readonly status: number; readonly body: any };

/**
 * One request to the API, as Access would hand it over: with the caller it named, or none. An
 * answer with no body reads as `null`.
 */
export const call = (
  method: string,
  path: string,
  options: {
    readonly as?: string | undefined;
    readonly body?: unknown;
    readonly text?: string;
    readonly own?: ReadonlyArray<OwnResource>;
  } = {},
) =>
  Effect.gen(function* () {
    const text =
      options.text ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
    const request = HttpServerRequest.fromWeb(
      new Request(`https://engine.example${path}`, {
        method,
        body: text ?? null,
      }),
    );
    const response = yield* api.pipe(
      Effect.provideService(HttpServerRequest.HttpServerRequest, request),
      Effect.provideService(
        Caller,
        Caller.of({ identity: Effect.succeed(Option.fromUndefinedOr(options.as)) }),
      ),
      Effect.provideService(Own, Own.of({ resources: options.own ?? [] })),
    );
    const web = HttpServerResponse.toWeb(response);
    const sent = yield* Effect.promise(() => web.text());
    // oxlint-disable-next-line typescript/no-unsafe-assignment
    const answer: Answer = { status: web.status, body: sent === "" ? null : JSON.parse(sent) };
    return answer;
  });
