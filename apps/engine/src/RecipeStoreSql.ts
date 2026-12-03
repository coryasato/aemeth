import { Array as Arr, Effect, Equal, Option, Schema } from "effect";
import type {
  Discarded,
  DraftChanged,
  FileRef,
  NoDraft,
  RecipeTables,
  StoredDraft,
  StoredVersion,
} from "./RecipeStore";
import { fileRefOf, importer } from "./RecipeStore";
import { IndexFailed } from "./RunIndex";
import type { IndexQuery } from "./RunIndexSql";

/** One statement of a batch, with what it is bound to. */
type Statement = {
  readonly statement: string;
  readonly params: ReadonlyArray<string | number | null>;
};

/**
 * How the recipes' tables are reached: one statement, or several in one transaction that gives
 * back each statement's rows in order. On D1 the second is `batch`; in the tests, a transaction
 * on SQLite in memory.
 */
export type TablesSql = {
  readonly query: IndexQuery;
  readonly batch: (
    statements: ReadonlyArray<Statement>,
  ) => Effect.Effect<ReadonlyArray<ReadonlyArray<unknown>>, IndexFailed>;
};

const VersionStored = Schema.Struct({
  recipe_id: Schema.String,
  version: Schema.Finite,
  document: Schema.String,
  published_by: Schema.String,
  published_at: Schema.Finite,
});

const DraftStored = Schema.Struct({
  recipe_id: Schema.String,
  document: Schema.String,
  revision: Schema.Finite,
  based_on: Schema.NullOr(Schema.Finite),
  saved_by: Schema.String,
  saved_at: Schema.Finite,
});

const VersionRowStored = Schema.Struct({
  version: Schema.Finite,
  published_by: Schema.String,
  published_at: Schema.Finite,
});

const decodeVersions = Schema.decodeUnknownEffect(Schema.Array(VersionStored));
const decodeDrafts = Schema.decodeUnknownEffect(Schema.Array(DraftStored));
const decodeVersionRows = Schema.decodeUnknownEffect(Schema.Array(VersionRowStored));
const decodeNumbers = Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ n: Schema.Finite })));
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json));

const failed = (message: string) => new IndexFailed({ message });
const unread = (what: string) => (error: unknown) => failed(`${what} does not read: ${error}`);

/** A stored document as JSON. Text the engine did not write as JSON is a failure. */
const documentOf = (text: string, of: string) =>
  Option.match(decodeJson(text), {
    onNone: () => Effect.fail(failed(`The document of ${of} is not JSON.`)),
    onSome: (json) => Effect.succeed<unknown>(json),
  });

const versionsOf = (rows: ReadonlyArray<unknown>) =>
  decodeVersions(rows).pipe(
    Effect.mapError(unread("A recipe version")),
    Effect.flatMap((stored) =>
      Effect.forEach(stored, (row) =>
        Effect.map(
          documentOf(row.document, `${row.recipe_id} version ${row.version}`),
          (document): StoredVersion => ({
            id: row.recipe_id,
            version: row.version,
            document,
            publishedBy: row.published_by,
            publishedAt: row.published_at,
          }),
        ),
      ),
    ),
  );

const draftsOf = (rows: ReadonlyArray<unknown>) =>
  decodeDrafts(rows).pipe(
    Effect.mapError(unread("A draft")),
    Effect.flatMap((stored) =>
      Effect.forEach(stored, (row) =>
        Effect.map(
          documentOf(row.document, `the draft of ${row.recipe_id}`),
          (document): StoredDraft => ({
            id: row.recipe_id,
            document,
            revision: row.revision,
            basedOn: row.based_on,
            savedBy: row.saved_by,
            savedAt: row.saved_at,
          }),
        ),
      ),
    ),
  );

/** How many files one statement reads back: two bound values each, under D1's 100. */
const filesPerRead = 40;

const hasVersion = "EXISTS (SELECT 1 FROM recipe_versions WHERE recipe_id = ?)";
const hasDraft = "EXISTS (SELECT 1 FROM recipe_drafts WHERE recipe_id = ?)";
const latestOf = "(SELECT MAX(version) FROM recipe_versions WHERE recipe_id = ?)";

/** Takes the recipe's next revision, if `condition` holds of it: 0, then one more each time. */
const nextRevision = (id: string, condition: string): Statement => ({
  statement: `INSERT INTO recipe_revisions (recipe_id, last) SELECT ?, 0 WHERE ${condition}
    ON CONFLICT (recipe_id) DO UPDATE SET last = last + 1`,
  params: [id, id, id],
});

/**
 * The recipes' tables on a SQL database: `migrations/0003_recipes.sql`. The same statements run
 * on D1 in the Worker and on SQLite in the tests.
 */
