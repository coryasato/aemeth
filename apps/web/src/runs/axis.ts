import { clockSeconds, duration } from "#domain/time";

// The timeline's time axis (design decision 36): where a moment sits across the run's length,
// in percent. What happened is `timelineOf`'s; what is drawn of it is computed here.

/** A wait: a gate open, from the moment it opened to its answer, or to now. */
export type Wait = readonly [from: number, to: number];

export type Scale = {
  /** Where a moment sits, from 0 to 100. */
  readonly at: (moment: number) => number;
  readonly ticks: ReadonlyArray<string>;
};

/** The share of the axis that all the waits take together when they are compressed. */
const compressedShare = 0.3;

/**
 * The axis of a run from `start` to `end`. To scale, a moment sits where its time does.
 * Compressed, the waits together take a fixed share of the axis, so that a three-day approval
 * does not flatten every other step.
 */
export const scaleOf = (
  start: number,
  end: number,
  waits: ReadonlyArray<Wait>,
  mode: "Compressed" | "ToScale",
  zone: string,
  live: boolean,
): Scale => {
  const total = Math.max(1, end - start);
  const last = live ? "now" : clockSeconds(end, zone);
  const waited = waits.reduce((sum, [from, to]) => sum + Math.max(0, to - from), 0);
  const active = total - waited;
  if (mode === "ToScale" || waited <= 0 || active <= 0) {
    const quarter = total / 4;
    return {
      at: (moment) => Math.min(100, Math.max(0, ((moment - start) / total) * 100)),
      ticks: [
        clockSeconds(start, zone),
        `+${duration(quarter)}`,
        `+${duration(quarter * 2)}`,
        `+${duration(quarter * 3)}`,
        last,
      ],
    };
  }
  const ordered = waits.toSorted((a, b) => a[0] - b[0]);
  const activeRate = (1 - compressedShare) / active;
  const waitRate = compressedShare / waited;
  const at = (moment: number): number => {
    const clamped = Math.min(end, Math.max(start, moment));
    let share = 0;
    let cursor = start;
    for (const [from, to] of ordered) {
      if (clamped <= from) {
        break;
      }
      share += (from - cursor) * activeRate;
      share += (Math.min(clamped, to) - from) * waitRate;
      cursor = to;
      if (clamped <= to) {
        return share * 100;
      }
    }
    return Math.min(100, (share + Math.max(0, clamped - cursor) * activeRate) * 100);
  };
  return {
    at,
    ticks: [clockSeconds(start, zone), `⋯ ${duration(waited)} of waiting, compressed ⋯`, last],
  };
};
