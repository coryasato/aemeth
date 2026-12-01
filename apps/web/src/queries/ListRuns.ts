import { IndexedState, RecipeId } from "@aemeth/core";
import { ReadRunsPage } from "#domain/lists";
import { ApiRefused } from "#domain/refusal";
import { RunsTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { Clock, Effect, Option, Schema } from "effect";

/** How many runs a page of the list holds: the engine's default. */
const pageSize = 50;

/**
 * The run list by its filters, newest first, 50 at a time by the engine's cursor. "Load 50
 * older" adds a page. Read again every 5 seconds from the first page, as many pages as are held.
 */
export class ListRuns extends Query.InfiniteService<ListRuns>()("runs/ListRuns", {
  args: {
    state: Schema.optional(IndexedState),
    recipe: Schema.optional(RecipeId),
    id: Schema.optional(Schema.String),
  },
  page: ReadRunsPage,
  items: (page) => page.runs,
  key: (run) => run.runId,
  error: ApiRefused,
  cursor: Schema.String,
  next: (last) => Option.fromNullishOr(last.next),
  staleTime: 0,
  refetchInterval: "5 seconds",
  tags: [RunsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return (args, cursor) =>
        Effect.zipWith(
          api.runs({ ...args, limit: pageSize, before: Option.getOrUndefined(cursor) }),
          Clock.currentTimeMillis,
          (page, at) => ({ ...page, at }),
        );
    }),
  );
}
