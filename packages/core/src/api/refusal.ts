import { Schema } from "effect";
import { Version } from "../ids";
import { EventRejected } from "../run/RunState";
import { builderRefusals } from "./builder";

/**
 * Every way the API says no, as the body of its answer. `error` says which; the rest says why.
 * None of them is a server error: each is a state with a next move for whoever asked.
 */
export const Refusal = Schema.Union([
  /** The request carries no identity Access established. */
  Schema.Struct({ error: Schema.Literal("NoIdentity") }),
  /** No such route. */
  Schema.Struct({ error: Schema.Literal("NotFound") }),
  /** The body or the search could not be read, or does not fit its Schema. */
  Schema.Struct({ error: Schema.Literal("BadRequest") }),
  /** The log cannot name the caller: its identity is blank or too long. */
  Schema.Struct({ error: Schema.Literal("ActorRefused") }),
  Schema.Struct({ error: Schema.Literal("RunNotFound"), runId: Schema.String }),
  Schema.Struct({
    error: Schema.Literal("RunRefused"),
    reason: Schema.Literals(["RecipeNotFound", "RecipeInvalid", "InputsInvalid"]),
    /** The validator's failure or the input problems, as JSON text. */
    detail: Schema.String,
  }),
  /**
   * The start named a version that is no longer the latest, which is this one (M4 decision 6):
   * the person was shown a recipe that has since been published again.
   */
  Schema.Struct({
    error: Schema.Literal("RunRefused"),
    reason: Schema.Literal("VersionChanged"),
    latest: Version,
  }),
  /** The run is not in a state that takes this: a gate that is not open, a run that is over. */
  Schema.Struct({ error: Schema.Literal("EventRejected"), rejected: EventRejected }),
  Schema.Struct({
    error: Schema.Literal("ApprovalRefused"),
    /** `NotAmongShown`: a value was approved that the gate did not show (M3 decision 8). */
    reason: Schema.Literals(["NotAGate", "OutputsDoNotFit", "AlreadyAnswered", "NotAmongShown"]),
    step: Schema.String,
  }),
  /**
   * The index of runs could not be read or written, or holds a row the engine did not write so.
   * Nothing was changed; asking again later may work.
   */
  Schema.Struct({ error: Schema.Literal("IndexUnavailable") }),
  /** Only a run that needs attention is acknowledged. */
  Schema.Struct({
    error: Schema.Literal("AcknowledgmentRefused"),
    reason: Schema.Literal("NotNeedsAttention"),
  }),
  ...builderRefusals,
]);
export type Refusal = typeof Refusal.Type;
