/** The charts that put marks on a ground: where things happened, how often by zone, how thickly, and how they moved. */
import { fit, type Frame } from "./frame.ts";
import { at, boxOf, drawGround, glyph, key, n, paint, shapeSign, sideSign, words, type Area, type Drawn, type H, type Mark, type Marks, type Table } from "./marks.ts";
import { label, round, short, widthOf } from "./numbers.ts";
import type { DensitySpec, EventsSpec, Ground, Side, Track, TracksSpec, ZonesSpec } from "./spec.ts";
import type { Pt } from "./surfaces.ts";

/** The colours a rule can be made of, which differ by theme and by light or dark. */
export interface Paints {
  readonly of: (side: Side | undefined) => string;
  /** The ground's own colour, with nothing showing through it. */
  readonly turf: string;
  readonly light: string;
  readonly shade: string;
  readonly mix: (from: string, to: string, share: number) => string;
}
export interface Body extends Drawn {
  readonly table: Table;
  /** Rules that make the picture move. A still has none. */
  readonly css?: string;
  /** Rules whose colours are mixed from the theme's, such as a surface's steps from its ground to its side. */
  readonly paint?: (paints: Paints) => string;
}

export const spot = ([x, y]: Pt): string => `${short(round(x, 2))}, ${short(round(y, 2))}`;
const under = (f: Frame) => f.top + f.height + 16;
const span = ({ left, right }: Area) => right - left;
/** The columns of a table that some row fills. */
export const filled = (head: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): Table => {
  const keep = head.map((_, i) => rows.length === 0 || rows.some((row) => row[i] !== ""));
  return { head: head.filter((_, i) => keep[i]), rows: rows.map((row) => row.filter((_, i) => keep[i])) };
};

/** More marks than this with a label would write over each other, so the labels then stay in the table. */
export const MOST_TAGS = 12;
/** A mark's radius: 4.5, or by its value, so that the area grows with it. */
export const radiusOf = (value: number | undefined, most: number): number => (value === undefined || most === 0 ? 4.5 : 3 + 6.5 * Math.sqrt(value / most));

const arrow = (h: H, [ax, ay]: Pt, [bx, by]: Pt): Marks => {
  const long = Math.hypot(bx - ax, by - ay);
  if (long < 4) return [];
  const [ux, uy] = [(bx - ax) / long, (by - ay) / long];
  const [nx, ny] = [bx - ux * 7, by - uy * 7];
  return [
    h.line.attrs({ class: "sc-go", x1: n(ax), y1: n(ay), x2: n(nx), y2: n(ny) }),
    h.polygon.attrs({ class: "sc-head", points: `${n(bx)},${n(by)} ${n(nx - uy * 3.2)},${n(ny + ux * 3.2)} ${n(nx + uy * 3.2)},${n(ny - ux * 3.2)}` }),
  ];
};

/** How large a mark is drawn `since` seconds after it arrived: it grows past its size and settles, in under half a second. */
export const POP = 0.43;
export const popOf = (since: number): number => { const k = Math.min(1, Math.max(0, since / POP)); return 1 - (1 - k) ** 4 + 0.15 * Math.sin(k * Math.PI); };

/** With `since`, only the marks that have arrived are drawn: it says how many seconds ago each one did, and a number below 0 is not yet. */
export const eventsBody = (h: H, spec: EventsSpec, area: Area, id: string, since?: (index: number) => number): Body => {
  const f = fit(spec.ground, area.left, area.top, span(area));
  const g = drawGround(h, spec.ground, f, id);
  const here = (i: number) => since === undefined || since(i) > 0;
  const tagged = spec.marks.filter((m) => m.label !== undefined).length <= MOST_TAGS;
  const tags = spec.marks.flatMap((m, i): Marks => {
    if (!tagged || m.label === undefined || !here(i)) return [];
    const [[x, y], r] = [f.place(m.at), radiusOf(m.value, spec.most)];
    const left = x + r + 5 + widthOf(m.label, 12) > f.left + f.width;
    return [words(h, "sc-tag", left ? x - r - 5 : x + r + 5, y + 4, m.label, left ? "end" : "start")];
  });
  const sides = spec.sides.filter((side) => spec.marks.some((m) => m.side === side));
  const k = key(h, [...sides.map((side) => sideSign(h, side)), ...spec.shapes.map((shape) => shapeSign(h, shape))], { ...area, top: under(f) });
  return {
    marks: [
      ...g.under, ...g.lines,
      h.g.attrs({ "clip-path": g.clip }).children(...spec.marks.flatMap((m, i) => (m.to === undefined || !here(i) ? [] : arrow(h, f.place(m.at), f.place(m.to))))),
      ...spec.marks.flatMap((m, i) => (here(i) ? [at(h, "sc-ev", f.place(m.at), glyph(h, m.shape, radiusOf(m.value, spec.most) * (since === undefined ? 1 : popOf(since(i))), m.side))] : [])),
      ...tags, ...k.marks,
    ],
    bottom: k.bottom,
    table: filled(
      ["Side", "Result", "Label", `At (${spec.ground.surface.unit || "x, y"})`, "To", "Value"],
      spec.marks.map((m) => [m.side?.name ?? "", m.result ?? "", m.label ?? "", spot(m.at), m.to === undefined ? "" : spot(m.to), m.value === undefined ? "" : short(m.value)]),
    ),
  };
};

