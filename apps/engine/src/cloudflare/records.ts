import type * as Cloudflare from "@alchemy.run/cloudflare";
import type { RuntimeContext } from "alchemy/RuntimeContext";
import { Effect } from "effect";
import { Archive, ArchiveFailed } from "../Archive";
import type { RecipeTables } from "../RecipeStore";
import { tablesOnSql } from "../RecipeStoreSql";
import type { RunIndex } from "../RunIndex";
import { IndexFailed } from "../RunIndex";
import { indexOnSql } from "../RunIndexSql";

/**
 * Runs a binding call where there is no request: a workflow's activity. Alchemy's binding
 * clients need the Worker's `RuntimeContext`, which a request handler has and a workflow's layer
 * does not (M2 Part A, "the one awkward seam").
 */
export type WithHost = <A, E>(effect: Effect.Effect<A, E, RuntimeContext>) => Effect.Effect<A, E>;

/**
 * Whatever the binding does wrong, typed or thrown, is one failure the workflow tries again. An
 * interrupt is not a failure and passes through. Applied before `withHost`, so a call made where
 * there is no Worker stays the defect it is.
 */
const failing =
  <Failure>(make: (message: string) => Failure) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, Failure, R> =>
    effect.pipe(
      Effect.mapError((error) => make(String(error))),
      Effect.catchDefect((defect) => Effect.fail(make(String(defect)))),
    );

/** The archive on an R2 bucket. `If-None-Match: *` is what makes a write happen once. */
export const archiveOn = (
  bucket: Cloudflare.R2.ReadWriteBucketClient,
  withHost: WithHost,
): Archive["Service"] =>
  Archive.of({
    putOnce: (key, text) =>
      bucket
        .put(key, text, {
          onlyIf: new Headers({ "If-None-Match": "*" }),
          httpMetadata: { contentType: "application/json" },
        })
        .pipe(
          // `null` is R2's answer when the condition failed: an object is already there.
          Effect.map((written) => written !== null),
          failing((message) => new ArchiveFailed({ message })),
          withHost,
        ),
    get: (key) =>
      bucket.get(key).pipe(
        Effect.flatMap((object) => (object === null ? Effect.undefined : object.text())),
        failing((message) => new ArchiveFailed({ message })),
        withHost,
      ),
  });

/**
 * The index on a D1 database: the `runs` table of `migrations/`, with the SQL every index of the
 * engine's shares (`indexOnSql`). Each statement is one prepared statement through the binding.
 */
export const indexOn = (
  database: Cloudflare.D1.QueryDatabaseClient,
  withHost: WithHost,
): RunIndex["Service"] =>
  indexOnSql((statement, params) =>
    database
      .prepare(statement)
      .bind(...params)
      .all()
      .pipe(
        Effect.map((answer): ReadonlyArray<unknown> => answer.results),
        failing((message) => new IndexFailed({ message })),
        withHost,
      ),
  );

/**
 * The recipes' tables on the same D1 database (`migrations/0003_recipes.sql`), with the SQL the
 * tests run on SQLite (`tablesOnSql`). A batch is D1's: one transaction, rolled back if any
 * statement fails.
 */
export const recipesOn = (
  database: Cloudflare.D1.QueryDatabaseClient,
  withHost: WithHost,
): RecipeTables =>
  tablesOnSql({
    query: (statement, params) =>
      database
        .prepare(statement)
        .bind(...params)
        .all()
        .pipe(
          Effect.map((answer): ReadonlyArray<unknown> => answer.results),
          failing((message) => new IndexFailed({ message })),
          withHost,
        ),
    batch: (statements) =>
      database
        .batch(
          statements.map(({ params, statement }) => database.prepare(statement).bind(...params)),
        )
        .pipe(
          Effect.map((answers) => answers.map((answer): ReadonlyArray<unknown> => answer.results)),
          failing((message) => new IndexFailed({ message })),
          withHost,
        ),
  });
