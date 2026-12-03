import type {
  BlockCatalog,
  Me,
  Recipe,
  RecipeWithBlocks,
  Refusal,
  RunEvent,
  RunSummary,
  VersionSummary,
} from "@aemeth/core";
import {
  CreateRequest,
  Draft,
  emptyRecipe,
  inputProblems,
  isPublished,
  PublishRequest,
  RecipeResponse,
  RecipeSummary,
  Revision,
  RunEvent as RunEventSchema,
  SaveDraftRequest,
  validate,
  Values,
  Version,
  VersionSummary as VersionSummarySchema,
} from "@aemeth/core";
import { Effect, Layer, Option, Result, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";

/**
 * What the fake engine holds. A test changes it between steps, as runs come and go on a real
 * one; `refuse` makes every answer that refusal, with its status.
 */
export type EngineState = {
  me: Me;
  runs: Array<RunSummary>;
  attention: Array<RunSummary>;
  /**
   * The recipes that have a version, and whatever else a test lists. A recipe that has a draft
   * in `drafts` is listed with it, and one that has only that is listed as only a draft.
   */
  recipes: ReadonlyArray<RecipeSummary>;
  /** What `GET /api/recipes/:id` answers, by the recipe's id: its latest version. */
  recipeFiles: Map<string, RecipeResponse>;
  /** What `GET /api/blocks` answers: what a draft is validated against at publish. */
  catalog: BlockCatalog;
  /** Each recipe's draft, by the recipe's id. */
  drafts: Map<string, Draft>;
  /**
   * The versions of each recipe published here, oldest first. A recipe that is only in
   * `recipeFiles` has that one version.
   */
  versions: Map<string, ReadonlyArray<Held>>;
  /** The last revision given to a draft of each recipe: it never restarts. */
  revisions: Map<string, number>;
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

/** One published version: its line in the list of versions, and what reading it answers. */
type Held = { readonly summary: VersionSummary; readonly answer: RecipeResponse };

export const engineState = (overrides: Partial<EngineState> = {}): EngineState => ({
  me: { actor: "cory@example.com", kind: "Person", own: [] },
  runs: [],
  attention: [],
  recipes: [],
  recipeFiles: new Map(),
  catalog: { blocks: [] },
  drafts: new Map(),
  versions: new Map(),
  revisions: new Map(),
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

/** What the fake engine answers: a status and a body, sent as JSON, or `null` for no body. */
type Answer = { readonly status: number; readonly body: unknown };

/** The answer to one request, as the engine's API would give it under `/api`. */
const answer = (state: EngineState, url: URL, method: string, body: unknown): Answer => {
  state.asked.push(`${url.pathname}${url.search}`);
  if (state.refuse !== null) {
    return state.refuse;
  }
  const path = url.pathname;
  const search = url.searchParams;
  if (method !== "GET") {
    state.posted.push({ path, body });
    return (
      state.refuseWrites ??
      builder(state, method, path, search, body) ??
      (method === "POST" ? write(state, path, body) : missing)
    );
  }
  if (path === "/api/me") {
    return { status: 200, body: state.me };
  }
  if (path === "/api/recipes") {
    return { status: 200, body: { recipes: listed(state) } };
  }
  if (path === "/api/blocks") {
    return { status: 200, body: state.catalog };
  }
  const built = builder(state, method, path, search, body);
  if (built !== undefined) {
    return built;
  }
  const file = /^\/api\/recipes\/([^/]+)$/u.exec(path);
  if (file !== null) {
    const found = state.recipeFiles.get(decodeURIComponent(file[1] ?? ""));
    return found === undefined ? missing : { status: 200, body: found };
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
  return missing;
};

const missing: Answer = { status: 404, body: { error: "NotFound" } };
const badRequest: Answer = { status: 400, body: { error: "BadRequest" } };

const strict = { onExcessProperty: "error" } as const;
const readCreate = Schema.decodeUnknownOption(CreateRequest, strict);
const readSave = Schema.decodeUnknownOption(SaveDraftRequest, strict);
const readPublish = Schema.decodeUnknownOption(PublishRequest, strict);
const readRevision = Schema.decodeUnknownOption(Revision);
const readVersion = Schema.decodeUnknownOption(Version);
// What the fake makes is read through core's Schemas, as the engine's own answers are.
const draftOf = Schema.decodeUnknownSync(Draft, strict);
const versionOf = Schema.decodeUnknownSync(VersionSummarySchema, strict);
const responseOf = Schema.decodeUnknownSync(RecipeResponse, strict);
const summaryOf = Schema.decodeUnknownSync(RecipeSummary, strict);

/** The recipe's versions, oldest first: those published here, or the one a test gave it. */
const versionsOf = (state: EngineState, id: string): ReadonlyArray<Held> => {
  const published = state.versions.get(id);
  const file = state.recipeFiles.get(id);
  return (
    published ??
    (file === undefined
      ? []
      : [
          {
            summary: versionOf({
              version: file.recipe.version,
              publishedBy: "deploy",
              publishedAt: 0,
            }),
            answer: file,
          },
        ])
  );
};

/** The recipe's next revision: 0, then one more each time, whatever became of its drafts. */
const nextRevision = (state: EngineState, id: string): number => {
  const last = state.revisions.get(id);
  const next = last === undefined ? 0 : last + 1;
  state.revisions.set(id, next);
  return next;
};

/** `GET /api/recipes`: each recipe with its draft, and the drafts of recipes with no version. */
const listed = (state: EngineState): ReadonlyArray<RecipeSummary> => {
  // Whether a recipe has a draft is what `drafts` holds, whatever a test listed it as.
  const versioned = state.recipes.filter(isPublished);
  const known = versioned.map((each) => {
    const draft = state.drafts.get(each.id);
    const published = {
      id: each.id,
      title: each.title,
      description: each.description,
      inputs: each.inputs,
      version: each.version,
      fileConflict: each.fileConflict,
      runnable: each.runnable,
      runs: each.runs,
      lastRun: each.lastRun,
      lastSucceededAt: each.lastSucceededAt,
    };
    return draft === undefined
      ? summaryOf({ _tag: "Published", ...published })
      : summaryOf({
          _tag: "PublishedWithDraft",
          ...published,
          draft: {
            basedOn: draft.basedOn,
            revision: draft.revision,
            savedAt: draft.savedAt,
            savedBy: draft.savedBy,
          },
        });
  });
  const drafts = [...state.drafts.values()].flatMap((draft) => {
    const { description, id, inputs, title } = draft.recipe;
    const { revision, savedAt, savedBy } = draft;
    return versioned.some((each) => each.id === id)
      ? []
      : [
          summaryOf({
            _tag: "DraftOnly",
            id,
            title,
            description,
            inputs,
            draft: { revision, savedAt, savedBy },
          }),
        ];
  });
  return [...known, ...drafts].toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
};

/** A version as a recipe's page reads it: the blocks it names, and whether all have code. */
const versionAnswer = (state: EngineState, recipe: Recipe): RecipeResponse => {
  const named = (id: string, version: number) =>
    state.catalog.blocks.find((each) => each.spec.id === id && each.spec.version === version);
  const steps = recipe.nodes.flatMap((node) => named(node.block, node.version) ?? []);
  const undos = steps.flatMap(({ spec }) =>
    spec.undo._tag === "Undo" ? (named(spec.undo.block, spec.undo.version) ?? []) : [],
  );
  const used = [...new Set([...steps, ...undos])];
  return responseOf({
    recipe,
    blocks: used.map((each) => each.spec),
    runnable:
      steps.length === recipe.nodes.length && used.every((each) => each.implemented === true),
  });
};

const changed = (held: Draft): Answer => ({
  status: 409,
  body: { error: "DraftChanged", revision: held.revision, savedBy: held.savedBy },
});

/**
 * The builder's routes (M4, "The API"), as the engine answers them: drafts saved against their
 * revision, versions numbered at publish, and a draft validated with core's own validator
 * against `catalog` before it is published. A script both this and the engine's API are played
 * holds the two to the same answers. `undefined` for a path that is none of the builder's.
 */
const builder = (
  state: EngineState,
  method: string,
  path: string,
  search: URLSearchParams,
  body: unknown,
): Answer | undefined => {
  const by = state.me.actor;
  if (path === "/api/recipes" && method === "POST") {
    const sent = readCreate(body);
    if (Option.isNone(sent)) {
      return badRequest;
    }
    const { id, title } = sent.value;
    if (
      state.recipeFiles.has(id) ||
      state.drafts.has(id) ||
      state.recipes.some((each) => each.id === id)
    ) {
      return { status: 409, body: { error: "RecipeExists", id } };
    }
    const draft = draftOf({
      recipe: emptyRecipe(id, title),
      revision: nextRevision(state, id),
      savedBy: by,
      savedAt: state.now,
      basedOn: null,
    });
    state.drafts.set(id, draft);
    return { status: 201, body: draft };
  }
  const parts = /^\/api\/recipes\/([^/]+)\/(versions|draft|publish)(?:\/([^/]+))?$/u.exec(path);
  if (parts === null) {
    return undefined;
  }
  const id = decodeURIComponent(parts[1] ?? "");
  const [, , part, number] = parts;
  const draft = state.drafts.get(id);
  const versions = versionsOf(state, id);
  const noDraft: Answer = { status: 404, body: { error: "NoDraft", id } };
  const noRecipe: Answer = { status: 404, body: { error: "RecipeNotFound", id } };

  if (part === "versions") {
    if (method !== "GET") {
      return missing;
    }
    if (number === undefined) {
      return versions.length === 0 && draft === undefined
        ? noRecipe
        : { status: 200, body: { versions: versions.map((each) => each.summary).toReversed() } };
    }
    const version = readVersion(/^[0-9]{1,9}$/u.test(number) ? Number(number) : number);
    if (Option.isNone(version)) {
      return badRequest;
    }
    const found = versions.find((each) => each.summary.version === version.value);
    return found !== undefined
      ? { status: 200, body: found.answer }
      : versions.length === 0 && draft === undefined
        ? noRecipe
        : { status: 404, body: { error: "VersionNotFound", id, version: version.value } };
  }
  if (number !== undefined) {
    return missing;
  }

  if (part === "publish") {
    if (method !== "POST") {
      return missing;
    }
    const sent = readPublish(body);
    if (Option.isNone(sent)) {
      return badRequest;
    }
    if (draft === undefined) {
      return noDraft;
    }
    if (draft.revision !== sent.value.revision) {
      return changed(draft);
    }
    const latest = versions.at(-1)?.summary.version;
    if (latest !== undefined && latest !== draft.basedOn) {
      return { status: 409, body: { error: "VersionChanged", latest } };
    }
    const valid = validate(
      draft.recipe,
      state.catalog.blocks.map((each) => each.spec),
    );
    if (Result.isFailure(valid)) {
      return {
        status: 422,
        body: {
          error: "PublishRefused",
          stage: valid.failure._tag,
          detail: JSON.stringify(valid.failure),
        },
      };
    }
    const answer = versionAnswer(state, draft.recipe);
    const summary = versionOf({
      version: draft.recipe.version,
      publishedBy: by,
      publishedAt: state.now,
    });
    state.versions.set(id, [...versions, { summary, answer }]);
    state.recipeFiles.set(id, answer);
    state.drafts.delete(id);
    const was = state.recipes.find((each) => each.id === id);
    const { description, inputs, title } = draft.recipe;
    // What the index knows of the recipe's runs stays.
    const figures =
      was !== undefined && was._tag !== "DraftOnly"
        ? { runs: was.runs, lastRun: was.lastRun, lastSucceededAt: was.lastSucceededAt }
        : { runs: 0, lastRun: null, lastSucceededAt: null };
    const now = summaryOf({
      ...figures,
      _tag: "Published",
      id,
      version: summary.version,
      fileConflict: false,
      title,
      description,
      inputs,
      runnable: answer.runnable,
    });
    state.recipes =
      was === undefined
        ? [...state.recipes, now]
        : state.recipes.map((each) => (each.id === id ? now : each));
    return { status: 201, body: { version: summary.version } };
  }

  switch (method) {
    case "GET": {
      return draft === undefined ? noDraft : { status: 200, body: draft };
    }
    case "POST": {
      const latest = versions.at(-1);
      if (draft !== undefined) {
        return { status: 409, body: { error: "DraftExists", id } };
      }
      if (latest === undefined) {
        return noRecipe;
      }
      const begun = draftOf({
        recipe: { ...latest.answer.recipe, version: latest.summary.version + 1 },
        revision: nextRevision(state, id),
        savedBy: by,
        savedAt: state.now,
        basedOn: latest.summary.version,
      });
      state.drafts.set(id, begun);
      return { status: 201, body: begun };
    }
    case "PUT": {
      const sent = readSave(body);
      if (Option.isNone(sent) || sent.value.recipe.id !== id) {
        return badRequest;
      }
      if (draft === undefined) {
        return noDraft;
      }
      if (draft.revision !== sent.value.revision) {
        return changed(draft);
      }
      const saved = draftOf({
        ...draft,
        // The number it would be published as, whatever was sent.
        recipe: { ...sent.value.recipe, version: (draft.basedOn ?? 0) + 1 },
        revision: nextRevision(state, id),
        savedBy: by,
        savedAt: state.now,
      });
      state.drafts.set(id, saved);
      return { status: 200, body: { revision: saved.revision, savedAt: saved.savedAt } };
    }
    case "DELETE": {
      // As the engine reads a search: `revision` once, and no other name.
      const given = [...search];
      const text = given.length === 1 && given[0]?.[0] === "revision" ? given[0][1] : "";
      const revision = readRevision(/^[0-9]{1,15}$/u.test(text) ? Number(text) : text);
      if (Option.isNone(revision)) {
        return badRequest;
      }
      if (draft === undefined) {
        return noDraft;
      }
      if (draft.revision !== revision.value) {
        return changed(draft);
      }
      state.drafts.delete(id);
      return { status: 204, body: null };
    }
    default: {
      return missing;
    }
  }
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
        return HttpClientResponse.fromWeb(
          request,
          // An answer with no body, as a discard's: `Response.json` would send "null".
          body === null ? new Response(null, { status }) : Response.json(body, { status }),
        );
      }),
    ),
  );