/** How strongly a zone is filled, from its share of the largest. Nothing is drawn for nothing. */
export const heat = (share: number): number => (share <= 0 ? 0 : round(0.12 + 0.73 * Math.min(1, share), 3));

/** A ramp from none to the most, with the numbers at its ends. */
export const ramp = (h: H, of: Side | undefined, low: string, high: string, { left, top }: Area): Drawn => {
  const from = left + widthOf(low, 12) + 8;
  return {
    marks: [
      words(h, "sc-axis", left, top + 11, low),
      ...[0.2, 0.4, 0.6, 0.8, 1].map((share, i) => h.rect.attrs({ ...paint("h", of), x: n(from + i * 18), y: n(top + 1), width: "17", height: "11", rx: "2", "fill-opacity": `${heat(share)}` })),
      words(h, "sc-axis", from + 5 * 18 + 7, top + 11, high),
    ],
    bottom: top + 16,
  };
};

export const zonesBody = (h: H, spec: ZonesSpec, area: Area, id: string): Body => {
  const { ground, cols, rows, values, max, style } = spec;
  const f = fit(ground, area.left, area.top, span(area));
  const g = drawGround(h, ground, f, id);
  const [dx, dy] = [(ground.x1 - ground.x0) / cols, (ground.y1 - ground.y0) / rows];
  const cells: Array<Mark> = [];
  const numbers: Array<Mark> = [];
  for (const [r, row] of values.entries()) {
    for (const [c, value] of row.entries()) {
      const [a, b]: readonly [Pt, Pt] = [[ground.x0 + c * dx, ground.y0 + r * dy], [ground.x0 + (c + 1) * dx, ground.y0 + (r + 1) * dy]];
      cells.push(h.rect.attrs({ ...paint("h", spec.of, "sc-gap"), ...boxOf(f, a, b), "fill-opacity": `${heat(value / max)}`, "data-zone": `${c + 1} ${r + 1}` }));
      const [[x, y], text] = [f.place([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), label(value, style)];
      const [wide, high] = ground.up ? [dy * f.scale, dx * f.scale] : [dx * f.scale, dy * f.scale];
      if (high >= 22 && wide >= widthOf(text, 12) + 6) numbers.push(words(h, "sc-cell", x, y + 4, text, "middle"));
    }
  }
  const k = ramp(h, spec.of, label(0, style), label(max, style), { ...area, top: under(f) });
  return {
    marks: [...g.under, h.g.attrs({ "clip-path": g.clip }).children(...cells), ...g.lines, ...numbers, ...k.marks],
    bottom: k.bottom,
    table: { head: ["", ...Array.from({ length: cols }, (_, c) => `${c + 1}`)], rows: values.map((row, r) => [`${r + 1}`, ...row.map((value) => label(value, style))]) },
  };
};

/** The shares of the peak at which a band begins. Each band lies over the ones before it, so the fill deepens in steps. */
export const LEVELS = [0.12, 0.28, 0.46, 0.64, 0.82] as const;

export interface Grid {
  readonly nx: number;
  readonly ny: number;
  /** How thick the events lie at a corner of the grid, as a share of the thickest. */
  readonly value: (i: number, j: number) => number;
  readonly spot: (i: number, j: number) => Pt;
}
/** How thickly the events lie over the view: each spreads as a bell `bandwidth` wide, and the thickest corner is 1. */
export const densityGrid = (ground: Ground, points: ReadonlyArray<Pt>, bandwidth: number, cells = 64): Grid => {
  const [long, wide] = [ground.x1 - ground.x0, ground.y1 - ground.y0];
  const [nx, ny] = long >= wide ? [cells, Math.max(8, Math.round((cells * wide) / long))] : [Math.max(8, Math.round((cells * long) / wide)), cells];
  const spotOf = (i: number, j: number): Pt => [ground.x0 + (i * long) / nx, ground.y0 + (j * wide) / ny];
  const values = new Float64Array((nx + 1) * (ny + 1));
  let most = 0;
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const [x, y] = spotOf(i, j);
      let sum = 0;
      for (const [px, py] of points) sum += Math.exp(-((x - px) ** 2 + (y - py) ** 2) / (2 * bandwidth ** 2));
      values[j * (nx + 1) + i] = sum;
      most = Math.max(most, sum);
    }
  }
  return { nx, ny, value: (i, j) => (most === 0 ? 0 : values[j * (nx + 1) + i]! / most), spot: spotOf };
};

