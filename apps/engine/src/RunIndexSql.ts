import { IndexedState } from "@aemeth/core";
import { Effect, Option, Schema } from "effect";
import type { Acknowledged, Counts, ListQuery } from "./RunIndex";
import { attentionCap, IndexFailed, noCounts, RunIndex, RunRow } from "./RunIndex";

/** A value a statement is bound to. */
type SqlValue = string | number | null;

/**
 * Runs one statement against the index's database and gives back its rows. A write that should
 * say what it changed ends in `RETURNING id`. On D1 this is a prepared statement through the
 * Worker's binding; in the tests, SQLite in memory with the same migrations.
 */
export type IndexQuery = (
  statement: string,
  params: ReadonlyArray<SqlValue>,
) => Effect.Effect<ReadonlyArray<unknown>, IndexFailed>;

const Stored = Schema.Struct({
  id: Schema.String,
  recipe_id: Schema.String,
  recipe_version: Schema.Finite,
  state: Schema.String,
  started_at: Schema.Finite,
  started_by: Schema.NullOr(Schema.String),
  waiting_since: Schema.NullOr(Schema.Finite),
  ended_at: Schema.NullOr(Schema.Finite),
  archive_key: Schema.NullOr(Schema.String),
  result: Schema.NullOr(Schema.String),
  acknowledged_by: Schema.NullOr(Schema.String),
  acknowledged_at: Schema.NullOr(Schema.Finite),
  acknowledged_note: Schema.NullOr(Schema.String),
});
type Stored = typeof Stored.Type;

const decodeStored = Schema.decodeUnknownEffect(Schema.Array(Stored));
const decodeRow = Schema.decodeUnknownEffect(RunRow);
const decodeResult = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json));

/** A stored row as the index's `RunRow`. A row the engine did not write this way is a failure. */
const rowOf = (row: Stored) =>
  decodeRow({
    id: row.id,
    recipe: { id: row.recipe_id, version: row.recipe_version },
    state: row.state,
    startedAt: row.started_at,
    startedBy: row.started_by,
    waitingSince: row.waiting_since,
    endedAt: row.ended_at,
    archiveKey: row.archive_key,
    result: row.result === null ? null : Option.getOrNull(decodeResult(row.result)),
    acknowledged:
      row.acknowledged_by === null && row.acknowledged_at === null && row.acknowledged_note === null
        ? null
        : { by: row.acknowledged_by, at: row.acknowledged_at, note: row.acknowledged_note },
  });

const Figures = Schema.Struct({
  run_count: Schema.Finite,
  last_succeeded_at: Schema.NullOr(Schema.Finite),
});
const decodeFigures = Schema.decodeUnknownEffect(Schema.Array(Figures));

const Count = Schema.Struct({ state: IndexedState, n: Schema.Finite });
const decodeCounts = Schema.decodeUnknownEffect(Schema.Array(Count));

const failed = (message: string) => new IndexFailed({ message });

/** Rows as the database gave them, as the index's rows. */
const read = (found: ReadonlyArray<unknown>) =>
  decodeStored(found).pipe(
    Effect.flatMap((stored) => Effect.forEach(stored, rowOf)),
    Effect.mapError((error) => failed(`A row of the index does not read: ${error}`)),
  );

/** Newest first, with the id breaking a tie: the order the cursor walks. */
const newestFirst = "ORDER BY started_at DESC, id DESC";

/**
 * The index on a SQL database: the `runs` table of `migrations/`. The same code runs on D1 in the
 * Worker and on SQLite in the tests.
 */
