import type { IndexedState } from "@aemeth/core";
import { RecipeId, RunId, Version } from "@aemeth/core";
import { describe, expect, it } from "@effect/vitest";
import type { Scope } from "effect";
import { Effect, Option, Result, Schema } from "effect";
import type { Cursor, FinalState, RunRow } from "./RunIndex";
import type { RunIndex } from "./RunIndex";
import { attentionCap, cursorOf, cursorText, summaryOf } from "./RunIndex";
import { indexOnSql } from "./RunIndexSql";
import { makeMemoryIndex } from "./testing/memoryIndex";
import { execute, migrations, sqliteIndex } from "./testing/sqlIndex";

// The index's contract (M3 Part C, C1), held for the index in memory the engine's tests run on
// and for the SQL the Worker runs on D1, here on SQLite with the same migrations.

const runId = Schema.decodeSync(RunId);
const drill = { id: RecipeId.make("restore-drill"), version: Version.make(3) };
const cleanup = { id: RecipeId.make("environment-cleanup"), version: Version.make(1) };
const ada = "ada@example.com";

type Index = RunIndex["Service"];

const indexes: ReadonlyArray<readonly [string, Effect.Effect<Index, never, Scope.Scope>]> = [
  ["in memory", Effect.sync(() => makeMemoryIndex(new Map()))],
  ["on SQLite, as D1 holds it", Effect.map(sqliteIndex(), ({ query }) => indexOnSql(query))],
];

/** A run that started, and if `ended`, ended so. */
const run = (
  index: Index,
  id: string,
  at: number,
  options: {
    readonly recipe?: typeof drill;
    readonly by?: string | null;
    readonly ended?: FinalState;
    readonly waiting?: number;
  } = {},
) =>
  Effect.gen(function* () {
    yield* index.started({
      runId: runId(id),
      recipe: options.recipe ?? drill,
      at,
      by: options.by === undefined ? ada : options.by,
    });
    if (options.waiting !== undefined) {
      yield* index.waiting({ runId: runId(id), at: options.waiting });
    }
    if (options.ended !== undefined) {
      yield* index.ended({
        runId: runId(id),
        state: options.ended,
        at: at + 1000,
        archiveKey: `runs/${id}.json`,
      });
    }
  });

const found = (index: Index, id: string) =>
  index.find(runId(id)).pipe(
    Effect.filterOrElse(
      (row): row is RunRow => row !== undefined,
      () => Effect.die(new Error(`No row for ${id}`)),
    ),
  );

/** Every page of a list, walked by its cursor. */
const walk = (index: Index, limit: number, state?: IndexedState) =>
  Effect.gen(function* () {
    const seen: Array<string> = [];
    let before: Cursor | undefined;
    for (let page = 0; page < 100; page += 1) {
      const answer = yield* index.list({ limit, before, state });
      expect(answer.rows.length).toBeLessThanOrEqual(limit);
      seen.push(...answer.rows.map((row) => row.id));
      if (answer.next === null) {
        return seen;
      }
      before = answer.next;
    }
    return yield* Effect.die(new Error("The list never ended."));
  });

