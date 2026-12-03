import type { Refusal } from "@aemeth/core";
import { Effect, Result, Schema } from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";

// What every route of the API answers and reads with.

export const strict = { onExcessProperty: "error" } as const;

/** A refusal, as JSON: what kind, and whatever says why. Its shape is core's `Refusal`. */
export const refuse = (status: number, refusal: Refusal) =>
  HttpServerResponse.jsonUnsafe(refusal, { status });

export const notFound = refuse(404, { error: "NotFound" });
export const badRequest = refuse(400, { error: "BadRequest" });

// A body the Schema cannot encode is the engine's own fault, never the caller's.
export const reply = <A, I>(schema: Schema.Codec<A, I>, body: A, status = 200) =>
  Effect.orDie(HttpServerResponse.schemaJson(schema)(body, { status }));

/** The request's body against a Schema. An empty body reads as `{}`, a bad one as `undefined`. */
export const bodyOf = <A, I>(schema: Schema.Codec<A, I>) =>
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
export const searchFor = <A, I>(schema: Schema.Codec<A, I>, numbers: ReadonlyArray<string> = []) =>
  Effect.map(HttpServerRequest.HttpServerRequest, (request) =>
    Result.getOrUndefined(
      Schema.decodeUnknownResult(schema, strict)(searchOf(request.url, numbers)),
    ),
  );
