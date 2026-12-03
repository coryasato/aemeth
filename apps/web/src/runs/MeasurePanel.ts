import { Mount } from "@effect/ui";
import { Effect, Queue, Stream } from "effect";

/** Where the page, the gate and the run's panel are, in the window's pixels. */
export interface PanelPlace {
  readonly pageTop: number;
  readonly pageWidth: number;
  readonly pageBottom: number;
  readonly gateTop: number;
  readonly panelTop: number;
}

const placeOf = (panel: HTMLElement): PanelPlace => {
  const page = panel.parentElement?.getBoundingClientRect() ?? panel.getBoundingClientRect();
  const gate = panel.parentElement?.querySelector(".gatebox")?.getBoundingClientRect();
  return {
    pageTop: page.top,
    pageWidth: page.width,
    pageBottom: page.bottom,
    gateTop: gate?.top ?? page.top,
    panelTop: panel.getBoundingClientRect().top,
  };
};

/**
 * Measures a waiting run's panel (design decision 86) each time it or its page changes size, as
 * when it is pulled to another stop or the window is resized, so that a drag of its grip can
 * follow the pointer between the highest and the lowest stop and snap to the nearest.
 */
export const MeasurePanel = Mount.makeStream("MeasurePanel", {}, (panel: HTMLElement) =>
  Stream.callback<PanelPlace>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const observer = new ResizeObserver(() => Queue.offerUnsafe(queue, placeOf(panel)));
        observer.observe(panel);
        if (panel.parentElement !== null) {
          observer.observe(panel.parentElement);
        }
        return observer;
      }),
      (observer) => Effect.sync(() => observer.disconnect()),
    ),
  ),
);