describe.each(indexes)("the index of runs, %s", (_name, make) => {
  it.effect("records who started a run, and keeps the first record of it", () =>
    Effect.gen(function* () {
      const index = yield* make;
      yield* run(index, "run-a", 100);
      yield* run(index, "run-b", 200, { by: null });
      yield* index.started({ runId: runId("run-a"), recipe: cleanup, at: 999, by: "someone" });
      expect(yield* found(index, "run-a")).toEqual({
        id: "run-a",
        recipe: drill,
        state: "Running",
        startedAt: 100,
        startedBy: ada,
        waitingSince: null,
        endedAt: null,
        archiveKey: null,
        result: null,
        acknowledged: null,
      });
      expect((yield* found(index, "run-b")).startedBy).toBeNull();
      expect(yield* index.find(runId("run-none"))).toBeUndefined();
    }),
  );

  it.effect("says a run waits, and since when, until it is woken or ends", () =>
    Effect.gen(function* () {
      const index = yield* make;
      yield* run(index, "run-a", 100);
      yield* index.waiting({ runId: runId("run-a"), at: 150 });
      // Again, as an activity run twice would: the same.
      yield* index.waiting({ runId: runId("run-a"), at: 150 });
      expect(yield* found(index, "run-a")).toMatchObject({
        state: "WaitingForApproval",
        waitingSince: 150,
      });
      yield* index.resumed({ runId: runId("run-a") });
      yield* index.resumed({ runId: runId("run-a") });
      expect(yield* found(index, "run-a")).toMatchObject({ state: "Running", waitingSince: null });

      // Ended while the index still said it waits: the ending wins and the wait is gone.
      yield* index.waiting({ runId: runId("run-a"), at: 170 });
      yield* index.ended({ runId: runId("run-a"), state: "Cancelled", at: 180, archiveKey: "k" });
      expect(yield* found(index, "run-a")).toMatchObject({
        state: "Cancelled",
        waitingSince: null,
      });
      // A wait or a wake that comes late changes nothing of a run that is over.
      yield* index.waiting({ runId: runId("run-a"), at: 190 });
      yield* index.resumed({ runId: runId("run-a") });
      expect(yield* found(index, "run-a")).toMatchObject({
        state: "Cancelled",
        waitingSince: null,
      });
      // Nor of a run that is not there.
      yield* index.waiting({ runId: runId("run-none"), at: 190 });
      expect(yield* index.find(runId("run-none"))).toBeUndefined();
    }),
  );

  it.effect("refuses to end or record a run it does not hold", () =>
    Effect.gen(function* () {
      const index = yield* make;
      const missing = runId("run-none");
      const ended = yield* Effect.flip(
        index.ended({ runId: missing, state: "Failed", at: 1, archiveKey: "k" }),
      );
      expect(ended._tag).toBe("IndexFailed");
      expect((yield* Effect.flip(index.record({ runId: missing, result: 1 })))._tag).toBe(
        "IndexFailed",
      );
    }),
  );

  it.effect("walks every run once, newest first, when runs share a start time", () =>
    Effect.gen(function* () {
      const index = yield* make;
      // Three start times, several runs each, written out of order.
      const runs = [
        ["run-c", 200],
        ["run-a", 300],
        ["run-e", 200],
        ["run-b", 300],
        ["run-d", 200],
        ["run-f", 100],
        ["run-a_1", 300],
      ] as const;
      for (const [id, at] of runs) {
        yield* run(index, id, at);
      }
      const order = ["run-b", "run-a_1", "run-a", "run-e", "run-d", "run-c", "run-f"];
      for (const limit of [1, 2, 3, 4, 7, 50]) {
        expect([limit, yield* walk(index, limit)]).toEqual([limit, order]);
      }
      // The last page of an exact fit says there is none after it.
      const all = yield* index.list({ limit: 7 });
      expect(all.next).toBeNull();
      const first = yield* index.list({ limit: 3 });
      expect(first.next).toEqual({ startedAt: 300, id: "run-a" });
    }),
  );

  it.effect("lists by state, by recipe and by part of the id, with no wildcard in it", () =>
    Effect.gen(function* () {
      const index = yield* make;
      yield* run(index, "run-a_x", 100, { ended: "Failed" });
      yield* run(index, "run-abx", 200, { ended: "Failed", recipe: cleanup });
      yield* run(index, "run-a-x", 300, { waiting: 310 });
      yield* run(index, "run-zz", 400);
      const ids = (rows: ReadonlyArray<RunRow>) => rows.map((row) => row.id);
      expect(ids((yield* index.list({ limit: 10, state: "Failed" })).rows)).toEqual([
        "run-abx",
        "run-a_x",
      ]);
      expect(ids((yield* index.list({ limit: 10, recipe: cleanup.id })).rows)).toEqual(["run-abx"]);
      expect(ids((yield* index.list({ limit: 10, id: "a_" })).rows)).toEqual(["run-a_x"]);
      expect(ids((yield* index.list({ limit: 10, id: "a-" })).rows)).toEqual(["run-a-x"]);
      expect(ids((yield* index.list({ limit: 10, id: "x" })).rows)).toEqual([
        "run-a-x",
        "run-abx",
        "run-a_x",
      ]);
      expect(
        ids((yield* index.list({ limit: 10, id: "a", state: "Failed", recipe: drill.id })).rows),
      ).toEqual(["run-a_x"]);
      expect(yield* walk(index, 1, "WaitingForApproval")).toEqual(["run-a-x"]);
      expect((yield* index.list({ limit: 10, id: "nothing" })).rows).toEqual([]);
    }),
  );

  it.effect("counts runs by state, every state named, for all recipes or one", () =>
    Effect.gen(function* () {
      const index = yield* make;
      yield* run(index, "run-1", 100);
      yield* run(index, "run-2", 100, { waiting: 120 });
      yield* run(index, "run-3", 100, { ended: "Succeeded" });
      yield* run(index, "run-4", 100, { ended: "Succeeded", recipe: cleanup });
      yield* run(index, "run-5", 100, { ended: "NeedsAttention" });
      expect(yield* index.counts({})).toEqual({
        Running: 1,
        WaitingForApproval: 1,
        Succeeded: 2,
        Failed: 0,
        Cancelled: 0,
        NeedsAttention: 1,
      });
      expect(yield* index.counts({ recipe: cleanup.id })).toEqual({
        Running: 0,
        WaitingForApproval: 0,
        Succeeded: 1,
        Failed: 0,
        Cancelled: 0,
        NeedsAttention: 0,
      });
    }),
  );

  it.effect("lists what needs attention first, then the longest wait, and not what was seen", () =>
    Effect.gen(function* () {
      const index = yield* make;
      yield* run(index, "run-w2", 100, { waiting: 500 });
      yield* run(index, "run-n2", 300, { ended: "NeedsAttention" });
      yield* run(index, "run-w1", 200, { waiting: 400 });
      yield* run(index, "run-n1", 100, { ended: "NeedsAttention" });
      yield* run(index, "run-seen", 50, { ended: "NeedsAttention" });
      yield* run(index, "run-busy", 50);
      yield* run(index, "run-done", 50, { ended: "Failed" });
      yield* index.acknowledge({ runId: runId("run-seen"), by: ada, at: 9, note: "Done." });
      const { more, rows } = yield* index.attention;
      expect(rows.map((row) => row.id)).toEqual(["run-n1", "run-n2", "run-w1", "run-w2"]);
      expect(more).toBe(false);
    }),
  );

  it.effect("cuts the attention list at its cap, and says there are more", () =>
    Effect.gen(function* () {
      const index = yield* make;
      for (let each = 0; each <= attentionCap; each += 1) {
        yield* run(index, `run-${each}`, each, { waiting: 1000 + each });
      }
      const { more, rows } = yield* index.attention;
      expect(rows).toHaveLength(attentionCap);
      expect(rows[0]?.id).toBe("run-0");
      expect(more).toBe(true);
    }),
  );

  it.effect("takes note of a run that needs attention once, and of no other", () =>
    Effect.gen(function* () {
      const index = yield* make;
      yield* run(index, "run-flagged", 100, { ended: "NeedsAttention" });
      yield* run(index, "run-failed", 100, { ended: "Failed" });
      yield* run(index, "run-busy", 100, { waiting: 150 });
      const first = { by: ada, at: 5000, note: "Deleted the database by hand." };
      expect(yield* index.acknowledge({ runId: runId("run-flagged"), ...first })).toEqual({
        _tag: "Acknowledged",
        acknowledgment: first,
      });
      // Again, by someone else: the first stands, and is what they are told.
      expect(
        yield* index.acknowledge({
          runId: runId("run-flagged"),
          by: "bob@example.com",
          at: 6000,
          note: "Me too.",
        }),
      ).toEqual({ _tag: "Acknowledged", acknowledgment: first });
      expect((yield* found(index, "run-flagged")).acknowledged).toEqual(first);
      for (const id of ["run-failed", "run-busy"]) {
        expect(yield* index.acknowledge({ runId: runId(id), ...first })).toEqual({
          _tag: "NotNeedsAttention",
        });
        expect((yield* found(index, id)).acknowledged).toBeNull();
      }
      expect(yield* index.acknowledge({ runId: runId("run-none"), ...first })).toEqual({
        _tag: "NoSuchRun",
      });
    }),
  );

  it.effect("gives each recipe's count of runs, its last run and its last success", () =>
    Effect.gen(function* () {
      const index = yield* make;
      expect(yield* index.recipeFigures).toEqual([]);
      yield* run(index, "run-1", 100, { ended: "Succeeded" });
      yield* run(index, "run-2", 300, { ended: "Succeeded" });
      yield* run(index, "run-3", 500, { ended: "Failed" });
      yield* run(index, "run-4", 200, { recipe: cleanup, ended: "Failed" });
      // The same start time as run-3: the id breaks the tie as the list does.
      yield* run(index, "run-0", 500);
      const figures = yield* index.recipeFigures;
      expect(
        figures.map(({ lastRun, lastSucceededAt, recipe, runs }) => [
          recipe,
          runs,
          lastRun.id,
          lastSucceededAt,
        ]),
      ).toEqual([
        ["environment-cleanup", 1, "run-4", null],
        ["restore-drill", 4, "run-3", 1300],
      ]);
    }),
  );

  it.effect("gives each row's summary the fields its state has", () =>
    Effect.gen(function* () {
      const index = yield* make;
      yield* run(index, "run-r", 100);
      yield* run(index, "run-w", 100, { waiting: 120 });
      yield* run(index, "run-s", 100, { ended: "Succeeded", by: null });
      yield* run(index, "run-n", 100, { ended: "NeedsAttention" });
      const summary = (id: string) =>
        Effect.map(found(index, id), (row) => Result.getOrThrow(summaryOf(row)));
      const common = { recipe: drill, startedAt: 100 };
      expect(yield* summary("run-r")).toEqual({
        runId: "run-r",
        ...common,
        startedBy: ada,
        state: "Running",
      });
      expect(yield* summary("run-w")).toEqual({
        runId: "run-w",
        ...common,
        startedBy: ada,
        state: "WaitingForApproval",
        waitingSince: 120,
      });
      expect(yield* summary("run-s")).toEqual({
        runId: "run-s",
        ...common,
        startedBy: null,
        state: "Succeeded",
        endedAt: 1100,
      });
      expect(yield* summary("run-n")).toEqual({
        runId: "run-n",
        ...common,
        startedBy: ada,
        state: "NeedsAttention",
        endedAt: 1100,
        acknowledged: null,
      });
    }),
  );
});

