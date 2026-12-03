import { describe, expect, it } from "@effect/vitest";
import { Result, Schema } from "effect";
import {
  AcknowledgedResponse,
  AcknowledgeRequest,
  ApproveRequest,
  AttentionResponse,
  BlockCatalog,
  CountsQuery,
  CountsResponse,
  CreateRequest,
  DiscardDraftQuery,
  Draft,
  DraftSaved,
  EventResponse,
  EventsQuery,
  EventsResponse,
  IndexedState,
  isPublished,
  ListRunsQuery,
  maxPageSize,
  Me,
  Published,
  PublishedRecipeSummary,
  PublishRequest,
  RecipeResponse,
  RecipesResponse,
  RecipeWithBlocks,
  Refusal,
  RunResponse,
  RunsPage,
  SaveDraftRequest,
  StartedResponse,
  StartRequest,
  ValidationStage,
  VersionsResponse,
} from "./index";

// One fixed document per Schema of the API, decoded with unknown fields rejected and sent back
// through JSON text. A generated value follows its Schema, so it cannot see a field that a
// change removed (quality rails, "Property tests"); these can.

const strict = { onExcessProperty: "error" } as const;
type AnySchema = Schema.Codec<unknown, unknown>;
type Document = { readonly [key: string]: Schema.Json };

const accepts = (schema: AnySchema, value: unknown): boolean =>
  Result.isSuccess(Schema.decodeUnknownResult(schema, strict)(value));

/** Decodes the document, and holds what it encodes to, after a trip through JSON text, to it. */
const roundTrips = (schema: AnySchema, document: Document): void => {
  const codec = Schema.toCodecJson(schema);
  const decoded = Schema.decodeSync(codec, strict)(document);
  const text = JSON.stringify(Schema.encodeSync(codec)(decoded));
  expect(JSON.parse(text)).toEqual(document);
};

const without = (document: Document, field: string): Document =>
  Object.fromEntries(Object.entries(document).filter(([key]) => key !== field));

const ada = "ada@example.com";
const at = 1_795_000_000_000;
const recipe = { id: "restore-drill", version: 3 };
const acknowledged = { by: ada, at: at + 9000, note: "Deleted the temporary database by hand." };

const started = { recipe, startedAt: at, startedBy: ada };
const runningRun = { runId: "01KB8RUN", ...started, state: "Running" };
const waitingRun = {
  runId: "01KB7RUN",
  ...started,
  state: "WaitingForApproval",
  waitingSince: at + 2000,
};
// A run from before the engine recorded who started it.
const endedRun = {
  runId: "01KB5RUN",
  ...started,
  startedBy: null,
  state: "Failed",
  endedAt: at + 4000,
};
const flaggedRun = {
  runId: "01KB4RUN",
  ...started,
  state: "NeedsAttention",
  endedAt: at + 4000,
  acknowledged: null,
};
const oldRun = { ...flaggedRun, runId: "01KB6RUN", acknowledged };
const everyRun = [runningRun, waitingRun, endedRun, flaggedRun, oldRun];

const event = {
  _tag: "RunStarted",
  eventSchemaVersion: 1,
  runId: "01KB7RUN",
  seq: 0,
  at,
  recipe,
  inputs: {},
  by: ada,
};