export const indexOnSql = (query: IndexQuery): RunIndex["Service"] => {
  const rows = (statement: string, params: ReadonlyArray<SqlValue>) =>
    Effect.flatMap(query(statement, params), read);

  /** A write that must change the run's row: one that changed none recorded nothing. */
  const changeOne = (runId: string, statement: string, params: ReadonlyArray<SqlValue>) =>
    Effect.flatMap(query(statement, params), (changed) =>
      changed.length === 1
        ? Effect.void
        : Effect.fail(failed(`The index has no row for ${runId}.`)),
    );

  const find = (runId: string) =>
    Effect.map(rows("SELECT * FROM runs WHERE id = ?", [runId]), (found) => found[0]);

  const list = ({ before, id, limit, recipe, state }: ListQuery) => {
    const where: Array<string> = [];
    const params: Array<SqlValue> = [];
    if (state !== undefined) {
      where.push("state = ?");
      params.push(state);
    }
    if (recipe !== undefined) {
      where.push("recipe_id = ?");
      params.push(recipe);
    }
    if (id !== undefined) {
      // `instr` matches the text as it is: `_` and `%` are no wildcards here, as in `LIKE`.
      where.push("instr(id, ?) > 0");
      params.push(id);
    }
    if (before !== undefined) {
      where.push("(started_at < ? OR (started_at = ? AND id < ?))");
      params.push(before.startedAt, before.startedAt, before.id);
    }
    const filter = where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`;
    // One row more than the page shows says whether there is a next page.
    return Effect.map(
      rows(`SELECT * FROM runs ${filter} ${newestFirst} LIMIT ?`, [...params, limit + 1]),
      (found) => {
        const page = found.slice(0, limit);
        const last = page.at(-1);
        return {
          rows: page,
          next:
            found.length > limit && last !== undefined
              ? { startedAt: last.startedAt, id: last.id }
              : null,
        };
      },
    );
  };

  const counts = ({ recipe }: { readonly recipe?: string | undefined }) =>
    query(
      `SELECT state, COUNT(*) AS n FROM runs ${recipe === undefined ? "" : "WHERE recipe_id = ?"} GROUP BY state`,
      recipe === undefined ? [] : [recipe],
    ).pipe(
      Effect.flatMap(decodeCounts),
      Effect.mapError((error) =>
        error._tag === "IndexFailed" ? error : failed(`The counts do not read: ${error}`),
      ),
      Effect.map((found): Counts => {
        const all = noCounts();
        for (const { n, state } of found) {
          all[state] = n;
        }
        return all;
      }),
    );

  const attention = Effect.map(
    rows(
      `SELECT * FROM runs WHERE state = 'WaitingForApproval' OR (state = 'NeedsAttention' AND acknowledged_by IS NULL)
       ORDER BY CASE state WHEN 'NeedsAttention' THEN 0 ELSE 1 END, COALESCE(ended_at, waiting_since), id LIMIT ?`,
      [attentionCap + 1],
    ),
    (found) => ({ rows: found.slice(0, attentionCap), more: found.length > attentionCap }),
  );

  const acknowledge: RunIndex["Service"]["acknowledge"] = ({ at, by, note, runId }) =>
    Effect.gen(function* () {
      yield* query(
        `UPDATE runs SET acknowledged_by = ?, acknowledged_at = ?, acknowledged_note = ?
         WHERE id = ? AND state = 'NeedsAttention' AND acknowledged_by IS NULL RETURNING id`,
        [by, at, note, runId],
      );
      const row = yield* find(runId);
      if (row === undefined) {
        return { _tag: "NoSuchRun" } satisfies Acknowledged;
      }
      return row.state === "NeedsAttention" && row.acknowledged !== null
        ? ({ _tag: "Acknowledged", acknowledgment: row.acknowledged } satisfies Acknowledged)
        : ({ _tag: "NotNeedsAttention" } satisfies Acknowledged);
    });

  // One query: each recipe's newest run, with the recipe's count and last success beside it.
  const figuresQuery = `SELECT * FROM (
      SELECT runs.*,
        ROW_NUMBER() OVER (PARTITION BY recipe_id ${newestFirst}) AS place,
        COUNT(*) OVER (PARTITION BY recipe_id) AS run_count,
        MAX(CASE WHEN state = 'Succeeded' THEN ended_at END) OVER (PARTITION BY recipe_id) AS last_succeeded_at
      FROM runs
    ) WHERE place = 1 ORDER BY recipe_id`;

  const recipeFigures = Effect.gen(function* () {
    const found = yield* query(figuresQuery, []);
    const last = yield* read(found);
    const figures = yield* Effect.mapError(decodeFigures(found), (error) =>
      failed(`The figures do not read: ${error}`),
    );
    return last.map((lastRun, place) => ({
      recipe: lastRun.recipe.id,
      runs: figures[place]?.run_count ?? 0,
      lastRun,
      lastSucceededAt: figures[place]?.last_succeeded_at ?? null,
    }));
  });

  return RunIndex.of({
    started: ({ at, by, recipe, runId }) =>
      Effect.asVoid(
        query(
          "INSERT INTO runs (id, recipe_id, recipe_version, state, started_at, started_by) VALUES (?, ?, ?, 'Running', ?, ?) ON CONFLICT (id) DO NOTHING",
          [runId, recipe.id, recipe.version, at, by],
        ),
      ),
    waiting: ({ at, runId }) =>
      Effect.asVoid(
        query(
          "UPDATE runs SET state = 'WaitingForApproval', waiting_since = ? WHERE id = ? AND state IN ('Running', 'WaitingForApproval')",
          [at, runId],
        ),
      ),
    resumed: ({ runId }) =>
      Effect.asVoid(
        query(
          "UPDATE runs SET state = 'Running', waiting_since = NULL WHERE id = ? AND state = 'WaitingForApproval'",
          [runId],
        ),
      ),
    ended: ({ archiveKey, at, runId, state }) =>
      changeOne(
        runId,
        "UPDATE runs SET state = ?, ended_at = ?, archive_key = ?, waiting_since = NULL WHERE id = ? RETURNING id",
        [state, at, archiveKey, runId],
      ),
    record: ({ result, runId }) =>
      changeOne(runId, "UPDATE runs SET result = ? WHERE id = ? RETURNING id", [
        JSON.stringify(result),
        runId,
      ]),
    find,
    list,
    counts,
    attention,
    acknowledge,
    recipeFigures,
  });
};
