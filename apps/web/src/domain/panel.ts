import { Schema } from "effect";

/**
 * How far a waiting run's bottom panel (its tabs and the inspector) is pulled up over the gate
 * (design decision 86): at rest under the gate, at half, or raised in full, where the gate is one
 * line that keeps Deny and Approve.
 */
export const PanelHeight = Schema.Literals(["Resting", "Half", "Full"]);
export type PanelHeight = typeof PanelHeight.Type;

const heights: ReadonlyArray<PanelHeight> = ["Resting", "Half", "Full"];

const by = (height: PanelHeight, stops: number): PanelHeight =>
  heights[Math.min(Math.max(heights.indexOf(height) + stops, 0), heights.length - 1)] ?? height;

/** One stop up, as the grip's ↑ moves it; full stays full. */
export const raised = (height: PanelHeight): PanelHeight => by(height, 1);

/** One stop down, as the grip's ↓ moves it; resting stays resting. */
export const lowered = (height: PanelHeight): PanelHeight => by(height, -1);

/** "Expand" raises the panel to full from wherever it is, and "Collapse" lowers it to rest. */
export const toggled = (height: PanelHeight): PanelHeight =>
  height === "Full" ? "Resting" : "Full";

/** A drag shorter than this, in pixels, is a press: the panel stays where it was. */
const dragSlop = 24;

/** A drag this long, in pixels, or longer moves the panel two stops. */
const dragTwoStops = 200;

/**
 * Where a drag of the grip leaves the panel, from where the press began and where it ended (in
 * the page's pixels, down being larger): it snaps one stop in the direction moved, or two for a
 * long drag.
 */
export const afterDrag = (height: PanelHeight, from: number, to: number): PanelHeight => {
  const moved = from - to;
  const distance = Math.abs(moved);
  if (distance < dragSlop) {
    return height;
  }
  const stops = distance >= dragTwoStops ? 2 : 1;
  return by(height, moved > 0 ? stops : -stops);
};

/**
 * Where the run's page and its parts are, in the window's pixels (down being larger), as the
 * browser measured them for one gate: the page's top and bottom, the gate's top, and the panel's
 * top at each height it has been drawn at since the page last changed size.
 */
export const PanelGeometry = Schema.Struct({
  pageTop: Schema.Finite,
  pageWidth: Schema.Finite,
  pageBottom: Schema.Finite,
  gateTop: Schema.Finite,
  tops: Schema.Struct({
    Resting: Schema.NullOr(Schema.Finite),
    Half: Schema.NullOr(Schema.Finite),
    Full: Schema.NullOr(Schema.Finite),
  }),
});
export type PanelGeometry = typeof PanelGeometry.Type;

/**
 * How far below the gate's top a raised panel begins, until it has been drawn there: the gate's
 * one line and the 12 pixels above the panel. On a phone the line wraps its buttons under it.
 */
const fullBelowGate = (geometry: PanelGeometry) => (geometry.pageWidth <= phoneWidth ? 92 : 66);

/** The widest page laid out as a phone's, as the stylesheet says. */
const phoneWidth = 600;

/** The share of the page a panel at half takes, as the stylesheet draws it. */
const halfShare = 0.55;

/**
 * The panel's top at each stop, highest first: as measured where it has been drawn, and
 * otherwise as the stylesheet places it. A stop that would not lie strictly between its
 * neighbors, as half does beside a short gate, is left out: there it is the same as resting.
 */
export const stopsOf = (
  geometry: PanelGeometry,
): ReadonlyArray<{ readonly height: PanelHeight; readonly top: number }> => {
  const resting =
    geometry.tops.Resting ?? Math.round(geometry.pageBottom - 0.3 * pageHeight(geometry));
  const full = Math.min(geometry.tops.Full ?? geometry.gateTop + fullBelowGate(geometry), resting);
  const half =
    geometry.tops.Half ?? Math.round(geometry.pageBottom - halfShare * pageHeight(geometry));
  return [
    { height: "Full" as const, top: full },
    ...(half > full && half < resting ? [{ height: "Half" as const, top: half }] : []),
    ...(resting > full ? [{ height: "Resting" as const, top: resting }] : []),
  ];
};

const pageHeight = (geometry: PanelGeometry) => geometry.pageBottom - geometry.pageTop;

/**
 * Where the panel's top is while its grip is held: it follows the pointer, from where it was
 * when the press began, and goes no higher than raised and no lower than at rest.
 */
export const dragTop = (
  geometry: PanelGeometry,
  from: number,
  pressedAt: number,
  pointerAt: number,
): number => {
  const stops = stopsOf(geometry);
  const highest = stops[0]?.top ?? from;
  const lowest = stops.at(-1)?.top ?? from;
  return Math.min(Math.max(from + pointerAt - pressedAt, highest), lowest);
};

/** The stop nearest a top, which is where the panel snaps when its grip is let go. */
export const nearestStop = (geometry: PanelGeometry, top: number): PanelHeight =>
  stopsOf(geometry).reduce<{ readonly height: PanelHeight; readonly away: number }>(
    (best, stop) =>
      Math.abs(stop.top - top) < best.away
        ? { height: stop.height, away: Math.abs(stop.top - top) }
        : best,
    { height: "Resting", away: Number.POSITIVE_INFINITY },
  ).height;

/** The grip's keys, as a window splitter takes them: ↑ and ↓ a stop, Home and End to the ends. */
export const afterKey = (height: PanelHeight, key: string): PanelHeight | undefined =>
  key === "ArrowUp"
    ? raised(height)
    : key === "ArrowDown"
      ? lowered(height)
      : key === "Home"
        ? "Resting"
        : key === "End"
          ? "Full"
          : undefined;

/** The grip's value as a separator reads it, from 0 at rest to 100 raised. */
export const gripValue: Record<PanelHeight, number> = { Resting: 0, Half: 50, Full: 100 };

/** What a screen reader says the grip's value is. */
export const gripWords: Record<PanelHeight, string> = {
  Resting: "at rest under the gate",
  Half: "pulled up halfway over the gate",
  Full: "raised over the gate",
};

/** How near a stop, in pixels, a held panel is pulled onto it. */
const magnetReach = 40;

/**
 * Where a held panel's top is drawn: on a stop, once the drag brings it within reach of one, so
 * that each stop is felt; elsewhere where the drag puts it.
 */
export const magnetTop = (geometry: PanelGeometry, top: number): number => {
  const stop = stopsOf(geometry).find((each) => Math.abs(each.top - top) <= magnetReach);
  return stop === undefined ? top : stop.top;
};