/** The outline of where the grid is at `level` or above, as closed pieces that all turn the same way, so they fill as one shape with no seams. */
export const band = (grid: Grid, level: number): ReadonlyArray<ReadonlyArray<Pt>> => {
  const pieces: Array<ReadonlyArray<Pt>> = [];
  for (let j = 0; j < grid.ny; j++) {
    let run = -1;
    const flush = (end: number) => { if (run >= 0) pieces.push([grid.spot(run, j), grid.spot(end, j), grid.spot(end, j + 1), grid.spot(run, j + 1)]); run = -1; };
    for (let i = 0; i < grid.nx; i++) {
      const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]] as const;
      const values = corners.map(([ci, cj]) => grid.value(ci, cj));
      const inside = values.map((value) => value >= level);
      if (inside.every(Boolean)) { if (run < 0) run = i; continue; }
      flush(i);
      if (!inside.some(Boolean)) continue;
      const piece: Array<Pt> = [];
      for (let k = 0; k < 4; k++) {
        const next = (k + 1) % 4;
        const [a, b] = [grid.spot(...corners[k]!), grid.spot(...corners[next]!)];
        if (inside[k]) piece.push(a);
        if (inside[k] !== inside[next]) { const share = (level - values[k]!) / (values[next]! - values[k]!); piece.push([a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share]); }
      }
      pieces.push(piece);
    }
    flush(grid.nx);
  }
  return pieces;
};

export const densityBody = (h: H, spec: DensitySpec, area: Area, id: string): Body => {
  const f = fit(spec.ground, area.left, area.top, span(area));
  const g = drawGround(h, spec.ground, f, id);
  const grid = densityGrid(spec.ground, spec.points, spec.bandwidth);
  const bands = LEVELS.map((level) =>
    h.path.attrs({ ...paint("h", spec.of, "sc-band"), "fill-opacity": ".17", "data-level": `${level}`, d: band(grid, level).map((piece) => `M${piece.map((p) => f.place(p)).map(([x, y]) => `${n(x, 2)} ${n(y, 2)}`).join("L")}Z`).join("") }),
  );
  const k = ramp(h, spec.of, "fewer", "more", { ...area, top: under(f) });
  let peak: readonly [number, number] = [0, 0];
  for (let j = 0; j <= grid.ny; j++) for (let i = 0; i <= grid.nx; i++) if (grid.value(i, j) > grid.value(...peak)) peak = [i, j];
  return {
    marks: [...g.under, h.g.attrs({ "clip-path": g.clip }).children(...bands), ...g.lines, ...k.marks],
    bottom: k.bottom,
    table: filled(["Of", "Events", `Thickest at (${spec.ground.surface.unit || "x, y"})`], [[spec.of?.name ?? "", `${spec.points.length}`, spot(grid.spot(...peak))]]),
  };
};

/** Where a track is at a time: at its first spot before it starts, at its last after it ends, and on the straight line between two points. */
export const whereAt = ({ points }: Track, t: number): Pt => {
  const next = points.findIndex((p) => p.t > t);
  if (next === 0) return points[0]!.at;
  if (next < 0) return points.at(-1)!.at;
  const [a, b] = [points[next - 1]!, points[next]!];
  const share = (t - a.t) / (b.t - a.t);
  return [a.at[0] + (b.at[0] - a.at[0]) * share, a.at[1] + (b.at[1] - a.at[1]) * share];
};

/** How long the last picture is held before the tracks start again, in seconds. */
export const HOLD = 1.5;
const whoOf = (track: Track, i: number): string => track.label ?? (track.ball ? "Ball" : `${i + 1}`);

