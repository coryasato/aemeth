import { describe, expect, it } from "@effect/vitest";
import type { Scope } from "effect";
import { Effect } from "effect";
import type { RecipeTables } from "./RecipeStore";
import { fileRefOf, numbered, storeOf } from "./RecipeStore";
import { tablesOnSql } from "./RecipeStoreSql";
import { IndexFailed } from "./RunIndex";
import { hold, makeMemoryRecipes, noRecipes } from "./testing/memoryRecipes";
import { sqliteIndex } from "./testing/sqlIndex";

// The recipes' tables' contract (M4 Part C, C1), held for the tables in memory the engine's
// tests run on and for the SQL the Worker runs on D1, here on SQLite with the same migrations.

const ada = "ada@example.com";
const bo = "bo@example.com";

const allTables: ReadonlyArray<readonly [string, Effect.Effect<RecipeTables, never, Scope.Scope>]> =
  [
    ["in memory", Effect.sync(() => makeMemoryRecipes(noRecipes()))],
    ["on SQLite, as D1 holds it", Effect.map(sqliteIndex(), tablesOnSql)],
  ];

/** A document as a recipe file or a draft would be: only its id, number and a note matter here. */
const file = (id: string, version: number, note = "as written") => ({ id, version, note });

/** A recipe made and published once, as version 1. */
const publishedOnce = (tables: RecipeTables, id: string) =>
  Effect.gen(function* () {
    const made = yield* tables.create({ id, document: file(id, 7), by: ada, at: 10 });
    return yield* tables.publish({ id, revision: made?.revision ?? -1, by: ada, at: 20 });
  });