describe("the index on SQL", () => {
  it.effect("reads a row written before the second migration, and the migration keeps it", () =>
    Effect.gen(function* () {
      const { query, sql } = yield* sqliteIndex(1);
      yield* execute(sql, [
        "INSERT INTO runs (id, recipe_id, recipe_version, state, started_at, ended_at, archive_key) VALUES ('run-old', 'restore-drill', 3, 'NeedsAttention', 100, 200, 'runs/run-old.json')",
      ]);
      yield* execute(sql, migrations.slice(1).flat());
      const index = indexOnSql(query);
      expect(yield* found(index, "run-old")).toEqual({
        id: "run-old",
        recipe: drill,
        state: "NeedsAttention",
        startedAt: 100,
        startedBy: null,
        waitingSince: null,
        endedAt: 200,
        archiveKey: "runs/run-old.json",
        result: null,
        acknowledged: null,
      });
      expect((yield* index.attention).rows.map((row) => row.id)).toEqual(["run-old"]);
    }),
  );

  it.effect("says a row that is not what the engine writes does not read", () =>
    Effect.gen(function* () {
      const { query, sql } = yield* sqliteIndex();
      const index = indexOnSql(query);
      yield* execute(sql, [
        "INSERT INTO runs (id, recipe_id, recipe_version, state, started_at) VALUES ('run-odd', 'restore-drill', 3, 'Compensating', 100)",
        "INSERT INTO runs (id, recipe_id, recipe_version, state, started_at, acknowledged_by) VALUES ('run-half', 'restore-drill', 3, 'NeedsAttention', 100, 'ada')",
      ]);
      for (const id of ["run-odd", "run-half"]) {
        expect((yield* Effect.flip(index.find(runId(id))))._tag).toBe("IndexFailed");
      }
      expect((yield* Effect.flip(index.counts({})))._tag).toBe("IndexFailed");
    }),
  );

  it.effect("says a failed statement failed", () =>
    Effect.gen(function* () {
      const { query, sql } = yield* sqliteIndex();
      yield* execute(sql, ["DROP TABLE runs"]);
      const index = indexOnSql(query);
      expect((yield* Effect.flip(index.find(runId("run-a"))))._tag).toBe("IndexFailed");
      expect((yield* Effect.flip(index.list({ limit: 1 })))._tag).toBe("IndexFailed");
    }),
  );
});

