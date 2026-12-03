import { Schema } from "effect";
import { BlockSpec } from "../BlockSpec";
import { stages } from "../edit/checks";
import { Prose, RecipeId, Version } from "../ids";
import { Recipe } from "../Recipe";
import { Actor, EpochMillis } from "../run/RunEvent";

// The builder's API as data (M4, "The API"): drafts, versions and publishing. As the rest of the
// API's Schemas, none carries an `identifier`.

/**
 * Counts the saves of a recipe's drafts, so that a save made on an older copy is refused and
 * never merged. It never restarts for a recipe: a draft made after a publish or a discard takes
 * the next one (M4 decision 18).
 */
export const Revision = Schema.Int.pipe(
  Schema.check(Schema.isBetween({ minimum: 0, maximum: 1e9 })),
);
export type Revision = typeof Revision.Type;

/** A stage of the validator, in the order they run. `Decode` is the engine's only. */
export const ValidationStage = Schema.Literals(stages);
export type ValidationStage = typeof ValidationStage.Type;

/**
 * `GET /api/blocks`: every block the engine has a declaration of, and whether it has the code
 * to run it. Enough to validate a draft in the browser.
 */
export const BlockCatalog = Schema.Struct({
  blocks: Schema.Array(Schema.Struct({ spec: BlockSpec, implemented: Schema.Boolean })),
});
export type BlockCatalog = typeof BlockCatalog.Type;

/** One published version. A published version is never changed or removed. */
export const VersionSummary = Schema.Struct({
  version: Version,
  publishedBy: Actor,
  publishedAt: EpochMillis,
});
export type VersionSummary = typeof VersionSummary.Type;

/** `GET /api/recipes/:id/versions`, newest first. */
export const VersionsResponse = Schema.Struct({ versions: Schema.Array(VersionSummary) });
export type VersionsResponse = typeof VersionsResponse.Type;

/** What a list says of a draft without its document. */
const saved = { revision: Revision, savedBy: Actor, savedAt: EpochMillis };

/**
 * The published version a draft was made from, or null for one made before its recipe had any.
 * A draft is published only over that version (M4 decision 19).
 */
const basedOn = Schema.NullOr(Version);

/** `GET /api/recipes/:id/draft`. A recipe has at most one draft. */
export const Draft = Schema.Struct({ recipe: Recipe, ...saved, basedOn });
export type Draft = typeof Draft.Type;

/** A draft of a recipe that has a published version, in the list of recipes. */
export const DraftSummary = Schema.Struct({ ...saved, basedOn });
export type DraftSummary = typeof DraftSummary.Type;

/** A draft of a recipe never published: it is based on no version, so it does not name one. */
export const FirstDraftSummary = Schema.Struct(saved);
export type FirstDraftSummary = typeof FirstDraftSummary.Type;

/** `POST /api/recipes`: starts a recipe as a draft with no steps. Its id is fixed from here on. */
export const CreateRequest = Schema.Struct({ id: RecipeId, title: Prose });
export type CreateRequest = typeof CreateRequest.Type;

/** `PUT /api/recipes/:id/draft`: saved only if `revision` is the one the engine holds. */
export const SaveDraftRequest = Schema.Struct({ recipe: Recipe, revision: Revision });
export type SaveDraftRequest = typeof SaveDraftRequest.Type;

/** What a save gives back: the draft's new revision. */
export const DraftSaved = Schema.Struct({ revision: Revision, savedAt: EpochMillis });
export type DraftSaved = typeof DraftSaved.Type;

/** `DELETE /api/recipes/:id/draft?revision=`, once its search is read. */
export const DiscardDraftQuery = Schema.Struct({ revision: Revision });
export type DiscardDraftQuery = typeof DiscardDraftQuery.Type;

/** `POST /api/recipes/:id/publish`: the engine validates the draft at `revision` itself. */
export const PublishRequest = Schema.Struct({ revision: Revision });
export type PublishRequest = typeof PublishRequest.Type;

/** The number the engine gave the new version. */
export const Published = Schema.Struct({ version: Version });
export type Published = typeof Published.Type;

/**
 * The ways the builder's routes say no. They are members of `Refusal`, not a union of their
 * own, so that the UI has one type of "no" to word.
 */
export const builderRefusals = [
  /** No recipe has that id: neither a version nor a draft. */
  Schema.Struct({ error: Schema.Literal("RecipeNotFound"), id: Schema.String }),
  Schema.Struct({ error: Schema.Literal("VersionNotFound"), id: Schema.String, version: Version }),
  /** A version or a draft already has the id a new recipe asked for. */
  Schema.Struct({ error: Schema.Literal("RecipeExists"), id: RecipeId }),
  Schema.Struct({ error: Schema.Literal("NoDraft"), id: Schema.String }),
  /** The recipe has a draft already: a recipe has one. */
  Schema.Struct({ error: Schema.Literal("DraftExists"), id: Schema.String }),
  /** Someone saved the draft since this copy was read: the revision the engine holds, and whose. */
  Schema.Struct({ error: Schema.Literal("DraftChanged"), revision: Revision, savedBy: Actor }),
  /** The draft was not made from the latest version, which is this one (M4 decision 19). */
  Schema.Struct({ error: Schema.Literal("VersionChanged"), latest: Version }),
  /**
   * The engine's own validation refused the draft: the stage it stopped at, and the failure as
   * JSON text, as `RunRefused` carries it.
   */
  Schema.Struct({
    error: Schema.Literal("PublishRefused"),
    stage: ValidationStage,
    detail: Schema.String,
  }),
] as const;
