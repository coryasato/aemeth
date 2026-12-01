import { Effect } from "effect";
import type { Acknowledged, Counts, RecipeFigures, RunRow } from "../RunIndex";
import { attentionCap, IndexFailed, needsLooking, noCounts, RunIndex } from "../RunIndex";

/** SQLite's order for text: by code unit, which is what `<` does for the ids the engine makes. */
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Newest first, with the id breaking a tie: the order the list's cursor walks. */
const newestFirst = (a: RunRow, b: RunRow): number =>
  b.startedAt - a.startedAt || compare(b.id, a.id);

const rank = (row: RunRow) => (row.state === "NeedsAttention" ? 0 : 1);
const since = (row: RunRow) => row.endedAt ?? row.waitingSince ?? 0;

/** What needs attention first, then the longest wait. */
const attentionOrder = (a: RunRow, b: RunRow): number =>
  rank(a) - rank(b) || since(a) - since(b) || compare(a.id, b.id);

const away = () => new IndexFailed({ message: "The index is away." });

/**
 * The index in memory, for the engine's tests: the rows are the test's to read. `fault` is asked
 * before each of the writes M2 had (started, ended, record), and `noteFault` before the wait and
 * the wake; a write either says yes to fails.
 * The same tests hold it and the SQL index to the same answers.
 */
export const makeMemoryIndex = (
  rows: Map<string, RunRow>,
  fault: () => boolean = () => false,
  noteFault: () => boolean = () => false,
): RunIndex["Service"] => {
  const update = (runId: string, change: (row: RunRow) => RunRow | undefined) => {
    const row = rows.get(runId);
    const changed = row === undefined ? undefined : change(row);
    if (changed !== undefined) {
      rows.set(runId, changed);
    }
  };
  return RunIndex.of({
    started: ({ at, by, recipe, runId }) =>
      Effect.suspend(() => {
        if (fault()) {
          return Effect.fail(away());
        }
        if (!rows.has(runId)) {
          rows.set(runId, {
            id: runId,
            recipe,
            state: "Running",
            startedAt: at,
            startedBy: by,
            waitingSince: null,
            endedAt: null,
            archiveKey: null,
            result: null,
            acknowledged: null,
          });
        }
        return Effect.void;
      }),
    waiting: ({ at, runId }) =>
      noteFault()
        ? Effect.fail(away())
        : Effect.sync(() =>
            update(runId, (row) =>
              row.state === "Running" || row.state === "WaitingForApproval"
                ? { ...row, state: "WaitingForApproval", waitingSince: at }
                : undefined,
            ),
          ),
    resumed: ({ runId }) =>
      noteFault()
        ? Effect.fail(away())
        : Effect.sync(() =>
            update(runId, (row) =>
              row.state === "WaitingForApproval"
                ? { ...row, state: "Running", waitingSince: null }
                : undefined,
            ),
          ),
    ended: ({ archiveKey, at, runId, state }) =>
      Effect.suspend(() => {
        const row = rows.get(runId);
        if (fault() || row === undefined) {
          return Effect.fail(away());
        }
        rows.set(runId, { ...row, state, endedAt: at, archiveKey, waitingSince: null });
        return Effect.void;
      }),
    record: ({ result, runId }) =>
      Effect.suspend(() => {
        const row = rows.get(runId);
        if (fault() || row === undefined) {
          return Effect.fail(away());
        }
        rows.set(runId, { ...row, result });
        return Effect.void;
      }),
    find: (runId) => Effect.sync(() => rows.get(runId)),
    list: ({ before, id, limit, recipe, state }) =>
      Effect.sync(() => {
        const found = [...rows.values()]
          .filter(
            (row) =>
              (state === undefined || row.state === state) &&
              (recipe === undefined || row.recipe.id === recipe) &&
              (id === undefined || row.id.includes(id)) &&
              (before === undefined ||
                row.startedAt < before.startedAt ||
                (row.startedAt === before.startedAt && row.id < before.id)),
          )
          .toSorted(newestFirst);
        const page = found.slice(0, limit);
        const last = page.at(-1);
        return {
          rows: page,
          next:
            found.length > limit && last !== undefined
              ? { startedAt: last.startedAt, id: last.id }
              : null,
        };
      }),
    counts: ({ recipe }) =>
      Effect.sync((): Counts => {
        const all = noCounts();
        for (const row of rows.values()) {
          if (recipe === undefined || row.recipe.id === recipe) {
            all[row.state] += 1;
          }
        }
        return all;
      }),
    attention: Effect.sync(() => {
      const found = [...rows.values()].filter(needsLooking).toSorted(attentionOrder);
      return { rows: found.slice(0, attentionCap), more: found.length > attentionCap };
    }),
    acknowledge: ({ at, by, note, runId }) =>
      Effect.sync((): Acknowledged => {
        update(runId, (row) =>
          row.state === "NeedsAttention" && row.acknowledged === null
            ? { ...row, acknowledged: { by, at, note } }
            : undefined,
        );
        const row = rows.get(runId);
        if (row === undefined) {
          return { _tag: "NoSuchRun" };
        }
        return row.state === "NeedsAttention" && row.acknowledged !== null
          ? { _tag: "Acknowledged", acknowledgment: row.acknowledged }
          : { _tag: "NotNeedsAttention" };
      }),
    recipeFigures: Effect.sync(() => {
      const byRecipe = new Map<string, Array<RunRow>>();
      for (const row of rows.values()) {
        byRecipe.set(row.recipe.id, [...(byRecipe.get(row.recipe.id) ?? []), row]);
      }
      return [...byRecipe.entries()]
        .toSorted(([a], [b]) => compare(a, b))
        .flatMap(([, runs]): Array<RecipeFigures> => {
          const [lastRun] = runs.toSorted(newestFirst);
          const succeeded = runs.flatMap((run) =>
            run.state === "Succeeded" && run.endedAt !== null ? [run.endedAt] : [],
          );
          return lastRun === undefined
            ? []
            : [
                {
                  recipe: lastRun.recipe.id,
                  runs: runs.length,
                  lastRun,
                  lastSucceededAt: succeeded.length === 0 ? null : Math.max(...succeeded),
                },
              ];
        });
    }),
  });
};
