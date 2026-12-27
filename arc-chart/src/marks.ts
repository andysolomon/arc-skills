/** The SVG marks that the HTML and the still picture share. `p` starts each class: `ac` takes its colours from the page, `acs` carries its own. */
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { RING_RADIUS, round, seams, type Arc, type Column, type Frame, type Plot, type Point, type Quadrants, type Radar, type Tag } from "./geometry.ts";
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

/** Words of one line or two. */
const tag = (h: H, name: string, { x, y, lines, anchor }: Tag, more: Readonly<Record<string, string>> = {}) =>
  h.svgText.attrs({ class: name, x: `${x}`, y: `${y}`, "text-anchor": anchor, ...more }).children(...(lines.length === 1 ? lines : lines.map((line, i) => h.tspan.attrs({ x: `${x}`, y: `${round(y + i * 15)}` }).children(line))));
const corners = (points: ReadonlyArray<Point>) => points.map(({ x, y }) => `${x},${y}`).join(" ");

export const radarMarks = (h: H, { middle, rings, spokes, curves }: Radar, isRound: boolean, p: Prefix): Marks => {
  // The curve the chart is about lies on top.
  const drawn = curves.toSorted((a, b) => Number(b.tone !== "s1") - Number(a.tone !== "s1"));
  return [
    ...rings.filter(({ radius }) => radius > 0).map(({ radius }) =>
      isRound
        ? h.circle.attrs({ class: `${p}-web`, cx: `${middle.x}`, cy: `${middle.y}`, r: `${radius}` })
        : h.polygon.attrs({ class: `${p}-web`, points: corners(spokes.map(({ angle }) => ({ x: round(middle.x + radius * Math.cos(angle)), y: round(middle.y + radius * Math.sin(angle)) }))) }),
    ),
    ...spokes.map(({ end }) => h.line.attrs({ class: `${p}-grid`, x1: `${middle.x}`, y1: `${middle.y}`, x2: `${end.x}`, y2: `${end.y}` })),
    ...rings.filter(({ label }) => label !== "").map(({ radius, label }) => h.svgText.attrs({ class: `${p}-ring-at`, x: `${round(middle.x + 4)}`, y: `${round(middle.y - radius + 11)}` }).children(label)),
    ...drawn.map(({ tone, isFilled, points }) => h.polygon.attrs({ class: `${toned(p, "loop", tone)}${isFilled ? ` ${p}-filled` : ""}`, pathLength: "1", points: corners(points) })),
    ...drawn.flatMap(({ tone, points }) => points.map(({ x, y }) => h.circle.attrs({ class: toned(p, "corner", tone), cx: `${x}`, cy: `${y}`, r: "3" }))),
    ...spokes.map(({ name }) => tag(h, `${p}-tag`, name)),
  ];
};

export const quadrantMarks = (h: H, plot: Quadrants, p: Prefix): Marks => {
  const { left, right, top, bottom, spots } = plot;
  const [x, y] = [(left + right) / 2, (top + bottom) / 2].map((n) => round(n)) as [number, number];
  const key = spots.find(({ isKey }) => isKey);
  const line = (x1: number, y1: number, x2: number, y2: number) => h.line.attrs({ class: `${p}-cross`, x1: `${x1}`, y1: `${y1}`, x2: `${x2}`, y2: `${y2}` });
  return [
    // The part the chart is about.
    ...(key === undefined ? [] : [h.rect.attrs({ class: `${p}-lit`, x: `${key.x >= x ? x : left}`, y: `${key.y <= y ? top : y}`, width: `${round(key.x >= x ? right - x : x - left)}`, height: `${round(key.y <= y ? y - top : bottom - y)}` })]),
    h.rect.attrs({ class: `${p}-frame`, x: `${left}`, y: `${top}`, width: `${round(right - left)}`, height: `${round(bottom - top)}`, rx: "4" }),
    line(x, top, x, bottom),
    line(left, y, right, y),
    ...plot.names.flatMap((name) => (name === undefined ? [] : [tag(h, `${p}-tag ${p}-quiet`, name)])),
    ...plot.ends.map(({ isUp, ...end }) => tag(h, `${p}-tag ${p}-quiet`, end, isUp ? { transform: `rotate(-90 ${end.x} ${end.y})` } : {})),
    ...spots.flatMap(({ said, ...spot }) => (said?.leader === undefined ? [] : [h.line.attrs({ class: `${p}-leader`, x1: `${spot.x}`, y1: `${spot.y}`, x2: `${said.leader.x}`, y2: `${said.leader.y}` })])),
    ...spots.map((spot) => h.circle.attrs({ class: toned(p, "spot", spot.isKey ? "s1" : "dim"), cx: `${spot.x}`, cy: `${spot.y}`, r: "5" })),
    ...spots.flatMap(({ said, isKey }) => (said === undefined ? [] : [tag(h, `${p}-tag${said.isOver ? ` ${p}-over` : ""}${isKey ? ` ${p}-strong` : ""}`, said)])),
  ];
};

/** The ring of a pie, in a box of 42 by 42. */
export const ringMarks = (h: H, arcs: ReadonlyArray<Arc>, p: Prefix): Marks => {
  const ring = { cx: "21", cy: "21", r: `${RING_RADIUS}`, "stroke-width": "5", fill: "none" };
  return [
    h.circle.attrs({ class: `${p}-ring`, ...ring }),
    ...arcs.filter(({ share, tone }) => share > 0 && tone !== "rest").map(({ share, from, tone }) => h.circle.attrs({ class: toned(p, "part", tone), ...ring, "stroke-dasharray": `${share} ${round(100 - share, 3)}`, "stroke-dashoffset": `${round(-from, 3)}`, transform: "rotate(-90 21 21)" })),
    ...seams(arcs).map((angle) => h.line.attrs({ class: `${p}-seam`, x1: "21", y1: "1", x2: "21", y2: "9", "stroke-width": "0.7", transform: `rotate(${angle} 21 21)` })),
  ];
};