const block = {
  id: "d1.exportDatabase",
  version: 1,
  title: "Export a database",
  kind: "Action",
  inputs: { database: { _tag: "Required", type: { _tag: "Resource", kind: "cloudflare.d1" } } },
  outputs: { rows: { _tag: "Integer" } },
  effects: [{ _tag: "Reads", input: "database" }],
  undo: { _tag: "NothingToUndo" },
  draws: {},
  rerun: "SafeWithIdempotencyKey",
};
const document = {
  format: 1,
  id: "restore-drill",
  version: 3,
  title: "Restore drill",
  description: "Restores the latest export and compares it.",
  start: "export",
  inputs: { production: { type: { _tag: "Resource", kind: "cloudflare.d1" } } },
  nodes: [
    {
      _tag: "Step",
      id: "export",
      block: "d1.exportDatabase",
      version: 1,
      inputs: { database: { _tag: "RecipeInput", name: "production" } },
    },
  ],
  edges: [],
  finally: [],
  invariants: [],
};
const summary = {
  _tag: "Published",
  id: "restore-drill",
  version: 3,
  fileConflict: false,
  title: "Restore drill",
  description: "Restores the latest export and compares it.",
  inputs: { production: { type: { _tag: "Resource", kind: "cloudflare.d1" } } },
  runnable: true,
  runs: 12,
  lastRun: oldRun,
  lastSucceededAt: at - 90_000,
};
const neverRun = { ...summary, runnable: false, runs: 0, lastRun: null, lastSucceededAt: null };
const draftSaved = { revision: 7, savedBy: ada, savedAt: at + 500 };
const withDraft = {
  ...summary,
  _tag: "PublishedWithDraft",
  fileConflict: true,
  draft: { ...draftSaved, basedOn: 3 },
};
const draftOnly = {
  _tag: "DraftOnly",
  id: "rotate-keys",
  title: "Rotate keys",
  description: "Rotate keys",
  inputs: {},
  draft: draftSaved,
};
const draft = { recipe: document, ...draftSaved, basedOn: 3 };

const counts = {
  Running: 2,
  WaitingForApproval: 1,
  Succeeded: 40,
  Failed: 3,
  Cancelled: 0,
  NeedsAttention: 1,
};

/** Each Schema, a document that uses everything it has, and the fields that may be left out. */
const cases: ReadonlyArray<{
  readonly name: string;
  readonly schema: AnySchema;
  readonly documents: ReadonlyArray<Document>;
  readonly optional?: ReadonlyArray<string>;
}> = [
  {
    name: "Me",
    schema: Me,
    documents: [
      { actor: ada, kind: "Person", own: [] },
      {
        actor: "service:8f2c.access",
        kind: "ServiceToken",
        own: [
          { kind: "cloudflare.d1.database", id: "9d2b61f4-7c0a-4e15", stage: "production" },
          { kind: "cloudflare.r2.bucket", id: "aemeth-staging-archive", stage: "staging" },
          { kind: "cloudflare.worker", id: "aemeth-engine-test_ada", stage: "test_ada" },
        ],
      },
    ],
  },
  {
    name: "ListRunsQuery",
    schema: ListRunsQuery,
    documents: [
      { state: "Failed", recipe: "restore-drill", id: "7RUN", before: "1795:01KB7RUN", limit: 50 },
    ],
    optional: ["state", "recipe", "id", "before", "limit"],
  },
  { name: "RunsPage", schema: RunsPage, documents: [{ runs: everyRun, next: "x" }] },
  { name: "RunsPage, the last", schema: RunsPage, documents: [{ runs: [], next: null }] },
  {
    name: "CountsQuery",
    schema: CountsQuery,
    documents: [{ recipe: "restore-drill" }],
    optional: ["recipe"],
  },
  { name: "CountsResponse", schema: CountsResponse, documents: [{ counts }] },
  {
    name: "AttentionResponse",
    schema: AttentionResponse,
    documents: [{ runs: [waitingRun], more: false }],
  },
  { name: "AcknowledgeRequest", schema: AcknowledgeRequest, documents: [{ note: "Looked." }] },
  { name: "AcknowledgedResponse", schema: AcknowledgedResponse, documents: [{ acknowledged }] },
  {
    name: "StartRequest",
    schema: StartRequest,
    documents: [
      { recipe: "restore-drill", version: 3, inputs: { production: { kind: "d1", id: "6b" } } },
    ],
    optional: ["version", "inputs"],
  },
  { name: "StartedResponse", schema: StartedResponse, documents: [{ runId: "01KB7RUN" }] },
  {
    name: "ApproveRequest",
    schema: ApproveRequest,
    documents: [{ outputs: { approvedStacks: [{ kind: "alchemy.stack", id: "pr-12" }] } }],
    optional: ["outputs"],
  },
  {
    name: "RunResponse",
    schema: RunResponse,
    documents: [{ runId: "01KB7RUN", state: { _tag: "NotStarted" } }],
  },
  { name: "EventsQuery", schema: EventsQuery, documents: [{ after: 12 }], optional: ["after"] },
  { name: "EventsResponse", schema: EventsResponse, documents: [{ events: [event] }] },
  { name: "EventResponse", schema: EventResponse, documents: [{ event }] },
  {
    name: "RecipesResponse",
    schema: RecipesResponse,
    documents: [{ recipes: [summary, neverRun, withDraft, draftOnly] }],
  },
  {
    name: "BlockCatalog",
    schema: BlockCatalog,
    documents: [{ blocks: [{ spec: block, implemented: true }] }],
  },
  {
    name: "VersionsResponse",
    schema: VersionsResponse,
    documents: [
      {
        versions: [
          { version: 3, publishedBy: ada, publishedAt: at },
          { version: 2, publishedBy: "service:8f2c.access", publishedAt: at - 9000 },
        ],
      },
    ],
  },
  { name: "Draft", schema: Draft, documents: [draft, { ...draft, basedOn: null }] },
  {
    name: "CreateRequest",
    schema: CreateRequest,
    documents: [{ id: "rotate-keys", title: "Rotate keys" }],
  },
  {
    name: "SaveDraftRequest",
    schema: SaveDraftRequest,
    documents: [{ recipe: document, revision: 7 }],
  },
  { name: "DraftSaved", schema: DraftSaved, documents: [{ revision: 8, savedAt: at }] },
  { name: "DiscardDraftQuery", schema: DiscardDraftQuery, documents: [{ revision: 7 }] },
  { name: "PublishRequest", schema: PublishRequest, documents: [{ revision: 7 }] },
  { name: "Published", schema: Published, documents: [{ version: 4 }] },
  {
    name: "RecipeWithBlocks",
    schema: RecipeWithBlocks,
    documents: [{ recipe: document, blocks: [block] }],
  },
  {
    name: "RecipeResponse",
    schema: RecipeResponse,
    documents: [{ recipe: document, blocks: [block], runnable: true }],
  },
];

