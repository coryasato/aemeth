import { RecipeId, Version } from "@aemeth/core";
import { Clock, Context, Effect, Option, Ref, Schema } from "effect";
import type { IndexFailed } from "./RunIndex";

/**
 * A published version as the store holds it. `document` is whatever was written: the engine
 * validates it before a run starts on it, as it did when recipes were files.
 */
export type StoredVersion = {
  readonly id: string;
  readonly version: number;
  readonly document: unknown;
  readonly publishedBy: string;
  readonly publishedAt: number;
};

/** A recipe's draft as the store holds it. `basedOn` is null for a recipe with no version. */
export type StoredDraft = {
  readonly id: string;
  readonly document: unknown;
  readonly revision: number;
  readonly basedOn: number | null;
  readonly savedBy: string;
  readonly savedAt: number;
};

/** One recipe in the store's list: its latest version, its draft, or both. Never neither. */
export type Listed =
  | { readonly id: string; readonly latest: StoredVersion; readonly draft: StoredDraft | null }
  | { readonly id: string; readonly latest: null; readonly draft: StoredDraft };

/** A published version without its document, for the list of a recipe's versions. */
type VersionRow = Omit<StoredVersion, "id" | "document">;

/** Someone saved the draft since the caller read it: the revision the store holds, and whose. */
export type DraftChanged = {
  readonly _tag: "DraftChanged";
  readonly revision: number;
  readonly savedBy: string;
};
export type NoDraft = { readonly _tag: "NoDraft" };

/** What "Edit" on a published recipe came to. */
type Begun =
  | { readonly _tag: "Begun"; readonly draft: StoredDraft }
  | { readonly _tag: "RecipeNotFound" }
  | { readonly _tag: "DraftExists" };

type Saved = { readonly _tag: "Saved"; readonly revision: number } | NoDraft | DraftChanged;

export type Discarded = { readonly _tag: "Discarded" } | NoDraft | DraftChanged;

/** What a publish came to. `VersionChanged`: the draft was not made from the latest version. */
type PublishedDraft =
  | { readonly _tag: "Published"; readonly version: number }
  | NoDraft
  | DraftChanged
  | { readonly _tag: "VersionChanged"; readonly latest: number };

/** A recipe file by its id and number: all the import needs to know of it. */
export type FileRef = { readonly id: string; readonly version: number };

/** Who the versions imported from the recipe files are published by. */
export const importer = "deploy";

/**
 * The tables recipes live in (M4, "Where recipes live"): every published version, each recipe's
 * one draft, and the count of its drafts' saves. A version is only ever added. Every write that
 * depends on what is held (a save at a revision, a publish) is one transaction, and writes
 * nothing when what is held has moved on.
 */
export type RecipeTables = {
  readonly latest: (id: string) => Effect.Effect<StoredVersion | undefined, IndexFailed>;
  readonly version: (
    id: string,
    version: number,
  ) => Effect.Effect<StoredVersion | undefined, IndexFailed>;
  /** A recipe's versions, newest first. None for a recipe that has only a draft, or is not there. */
  readonly versions: (id: string) => Effect.Effect<ReadonlyArray<VersionRow>, IndexFailed>;
  /** Every recipe that has a version or a draft, by id. */
  readonly list: Effect.Effect<ReadonlyArray<Listed>, IndexFailed>;
  readonly draft: (id: string) => Effect.Effect<StoredDraft | undefined, IndexFailed>;
  /**
   * Starts a recipe as a draft holding `document`. Nothing is written, and nothing given back,
   * if a version or a draft has the id.
   */
  readonly create: (recipe: {
    readonly id: string;
    readonly document: unknown;
    readonly by: string;
    readonly at: number;
  }) => Effect.Effect<StoredDraft | undefined, IndexFailed>;
  /** Makes a draft of the latest version, saying it would be the next one. */
  readonly begin: (recipe: {
    readonly id: string;
    readonly by: string;
    readonly at: number;
  }) => Effect.Effect<Begun, IndexFailed>;
  /**
   * Writes the draft only if `revision` is the one held. The new revision is the recipe's next,
   * and the document's `version` stays the number it would be published as.
   */
  readonly save: (draft: {
    readonly id: string;
    readonly document: unknown;
    readonly revision: number;
    readonly by: string;
    readonly at: number;
  }) => Effect.Effect<Saved, IndexFailed>;
  readonly discard: (draft: {
    readonly id: string;
    readonly revision: number;
  }) => Effect.Effect<Discarded, IndexFailed>;
  /**
   * Writes the draft at `revision` as the next version and deletes it, together or not at all:
   * only if that revision is held and the draft was made from the latest version. It does not
   * validate: whoever calls it has.
   */
  readonly publish: (draft: {
    readonly id: string;
    readonly revision: number;
    readonly by: string;
    readonly at: number;
  }) => Effect.Effect<PublishedDraft, IndexFailed>;
  /**
   * Writes each recipe file as a published version if its number is higher than every version
   * of its id (M4 decision 1), and gives back the files the tables do not hold as they are: a
   * file whose number is published with another document, or is not published and is not the
   * highest. Done again, it writes nothing.
   */
  readonly importFiles: (
    files: ReadonlyArray<unknown>,
    at: number,
  ) => Effect.Effect<ReadonlyArray<FileRef>, IndexFailed>;
};

