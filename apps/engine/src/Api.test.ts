import type { Recipe } from "@aemeth/core";
import {
  AcknowledgedResponse,
  AttentionResponse,
  CountsResponse,
  EventsResponse,
  Me,
  OwnResource,
  RecipeResponse,
  RecipesResponse,
  RecipeWithBlocks,
  RunId,
  RunsPage,
} from "@aemeth/core";
import { database, edge, failed, fromRecipe, list, recipe, step } from "@aemeth/core/testing";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Option, Schema } from "effect";
import { TestClock } from "effect/testing";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import { api, Caller } from "./Api";
import { Own } from "./services";
import { failWith, finished, fitting, indexed, settle, waiting, withEngine } from "./testing/kit";
import type { Kit } from "./testing/kit";

const ada = "ada@example.com";
const ci = "service:8f2c.access";

/** `a` reads a database the run is given → gate `ok` → `b`. */
const gated: Recipe = recipe({
  id: "gated",
  start: "a",
  inputs: { target: { type: database } },
  nodes: [
    step("a", "t.export", { database: fromRecipe("target") }),
    step("ok", "t.gate"),
    step("b", "t.act"),
  ],
  edges: [
    edge("a", "Succeeded", "ok"),
    edge("ok", "Approved", "b"),
    edge("ok", "Denied", failed("Run")),
  ],
});

const target = { kind: "test.database", id: "db-1" };
const decodeEvents = Schema.decodeUnknownEffect(EventsResponse);

type Answer = { readonly status: number; readonly body: any };

/** One request to the API, as Access would hand it over: with the caller it named, or none. */
const call = (
  method: string,
  path: string,
  options: {
    readonly as?: string | undefined;
    readonly body?: unknown;
    readonly text?: string;
    readonly own?: ReadonlyArray<OwnResource>;
  } = {},
) =>
  Effect.gen(function* () {
    const text =
      options.text ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
    const request = HttpServerRequest.fromWeb(
      new Request(`https://engine.example${path}`, {
        method,
        body: text ?? null,
      }),
    );
    const response = yield* api.pipe(
      Effect.provideService(HttpServerRequest.HttpServerRequest, request),
      Effect.provideService(
        Caller,
        Caller.of({ identity: Effect.succeed(Option.fromUndefinedOr(options.as)) }),
      ),
      Effect.provideService(Own, Own.of({ resources: options.own ?? [] })),
    );
    const web = HttpServerResponse.toWeb(response);
    const answer: Answer = {
      status: web.status,
      body: yield* Effect.promise(() => web.json()),
    };
    return answer;
  });

const started = (kit: Kit) =>
  Effect.gen(function* () {
    kit.recipes.set(gated.id, gated);
    const answer = yield* call("POST", "/api/runs", {
      as: ada,
      body: { recipe: "gated", inputs: { target } },
    });
    expect(answer.status).toBe(201);
    return yield* Effect.orDie(Schema.decodeUnknownEffect(RunId)(answer.body.runId));
  });

