import { Refusal } from "@aemeth/core";
import { Cause, Option, Schema } from "effect";

/**
 * Every way an answer from the engine can fail to be one: a refusal the engine sent, or
 * `Unreachable` when no answer could be read (the network failed, or a body did not decode).
 * `Unreachable` is the UI's own; the engine never sends it (M3, "The API").
 */
export const ApiRefusal = Schema.Union([
  Refusal,
  Schema.Struct({ error: Schema.Literal("Unreachable") }),
  /** The UI's own too: a draft that could not be written as a document, so it was not sent. */
  Schema.Struct({ error: Schema.Literal("DraftNotWritable") }),
]);
export type ApiRefusal = typeof ApiRefusal.Type;

/** The typed failure of every call to the engine. */
export class ApiRefused extends Schema.TaggedError<ApiRefused, { readonly brand: unique symbol }>()(
  "ApiRefused",
  {
    refusal: ApiRefusal,
  },
) {}

/** What a failed answer says: the engine's refusal, or `Unreachable` for a defect or an interrupt. */
export const refusalOf = (cause: Cause.Cause<ApiRefused>): ApiRefusal =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => ({ error: "Unreachable" }) as const,
    onSome: (refused) => refused.refusal,
  });