describe("a row's summary", () => {
  const row: RunRow = {
    id: runId("run-a"),
    recipe: drill,
    state: "WaitingForApproval",
    startedAt: 100,
    startedBy: ada,
    waitingSince: null,
    endedAt: null,
    archiveKey: null,
    result: null,
    acknowledged: null,
  };

  it("is refused for a row whose fields do not fit its state", () => {
    expect(Result.isFailure(summaryOf(row))).toBe(true);
    expect(Result.isFailure(summaryOf({ ...row, state: "Failed" }))).toBe(true);
    expect(Result.isFailure(summaryOf({ ...row, state: "NeedsAttention" }))).toBe(true);
    expect(Result.isSuccess(summaryOf({ ...row, waitingSince: 1 }))).toBe(true);
  });
});

describe("a list's cursor", () => {
  it("reads back what it wrote, and nothing else", () => {
    const cursor = { startedAt: 1_795_000_000_000, id: "01KB-7_RUN" };
    expect(cursorText(cursor)).toBe("1795000000000:01KB-7_RUN");
    expect(cursorOf(cursorText(cursor))).toEqual(Option.some(cursor));
    for (const text of ["", ":", "12", "12:", ":run", "x:run", "-1:run", "12:run x", "1.5:run"]) {
      expect([text, cursorOf(text)]).toEqual([text, Option.none()]);
    }
  });
});
