/** The SVG marks that the HTML and the still picture share. `p` starts each class: `ac` takes its colours from the page, `acs` carries its own. */
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { RING_RADIUS, round, seams, type Arc, type Column, type Frame, type Plot } from "./geometry.ts";
import type { Tone } from "./spec.ts";

export type H = Html.H<never>;
export type Marks = ReadonlyArray<View.Content<never>>;
type Prefix = "ac" | "acs";

export const toned = (p: Prefix, name: string, tone: Tone) => `${p}-${name} ${p}-t-${tone}`;

/** Round at the number, square at the zero line. */
const columnPath = ({ x, y, width, height, below }: Column): string => {
  const r = round(Math.min(4, width / 2, height));
  const [base, end, inward] = below ? [y, y + height, -r] : [y + height, y, r];
  const [far, turn] = [round(x + width), round(end + inward)];
  return `M${x} ${round(base)}V${turn}Q${x} ${round(end)} ${round(x + r)} ${round(end)}H${round(far - r)}Q${far} ${round(end)} ${far} ${turn}V${round(base)}Z`;
};

export const plotMarks = (h: H, plot: Plot, p: Prefix): Marks => {
  const words = (name: string, x: number, y: number, anchor: string, text: string) => h.svgText.attrs({ class: `${p}-${name}`, x: `${x}`, y: `${y}`, "text-anchor": anchor }).children(text);
  return [
    ...plot.ticks.flatMap((tick) => [
      h.line.attrs({ class: `${p}-grid`, x1: `${plot.left}`, y1: `${tick.y}`, x2: `${plot.right}`, y2: `${tick.y}` }),
      words("axis", plot.left - 8, round(tick.y + 4), "end", tick.label),
    ]),
    ...plot.names.map(({ x, y, anchor, text }) => words(`axis ${p}-under-axis`, x, y, anchor, text)),
    ...plot.columns.map((column) => h.path.attrs({ class: `${toned(p, "col", column.tone)}${column.below ? ` ${p}-below` : ""}`, d: columnPath(column) })),
    ...(plot.zero === undefined ? [] : [h.line.attrs({ class: `${p}-base`, x1: `${plot.left}`, y1: `${plot.zero}`, x2: `${plot.right}`, y2: `${plot.zero}` })]),
    ...plot.curves.flatMap(({ runs, tone }) => runs.map((run) => h.polyline.attrs({ class: toned(p, "series", tone), pathLength: "1", points: run.map(({ x, y }) => `${x},${y}`).join(" ") }))),
    ...plot.curves.flatMap(({ dots, tone }) => dots.map(({ x, y }) => h.circle.attrs({ class: toned(p, "dot", tone), cx: `${x}`, cy: `${y}`, r: "4" }))),
    ...plot.said.map(({ role, x, y, anchor, text }) => words(role === "value" ? "value-on" : role, x, y, anchor, text)),
  ];
};
export const viewBox = ({ width, height }: Frame) => `0 0 ${width} ${height}`;

/** The ring of a pie, in a box of 42 by 42. */
export const ringMarks = (h: H, arcs: ReadonlyArray<Arc>, p: Prefix): Marks => {
  const ring = { cx: "21", cy: "21", r: `${RING_RADIUS}`, "stroke-width": "5", fill: "none" };
  return [
    h.circle.attrs({ class: `${p}-ring`, ...ring }),
    ...arcs.filter(({ share, tone }) => share > 0 && tone !== "rest").map(({ share, from, tone }) => h.circle.attrs({ class: toned(p, "part", tone), ...ring, "stroke-dasharray": `${share} ${round(100 - share, 3)}`, "stroke-dashoffset": `${round(-from, 3)}`, transform: "rotate(-90 21 21)" })),
    ...seams(arcs).map((angle) => h.line.attrs({ class: `${p}-seam`, x1: "21", y1: "1", x2: "21", y2: "9", "stroke-width": "0.7", transform: `rotate(${angle} 21 21)` })),
  ];
};