export const tablesOnSql = ({ batch, query }: TablesSql): RecipeTables => {
  const versions = (statement: string, params: Statement["params"]) =>
    Effect.flatMap(query(statement, params), versionsOf);

  const draft = (id: string) =>
    query("SELECT * FROM recipe_drafts WHERE recipe_id = ?", [id]).pipe(
      Effect.flatMap(draftsOf),
      Effect.map((found) => found[0]),
    );

  const latest = (id: string) =>
    Effect.map(
      versions(`SELECT * FROM recipe_versions WHERE recipe_id = ? AND version = ${latestOf}`, [
        id,
        id,
      ]),
      (found) => found[0],
    );

  /** The rows of a batch's last statement: what its write gave back. */
  const written = (statements: ReadonlyArray<Statement>) =>
    Effect.map(batch(statements), (answers) => answers.at(-1) ?? []);

  /**
   * Why a write at a revision wrote nothing: the draft is gone, or has another revision.
   * Nothing if the draft is held at that revision, and so something else stopped the write.
   */
  const moved = (
    id: string,
    revision: number,
  ): Effect.Effect<NoDraft | DraftChanged | undefined, IndexFailed> =>
    Effect.map(draft(id), (held) =>
      held === undefined
        ? { _tag: "NoDraft" }
        : held.revision === revision
          ? undefined
          : { _tag: "DraftChanged", revision: held.revision, savedBy: held.savedBy },
    );

  const importFiles: RecipeTables["importFiles"] = (files, at) =>
    Effect.gen(function* () {
      const refs = files.flatMap((document) => {
        const ref = fileRefOf(document);
        return ref === undefined ? [] : [{ ref, document }];
      });
      if (refs.length === 0) {
        return [];
      }
      yield* batch(
        refs.map(({ document, ref }) => ({
          statement: `INSERT INTO recipe_versions (recipe_id, version, document, published_by, published_at)
            SELECT ?, ?, ?, ?, ? WHERE ? > (SELECT COALESCE(MAX(version), 0) FROM recipe_versions WHERE recipe_id = ?)`,
          params: [
            ref.id,
            ref.version,
            JSON.stringify(document),
            importer,
            at,
            ref.version,
            ref.id,
          ],
        })),
      );
      // Read back a few files at a time: D1 binds at most 100 values to a statement.
      const held = (yield* Effect.forEach(Arr.chunksOf(refs, filesPerRead), (some) =>
        versions(
          `SELECT * FROM recipe_versions WHERE ${some.map(() => "(recipe_id = ? AND version = ?)").join(" OR ")}`,
          some.flatMap(({ ref }) => [ref.id, ref.version]),
        ),
      )).flat();
      return refs.flatMap(({ document, ref }): ReadonlyArray<FileRef> => {
        const same = held.find((each) => each.id === ref.id && each.version === ref.version);
        return same !== undefined && Equal.equals(same.document, document) ? [] : [ref];
      });
    });

  return {
    latest,
    version: (id, version) =>
      Effect.map(
        versions("SELECT * FROM recipe_versions WHERE recipe_id = ? AND version = ?", [
          id,
          version,
        ]),
        (found) => found[0],
      ),
    versions: (id) =>
      query(
        "SELECT version, published_by, published_at FROM recipe_versions WHERE recipe_id = ? ORDER BY version DESC",
        [id],
      ).pipe(
        Effect.flatMap((rows) =>
          Effect.mapError(decodeVersionRows(rows), unread("A recipe version")),
        ),
        Effect.map((rows) =>
          rows.map((row) => ({
            version: row.version,
            publishedBy: row.published_by,
            publishedAt: row.published_at,
          })),
        ),
      ),
    list: Effect.gen(function* () {
      const published = yield* versions(
        `SELECT * FROM recipe_versions AS held WHERE version =
          (SELECT MAX(version) FROM recipe_versions WHERE recipe_id = held.recipe_id)`,
        [],
      );
      const drafts = yield* Effect.flatMap(query("SELECT * FROM recipe_drafts", []), draftsOf);
      const draftOf = (id: string) => drafts.find((each) => each.id === id) ?? null;
      return [
        ...published.map((each) => ({ id: each.id, latest: each, draft: draftOf(each.id) })),
        ...drafts
          .filter((each) => !published.some((other) => other.id === each.id))
          .map((each) => ({ id: each.id, latest: null, draft: each })),
        // By code unit, as SQLite orders text and the index in memory does.
      ].toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }),
    draft,
    create: ({ at, by, document, id }) =>
      written([
        nextRevision(id, `NOT ${hasVersion} AND NOT ${hasDraft}`),
        {
          statement: `INSERT INTO recipe_drafts (recipe_id, document, revision, based_on, saved_by, saved_at)
            SELECT recipe_id, json_set(?, '$.version', 1), last, NULL, ?, ? FROM recipe_revisions
            WHERE recipe_id = ? AND NOT ${hasVersion}
            ON CONFLICT (recipe_id) DO NOTHING RETURNING *`,
          params: [JSON.stringify(document), by, at, id, id],
        },
      ]).pipe(
        Effect.flatMap(draftsOf),
        Effect.map((made) => made[0]),
      ),
    begin: ({ at, by, id }) =>
      Effect.gen(function* () {
        const made = yield* Effect.flatMap(
          written([
            nextRevision(id, `${hasVersion} AND NOT ${hasDraft}`),
            {
              statement: `INSERT INTO recipe_drafts (recipe_id, document, revision, based_on, saved_by, saved_at)
                SELECT held.recipe_id, json_set(held.document, '$.version', held.version + 1), counted.last, held.version, ?, ?
                FROM recipe_versions AS held JOIN recipe_revisions AS counted ON counted.recipe_id = held.recipe_id
                WHERE held.recipe_id = ? AND held.version = ${latestOf}
                ON CONFLICT (recipe_id) DO NOTHING RETURNING *`,
              params: [by, at, id, id],
            },
          ]),
          draftsOf,
        );
        const begun = made[0];
        if (begun !== undefined) {
          return { _tag: "Begun", draft: begun } as const;
        }
        // Nothing was written: the recipe has a draft already, or no version to make one from.
        return (yield* draft(id)) === undefined
          ? ({ _tag: "RecipeNotFound" } as const)
          : ({ _tag: "DraftExists" } as const);
      }),
    save: ({ at, by, document, id, revision }) =>
      Effect.gen(function* () {
        const saved = yield* Effect.flatMap(
          written([
            {
              statement: `UPDATE recipe_revisions SET last = last + 1 WHERE recipe_id = ?
                AND EXISTS (SELECT 1 FROM recipe_drafts WHERE recipe_id = ? AND revision = ?)`,
              params: [id, id, revision],
            },
            {
              statement: `UPDATE recipe_drafts SET document = json_set(?, '$.version', COALESCE(based_on, 0) + 1),
                revision = (SELECT last FROM recipe_revisions WHERE recipe_id = ?), saved_by = ?, saved_at = ?
                WHERE recipe_id = ? AND revision = ? RETURNING revision AS n`,
              params: [JSON.stringify(document), id, by, at, id, revision],
            },
          ]),
          (rows) => Effect.mapError(decodeNumbers(rows), unread("A draft's revision")),
        );
        const next = saved[0];
        return next === undefined
          ? ((yield* moved(id, revision)) ?? ({ _tag: "NoDraft" } as const))
          : ({ _tag: "Saved", revision: next.n } as const);
      }),
    discard: ({ id, revision }) =>
      Effect.flatMap(
        query("DELETE FROM recipe_drafts WHERE recipe_id = ? AND revision = ? RETURNING revision", [
          id,
          revision,
        ]),
        (gone): Effect.Effect<Discarded, IndexFailed> =>
          gone.length > 0
            ? Effect.succeed({ _tag: "Discarded" })
            : Effect.map(moved(id, revision), (why) => why ?? { _tag: "NoDraft" }),
      ),
    publish: ({ at, by, id, revision }) =>
      Effect.gen(function* () {
        const published = yield* Effect.flatMap(
          batch([
            {
              // Only over the version the draft was made from (M4 decision 19): a version
              // imported since leaves nothing written.
              statement: `INSERT INTO recipe_versions (recipe_id, version, document, published_by, published_at, from_revision)
                SELECT recipe_id, COALESCE(based_on, 0) + 1, json_set(document, '$.version', COALESCE(based_on, 0) + 1), ?, ?, revision
                FROM recipe_drafts WHERE recipe_id = ? AND revision = ?
                AND COALESCE(based_on, 0) = (SELECT COALESCE(MAX(version), 0) FROM recipe_versions WHERE recipe_id = ?)
                RETURNING version AS n`,
              params: [by, at, id, revision, id],
            },
            {
              // Only the draft the statement above published: a revision is given once.
              statement: `DELETE FROM recipe_drafts WHERE recipe_id = ? AND revision = ?
                AND EXISTS (SELECT 1 FROM recipe_versions WHERE recipe_id = ? AND from_revision = ?)`,
              params: [id, revision, id, revision],
            },
          ]),
          (answers) =>
            Effect.mapError(decodeNumbers(answers[0] ?? []), unread("A published version")),
        );
        const made = published[0];
        if (made !== undefined) {
          return { _tag: "Published", version: made.n } as const;
        }
        // The draft is held at that revision, so it was not made from the latest version.
        return (
          (yield* moved(id, revision)) ??
          ({ _tag: "VersionChanged", latest: (yield* latest(id))?.version ?? 0 } as const)
        );
      }),
    importFiles,
  };
};
