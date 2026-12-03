import { Effect, Equal } from "effect";
import type { FileRef, Listed, RecipeTables, StoredDraft, StoredVersion } from "../RecipeStore";
import { fileRefOf, importer, numbered } from "../RecipeStore";

/** What the tables in memory hold: a test may read it, and write to it as a migration would. */
export type RecipeRows = {
  /** Each recipe's versions, in the order they were published. */
  readonly versions: Map<string, Array<StoredVersion>>;
  readonly drafts: Map<string, StoredDraft>;
  /** The last revision given to any draft of a recipe. */
  readonly revisions: Map<string, number>;
};

export const noRecipes = (): RecipeRows => ({
  versions: new Map(),
  drafts: new Map(),
  revisions: new Map(),
});

/**
 * Writes a document as a published version, as the import of a recipe file does, whatever the
 * rows hold: at the document's own number if it has one, and as version 1 if not. A test's way
 * to give the engine a recipe, or something that is not one.
 */
export const hold = (rows: RecipeRows, id: string, document: unknown): void => {
  const version = fileRefOf(document)?.version ?? 1;
  const others = (rows.versions.get(id) ?? []).filter((each) => each.version !== version);
  rows.versions.set(
    id,
    [...others, { id, version, document, publishedBy: importer, publishedAt: 0 }].toSorted(
      (a, b) => a.version - b.version,
    ),
  );
};

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The recipes' tables in memory, for the engine's tests. The same tests hold it and the SQL
 * tables to the same answers.
 */
export const makeMemoryRecipes = (rows: RecipeRows): RecipeTables => {
  const latestOf = (id: string) => rows.versions.get(id)?.at(-1);
  const nextRevision = (id: string) => {
    const last = rows.revisions.get(id);
    const next = last === undefined ? 0 : last + 1;
    rows.revisions.set(id, next);
    return next;
  };
  /** Why a write at a revision wrote nothing, or the draft if it is held at that revision. */
  const heldAt = (id: string, revision: number) => {
    const held = rows.drafts.get(id);
    return held === undefined
      ? ({ _tag: "NoDraft" } as const)
      : held.revision === revision
        ? ({ _tag: "Held", draft: held } as const)
        : ({ _tag: "DraftChanged", revision: held.revision, savedBy: held.savedBy } as const);
  };
  return {
    latest: (id) => Effect.sync(() => latestOf(id)),
    version: (id, version) =>
      Effect.sync(() => rows.versions.get(id)?.find((each) => each.version === version)),
    versions: (id) =>
      Effect.sync(() =>
        (rows.versions.get(id) ?? [])
          .map(({ publishedAt, publishedBy, version }) => ({ version, publishedBy, publishedAt }))
          .toReversed(),
      ),
    list: Effect.sync(() =>
      [...new Set([...rows.versions.keys(), ...rows.drafts.keys()])]
        .toSorted(compare)
        .flatMap((id): ReadonlyArray<Listed> => {
          const latest = latestOf(id);
          const draft = rows.drafts.get(id) ?? null;
          return latest !== undefined
            ? [{ id, latest, draft }]
            : draft === null
              ? []
              : [{ id, latest: null, draft }];
        }),
    ),
    draft: (id) => Effect.sync(() => rows.drafts.get(id)),
    create: ({ at, by, document, id }) =>
      Effect.sync(() => {
        if (latestOf(id) !== undefined || rows.drafts.has(id)) {
          return undefined;
        }
        const draft = {
          id,
          document: numbered(document, 1),
          revision: nextRevision(id),
          basedOn: null,
          savedBy: by,
          savedAt: at,
        };
        rows.drafts.set(id, draft);
        return draft;
      }),
    begin: ({ at, by, id }) =>
      Effect.sync(() => {
        if (rows.drafts.has(id)) {
          return { _tag: "DraftExists" } as const;
        }
        const latest = latestOf(id);
        if (latest === undefined) {
          return { _tag: "RecipeNotFound" } as const;
        }
        const draft = {
          id,
          document: numbered(latest.document, latest.version + 1),
          revision: nextRevision(id),
          basedOn: latest.version,
          savedBy: by,
          savedAt: at,
        };
        rows.drafts.set(id, draft);
        return { _tag: "Begun", draft } as const;
      }),
    save: ({ at, by, document, id, revision }) =>
      Effect.sync(() => {
        const held = heldAt(id, revision);
        if (held._tag !== "Held") {
          return held;
        }
        const next = nextRevision(id);
        rows.drafts.set(id, {
          ...held.draft,
          document: numbered(document, (held.draft.basedOn ?? 0) + 1),
          revision: next,
          savedBy: by,
          savedAt: at,
        });
        return { _tag: "Saved", revision: next } as const;
      }),
    discard: ({ id, revision }) =>
      Effect.sync(() => {
        const held = heldAt(id, revision);
        if (held._tag !== "Held") {
          return held;
        }
        rows.drafts.delete(id);
        return { _tag: "Discarded" } as const;
      }),
    publish: ({ at, by, id, revision }) =>
      Effect.sync(() => {
        const held = heldAt(id, revision);
        if (held._tag !== "Held") {
          return held;
        }
        const latest = latestOf(id)?.version ?? 0;
        if ((held.draft.basedOn ?? 0) !== latest) {
          return { _tag: "VersionChanged", latest } as const;
        }
        const version = latest + 1;
        rows.versions.set(id, [
          ...(rows.versions.get(id) ?? []),
          {
            id,
            version,
            document: numbered(held.draft.document, version),
            publishedBy: by,
            publishedAt: at,
          },
        ]);
        rows.drafts.delete(id);
        return { _tag: "Published", version } as const;
      }),
    importFiles: (files, at) =>
      Effect.sync(() =>
        files.flatMap((document): ReadonlyArray<FileRef> => {
          const ref = fileRefOf(document);
          if (ref === undefined) {
            return [];
          }
          if (ref.version > (latestOf(ref.id)?.version ?? 0)) {
            rows.versions.set(ref.id, [
              ...(rows.versions.get(ref.id) ?? []),
              { ...ref, document, publishedBy: importer, publishedAt: at },
            ]);
          }
          const held = rows.versions.get(ref.id)?.find((each) => each.version === ref.version);
          return held !== undefined && Equal.equals(held.document, document) ? [] : [ref];
        }),
      ),
  };
};
