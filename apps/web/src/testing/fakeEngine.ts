import type { Me, RecipeSummary, Refusal, RunEvent, RunSummary } from "@aemeth/core";
import { Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";

/**
 * What the fake engine holds. A test changes it between steps, as runs come and go on a real
 * one; `refuse` makes every answer that refusal, with its status.
 */
export type EngineState = {
  me: Me;
  runs: Array<RunSummary>;
  attention: Array<RunSummary>;
  recipes: ReadonlyArray<RecipeSummary>;
  events: Map<string, ReadonlyArray<RunEvent>>;
  refuse: { readonly status: number; readonly body: Refusal } | null;
  /** Every path asked for, with its search, in order. */
  asked: Array<string>;
};

export const engineState = (overrides: Partial<EngineState> = {}): EngineState => ({
  me: { actor: "cory@example.com", kind: "Person" },
  runs: [],
  attention: [],
  recipes: [],
  events: new Map(),
  refuse: null,
  asked: [],
  ...overrides,
});

const states = [
  "Running",
  "WaitingForApproval",
  "Succeeded",
  "Failed",
  "Cancelled",
  "NeedsAttention",
] as const;

/** What the fake engine answers: a status and a body, sent as JSON. */
type Answer = { readonly status: number; readonly body: unknown };

/** The answer to one request, as the engine's API would give it under `/api`. */
const answer = (state: EngineState, url: URL): Answer => {
  state.asked.push(`${url.pathname}${url.search}`);
  if (state.refuse !== null) {
    return state.refuse;
  }
  const path = url.pathname;
  const search = url.searchParams;
  if (path === "/api/me") {
    return { status: 200, body: state.me };
  }
  if (path === "/api/recipes") {
    return { status: 200, body: { recipes: state.recipes } };
  }
  if (path === "/api/runs/attention") {
    return { status: 200, body: { runs: state.attention, more: false } };
  }
  const byRecipe = (run: RunSummary) =>
    !search.has("recipe") || run.recipe.id === search.get("recipe");
  if (path === "/api/runs/counts") {
    const counts = Object.fromEntries(
      states.map((s) => [s, state.runs.filter((run) => byRecipe(run) && run.state === s).length]),
    );
    return { status: 200, body: { counts } };
  }
  if (path === "/api/runs") {
    const matching = state.runs.filter(
      (run) =>
        byRecipe(run) &&
        (!search.has("state") || run.state === search.get("state")) &&
        (!search.has("id") || run.runId.includes(search.get("id") ?? "")),
    );
    const from = Number(search.get("before") ?? "0");
    const limit = Number(search.get("limit") ?? "50");
    const runs = matching.slice(from, from + limit);
    return {
      status: 200,
      body: { runs, next: from + limit < matching.length ? String(from + limit) : null },
    };
  }
  const events = /^\/api\/runs\/([^/]+)\/events$/u.exec(path);
  if (events !== null) {
    const log = state.events.get(decodeURIComponent(events[1] ?? ""));
    return log === undefined
      ? { status: 404, body: { error: "RunNotFound", runId: events[1] } }
      : { status: 200, body: { events: log } };
  }
  return { status: 404, body: { error: "NotFound" } };
};

/** The platform's HTTP client, answered by a fake engine that holds `state`. */
export const fakeEngine = (state: EngineState) =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.sync(() => {
        const { status, body } = answer(state, url);
        return HttpClientResponse.fromWeb(request, Response.json(body, { status }));
      }),
    ),
  );