describe("the API", () => {
  it.effect("refuses a request with no identity, whatever it asks for", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        kit.recipes.set(gated.id, gated);
        const requests = [
          ["POST", "/api/runs"],
          ["GET", "/api/runs/abc"],
          ["GET", "/api/runs/abc/events"],
          ["POST", "/api/runs/abc/cancel"],
          ["POST", "/api/runs/abc/gates/ok/approve"],
          ["GET", "/api/nothing"],
          ["GET", "/api/me"],
          ["GET", "/api/runs"],
          ["GET", "/api/recipes"],
        ] as const;
        for (const [method, path] of requests) {
          const answer = yield* call(method, path, {
            body: method === "POST" ? { recipe: "gated", inputs: { target } } : undefined,
          });
          expect([method, path, answer.status, answer.body]).toEqual([
            method,
            path,
            403,
            { error: "NoIdentity" },
          ]);
        }
        expect(kit.index.size).toBe(0);
        expect(kit.executions).toEqual([]);
      }),
    ),
  );

  it.effect("starts a run, and shows its state and its log", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const runId = yield* started(kit);
        const events = yield* waiting(runId);

        const run = yield* call("GET", `/api/runs/${runId}`, { as: ci });
        expect(run.status).toBe(200);
        expect(run.body.runId).toBe(runId);
        expect(run.body.state._tag).toBe("WaitingForApproval");

        const listed = yield* call("GET", `/api/runs/${runId}/events`, { as: ci });
        expect(listed.status).toBe(200);
        expect(yield* Effect.orDie(decodeEvents(listed.body))).toEqual({ events });
        expect(listed.body.events[0]).toMatchObject({ _tag: "RunStarted", inputs: { target } });
      }),
    ),
  );

  it.effect("records who approved a gate, and lets the run go on", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const runId = yield* started(kit);
        yield* waiting(runId);

        const approved = yield* call("POST", `/api/runs/${runId}/gates/ok/approve`, { as: ci });
        expect(approved.status).toBe(200);
        expect(approved.body.event).toMatchObject({ _tag: "ApprovalGranted", step: "ok", by: ci });

        const events = yield* finished(runId);
        expect(events.find((event) => event._tag === "ApprovalGranted")).toMatchObject({ by: ci });
        const run = yield* call("GET", `/api/runs/${runId}`, { as: ada });
        expect(run.body.state._tag).toBe("Succeeded");

        // The same answer again is the first one; someone else's is refused, and so is any
        // answer to a step that is not a gate.
        const again = yield* call("POST", `/api/runs/${runId}/gates/ok/approve`, { as: ci });
        expect([again.status, again.body.event.seq]).toEqual([200, approved.body.event.seq]);
        const other = yield* call("POST", `/api/runs/${runId}/gates/ok/approve`, { as: ada });
        expect([other.status, other.body]).toEqual([
          409,
          { error: "ApprovalRefused", reason: "AlreadyAnswered", step: "ok" },
        ]);
        const notGate = yield* call("POST", `/api/runs/${runId}/gates/a/approve`, { as: ada });
        expect([notGate.status, notGate.body.reason]).toEqual([404, "NotAGate"]);
        const extra = yield* call("POST", `/api/runs/${runId}/gates/ok/approve`, {
          as: ci,
          body: { outputs: { more: 1 } },
        });
        expect([extra.status, extra.body.reason]).toEqual([422, "OutputsDoNotFit"]);
      }),
    ),
  );

  it.effect("records who denied a gate and who cancelled", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const first = yield* started(kit);
        yield* waiting(first);
        const denied = yield* call("POST", `/api/runs/${first}/gates/ok/deny`, { as: ada });
        expect([denied.status, denied.body.event._tag, denied.body.event.by]).toEqual([
          200,
          "ApprovalDenied",
          ada,
        ]);
        yield* finished(first);
        // A run that is over takes nothing more.
        const late = yield* call("POST", `/api/runs/${first}/cancel`, { as: ada });
        expect([late.status, late.body.error, late.body.rejected.state]).toEqual([
          409,
          "EventRejected",
          "Failed",
        ]);

        const second = yield* started(kit);
        yield* waiting(second);
        const cancelled = yield* call("POST", `/api/runs/${second}/cancel`, { as: ci });
        expect([cancelled.status, cancelled.body.event._tag, cancelled.body.event.by]).toEqual([
          200,
          "CancellationRequested",
          ci,
        ]);
        const events = yield* finished(second);
        expect(events.at(-1)?._tag).toBe("RunCancelled");
      }),
    ),
  );

  it.effect("refuses a run it cannot start, and says why", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        kit.recipes.set(gated.id, gated);
        const unknown = yield* call("POST", "/api/runs", { as: ada, body: { recipe: "nope" } });
        expect([unknown.status, unknown.body.reason]).toEqual([404, "RecipeNotFound"]);
        const noInputs = yield* call("POST", "/api/runs", { as: ada, body: { recipe: "gated" } });
        expect([noInputs.status, noInputs.body.error, noInputs.body.reason]).toEqual([
          422,
          "RunRefused",
          "InputsInvalid",
        ]);
        // M4 decision 6: a version that is not the one the engine would start is refused, with
        // the one it would; the right one and a recipe that is not there go on to the engine.
        const start = (body: { readonly recipe: string; readonly version: number }) =>
          call("POST", "/api/runs", { as: ada, body });
        const stale = yield* start({ recipe: "gated", version: gated.version + 1 });
        expect([stale.status, stale.body]).toEqual([
          409,
          { error: "RunRefused", reason: "VersionChanged", latest: gated.version },
        ]);
        const current = yield* start({ recipe: "gated", version: gated.version });
        expect([current.status, current.body.reason]).toEqual([422, "InputsInvalid"]);
        const missing = yield* start({ recipe: "nope", version: 1 });
        expect([missing.status, missing.body.reason]).toEqual([404, "RecipeNotFound"]);
        const bodies = ["{", "[]", '{"recipe": 1}', '{"recipe": "gated", "extra": true}'];
        for (const text of bodies) {
          const answer = yield* call("POST", "/api/runs", { as: ada, text });
          expect([text, answer.status, answer.body]).toEqual([text, 400, { error: "BadRequest" }]);
        }
        expect(kit.index.size).toBe(0);
      }),
    ),
  );

  it.effect("knows nothing of a run that was never started, or of any other path", () =>
    withEngine(() =>
      Effect.gen(function* () {
        const missing = yield* call("GET", "/api/runs/00000000000000000000000000", { as: ada });
        expect([missing.status, missing.body.error]).toEqual([404, "RunNotFound"]);
        const requests = [
          ["GET", "/api"],
          ["GET", "/runs/00000000000000000000000000"],
          ["POST", "/runs"],
          ["GET", "/api/nothing"],
          ["PUT", "/api/runs"],
          ["POST", "/api/me"],
          ["POST", "/api/recipes"],
          ["GET", "/api/recipes/gated/more"],
          ["GET", "/api/runs/00000000000000000000000000/recipe/more"],
          ["POST", "/api/runs/00000000000000000000000000/recipe"],
          ["GET", "/api/runs/00000000000000000000000000/acknowledge"],
          ["DELETE", "/api/runs/00000000000000000000000000"],
          ["GET", "/api/runs/NOT A RUN ID"],
          ["POST", "/api/runs/00000000000000000000000000/events"],
          ["GET", "/api/runs/00000000000000000000000000/cancel"],
          ["POST", "/api/runs/00000000000000000000000000/gates/ok"],
          ["POST", "/api/runs/00000000000000000000000000/gates/ok/approve/more"],
          ["POST", "/api/runs/00000000000000000000000000/gates/ok/shrug"],
          ["GET", "/test/runs/00000000000000000000000000/record"],
        ] as const;
        for (const [method, path] of requests) {
          const answer = yield* call(method, path, { as: ada });
          expect([method, path, answer.status, answer.body]).toEqual([
            method,
            path,
            404,
            { error: "NotFound" },
          ]);
        }
      }),
    ),
  );
});