/** The tracks at `time`, or with no time the whole run: a picture that plays it where pictures can move, and shows its end where they can't. */
export const tracksBody = (h: H, spec: TracksSpec, area: Area, id: string, time: number | undefined): Body => {
  const f = fit(spec.ground, area.left, area.top, span(area));
  const g = drawGround(h, spec.ground, f, id);
  const [t, cycle] = [Math.min(spec.duration, Math.max(0, time ?? spec.duration)), spec.duration + HOLD];
  const share = (seconds: number) => `${n((Math.min(seconds, spec.duration) / cycle) * 100, 3)}%`;
  const css: Array<string> = [];
  const trails: Array<Mark> = [];
  const who: Array<Mark> = [];
  // The ball is drawn last, over whoever holds it.
  for (const [i, track] of [...spec.tracks.entries()].sort(([, a], [, b]) => Number(a.ball) - Number(b.ball))) {
    const side: Side | "ink" | undefined = track.ball ? "ink" : track.side;
    const passed = [...track.points.filter((p) => p.t <= t).map((p) => p.at), ...(time === undefined ? [] : [whereAt(track, t)])].map((p) => f.place(p));
    const d = passed.map(([x, y], k) => `${k === 0 ? "M" : "L"}${n(x)} ${n(y)}`).join("");
    if (passed.length > 1) trails.push(h.path.attrs({ ...paint("o", side, `sc-trail sc-p${i}`), d, pathLength: "1" }));
    const [x, y] = f.place(whereAt(track, t));
    const r = track.ball ? 3.8 : 7;
    const name = track.label ?? "";
    who.push(
      at(h, `sc-who sc-m${i}`, [x, y],
        track.ball ? h.circle.attrs({ class: "sc-ball", r: n(r) }) : h.circle.attrs({ ...paint("f", side), r: n(r) }),
        ...(name === "" ? [] : [...name].length <= 2 && !track.ball ? [words(h, "sc-on", 0, 3.2, name, "middle")] : [words(h, "sc-tag", 0, -r - 5, name, "middle")]),
      ),
    );
    if (time !== undefined) continue;
    const places = track.points.map((p) => ({ t: p.t, at: f.place(p.at) }));
    const [first, last] = [places[0]!, places.at(-1)!];
    const stops = [`0%{transform:translate(${n(first.at[0])}px,${n(first.at[1])}px)}`, ...places.map((p) => `${share(p.t)}{transform:translate(${n(p.at[0])}px,${n(p.at[1])}px)}`), `100%{transform:translate(${n(last.at[0])}px,${n(last.at[1])}px)}`];
    css.push(`@keyframes ${id}-m${i}{${stops.join("")}}#${id} .sc-m${i}{animation:${id}-m${i} ${cycle}s linear infinite}`);
    let gone = 0;
    const lengths = places.map((p, k) => (k === 0 ? 0 : (gone += Math.hypot(p.at[0] - places[k - 1]!.at[0], p.at[1] - places[k - 1]!.at[1]))));
    if (gone > 0) css.push(`@keyframes ${id}-p${i}{0%{stroke-dashoffset:1}${places.map((p, k) => `${share(p.t)}{stroke-dashoffset:${n(1 - lengths[k]! / gone, 4)}}`).join("")}100%{stroke-dashoffset:0}}#${id} .sc-p${i}{stroke-dasharray:1;animation:${id}-p${i} ${cycle}s linear infinite}`);
  }
  const rail = { x: n(f.left), y: n(f.top + f.height + 8), height: "3", rx: "1.5" };
  if (time === undefined) css.push(`@keyframes ${id}-run{0%{transform:scaleX(0)}${share(spec.duration)}{transform:scaleX(1)}100%{transform:scaleX(1)}}#${id} .sc-done{transform-box:fill-box;transform-origin:left;animation:${id}-run ${cycle}s linear infinite}`);
  const sides = spec.sides.filter((side) => spec.tracks.some((track) => track.side === side));
  const k = key(h, [...sides.map((side) => sideSign(h, side)), ...(spec.tracks.some((track) => track.ball) ? [{ name: "Ball", sign: (x: number, y: number) => h.circle.attrs({ class: "sc-ball", cx: n(x), cy: n(y), r: "3.8" }) }] : [])], { ...area, top: under(f) + 8 });
  return {
    marks: [
      ...g.under, ...g.lines,
      h.g.attrs({ "clip-path": g.clip }).children(...trails, ...who),
      h.rect.attrs({ class: "sc-rail-fill", ...rail, width: n(f.width) }),
      h.rect.attrs({ class: "sc-done", ...rail, width: n((f.width * t) / spec.duration), "data-seconds": `${round(t, 3)}` }),
      ...k.marks,
    ],
    bottom: Math.max(k.bottom, f.top + f.height + 14),
    table: filled(
      ["Who", "Side", `From (${spec.ground.surface.unit || "x, y"})`, "To", "Seconds"],
      spec.tracks.map((track, i) => [whoOf(track, i), track.side?.name ?? "", spot(track.points[0]!.at), spot(track.points.at(-1)!.at), `${short(track.points[0]!.t)} to ${short(track.points.at(-1)!.t)}`]),
    ),
    ...(css.length === 0 ? {} : { css: `@media (prefers-reduced-motion:no-preference){${css.join("")}}` }),
  };
};