describe.each(allTables)("the recipes' tables %s", (_name, make) => {
  it.effect("start a recipe as a draft at revision 0, numbered as the version it would be", () =>
    Effect.gen(function* () {
      const tables = yield* make;
      const made = yield* tables.create({ id: "new", document: file("new", 7), by: ada, at: 10 });
      const draft = {
        id: "new",
        document: file("new", 1),
        revision: 0,
        basedOn: null,
        savedBy: ada,
        savedAt: 10,
      };
      expect(made).toEqual(draft);
      expect(yield* tables.draft("new")).toEqual(draft);
      expect(yield* tables.latest("new")).toBeUndefined();
      expect(yield* tables.versions("new")).toEqual([]);
      expect(yield* tables.list).toEqual([{ id: "new", latest: null, draft }]);
      // The id is taken: by a draft here, and by a version once it is published.
      expect(
        yield* tables.create({ id: "new", document: file("new", 1, "again"), by: bo, at: 11 }),
      ).toBeUndefined();
      expect(yield* tables.draft("new")).toEqual(draft);
      yield* tables.publish({ id: "new", revision: 0, by: ada, at: 12 });
      expect(
        yield* tables.create({ id: "new", document: file("new", 1), by: bo, at: 13 }),
      ).toBeUndefined();
      expect(yield* tables.draft("new")).toBeUndefined();
    }),
  );

  it.effect("save a draft at the revision held, and refuse a stale save", () =>
    Effect.gen(function* () {
      const tables = yield* make;
      yield* tables.create({ id: "new", document: file("new", 1), by: ada, at: 10 });
      const first = { id: "new", document: file("new", 9, "first"), revision: 0, by: bo, at: 20 };
      expect(yield* tables.save(first)).toEqual({ _tag: "Saved", revision: 1 });
      const held = {
        id: "new",
        document: file("new", 1, "first"),
        revision: 1,
        basedOn: null,
        savedBy: bo,
        savedAt: 20,
      };
      expect(yield* tables.draft("new")).toEqual(held);
      // The same save again is one made on a copy that is no longer held.
      expect(yield* tables.save({ ...first, by: ada, at: 30 })).toEqual({
        _tag: "DraftChanged",
        revision: 1,
        savedBy: bo,
      });
      expect(yield* tables.draft("new")).toEqual(held);
      expect(yield* tables.save({ ...first, id: "other" })).toEqual({ _tag: "NoDraft" });
      expect(yield* tables.draft("other")).toBeUndefined();
    }),
  );

  it.effect("number versions 1, 2, 3, each written with its number and its draft deleted", () =>
    Effect.gen(function* () {
      const tables = yield* make;
      expect(yield* publishedOnce(tables, "new")).toEqual({ _tag: "Published", version: 1 });
      expect(yield* tables.draft("new")).toBeUndefined();
      for (const version of [2, 3]) {
        const begun = yield* tables.begin({ id: "new", by: bo, at: version * 100 });
        if (begun._tag !== "Begun") {
          return expect(begun).toBe("Begun");
        }
        expect(begun.draft).toEqual({
          id: "new",
          document: file("new", version),
          // A recipe's revisions never restart (M4 decision 18).
          revision: version - 1,
          basedOn: version - 1,
          savedBy: bo,
          savedAt: version * 100,
        });
        expect(
          yield* tables.publish({
            id: "new",
            revision: begun.draft.revision,
            by: bo,
            at: version * 100 + 1,
          }),
        ).toEqual({ _tag: "Published", version });
        expect(yield* tables.draft("new")).toBeUndefined();
      }
      expect(yield* tables.versions("new")).toEqual([
        { version: 3, publishedBy: bo, publishedAt: 301 },
        { version: 2, publishedBy: bo, publishedAt: 201 },
        { version: 1, publishedBy: ada, publishedAt: 20 },
      ]);
      const third = {
        id: "new",
        version: 3,
        document: file("new", 3),
        publishedBy: bo,
        publishedAt: 301,
      };
      expect(yield* tables.latest("new")).toEqual(third);
      expect(yield* tables.version("new", 3)).toEqual(third);
      expect(yield* tables.version("new", 1)).toEqual({
        id: "new",
        version: 1,
        document: file("new", 1),
        publishedBy: ada,
        publishedAt: 20,
      });
      expect(yield* tables.version("new", 4)).toBeUndefined();
      expect(yield* tables.version("other", 1)).toBeUndefined();
      expect(yield* tables.list).toEqual([{ id: "new", latest: third, draft: null }]);
    }),
  );

  it.effect("refuse a save at the revision of a draft since published", () =>
    Effect.gen(function* () {
      const tables = yield* make;
      yield* publishedOnce(tables, "new");
      // The tab that held the published draft saves it: nothing to save to.
      const stale = { id: "new", document: file("new", 1, "stale"), revision: 0, by: bo, at: 30 };
      expect(yield* tables.save(stale)).toEqual({ _tag: "NoDraft" });
      const begun = yield* tables.begin({ id: "new", by: ada, at: 40 });
      expect(begun._tag === "Begun" ? begun.draft.revision : begun).toBe(1);
      // A new draft never has the old one's revision, so the old tab cannot write over it.
      expect(yield* tables.save(stale)).toEqual({
        _tag: "DraftChanged",
        revision: 1,
        savedBy: ada,
      });
      expect(yield* tables.publish({ ...stale })).toEqual({
        _tag: "DraftChanged",
        revision: 1,
        savedBy: ada,
      });
      expect(yield* tables.discard(stale)).toEqual({
        _tag: "DraftChanged",
        revision: 1,
        savedBy: ada,
      });
      expect((yield* tables.draft("new"))?.document).toEqual(file("new", 2));
      // Nor after a discard: the next draft takes the next revision.
      expect(yield* tables.discard({ id: "new", revision: 1 })).toEqual({ _tag: "Discarded" });
      expect(yield* tables.discard({ id: "new", revision: 1 })).toEqual({ _tag: "NoDraft" });
      const again = yield* tables.begin({ id: "new", by: ada, at: 50 });
      expect(again._tag === "Begun" ? again.draft.revision : again).toBe(2);
    }),
  );

  it.effect("keep counting revisions for a recipe discarded before it was ever published", () =>
    Effect.gen(function* () {
      const tables = yield* make;
      yield* tables.create({ id: "new", document: file("new", 1), by: ada, at: 10 });
      expect(yield* tables.discard({ id: "new", revision: 0 })).toEqual({ _tag: "Discarded" });
      expect(yield* tables.list).toEqual([]);
      const again = yield* tables.create({ id: "new", document: file("new", 1), by: bo, at: 20 });
      expect(again?.revision).toBe(1);
    }),
  );

  it.effect("refuse a publish at a stale revision, and write nothing", () =>
    Effect.gen(function* () {
      const tables = yield* make;
      yield* tables.create({ id: "new", document: file("new", 1), by: ada, at: 10 });
      yield* tables.save({ id: "new", document: file("new", 1, "b"), revision: 0, by: bo, at: 20 });
      expect(yield* tables.publish({ id: "new", revision: 0, by: ada, at: 30 })).toEqual({
        _tag: "DraftChanged",
        revision: 1,
        savedBy: bo,
      });
      expect(yield* tables.versions("new")).toEqual([]);
      expect((yield* tables.draft("new"))?.revision).toBe(1);
      expect(yield* tables.publish({ id: "other", revision: 0, by: ada, at: 30 })).toEqual({
        _tag: "NoDraft",
      });
    }),
  );

  it.effect("make one draft of the latest version, and none of a recipe that is not there", () =>
    Effect.gen(function* () {
      const tables = yield* make;
      expect(yield* tables.begin({ id: "new", by: ada, at: 5 })).toEqual({
        _tag: "RecipeNotFound",
      });
      yield* tables.create({ id: "new", document: file("new", 1), by: ada, at: 10 });
      // A recipe that is only a draft has it already.
      expect(yield* tables.begin({ id: "new", by: bo, at: 15 })).toEqual({ _tag: "DraftExists" });
      yield* tables.publish({ id: "new", revision: 0, by: ada, at: 20 });
      expect((yield* tables.begin({ id: "new", by: bo, at: 30 }))._tag).toBe("Begun");
      expect(yield* tables.begin({ id: "new", by: ada, at: 40 })).toEqual({ _tag: "DraftExists" });
      const draft = yield* tables.draft("new");
      expect([draft?.revision, draft?.savedBy]).toEqual([1, bo]);
      const latest = yield* tables.latest("new");
      expect(yield* tables.list).toEqual([{ id: "new", latest, draft }]);
    }),
  );

  it.effect("import the recipe files once, and a file again only when its number is raised", () =>
    Effect.gen(function* () {
      const tables = yield* make;
      const files = [file("drill", 3), file("cleanup", 1), { format: 9 }, "no document"];
      expect(yield* tables.importFiles(files, 100)).toEqual([]);
      const drill = {
        id: "drill",
        version: 3,
        document: file("drill", 3),
        publishedBy: "deploy",
        publishedAt: 100,
      };
      expect(yield* tables.latest("drill")).toEqual(drill);
      expect((yield* tables.list).map((each) => each.id)).toEqual(["cleanup", "drill"]);
      // Again, as every isolate does: nothing is written.
      expect(yield* tables.importFiles(files, 200)).toEqual([]);
      expect(yield* tables.versions("drill")).toEqual([
        { version: 3, publishedBy: "deploy", publishedAt: 100 },
      ]);
      // The file's number raised: it is the latest from the next deploy on.
      expect(yield* tables.importFiles([file("drill", 4, "raised")], 300)).toEqual([]);
      expect((yield* tables.latest("drill"))?.document).toEqual(file("drill", 4, "raised"));
      expect(yield* tables.version("drill", 3)).toEqual(drill);
      expect(yield* tables.importFiles([], 400)).toEqual([]);
    }),
  );

  it.effect("import more files than one statement can read back", () =>
    Effect.gen(function* () {
      const tables = yield* make;
      const many = Array.from({ length: 95 }, (_, n) => file(`recipe-${n}`, 1));
      expect(yield* tables.importFiles(many, 100)).toEqual([]);
      expect(yield* tables.list).toHaveLength(95);
      const changed = many.map((each, n) => (n === 90 ? { ...each, note: "changed" } : each));
      expect(yield* tables.importFiles(changed, 200)).toEqual([{ id: "recipe-90", version: 1 }]);
    }),
  );

  it.effect("report a file the tables hold another document for, and leave the version be", () =>
    Effect.gen(function* () {
      const tables = yield* make;
      yield* tables.importFiles([file("drill", 3)], 100);
      // The file changed and its number was not raised.
      expect(
        yield* tables.importFiles([file("drill", 3, "changed"), file("cleanup", 1)], 200),
      ).toEqual([{ id: "drill", version: 3 }]);
      expect((yield* tables.latest("drill"))?.document).toEqual(file("drill", 3));
      expect((yield* tables.latest("cleanup"))?.publishedAt).toBe(200);
      // A version published in the UI is not written over by a file with its number.
      const begun = yield* tables.begin({ id: "drill", by: ada, at: 300 });
      yield* tables.publish({
        id: "drill",
        revision: begun._tag === "Begun" ? begun.draft.revision : -1,
        by: ada,
        at: 310,
      });
      expect(yield* tables.importFiles([file("drill", 4, "from the file")], 400)).toEqual([
        { id: "drill", version: 4 },
      ]);
      expect((yield* tables.latest("drill"))?.publishedBy).toBe(ada);
      // A file behind the latest, with a number nothing was published under.
      yield* tables.importFiles([file("cleanup", 5)], 500);
      expect(yield* tables.importFiles([file("cleanup", 2)], 600)).toEqual([
        { id: "cleanup", version: 2 },
      ]);
      expect((yield* tables.versions("cleanup")).map((each) => each.version)).toEqual([5, 1]);
      // The same fields in another order are the same document.
      expect(
        yield* tables.importFiles([{ note: "as written", version: 3, id: "drill" }], 700),
      ).toEqual([]);
    }),
  );

  it.effect("refuse a publish over a version the draft was not made from", () =>
    Effect.gen(function* () {
      const tables = yield* make;
      yield* tables.importFiles([file("drill", 3)], 100);
      const begun = yield* tables.begin({ id: "drill", by: ada, at: 200 });
      const revision = begun._tag === "Begun" ? begun.draft.revision : -1;
      // A deploy brings the file at a raised number while the draft is open.
      yield* tables.importFiles([file("drill", 4, "raised")], 300);
      expect(yield* tables.publish({ id: "drill", revision, by: ada, at: 400 })).toEqual({
        _tag: "VersionChanged",
        latest: 4,
      });
      expect((yield* tables.versions("drill")).map((each) => each.version)).toEqual([4, 3]);
      // The draft is kept, and can still be saved and discarded.
      expect((yield* tables.draft("drill"))?.basedOn).toBe(3);
      expect(
        yield* tables.save({ id: "drill", document: file("drill", 4), revision, by: ada, at: 500 }),
      ).toEqual({ _tag: "Saved", revision: revision + 1 });
      expect(
        yield* tables.publish({ id: "drill", revision: revision + 1, by: ada, at: 600 }),
      ).toEqual({ _tag: "VersionChanged", latest: 4 });
      // A draft of a recipe never published, whose id a file has since taken.
      yield* tables.create({ id: "new", document: file("new", 1), by: ada, at: 700 });
      yield* tables.importFiles([file("new", 1, "the file")], 800);
      expect(yield* tables.publish({ id: "new", revision: 0, by: ada, at: 900 })).toEqual({
        _tag: "VersionChanged",
        latest: 1,
      });
      expect((yield* tables.draft("new"))?.revision).toBe(0);
    }),
  );

  it.effect("never change a version, whatever is called after it was published", () =>
    Effect.gen(function* () {
      const tables = yield* make;
      yield* tables.importFiles([file("drill", 1)], 100);
      yield* publishedOnce(tables, "new");
      const before = [yield* tables.version("drill", 1), yield* tables.version("new", 1)];
      for (const id of ["drill", "new"]) {
        const begun = yield* tables.begin({ id, by: bo, at: 200 });
        const revision = begun._tag === "Begun" ? begun.draft.revision : -1;
        yield* tables.save({ id, document: file(id, 1, "edited"), revision, by: bo, at: 210 });
        yield* tables.publish({ id, revision: revision + 1, by: bo, at: 220 });
        yield* tables.create({ id, document: file(id, 1, "made again"), by: bo, at: 230 });
        yield* tables.begin({ id, by: bo, at: 240 });
        yield* tables.discard({ id, revision: revision + 2 });
        yield* tables.importFiles([file(id, 1, "another file"), file(id, 2, "and another")], 250);
      }
      expect([yield* tables.version("drill", 1), yield* tables.version("new", 1)]).toEqual(before);
      expect((yield* tables.versions("drill")).map((each) => each.version)).toEqual([2, 1]);
      expect((yield* tables.version("drill", 2))?.document).toEqual(file("drill", 2, "edited"));
    }),
  );
});