const decode = <A, I>(schema: Schema.Codec<A, I>, body: unknown) =>
  Effect.orDie(Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(body));

/** A gate `pick` that approves a choice from the databases it is offered, then `b`. */
const choosing: Recipe = recipe({
  id: "choosing",
  start: "pick",
  inputs: { offered: { type: list(database) } },
  nodes: [step("pick", "t.choose", { offered: fromRecipe("offered") }), step("b", "t.act")],
  edges: [edge("pick", "Approved", "b"), edge("pick", "Denied", failed("Run"))],
});
const db = (id: string) => ({ kind: "test.database", id });
const note = { reason: "ok", count: 1 };

/** `a` (has an undo) → `b`. With `b` and the undo of `a` failing, the run needs attention. */
const flagged: Recipe = recipe({
  id: "flagged",
  start: "a",
  nodes: [step("a", "t.undoable"), step("b", "t.act")],
  edges: [edge("a", "Succeeded", "b")],
});

/** Starts a run through the API, as `by`, and returns its id. */
const startedAs = (
  kit: Kit,
  document: Recipe,
  inputs: { readonly [name: string]: Schema.Json },
  by = ada,
) =>
  Effect.gen(function* () {
    kit.recipes.set(document.id, document);
    const answer = yield* call("POST", "/api/runs", {
      as: by,
      body: { recipe: document.id, inputs },
    });
    expect(answer.status).toBe(201);
    return yield* Effect.orDie(Schema.decodeUnknownEffect(RunId)(answer.body.runId));
  });