/**
 * The recipes a run can be started on and the builder edits: the tables, read once the recipe
 * files this engine is bundled with have been imported, and which of those files the tables do
 * not hold as they are.
 */
export class RecipeStore extends Context.Service<
  RecipeStore,
  Omit<RecipeTables, "importFiles"> & {
    readonly fileConflicts: Effect.Effect<ReadonlyArray<FileRef>, IndexFailed>;
  }
>()("@aemeth/engine/RecipeStore") {}

/**
 * The store over its tables, importing `files` before the first call that reads or writes them.
 * The import is made once: again only if it failed, since a database that was away may be back.
 * The files are read when the import is made.
 */
export const storeOf = (
  tables: RecipeTables,
  files: Effect.Effect<ReadonlyArray<unknown>>,
): Effect.Effect<RecipeStore["Service"]> =>
  Effect.gen(function* () {
    const found = yield* Ref.make(Option.none<ReadonlyArray<FileRef>>());
    const fileConflicts = Effect.gen(function* () {
      const known = yield* Ref.get(found);
      if (Option.isSome(known)) {
        return known.value;
      }
      // Two calls may both import: the second writes nothing.
      const conflicts = yield* tables.importFiles(yield* files, yield* Clock.currentTimeMillis);
      yield* Ref.set(found, Option.some(conflicts));
      return conflicts;
    });
    const after = <A>(effect: Effect.Effect<A, IndexFailed>) =>
      Effect.andThen(fileConflicts, effect);
    return RecipeStore.of({
      fileConflicts,
      latest: (id) => after(tables.latest(id)),
      version: (id, version) => after(tables.version(id, version)),
      versions: (id) => after(tables.versions(id)),
      list: after(tables.list),
      draft: (id) => after(tables.draft(id)),
      create: (recipe) => after(tables.create(recipe)),
      begin: (recipe) => after(tables.begin(recipe)),
      save: (draft) => after(tables.save(draft)),
      discard: (draft) => after(tables.discard(draft)),
      publish: (draft) => after(tables.publish(draft)),
    });
  });

// Core's own id and number: what is no recipe's id or version is no file to import.
const decodeFileRef = Schema.decodeUnknownOption(Schema.Struct({ id: RecipeId, version: Version }));

/** A document's id and number, if it has them: what a file is imported under. */
export const fileRefOf = (document: unknown): FileRef | undefined => {
  const ref = decodeFileRef(document);
  return ref._tag === "None" ? undefined : ref.value;
};

/** A document with its `version` field set, as `json_set` does in the tables' SQL. */
export const numbered = <A>(document: A, version: number): A | (A & { version: number }) =>
  typeof document === "object" && document !== null && !Array.isArray(document)
    ? { ...document, version }
    : document;