describe("the store over its tables", () => {
  it.effect("imports the files before the first call, and once", () =>
    Effect.gen(function* () {
      const rows = noRecipes();
      const tables = makeMemoryRecipes(rows);
      let imports = 0;
      const store = yield* storeOf(
        {
          ...tables,
          importFiles: (files, at) =>
            Effect.suspend(() => {
              imports += 1;
              return tables.importFiles(files, at);
            }),
        },
        Effect.succeed([file("drill", 3)]),
      );
      expect(rows.versions.size).toBe(0);
      expect((yield* store.latest("drill"))?.version).toBe(3);
      expect((yield* store.list).map((each) => each.id)).toEqual(["drill"]);
      expect(yield* store.fileConflicts).toEqual([]);
      expect(yield* store.versions("drill")).toHaveLength(1);
      expect(yield* store.version("drill", 3)).toBeDefined();
      expect(yield* store.draft("drill")).toBeUndefined();
      expect(imports).toBe(1);
    }),
  );

  it.effect("says which files the tables do not hold as they are", () =>
    Effect.gen(function* () {
      const rows = noRecipes();
      hold(rows, "drill", file("drill", 3, "published here"));
      const store = yield* storeOf(
        makeMemoryRecipes(rows),
        Effect.succeed([file("drill", 3), file("new", 1)]),
      );
      expect(yield* store.fileConflicts).toEqual([{ id: "drill", version: 3 }]);
      expect((yield* store.latest("drill"))?.document).toEqual(file("drill", 3, "published here"));
    }),
  );

  it.effect("imports again after an import that failed, and writes through the tables", () =>
    Effect.gen(function* () {
      const rows = noRecipes();
      const tables = makeMemoryRecipes(rows);
      let away = true;
      const store = yield* storeOf(
        {
          ...tables,
          importFiles: (files, at) =>
            Effect.suspend(() =>
              away
                ? Effect.fail(new IndexFailed({ message: "The index is away." }))
                : tables.importFiles(files, at),
            ),
        },
        Effect.succeed([file("drill", 3)]),
      );
      expect((yield* Effect.flip(store.latest("drill")))._tag).toBe("IndexFailed");
      expect((yield* Effect.flip(store.list))._tag).toBe("IndexFailed");
      away = false;
      const begun = yield* store.begin({ id: "drill", by: ada, at: 10 });
      expect(begun._tag).toBe("Begun");
      expect(
        yield* store.save({
          id: "drill",
          document: file("drill", 4),
          revision: 0,
          by: ada,
          at: 20,
        }),
      ).toEqual({ _tag: "Saved", revision: 1 });
      expect(yield* store.publish({ id: "drill", revision: 1, by: ada, at: 30 })).toEqual({
        _tag: "Published",
        version: 4,
      });
      expect(
        (yield* store.create({ id: "new", document: file("new", 1), by: ada, at: 40 }))?.id,
      ).toBe("new");
      expect(yield* store.discard({ id: "new", revision: 0 })).toEqual({ _tag: "Discarded" });
    }),
  );
});

describe("what the tables' two homes share", () => {
  it("reads a document's id and number, when it has them", () => {
    expect(fileRefOf(file("drill", 3))).toEqual({ id: "drill", version: 3 });
    for (const not of [
      { id: "drill" },
      { id: "drill", version: 0 },
      { id: "Not An Id", version: 1 },
      { id: 3, version: 1 },
      9,
    ]) {
      expect(fileRefOf(not)).toBeUndefined();
    }
  });

  it("numbers a document, and leaves what is not one as it is", () => {
    expect(numbered({ id: "a", version: 1 }, 2)).toEqual({ id: "a", version: 2 });
    expect(numbered([1], 2)).toEqual([1]);
    expect(numbered(null, 2)).toBeNull();
  });
});
