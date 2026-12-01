-- What the run list, the counts and the attention list need (M3, "The API"). A row's state is
-- now one of six: 'Running', 'WaitingForApproval', or the tag of the final state. A run that is
-- undoing or finishing is still 'Running'.

-- When the gate the run waits at opened. Set with 'WaitingForApproval', cleared when it wakes.
ALTER TABLE runs ADD COLUMN waiting_since INTEGER;
-- Who started the run, from its `RunStarted`. Null for a run started before the engine said.
ALTER TABLE runs ADD COLUMN started_by TEXT;
-- Who took note of a run that needs attention, when, and what they say was done. All three are
-- set together, once.
ALTER TABLE runs ADD COLUMN acknowledged_by TEXT;
ALTER TABLE runs ADD COLUMN acknowledged_at INTEGER;
ALTER TABLE runs ADD COLUMN acknowledged_note TEXT;

-- Newest first, with the id to break a tie between runs that started in the same millisecond:
-- the order a list's cursor walks.
DROP INDEX runs_by_start;
CREATE INDEX runs_by_start ON runs (started_at DESC, id DESC);
CREATE INDEX runs_by_state ON runs (state, started_at DESC, id DESC);
CREATE INDEX runs_by_recipe ON runs (recipe_id, started_at DESC, id DESC);
