import { Me } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { Effect } from "effect";

/** Who the engine says is signed in. It does not change while the page is open. */
export class GetMe extends Query.Service<GetMe>()("session/GetMe", {
  success: Me,
  error: ApiRefused,
  staleTime: "Infinity",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return () => api.me;
    }),
  );
}