describe("the API's Schemas", () => {
  describe.each(cases)("$name", ({ documents, optional = [], schema }) => {
    it("decodes its document and gives back every field, through JSON text", () => {
      for (const fixed of documents) {
        roundTrips(schema, fixed);
      }
    });

    it("needs every field but those that may be left out, and takes no other", () => {
      for (const fixed of documents) {
        for (const field of Object.keys(fixed)) {
          expect([field, accepts(schema, without(fixed, field))]).toEqual([
            field,
            optional.includes(field),
          ]);
        }
        expect(accepts(schema, { ...fixed, extra: 1 })).toBe(false);
      }
    });
  });

  const page = (run: Document) => ({ runs: [run], next: null });

  it("holds a run's row to the fields its state has, and to no other", () => {
    for (const run of everyRun) {
      for (const field of Object.keys(run)) {
        expect([run.state, field, accepts(RunsPage, page(without(run, field)))]).toEqual([
          run.state,
          field,
          false,
        ]);
      }
      expect(accepts(RunsPage, page({ ...run, extra: 1 }))).toBe(false);
    }
    // A field of another state is no field of this one.
    expect(accepts(RunsPage, page({ ...runningRun, waitingSince: at }))).toBe(false);
    expect(accepts(RunsPage, page({ ...runningRun, endedAt: at }))).toBe(false);
    expect(accepts(RunsPage, page({ ...runningRun, acknowledged: null }))).toBe(false);
    expect(accepts(RunsPage, page({ ...waitingRun, endedAt: at }))).toBe(false);
    expect(accepts(RunsPage, page({ ...waitingRun, acknowledged }))).toBe(false);
    expect(accepts(RunsPage, page({ ...endedRun, waitingSince: at }))).toBe(false);
    expect(accepts(RunsPage, page({ ...endedRun, acknowledged }))).toBe(false);
    expect(accepts(RunsPage, page({ ...flaggedRun, waitingSince: at }))).toBe(false);
    // Each of the three plain endings is a state of the ended row, and of no other row.
    for (const state of ["Succeeded", "Failed", "Cancelled"]) {
      expect([state, accepts(RunsPage, page({ ...endedRun, state }))]).toEqual([state, true]);
      expect([state, accepts(RunsPage, page({ ...waitingRun, state }))]).toEqual([state, false]);
      expect([state, accepts(RunsPage, page({ ...flaggedRun, state }))]).toEqual([state, false]);
    }
    expect(accepts(RunsPage, page({ ...endedRun, state: "Running" }))).toBe(false);
    expect(accepts(RunsPage, page({ ...endedRun, state: "NeedsAttention" }))).toBe(false);
    expect(accepts(RunsPage, page({ ...endedRun, state: "Compensating" }))).toBe(false);
  });

  it("holds a row's values to what they are", () => {
    expect(accepts(RunsPage, page({ ...runningRun, startedBy: " " }))).toBe(false);
    expect(accepts(RunsPage, page({ ...runningRun, startedAt: -1 }))).toBe(false);
    expect(accepts(RunsPage, page({ ...runningRun, runId: "not a run" }))).toBe(false);
    expect(accepts(RunsPage, page({ ...runningRun, recipe: { id: "restore-drill" } }))).toBe(false);
    expect(accepts(RunsPage, page({ ...waitingRun, waitingSince: 0.5 }))).toBe(false);
    expect(accepts(RunsPage, page({ ...waitingRun, waitingSince: null }))).toBe(false);
    expect(accepts(RunsPage, page({ ...endedRun, endedAt: "soon" }))).toBe(false);
    expect(accepts(RunsPage, page({ ...endedRun, endedAt: null }))).toBe(false);
    expect(accepts(RunsPage, page({ ...flaggedRun, endedAt: null }))).toBe(false);
    expect(accepts(RunsPage, page({ ...flaggedRun, acknowledged: { by: ada } }))).toBe(false);
  });

  it("holds an acknowledgment to who, when and a note that says something", () => {
    for (const field of Object.keys(acknowledged)) {
      expect([
        field,
        accepts(AcknowledgedResponse, { acknowledged: without(acknowledged, field) }),
      ]).toEqual([field, false]);
    }
    expect(accepts(AcknowledgedResponse, { acknowledged: { ...acknowledged, x: 1 } })).toBe(false);
    expect(accepts(AcknowledgedResponse, { acknowledged: { ...acknowledged, by: "" } })).toBe(
      false,
    );
    expect(accepts(AcknowledgeRequest, { note: " \n" })).toBe(false);
    expect(accepts(AcknowledgeRequest, { note: "" })).toBe(false);
    expect(accepts(AcknowledgeRequest, { note: "a".repeat(2000) })).toBe(true);
    expect(accepts(AcknowledgeRequest, { note: "a".repeat(2001) })).toBe(false);
  });

  it("names the six states the index holds, and counts every one", () => {
    expect(IndexedState.literals).toEqual([
      "Running",
      "WaitingForApproval",
      "Succeeded",
      "Failed",
      "Cancelled",
      "NeedsAttention",
    ]);
    for (const state of IndexedState.literals) {
      expect([state, accepts(CountsResponse, { counts: without(counts, state) })]).toEqual([
        state,
        false,
      ]);
      expect([state, accepts(CountsResponse, { counts: { ...counts, [state]: -1 } })]).toEqual([
        state,
        false,
      ]);
      expect([state, accepts(CountsResponse, { counts: { ...counts, [state]: 0.5 } })]).toEqual([
        state,
        false,
      ]);
    }
    expect(accepts(CountsResponse, { counts: { ...counts, Compensating: 1 } })).toBe(false);
    expect(accepts(CountsResponse, { counts: { ...counts, Running: 1e9 } })).toBe(true);
    expect(accepts(CountsResponse, { counts: { ...counts, Running: 1e9 + 1 } })).toBe(false);
  });

  it("bounds a list's search", () => {
    expect(maxPageSize).toBe(100);
    expect(accepts(ListRunsQuery, { limit: 1 })).toBe(true);
    expect(accepts(ListRunsQuery, { limit: 100 })).toBe(true);
    expect(accepts(ListRunsQuery, { limit: 0 })).toBe(false);
    expect(accepts(ListRunsQuery, { limit: 101 })).toBe(false);
    expect(accepts(ListRunsQuery, { limit: 1.5 })).toBe(false);
    expect(accepts(ListRunsQuery, { state: "Compensating" })).toBe(false);
    expect(accepts(ListRunsQuery, { recipe: "Not A Recipe" })).toBe(false);
    // Part of a run's id: its letters, digits, `-` and `_`, from anywhere in it.
    expect(accepts(ListRunsQuery, { id: "-_aZ9" })).toBe(true);
    expect(accepts(ListRunsQuery, { id: "" })).toBe(false);
    expect(accepts(ListRunsQuery, { id: "a b" })).toBe(false);
    expect(accepts(ListRunsQuery, { id: "a%" })).toBe(false);
    expect(accepts(ListRunsQuery, { id: "a\nb" })).toBe(false);
    expect(accepts(ListRunsQuery, { id: "a".repeat(64) })).toBe(true);
    expect(accepts(ListRunsQuery, { id: "a".repeat(65) })).toBe(false);
    expect(accepts(ListRunsQuery, { before: "" })).toBe(false);
    expect(accepts(ListRunsQuery, { before: "a".repeat(128) })).toBe(true);
    expect(accepts(ListRunsQuery, { before: "a".repeat(129) })).toBe(false);
    expect(accepts(EventsQuery, { after: 0 })).toBe(true);
    expect(accepts(EventsQuery, { after: -1 })).toBe(false);
  });

  it("holds a recipe in the list to its fields", () => {
    for (const fixed of [summary, neverRun, withDraft, draftOnly]) {
      for (const field of Object.keys(fixed)) {
        expect([field, accepts(RecipesResponse, { recipes: [without(fixed, field)] })]).toEqual([
          field,
          false,
        ]);
      }
      expect(accepts(RecipesResponse, { recipes: [{ ...fixed, extra: 1 }] })).toBe(false);
    }
    const listed = (change: Document) => ({ recipes: [{ ...summary, ...change }] });
    expect(accepts(RecipesResponse, listed({ runs: -1 }))).toBe(false);
    expect(accepts(RecipesResponse, listed({ runs: 0.5 }))).toBe(false);
    expect(accepts(RecipesResponse, listed({ runs: 1e9 }))).toBe(true);
    expect(accepts(RecipesResponse, listed({ runs: 1e9 + 1 }))).toBe(false);
    expect(accepts(RecipesResponse, listed({ lastSucceededAt: -1 }))).toBe(false);
    expect(accepts(RecipesResponse, listed({ title: " " }))).toBe(false);
    expect(accepts(RecipesResponse, listed({ fileConflict: "no" }))).toBe(false);
  });

  // M4 decision 20: a recipe with neither a version nor a draft cannot be written, and only one
  // with a version has a version's number, can be started and has runs.
  it("holds a recipe in the list to one of three cases", () => {
    const one = (recipe: Document) => accepts(RecipesResponse, { recipes: [recipe] });
    expect(one({ ...summary, _tag: "Unpublished" })).toBe(false);
    expect(one({ ...summary, draft: withDraft.draft })).toBe(false);
    expect(one({ ...withDraft, _tag: "Published" })).toBe(false);
    const ofAVersion = { version: 3, fileConflict: false, runnable: true, runs: 12, lastRun: null };
    for (const [field, value] of Object.entries(ofAVersion)) {
      expect([field, one({ ...draftOnly, [field]: value })]).toEqual([field, false]);
    }
    // A draft of a recipe never published is based on no version, and does not name one.
    expect(one({ ...draftOnly, draft: withDraft.draft })).toBe(false);
    expect(one({ ...withDraft, draft: { ...withDraft.draft, basedOn: null } })).toBe(true);
    expect(one({ ...withDraft, draft: draftSaved })).toBe(false);
    for (const field of Object.keys(draftSaved)) {
      expect([field, one({ ...draftOnly, draft: without(draftSaved, field) })]).toEqual([
        field,
        false,
      ]);
      expect([field, one({ ...withDraft, draft: without(withDraft.draft, field) })]).toEqual([
        field,
        false,
      ]);
    }
    expect(one({ ...withDraft, draft: { ...withDraft.draft, extra: 1 } })).toBe(false);
  });

  it("tells a recipe that has a published version from one that is only a draft", () => {
    const { recipes } = Schema.decodeUnknownSync(RecipesResponse)({
      recipes: [summary, withDraft, draftOnly],
    });
    expect(recipes.map((recipe) => [recipe._tag, isPublished(recipe)])).toEqual([
      ["Published", true],
      ["PublishedWithDraft", true],
      ["DraftOnly", false],
    ]);
    expect(
      [summary, withDraft, draftOnly].map((each) => accepts(PublishedRecipeSummary, each)),
    ).toEqual([true, true, false]);
    roundTrips(PublishedRecipeSummary, withDraft);
  });

  it("holds a revision, a version and a new recipe's id and title to what they are", () => {
    const saving = (revision: Schema.Json) => accepts(PublishRequest, { revision });
    expect([0, 1e9, -1, 0.5, 1e9 + 1, "7"].map(saving)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(accepts(DiscardDraftQuery, { revision: -1 })).toBe(false);
    expect(accepts(SaveDraftRequest, { recipe: document, revision: -1 })).toBe(false);
    expect(accepts(SaveDraftRequest, { recipe: { ...document, extra: 1 }, revision: 7 })).toBe(
      false,
    );
    expect(accepts(DraftSaved, { revision: 8, savedAt: -1 })).toBe(false);
    expect(accepts(Published, { version: 0 })).toBe(false);
    expect(accepts(StartRequest, { recipe: "restore-drill", version: 0 })).toBe(false);
    expect(accepts(Draft, { ...draft, basedOn: 0 })).toBe(false);
    expect(accepts(Draft, { ...draft, savedBy: " " })).toBe(false);
    expect(accepts(CreateRequest, { id: "Rotate Keys", title: "Rotate keys" })).toBe(false);
    expect(accepts(CreateRequest, { id: "rotate-keys", title: " " })).toBe(false);
    expect(accepts(VersionsResponse, { versions: [{ version: 3, publishedBy: ada }] })).toBe(false);
    expect(
      accepts(VersionsResponse, {
        versions: [{ version: 3, publishedBy: ada, publishedAt: at, extra: 1 }],
      }),
    ).toBe(false);
    expect(accepts(BlockCatalog, { blocks: [{ spec: block }] })).toBe(false);
    expect(accepts(BlockCatalog, { blocks: [{ spec: block, implemented: true, extra: 1 }] })).toBe(
      false,
    );
  });

  it("names the validator's stages in the order they run", () => {
    expect(ValidationStage.literals).toEqual([
      "Decode",
      "Size",
      "Structure",
      "Cycle",
      "Wiring",
      "TooManyPaths",
      "Invariants",
    ]);
  });

  it("who is asking is a person or a service token", () => {
    expect(accepts(Me, { actor: ada, kind: "Robot", own: [] })).toBe(false);
    expect(accepts(Me, { actor: " ", kind: "Person", own: [] })).toBe(false);
  });

  it("names Aemeth's own resources by a resource's kind and id, and a stage's name", () => {
    const index = { kind: "cloudflare.d1.database", id: "9d2b61f4", stage: "staging" };
    const owning = (change: Document) => ({
      actor: ada,
      kind: "Person",
      own: [{ ...index, ...change }],
    });
    expect(accepts(Me, owning({}))).toBe(true);
    expect(accepts(Me, owning({ kind: "database" }))).toBe(false);
    expect(accepts(Me, owning({ id: "" }))).toBe(false);
    expect(accepts(Me, owning({ id: "x" }))).toBe(true);
    expect(accepts(Me, owning({ stage: "pr-12" }))).toBe(true);
    for (const stage of ["", "Staging", "1staging", "stag ing", "staging.", " staging"]) {
      expect([stage, accepts(Me, owning({ stage }))]).toEqual([stage, false]);
    }
    expect(accepts(Me, owning({ stage: `s${"x".repeat(62)}` }))).toBe(true);
    expect(accepts(Me, owning({ stage: `s${"x".repeat(63)}` }))).toBe(false);
    expect(accepts(Me, { actor: ada, kind: "Person" })).toBe(false);
  });
});

const rejected = {
  _tag: "EventRejected",
  reason: "RunAlreadyEnded",
  state: "Failed",
  event: "CancellationRequested",
  seq: 9,
};

const refusals: ReadonlyArray<Document> = [
  { error: "NoIdentity" },
  { error: "NotFound" },
  { error: "BadRequest" },
  { error: "ActorRefused" },
  { error: "RunNotFound", runId: "01KB7RUN" },
  { error: "RunRefused", reason: "RecipeNotFound", detail: '"nope"' },
  { error: "RunRefused", reason: "RecipeInvalid", detail: "{}" },
  { error: "RunRefused", reason: "InputsInvalid", detail: "[]" },
  { error: "RunRefused", reason: "VersionChanged", latest: 4 },
  { error: "EventRejected", rejected },
  { error: "ApprovalRefused", reason: "NotAGate", step: "export" },
  { error: "ApprovalRefused", reason: "OutputsDoNotFit", step: "ok" },
  { error: "ApprovalRefused", reason: "AlreadyAnswered", step: "ok" },
  { error: "ApprovalRefused", reason: "NotAmongShown", step: "ok" },
  { error: "AcknowledgmentRefused", reason: "NotNeedsAttention" },
  { error: "IndexUnavailable" },
  { error: "RecipeNotFound", id: "nope" },
  { error: "VersionNotFound", id: "restore-drill", version: 9 },
  { error: "RecipeExists", id: "restore-drill" },
  { error: "NoDraft", id: "restore-drill" },
  { error: "DraftExists", id: "restore-drill" },
  { error: "DraftChanged", revision: 8, savedBy: ada },
  { error: "VersionChanged", latest: 4 },
  { error: "PublishRefused", stage: "Invariants", detail: "{}" },
];

describe("Refusal", () => {
  // M4 decision 6: a start refused for its version says the latest, and nothing else does.
  it("says the latest version only of a start refused for its version", () => {
    expect(accepts(Refusal, { error: "RunRefused", reason: "VersionChanged", detail: "4" })).toBe(
      false,
    );
    expect(accepts(Refusal, { error: "RunRefused", reason: "RecipeInvalid", latest: 4 })).toBe(
      false,
    );
    expect(accepts(Refusal, { error: "RunRefused", reason: "VersionChanged", latest: 0 })).toBe(
      false,
    );
    expect(accepts(Refusal, { error: "VersionChanged", latest: 0 })).toBe(false);
    expect(accepts(Refusal, { error: "DraftChanged", revision: -1, savedBy: ada })).toBe(false);
    expect(accepts(Refusal, { error: "DraftChanged", revision: 8, savedBy: " " })).toBe(false);
    expect(accepts(Refusal, { error: "RecipeExists", id: "Not An Id" })).toBe(false);
    expect(accepts(Refusal, { error: "VersionNotFound", id: "restore-drill", version: 0 })).toBe(
      false,
    );
  });

  it.each(refusals)("decodes $error $reason and gives back every field", (refusal) => {
    roundTrips(Refusal, refusal);
  });

  it.each(refusals)("needs every field of $error $reason, and takes no other", (refusal) => {
    for (const field of Object.keys(refusal)) {
      expect([field, accepts(Refusal, without(refusal, field))]).toEqual([field, false]);
    }
    expect(accepts(Refusal, { ...refusal, extra: 1 })).toBe(false);
  });

  it("has a document here for every way of saying no", () => {
    expect(new Set(refusals.map((refusal) => refusal["error"]))).toEqual(
      new Set(Refusal.members.map((member) => member.fields.error.literal)),
    );
  });

  it("takes no reason it does not know", () => {
    expect(accepts(Refusal, { error: "Unreachable" })).toBe(false);
    expect(accepts(Refusal, { error: "RunRefused", reason: "Tired", detail: "" })).toBe(false);
    expect(accepts(Refusal, { error: "ApprovalRefused", reason: "Tired", step: "ok" })).toBe(false);
    expect(accepts(Refusal, { error: "AcknowledgmentRefused", reason: "Tired" })).toBe(false);
    expect(accepts(Refusal, { error: "PublishRefused", stage: "Tired", detail: "{}" })).toBe(false);
    expect(accepts(Refusal, { error: "EventRejected", rejected: { ...rejected, seq: -1 } })).toBe(
      false,
    );
  });
});
