import { AttentionResponse, EpochMillis, RecipesResponse, RunsPage } from "@aemeth/core";
import { Schema } from "effect";

// What a list query holds: the engine's answer and the moment it was read, by the app's clock.
// The moment is what "today", a running run's length and "updated at" are measured from, so a
// list says nothing about the time it was not read at.

/** When an answer was read, in milliseconds since the epoch. */
const At = EpochMillis;

/** One page of the run list, as read. */
export const ReadRunsPage = Schema.Struct({ ...RunsPage.fields, at: At });
export type ReadRunsPage = typeof ReadRunsPage.Type;

/** The runs that need someone, as read. */
export const ReadAttention = Schema.Struct({ ...AttentionResponse.fields, at: At });
export type ReadAttention = typeof ReadAttention.Type;

/** Every recipe the engine has, as read. */
export const ReadRecipes = Schema.Struct({ ...RecipesResponse.fields, at: At });
export type ReadRecipes = typeof ReadRecipes.Type;
