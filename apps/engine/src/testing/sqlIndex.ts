import { SqliteClient } from "@effect/sql-sqlite-node";
import { Effect } from "effect";
import { Reactivity } from "effect/reactivity";
import type { SqlClient } from "effect/sql";
import runsSql from "../../migrations/0001_runs.sql?raw";
import listsSql from "../../migrations/0002_lists.sql?raw";
import recipesSql from "../../migrations/0003_recipes.sql?raw";
import type { TablesSql } from "../RecipeStoreSql";
import { IndexFailed } from "../RunIndex";
import type { IndexQuery } from "../RunIndexSql";

/** A file of SQL, statement by statement, without its comments. */
export const statementsOf = (sql: string): ReadonlyArray<string> =>
  sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(/;\n/u)
    .map((statement) => statement.trim())
    .filter((statement) => statement !== "");

/** The index's migrations, in the order D1 applies them. */
export const migrations: ReadonlyArray<ReadonlyArray<string>> = [
  statementsOf(runsSql),
  statementsOf(listsSql),
  statementsOf(recipesSql),
];

/** Runs statements on the database, as a migration or someone writing by hand would. */
export const execute = (sql: SqlClient.SqlClient, statements: ReadonlyArray<string>) =>
  Effect.forEach(statements, (statement) => Effect.orDie(sql.unsafe(statement)), {
    discard: true,
  });

/**
 * The index's database as the Worker has it on D1, made by the same migrations, on SQLite in
 * memory. `upTo` stops after that many migrations, to write rows as an older engine did.
 */
export const sqliteIndex = (upTo = migrations.length) =>
  Effect.gen(function* () {
    const sql = yield* SqliteClient.make({ filename: ":memory:" }).pipe(
      Effect.provide(Reactivity.layer),
      Effect.orDie,
    );
    yield* execute(sql, migrations.slice(0, upTo).flat());
    const query: IndexQuery = (statement, params) =>
      sql
        .unsafe<object>(statement, params)
        .pipe(Effect.mapError((error) => new IndexFailed({ message: String(error) })));
    // As D1's `batch`: every statement, in order, in one transaction.
    const batch: TablesSql["batch"] = (statements) =>
      sql
        .withTransaction(
          Effect.forEach(statements, ({ params, statement }) =>
            sql.unsafe<object>(statement, params),
          ),
        )
        .pipe(Effect.mapError((error) => new IndexFailed({ message: String(error) })));
    return { sql, query, batch };
  });
