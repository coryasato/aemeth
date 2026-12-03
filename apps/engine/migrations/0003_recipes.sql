-- Where recipes live once they are published in the UI (M4, "Where recipes live"): the versions
-- a run can be started on, the one draft a recipe may have, and the count of its drafts' saves.

-- Every published version of every recipe. Only ever added to: no statement of the engine's
-- updates or deletes a row, and a run's `recipe_version` points into it (M4 decision 5).
-- `document` is the recipe as JSON text, with its `version` field this row's number.
-- `from_revision` is the draft revision the version was published from, and null for a version
-- imported from a recipe file: it is how a publish deletes only the draft it wrote.
CREATE TABLE recipe_versions (
  recipe_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  document TEXT NOT NULL,
  published_by TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  from_revision INTEGER,
  PRIMARY KEY (recipe_id, version)
);

-- A recipe's draft: at most one. `based_on` is the version it was made from, and null for a
-- recipe that had none. A save is written only at the revision it read (M4 decision 4).
CREATE TABLE recipe_drafts (
  recipe_id TEXT PRIMARY KEY,
  document TEXT NOT NULL,
  revision INTEGER NOT NULL,
  based_on INTEGER,
  saved_by TEXT NOT NULL,
  saved_at INTEGER NOT NULL
);

-- The last revision given to any draft of a recipe. It outlives each draft, so a revision is
-- never given twice for one recipe (M4 decision 18).
CREATE TABLE recipe_revisions (
  recipe_id TEXT PRIMARY KEY,
  last INTEGER NOT NULL
);
