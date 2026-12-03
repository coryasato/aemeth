import { describe, expect, it } from "@effect/vitest";
import type { PanelGeometry, PanelHeight } from "./panel";
import {
  afterDrag,
  afterKey,
  dragTop,
  gripValue,
  lowered,
  magnetTop,
  nearestStop,
  raised,
  stopsOf,
  toggled,
} from "./panel";

const all: ReadonlyArray<PanelHeight> = ["Resting", "Half", "Full"];

describe("the panel's stops", () => {
  it("moves one stop at a time and stops at both ends", () => {
    expect(all.map(raised)).toEqual(["Half", "Full", "Full"]);
    expect(all.map(lowered)).toEqual(["Resting", "Resting", "Half"]);
  });

  it("expands to full from anywhere and collapses to rest", () => {
    expect(all.map(toggled)).toEqual(["Full", "Full", "Resting"]);
  });

  it("gives the grip a value that rises with the panel", () => {
    expect(all.map((height) => gripValue[height])).toEqual([0, 50, 100]);
  });
});

describe("afterKey", () => {
  it.each([
    ["Resting", "ArrowUp", "Half"],
    ["Half", "ArrowUp", "Full"],
    ["Full", "ArrowUp", "Full"],
    ["Full", "ArrowDown", "Half"],
    ["Resting", "ArrowDown", "Resting"],
    ["Half", "Home", "Resting"],
    ["Half", "End", "Full"],
  ] as const)("from %s, %s gives %s", (height, key, next) => {
    expect(afterKey(height, key)).toBe(next);
  });

  it("leaves every other key to the page", () => {
    for (const key of ["Enter", " ", "ArrowLeft", "Escape", "a"]) {
      expect(afterKey("Half", key)).toBeUndefined();
    }
  });
});

describe("afterDrag", () => {
  it("takes a short drag as a press", () => {
    for (const height of all) {
      expect(afterDrag(height, 500, 477)).toBe(height);
      expect(afterDrag(height, 500, 523)).toBe(height);
    }
  });

  it.each([
    ["Resting", 500, 476, "Half"],
    ["Resting", 500, 301, "Half"],
    ["Resting", 500, 300, "Full"],
    ["Half", 500, 420, "Full"],
    ["Full", 300, 324, "Half"],
    ["Full", 300, 500, "Resting"],
    ["Half", 300, 900, "Resting"],
    ["Full", 500, 100, "Full"],
    ["Resting", 100, 600, "Resting"],
  ] as const)("from %s, a drag from %i to %i gives %s", (height, from, to, next) => {
    expect(afterDrag(height, from, to)).toBe(next);
  });
});

// A page from 0 to 900 whose gate begins at 150, with the panel at rest at 600.
const page = (tops: Partial<PanelGeometry["tops"]> = {}): PanelGeometry => ({
  pageTop: 0,
  pageWidth: 1440,
  pageBottom: 900,
  gateTop: 150,
  tops: { Resting: 600, Half: null, Full: null, ...tops },
});

describe("stopsOf", () => {
  it("places the stops not yet drawn as the stylesheet does, highest first", () => {
    expect(stopsOf(page())).toEqual([
      { height: "Full", top: 216 },
      { height: "Half", top: 405 },
      { height: "Resting", top: 600 },
    ]);
  });

  it("takes a stop's top as measured once it has been drawn", () => {
    expect(stopsOf(page({ Half: 410, Full: 220 })).map((stop) => stop.top)).toEqual([
      220, 410, 600,
    ]);
  });

  it("leaves half out beside a gate so short that half is no higher than resting", () => {
    expect(stopsOf(page({ Resting: 380 })).map((stop) => stop.height)).toEqual(["Full", "Resting"]);
  });
});

describe("dragTop", () => {
  it("follows the pointer from where the panel was", () => {
    expect(dragTop(page(), 600, 610, 500)).toBe(490);
    expect(dragTop(page(), 216, 226, 400)).toBe(390);
  });

  it("goes no lower than at rest and no higher than raised", () => {
    expect(dragTop(page(), 600, 610, 890)).toBe(600);
    expect(dragTop(page(), 216, 226, 0)).toBe(216);
    expect(dragTop(page(), 600, 610, -400)).toBe(216);
  });
});

describe("nearestStop", () => {
  it.each([
    [600, "Resting"],
    [510, "Resting"],
    [500, "Half"],
    [311, "Half"],
    [310, "Full"],
    [0, "Full"],
  ] as const)("snaps a top at %i to %s", (top, height) => {
    expect(nearestStop(page(), top)).toBe(height);
  });
});

describe("magnetTop", () => {
  it.each([
    [600, 600],
    [570, 600],
    [560, 600],
    [559, 559],
    [446, 446],
    [445, 405],
    [380, 405],
    [365, 405],
    [364, 364],
    [257, 257],
    [256, 216],
    [216, 216],
  ] as const)("draws a held top at %i at %i", (top, drawn) => {
    expect(magnetTop(page(), top)).toBe(drawn);
  });
});