/** A run that ends needing attention: its step fails, and so does the undo of what came before. */
const needingAttention = (kit: Kit) =>
  Effect.gen(function* () {
    kit.behaviour = ({ block: blockId, step: at }) =>
      at.step === "b" || at.phase === "Undo" ? failWith("Broke") : Effect.succeed(fitting(blockId));
    const runId = yield* startedAs(kit, flagged, {});
    const events = yield* finished(runId);
    expect(events.at(-1)?._tag).toBe("RunFlaggedForAttention");
    yield* indexed(kit, runId);
    return runId;
  });

describe("the API's routes for the screens", () => {
  it.effect("says who is asking, and whether they are a person or a service token", () =>
    withEngine(() =>
      Effect.gen(function* () {
        const person = yield* call("GET", "/api/me", { as: ada });
        expect([person.status, yield* decode(Me, person.body)]).toEqual([
          200,
          { actor: ada, kind: "Person", own: [] },
        ]);
        // Aemeth's own resources, as the Worker names them, whoever asks.
        const own = yield* decode(Schema.Array(OwnResource), [
          { kind: "cloudflare.d1.database", id: "9d2b61f4", stage: "production" },
          { kind: "cloudflare.r2.bucket", id: "aemeth-archive-staging", stage: "staging" },
        ]);
        const token = yield* call("GET", "/api/me", { as: ci, own });
        expect(token.body).toEqual({ actor: ci, kind: "ServiceToken", own });
        // An identity the log could not name is refused whatever it asks.
        const blank = yield* call("GET", "/api/me", { as: " " });
        expect([blank.status, blank.body]).toEqual([403, { error: "ActorRefused" }]);
      }),
    ),
  );

  it.effect("records who started a run, in its log and on its row", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const runId = yield* startedAs(kit, gated, { target }, ci);
        const events = yield* waiting(runId);
        expect(events[0]).toMatchObject({ _tag: "RunStarted", by: ci });
        yield* settle;
        const page = yield* decode(RunsPage, (yield* call("GET", "/api/runs", { as: ada })).body);
        expect(page.runs).toEqual([
          {
            runId,
            recipe: { id: "gated", version: 1 },
            startedAt: events[0]?.at,
            startedBy: ci,
            state: "WaitingForApproval",
            waitingSince: events.at(-1)?.at,
          },
        ]);
      }),
    ),
  );

  it.effect("lists runs by page, newest first, filtered, and refuses a search it cannot read", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const ids: Array<string> = [];
        for (let each = 0; each < 5; each += 1) {
          ids.push(yield* startedAs(kit, gated, { target }));
          yield* TestClock.adjust("1 second");
        }
        yield* Effect.forEach(ids, (id) => waiting(Schema.decodeSync(RunId)(id)), {
          discard: true,
        });
        yield* settle;
        const newest = ids.toReversed();
        const seen: Array<string> = [];
        let path = "/api/runs?limit=2";
        for (let page = 0; page < 5; page += 1) {
          const answer = yield* call("GET", path, { as: ada });
          expect(answer.status).toBe(200);
          const body = yield* decode(RunsPage, answer.body);
          seen.push(...body.runs.map((run) => run.runId));
          if (body.next === null) {
            break;
          }
          path = `/api/runs?limit=2&before=${encodeURIComponent(body.next)}`;
        }
        expect(seen).toEqual(newest);
        const everything = yield* call("GET", "/api/runs", { as: ada });
        expect(everything.body.runs).toHaveLength(5);
        expect(everything.body.next).toBeNull();

        const one = ids[2]!;
        const byId = yield* call(
          "GET",
          `/api/runs?id=${one.slice(-6)}&state=WaitingForApproval&recipe=gated`,
          {
            as: ada,
          },
        );
        const found = yield* decode(RunsPage, byId.body);
        expect(found.runs.map((run) => run.runId)).toEqual([one]);
        const none = yield* call("GET", "/api/runs?state=Succeeded", { as: ada });
        expect(none.body).toEqual({ runs: [], next: null });

        for (const search of [
          "limit=0",
          "limit=101",
          "limit=x",
          "limit=1.5",
          "state=Compensating",
          "recipe=Not%20One",
          "id=a%25",
          "before=junk",
          "before=12",
          "state=Failed&state=Succeeded",
          "page=2",
        ]) {
          const answer = yield* call("GET", `/api/runs?${search}`, { as: ada });
          expect([search, answer.status, answer.body]).toEqual([
            search,
            400,
            { error: "BadRequest" },
          ]);
        }
      }),
    ),
  );

  it.effect("counts runs by state, and lists what waits or needs attention", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const flaggedRun = yield* needingAttention(kit);
        kit.behaviour = ({ block: blockId }) => Effect.succeed(fitting(blockId));
        const waitingRun = yield* startedAs(kit, gated, { target });
        yield* waiting(waitingRun);
        yield* settle;
        const counts = yield* call("GET", "/api/runs/counts", { as: ada });
        expect(yield* decode(CountsResponse, counts.body)).toEqual({
          counts: {
            Running: 0,
            WaitingForApproval: 1,
            Succeeded: 0,
            Failed: 0,
            Cancelled: 0,
            NeedsAttention: 1,
          },
        });
        const ofGated = yield* call("GET", "/api/runs/counts?recipe=gated", { as: ada });
        expect(ofGated.body.counts).toMatchObject({ WaitingForApproval: 1, NeedsAttention: 0 });
        const bad = yield* call("GET", "/api/runs/counts?recipe=Bad%20Id", { as: ada });
        expect(bad.status).toBe(400);

        const listed = yield* call("GET", "/api/runs/attention", { as: ada });
        const body = yield* decode(AttentionResponse, listed.body);
        expect([body.runs.map((run) => [run.runId, run.state]), body.more]).toEqual([
          [
            [flaggedRun, "NeedsAttention"],
            [waitingRun, "WaitingForApproval"],
          ],
          false,
        ]);
      }),
    ),
  );

  it.effect("says the index is unavailable when it holds a row it cannot show", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const runId = yield* startedAs(kit, gated, { target });
        yield* waiting(runId);
        yield* settle;
        // Planted: a row that says it waits, and not since when.
        const row = kit.index.get(runId);
        expect(row?.state).toBe("WaitingForApproval");
        if (row !== undefined) {
          kit.index.set(runId, { ...row, waitingSince: null });
        }
        for (const path of ["/api/runs", "/api/runs/attention", "/api/recipes"]) {
          const answer = yield* call("GET", path, { as: ada });
          expect([path, answer.status, answer.body]).toEqual([
            path,
            503,
            { error: "IndexUnavailable" },
          ]);
        }
        // What does not read that row still answers.
        const counts = yield* call("GET", "/api/runs/counts", { as: ada });
        expect(counts.status).toBe(200);
      }),
    ),
  );

  it.effect("takes note of a run that needs attention, once, with a note", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const runId = yield* needingAttention(kit);
        const path = `/api/runs/${runId}/acknowledge`;
        for (const body of [{}, { note: " " }, { note: "Fine.", extra: 1 }]) {
          const answer = yield* call("POST", path, { as: ada, body });
          expect([body, answer.status]).toEqual([body, 400]);
        }
        const first = yield* call("POST", path, { as: ada, body: { note: "Deleted it by hand." } });
        expect(first.status).toBe(200);
        expect(yield* decode(AcknowledgedResponse, first.body)).toEqual({
          acknowledged: { by: ada, at: expect.any(Number), note: "Deleted it by hand." },
        });
        const again = yield* call("POST", path, { as: ci, body: { note: "Me too." } });
        expect([again.status, again.body]).toEqual([200, first.body]);
        const attention = yield* call("GET", "/api/runs/attention", { as: ada });
        expect(attention.body.runs).toEqual([]);
        const page = yield* call("GET", "/api/runs?state=NeedsAttention", { as: ada });
        expect(page.body.runs[0].acknowledged).toEqual(first.body.acknowledged);

        kit.behaviour = ({ block: blockId }) => Effect.succeed(fitting(blockId));
        const busy = yield* startedAs(kit, gated, { target });
        yield* waiting(busy);
        const refused = yield* call("POST", `/api/runs/${busy}/acknowledge`, {
          as: ada,
          body: { note: "Looked." },
        });
        expect([refused.status, refused.body]).toEqual([
          409,
          { error: "AcknowledgmentRefused", reason: "NotNeedsAttention" },
        ]);
        const missing = yield* call("POST", "/api/runs/00000000000000000000000000/acknowledge", {
          as: ada,
          body: { note: "Looked." },
        });
        expect([missing.status, missing.body.error]).toEqual([404, "RunNotFound"]);
      }),
    ),
  );

  it.effect("gives a run's events after a seq, and refuses a seq it cannot read", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const runId = yield* started(kit);
        const events = yield* waiting(runId);
        const after = yield* call("GET", `/api/runs/${runId}/events?after=1`, { as: ada });
        expect((yield* decode(EventsResponse, after.body)).events).toEqual(events.slice(2));
        const past = yield* call("GET", `/api/runs/${runId}/events?after=99`, { as: ada });
        expect(past.body).toEqual({ events: [] });
        for (const search of ["after=-1", "after=x", "after=1&after=2", "since=1"]) {
          const answer = yield* call("GET", `/api/runs/${runId}/events?${search}`, { as: ada });
          expect([search, answer.status]).toEqual([search, 400]);
        }
      }),
    ),
  );

  it.effect(
    "gives the recipe a run started with, and the declaration of every block it names",
    () =>
      withEngine((kit) =>
        Effect.gen(function* () {
          const runId = yield* started(kit);
          const answer = yield* call("GET", `/api/runs/${runId}/recipe`, { as: ada });
          const body = yield* decode(RecipeWithBlocks, answer.body);
          expect(body.recipe).toEqual(gated);
          // Each block once.
          expect(body.blocks.map((spec) => spec.id).toSorted()).toEqual(
            ["t.act", "t.export", "t.gate"].toSorted(),
          );
          const missing = yield* call("GET", "/api/runs/00000000000000000000000000/recipe", {
            as: ada,
          });
          expect([missing.status, missing.body.error]).toEqual([404, "RunNotFound"]);
        }),
      ),
  );

  it.effect("lists the recipes with their figures, and gives one with its blocks", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const done = yield* startedAs(kit, flagged, {});
        yield* finished(done);
        yield* indexed(kit, done);
        kit.recipes.set(
          "unbuilt",
          recipe({ id: "unbuilt", start: "s", nodes: [step("s", "t.nowhere")] }),
        );
        kit.recipes.set("not-a-recipe", { format: 9 });
        const listed = yield* decode(
          RecipesResponse,
          (yield* call("GET", "/api/recipes", { as: ada })).body,
        );
        expect(
          // Every recipe is a file, so each is listed as published, with no draft (M4 Part B).
          listed.recipes.map((each) =>
            each._tag === "Published"
              ? [
                  each.id,
                  each.fileConflict,
                  each.runnable,
                  each.runs,
                  each.lastRun?.runId ?? null,
                  each.lastSucceededAt,
                ]
              : [each.id, each._tag],
          ),
        ).toEqual([
          ["flagged", false, true, 1, done, expect.any(Number)],
          ["unbuilt", false, false, 0, null, null],
        ]);

        const one = yield* call("GET", "/api/recipes/flagged", { as: ada });
        const body = yield* decode(RecipeResponse, one.body);
        expect([body.recipe.id, body.runnable, body.blocks.map((spec) => spec.id)]).toEqual([
          "flagged",
          true,
          // `t.act` is also the undo of `t.undoable`: once.
          ["t.undoable", "t.act"],
        ]);
        const unbuilt = yield* call("GET", "/api/recipes/unbuilt", { as: ada });
        expect([unbuilt.status, unbuilt.body.runnable, unbuilt.body.blocks]).toEqual([
          200,
          false,
          [],
        ]);
        for (const id of ["nowhere", "not-a-recipe"]) {
          const answer = yield* call("GET", `/api/recipes/${id}`, { as: ada });
          expect([id, answer.status, answer.body]).toEqual([id, 404, { error: "NotFound" }]);
        }
      }),
    ),
  );

  it.effect("refuses an approval of something the gate was not shown, and records nothing", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const runId = yield* startedAs(kit, choosing, { offered: [db("a"), db("b")] });
        const before = yield* waiting(runId);
        const path = `/api/runs/${runId}/gates/pick/approve`;
        for (const chosen of [[db("c")], [db("a"), db("a")], [db("a"), db("b"), db("b")]]) {
          const answer = yield* call("POST", path, {
            as: ada,
            body: { outputs: { chosen, note } },
          });
          expect([chosen, answer.status, answer.body]).toEqual([
            chosen,
            422,
            { error: "ApprovalRefused", reason: "NotAmongShown", step: "pick" },
          ]);
        }
        const events = yield* call("GET", `/api/runs/${runId}/events`, { as: ada });
        expect(events.body.events).toHaveLength(before.length);

        // Nothing is always among what was shown.
        const nothing = yield* call("POST", path, {
          as: ada,
          body: { outputs: { chosen: [], note } },
        });
        expect([nothing.status, nothing.body.event._tag]).toEqual([200, "ApprovalGranted"]);
        expect((yield* finished(runId)).at(-1)?._tag).toBe("RunSucceeded");
      }),
    ),
  );

  it.effect("says a gate is not open yet, rather than that a value was not shown", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const before: Recipe = recipe({
          id: "choosing-later",
          start: "a",
          inputs: { offered: { type: list(database) } },
          nodes: [step("a", "t.act"), step("pick", "t.choose", { offered: fromRecipe("offered") })],
          edges: [edge("a", "Succeeded", "pick")],
        });
        // `a` is still running when the approval comes.
        kit.behaviour = ({ block: blockId }) =>
          blockId === "t.act" ? Effect.never : Effect.succeed(fitting(blockId));
        const runId = yield* startedAs(kit, before, { offered: [db("a")] });
        yield* settle;
        const answer = yield* call("POST", `/api/runs/${runId}/gates/pick/approve`, {
          as: ada,
          body: { outputs: { chosen: [db("c")], note } },
        });
        // The log's own answer: no gate is open to take it.
        expect([answer.status, answer.body.error, answer.body.rejected?.event]).toEqual([
          409,
          "EventRejected",
          "ApprovalGranted",
        ]);
        kit.unarchivedOnPurpose = true;
      }),
    ),
  );

  it.effect("takes an approval of what was shown, in any order of its fields", () =>
    withEngine((kit) =>
      Effect.gen(function* () {
        const runId = yield* startedAs(kit, choosing, { offered: [db("a"), db("b"), db("a")] });
        yield* waiting(runId);
        const answer = yield* call("POST", `/api/runs/${runId}/gates/pick/approve`, {
          as: ada,
          body: { outputs: { chosen: [{ id: "a", kind: "test.database" }, db("a")], note } },
        });
        expect(answer.status).toBe(200);
        yield* finished(runId);
      }),
    ),
  );
});
