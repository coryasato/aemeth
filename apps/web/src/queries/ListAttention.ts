import { ReadAttention } from "#domain/lists";
import { ApiRefused } from "#domain/refusal";
import { RunsTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { Clock, Effect } from "effect";

/**
 * The runs that wait for an approval and those that need attention and are not acknowledged:
 * the "Needs you" card, and the count in the navigation and the title (design decisions 18
 * and 23). Read every 5 seconds while something shows it.
 */
export class ListAttention extends Query.Service<ListAttention>()("runs/ListAttention", {
  success: ReadAttention,
  error: ApiRefused,
  staleTime: 0,
  refetchInterval: "5 seconds",
  tags: [RunsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return () =>
        Effect.zipWith(api.attention, Clock.currentTimeMillis, (answer, at) => ({ ...answer, at }));
    }),
  );
}
