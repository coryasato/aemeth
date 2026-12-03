import { BlockCatalog } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { mayAnswerLater } from "./GetRunEvents";
import { Effect } from "effect";

/**
 * Every block the engine has a declaration of, which a draft is validated against in the
 * browser. It changes only with a deploy, so it is kept a minute, as a recipe is; a read the
 * engine did not answer is asked again every 2 seconds.
 */
export class GetBlocks extends Query.Service<GetBlocks>()("recipes/GetBlocks", {
  success: BlockCatalog,
  error: ApiRefused,
  staleTime: "1 minute",
  refetchInterval: (result) =>
    result._tag === "Failure" && mayAnswerLater(result.cause) ? "2 seconds" : undefined,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return () => api.blocks;
    }),
  );
}
