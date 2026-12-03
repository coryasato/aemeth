import type {
  Me,
  RecipeResponse,
  RecipeSummary,
  RecipeWithBlocks,
  Refusal,
  RunEvent,
  RunSummary,
} from "@aemeth/core";
import { inputProblems, RunEvent as RunEventSchema, Values } from "@aemeth/core";
import { Effect, Layer, Option, Schema } from "effect";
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
  /** What `GET /api/recipes/:id` answers, by the recipe's id. */
  recipeFiles: Map<string, RecipeResponse>;
  events: Map<string, ReadonlyArray<RunEvent>>;
  /** The recipe each run started with, by the run's id. */
  runRecipes: Map<string, RecipeWithBlocks>;
  /** Every write received, in order: its path and its body. */
  posted: Array<{ readonly path: string; readonly body: unknown }>;
  refuse: { readonly status: number; readonly body: Refusal } | null;
  /** The refusal every write gets, while reads are answered as usual. */
  refuseWrites: { readonly status: number; readonly body: Refusal } | null;
  /** Every path asked for, with its search, in order. */
  asked: Array<string>;
  /** The id the next run started gets; then `run-<n>`. */
  nextRunId: string | null;
  /** The moment a run started now starts at. */
  now: number;
};

export const engineState = (overrides: Partial<EngineState> = {}): EngineState => ({
  me: { actor: "cory@example.com", kind: "Person", own: [] },
  runs: [],
  attention: [],
  recipes: [],
  recipeFiles: new Map(),
  events: new Map(),
  runRecipes: new Map(),
  posted: [],
  refuse: null,
  refuseWrites: null,
  asked: [],
  nextRunId: null,
  now: 1_795_000_000_000,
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

const decodeEvent = Schema.decodeUnknownSync(RunEventSchema);
const readInputs = Schema.decodeUnknownOption(Values);

/** What the fake engine answers: a status and a body, sent as JSON. */
type Answer = { readonly status: number; readonly body: unknown };

/** The answer to one request, as the engine's API would give it under `/api`. */
const answer = (state: EngineState, url: URL, method: string, body: unknown): Answer => {
  state.asked.push(`${url.pathname}${url.search}`);
  if (state.refuse !== null) {
    return state.refuse;
  }
  const path = url.pathname;
  const search = url.searchParams;
  if (method === "POST") {
    state.posted.push({ path, body });
    return state.refuseWrites ?? write(state, path, body);
  }
  if (path === "/api/me") {
    return { status: 200, body: state.me };
  }
  if (path === "/api/recipes") {
    return { status: 200, body: { recipes: state.recipes } };
  }
  const file = /^\/api\/recipes\/([^/]+)$/u.exec(path);
  if (file !== null) {
    const found = state.recipeFiles.get(decodeURIComponent(file[1] ?? ""));
    return found === undefined
      ? { status: 404, body: { error: "NotFound" } }
      : { status: 200, body: found };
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
    const after = search.has("after") ? Number(search.get("after")) : -1;
    return log === undefined
      ? { status: 404, body: { error: "RunNotFound", runId: events[1] } }
      : { status: 200, body: { events: log.filter((event) => event.seq > after) } };
  }
  const recipe = /^\/api\/runs\/([^/]+)\/recipe$/u.exec(path);
  if (recipe !== null) {
    const found = state.runRecipes.get(decodeURIComponent(recipe[1] ?? ""));
    return found === undefined
      ? { status: 404, body: { error: "RunNotFound", runId: recipe[1] } }
      : { status: 200, body: found };
  }
  return { status: 404, body: { error: "NotFound" } };
};

/**
 * A write, as the engine takes it: an answer to a gate or a cancel appends the event to the
 * run's log with the caller as its `by`, and an acknowledgment is written on the run's row. The
 * fake checks nothing the engine checks; a test that wants a refusal sets `refuse`.
 */
const write = (state: EngineState, path: string, body: unknown): Answer => {
  if (path === "/api/runs") {
    return start(state, body);
  }
  const parts = /^\/api\/runs\/([^/]+)\/(.+)$/u.exec(path);
  const runId = decodeURIComponent(parts?.[1] ?? "");
  const verb = parts?.[2] ?? "";
  if (verb === "acknowledge") {
    const index = state.runs.findIndex((run) => run.runId === runId);
    const run = state.runs[index];
    if (run === undefined || run.state !== "NeedsAttention") {
      return {
        status: 409,
        body: { error: "AcknowledgmentRefused", reason: "NotNeedsAttention" },
      };
    }
    const note =
      typeof body === "object" && body !== null && "note" in body ? String(body.note) : "";
    const acknowledged = run.acknowledged ?? {
      by: state.me.actor,
      at: run.endedAt + 60_000,
      note,
    };
    state.runs[index] = { ...run, acknowledged };
    state.attention = state.attention.filter((each) => each.runId !== runId);
    return { status: 200, body: { acknowledged } };
  }
  const log = state.events.get(runId);
  const last = log?.at(-1);
  if (log === undefined || last === undefined) {
    return { status: 404, body: { error: "RunNotFound", runId } };
  }
  const envelope = {
    eventSchemaVersion: 1 as const,
    runId: last.runId,
    seq: last.seq + 1,
    at: last.at + 1000,
    recipe: last.recipe,
  };
  const gate = /^gates\/([^/]+)\/(approve|deny)$/u.exec(verb);
  const step = decodeURIComponent(gate?.[1] ?? "");
  const outputs =
    typeof body === "object" && body !== null && "outputs" in body ? body.outputs : {};
  // Read through core's Schema, as the engine's own events are: the fake writes what it was sent.
  const event = decodeEvent(
    verb === "cancel"
      ? { _tag: "CancellationRequested", ...envelope, by: state.me.actor }
      : gate?.[2] === "approve"
        ? { _tag: "ApprovalGranted", ...envelope, step, attempt: 1, by: state.me.actor, outputs }
        : { _tag: "ApprovalDenied", ...envelope, step, attempt: 1, by: state.me.actor },
  );
  state.events.set(runId, [...log, event]);
  return { status: 200, body: { event } };
};

/**
 * A start, checked as the engine checks it: the recipe exists, and core's `inputProblems` finds
 * nothing wrong with the inputs. The run is listed as running and its log holds `RunStarted`.
 */
const start = (state: EngineState, body: unknown): Answer => {
  const sent = typeof body === "object" && body !== null ? body : {};
  const id = "recipe" in sent ? String(sent.recipe) : "";
  const inputs = Option.getOrElse(
    readInputs("inputs" in sent ? sent.inputs : {}),
    (): Record<string, Schema.Json> => ({}),
  );
  const file = state.recipeFiles.get(id);
  if (file === undefined) {
    return {
      status: 404,
      body: { error: "RunRefused", reason: "RecipeNotFound", detail: JSON.stringify(id) },
    };
  }
  // As the engine: a start that names a version runs only if it is the one that would start.
  if ("version" in sent && sent.version !== undefined && sent.version !== file.recipe.version) {
    return {
      status: 409,
      body: { error: "RunRefused", reason: "VersionChanged", latest: file.recipe.version },
    };
  }
  const problems = inputProblems(file.recipe, inputs);
  if (problems.length > 0) {
    return {
      status: 400,
      body: { error: "RunRefused", reason: "InputsInvalid", detail: JSON.stringify(problems) },
    };
  }
  const runId = state.nextRunId ?? `run-${state.runs.length + 1}`;
  state.nextRunId = null;
  const recipe = { id: file.recipe.id, version: file.recipe.version };
  const started = decodeEvent({
    _tag: "RunStarted",
    eventSchemaVersion: 1,
    runId,
    seq: 0,
    at: state.now,
    recipe,
    inputs,
    by: state.me.actor,
  });
  state.events.set(runId, [started]);
  state.runRecipes.set(runId, { recipe: file.recipe, blocks: file.blocks });
  state.runs = [
    {
      state: "Running",
      runId: started.runId,
      recipe: started.recipe,
      startedAt: started.at,
      startedBy: state.me.actor,
    },
    ...state.runs,
  ];
  return { status: 200, body: { runId } };
};

/** The platform's HTTP client, answered by a fake engine that holds `state`. */
export const fakeEngine = (state: EngineState) =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.sync(() => {
        const sent =
          request.body._tag === "Uint8Array"
            ? (JSON.parse(new TextDecoder().decode(request.body.body)) as unknown)
            : undefined;
        const { status, body } = answer(state, url, request.method, sent);
        return HttpClientResponse.fromWeb(request, Response.json(body, { status }));
      }),
    ),
  );
