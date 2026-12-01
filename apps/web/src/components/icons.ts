import type { Html } from "@effect/ui/html";

// Aemeth's icons: outlines after Tabler's (MIT), drawn on a 24-unit grid with a 2-unit stroke in
// the text's color (design decision 15). Each is its shapes as data, drawn by `Icon`.

type Shape =
  | { readonly path: string }
  | { readonly circle: readonly [cx: number, cy: number, r: number] }
  | { readonly rect: readonly [x: number, y: number, width: number, height: number, rx: number] };

const icons = {
  // Run states.
  notStarted: [{ circle: [12, 12, 9] }, { path: "M12 7v5l3 2" }],
  running: [{ path: "M12 3a9 9 0 1 0 9 9" }],
  waiting: [{ circle: [12, 12, 9] }, { path: "M10 9v6" }, { path: "M14 9v6" }],
  undoing: [{ path: "M9 14l-4-4 4-4" }, { path: "M5 10h9a5 5 0 0 1 0 10h-2" }],
  finishing: [{ path: "M5 21V4" }, { path: "M5 5h12l-2.5 4 2.5 4H5" }],
  succeeded: [{ path: "M5 12l5 5L20 7" }],
  failed: [{ path: "M6 6l12 12" }, { path: "M18 6L6 18" }],
  cancelled: [{ circle: [12, 12, 9] }, { path: "M5.6 5.6l12.8 12.8" }],
  attention: [{ path: "M12 4l9 16H3z" }, { path: "M12 10v4" }, { path: "M12 17v.01" }],
  // Who.
  person: [{ circle: [12, 8, 3.5] }, { path: "M5 20v-1a7 7 0 0 1 14 0v1" }],
  service: [
    { rect: [5, 8, 14, 11, 2] },
    { path: "M12 8V4" },
    { path: "M9 13v.01" },
    { path: "M15 13v.01" },
  ],
  // The navigation and the bars.
  needs: [{ path: "M4 13h4l1.5 3h5L16 13h4" }, { path: "M4 13l2.5-8h11L20 13v6H4z" }],
  runs: [{ path: "M8 5l11 7-11 7z" }],
  recipes: [
    { path: "M9 6h11" },
    { path: "M9 12h11" },
    { path: "M9 18h11" },
    { path: "M4.5 6v.01" },
    { path: "M4.5 12v.01" },
    { path: "M4.5 18v.01" },
  ],
  plus: [{ path: "M12 5v14" }, { path: "M5 12h14" }],
  fold: [{ rect: [4, 5, 16, 14, 2] }, { path: "M9.5 5v14" }, { path: "M16 10l-2 2 2 2" }],
  unfold: [{ rect: [4, 5, 16, 14, 2] }, { path: "M9.5 5v14" }, { path: "M14 10l2 2-2 2" }],
  preview: [{ rect: [4, 5, 16, 14, 2] }, { path: "M14.5 5v14" }],
  close: [{ path: "M6 6l12 12" }, { path: "M18 6L6 18" }],
  chevronDown: [{ path: "M6 9l6 6 6-6" }],
  // The theme switcher: a small sun, its eight rays apart from it.
  theme: [
    { circle: [12, 12, 3.5] },
    { path: "M12 2.5v2.5" },
    { path: "M12 19v2.5" },
    { path: "M2.5 12h2.5" },
    { path: "M19 12h2.5" },
    { path: "M5.3 5.3l1.8 1.8" },
    { path: "M16.9 16.9l1.8 1.8" },
    { path: "M5.3 18.7l1.8-1.8" },
    { path: "M16.9 7.1l1.8-1.8" },
  ],
} as const satisfies Record<string, ReadonlyArray<Shape>>;

export type IconName = keyof typeof icons;

const shapeOf = <M>(h: Html.H<M>, shape: Shape) =>
  "path" in shape
    ? h.path.attr("d", shape.path)
    : "circle" in shape
      ? h.circle.attrs({
          cx: String(shape.circle[0]),
          cy: String(shape.circle[1]),
          r: String(shape.circle[2]),
        })
      : h.rect.attrs({
          x: String(shape.rect[0]),
          y: String(shape.rect[1]),
          width: String(shape.rect[2]),
          height: String(shape.rect[3]),
          rx: String(shape.rect[4]),
        });

/**
 * An icon. With a `label` it is an image a screen reader names; without one it is decoration,
 * and the words beside it say what it means.
 */
export const Icon = <M>(h: Html.H<M>, name: IconName, label?: string) =>
  h.svg
    .class("ico")
    .attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      ...(label === undefined ? { "aria-hidden": "true" } : { role: "img", "aria-label": label }),
    })
    .children(icons[name].map((shape) => shapeOf(h, shape)));

const ring = (n: number, r: number, step: number): string =>
  Array.from({ length: n }, (_, i) => {
    const angle = (-90 + (360 / n) * i * step) * (Math.PI / 180);
    return `${(50 + r * Math.cos(angle)).toFixed(2)},${(50 + r * Math.sin(angle)).toFixed(2)}`;
  }).join(" ");

/**
 * The seal: a circle, a heptagon and a seven-pointed star, in brass (design decision 21). Below
 * 40 pixels the strokes are heavier and the inner circle is left out.
 */
export const Seal = <M>(h: Html.H<M>, size: number) => {
  const small = size < 40;
  return h.svg
    .class("seal")
    .attrs({
      viewBox: "0 0 100 100",
      role: "img",
      "aria-label": "Aemeth",
      width: String(size),
      height: String(size),
      fill: "none",
      stroke: "currentColor",
      "stroke-linejoin": "round",
      "stroke-linecap": "round",
    })
    .children(
      h.g
        .attr("stroke-width", small ? "5" : "2.2")
        .children(
          h.circle.attrs({ cx: "50", cy: "50", r: "46" }),
          h.polygon.attr("points", ring(7, 46, 1)),
          h.polygon.attr("points", ring(7, 46, 3)),
          small ? null : h.circle.attrs({ cx: "50", cy: "50", r: "10.4" }),
        ),
    );
};
