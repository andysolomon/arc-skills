/** A chart's JSON source, checked and turned into what the drawings read: spots in the ground's own units, sides with their colours, times in seconds. */
import { Effect, Schema } from "effect";
import { niceTicks, round } from "./numbers.ts";
import { plane, SURFACE_NAMES, surfaceOf, type Pt, type Surface } from "./surfaces.ts";

export class ChartSourceError extends Schema.TaggedError<ChartSourceError>()("ChartSourceError", { message: Schema.String }) {}

export const KINDS = ["events", "zones", "density", "surface", "tracks", "drives", "timeline", "periods", "compare"] as const;
export type Kind = (typeof KINDS)[number];
export const SHAPES = ["dot", "ring", "star", "cross", "diamond", "square"] as const;
export type Shape = (typeof SHAPES)[number];
export const TONES = ["s1", "s2", "s3", "s4", "s5", "s6"] as const;
export type Tone = (typeof TONES)[number];

const N = Schema.Number;
const S = Schema.String;
const opt = Schema.optionalKey;
const Pair = Schema.Tuple([N, N]);
const Raw = Schema.Struct({
  chart: Schema.Literals(KINDS),
  title: opt(S),
  note: opt(S),
  sides: opt(Schema.Array(Schema.Struct({ id: S, name: opt(S), color: opt(S) }))),
  side: opt(S),
  unit: opt(S),
  percent: opt(Schema.Boolean),
  decimals: opt(N),
  // on a ground
  surface: opt(Schema.Literals(SURFACE_NAMES)),
  plane: opt(Schema.Struct({ x: Pair, y: Pair, unit: opt(S), tick: opt(N), lanes: opt(Schema.Array(S)), lines: opt(Schema.Array(Schema.Struct({ x: N, label: opt(S) }))) })),
  extent: opt(Pair),
  yUp: opt(Schema.Boolean),
  view: opt(Schema.Literals(["full", "half"])),
  span: opt(Pair),
  orient: opt(Schema.Literals(["across", "up"])),
  events: opt(Schema.Array(Schema.Struct({ x: N, y: N, side: opt(S), result: opt(S), label: opt(S), value: opt(N), to: opt(Pair) }))),
  shapes: opt(Schema.Record(S, Schema.Literals(SHAPES))),
  grid: opt(Pair),
  cells: opt(Schema.Array(Schema.Struct({ col: N, row: N, value: N }))),
  max: opt(N),
  bandwidth: opt(N),
  angle: opt(N),
  duration: opt(N),
  tracks: opt(Schema.Array(Schema.Struct({ side: opt(S), label: opt(S), ball: opt(Schema.Boolean), points: Schema.Array(Schema.Struct({ t: N, x: N, y: N })) }))),
  drives: opt(Schema.Array(Schema.Struct({ from: N, to: N, side: opt(S), result: opt(S), label: opt(S) }))),
  // over the clock
  periods: opt(Schema.Array(Schema.Union([S, Schema.Struct({ name: S, length: opt(N) })]))),
  series: opt(Schema.Array(Schema.Struct({ side: opt(S), name: opt(S), points: Schema.Array(Schema.Struct({ t: N, value: N })) }))),
  range: opt(Pair),
  baseline: opt(N),
  step: opt(Schema.Boolean),
  moments: opt(Schema.Array(Schema.Struct({ t: N, side: opt(S), result: opt(S), label: opt(S) }))),
  // side against side
  scores: opt(Schema.Array(Schema.Struct({ side: S, values: Schema.Array(N), total: opt(N) }))),
  stats: opt(Schema.Array(Schema.Struct({ name: S, values: Pair, unit: opt(S), percent: opt(Schema.Boolean), decimals: opt(N) }))),
});
type Raw = typeof Raw.Type;

export interface Side {
  readonly id: string;
  readonly name: string;
  readonly tone: Tone;
  /** The side's own colour, when the source gives one. It replaces the tone. */
  readonly color?: string;
}
export interface NumberStyle {
  readonly unit: string;
  readonly percent: boolean;
  readonly decimals?: number;
}
/** The part of a ground that is drawn, and which way up. */
export interface Ground {
  readonly surface: Surface;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  /** The attacking end is at the top, in place of the right. */
  readonly up: boolean;
}
export interface Mark {
  readonly at: Pt;
  readonly to?: Pt;
  readonly side?: Side;
  readonly result?: string;
  readonly shape: Shape;
  readonly label?: string;
  readonly value?: number;
}
export interface Track {
  readonly side?: Side;
  readonly label?: string;
  readonly ball: boolean;
  readonly points: ReadonlyArray<{ readonly t: number; readonly at: Pt }>;
}
/** One spell with the ball: where along the length it began and where it ended. */
export interface Drive {
  readonly from: number;
  readonly to: number;
  readonly side?: Side;
  readonly result?: string;
  readonly shape: Shape;
  readonly label?: string;
}
export interface Period { readonly name: string; readonly from: number; readonly length: number }
export interface Moment { readonly t: number; readonly side?: Side; readonly result?: string; readonly shape: Shape; readonly label?: string }

interface Common {
  readonly title?: string;
  readonly note?: string;
  readonly sides: ReadonlyArray<Side>;
  /** What the drawing does differently from the source. */
  readonly warnings: ReadonlyArray<string>;
  readonly source: string;
}
export interface EventsSpec extends Common { readonly kind: "events"; readonly ground: Ground; readonly marks: ReadonlyArray<Mark>; readonly shapes: ReadonlyArray<readonly [result: string, shape: Shape]>; readonly most: number }
export interface ZonesSpec extends Common { readonly kind: "zones"; readonly ground: Ground; readonly cols: number; readonly rows: number; readonly values: ReadonlyArray<ReadonlyArray<number>>; readonly max: number; readonly of?: Side; readonly style: NumberStyle }
export interface DensitySpec extends Common { readonly kind: "density"; readonly ground: Ground; readonly points: ReadonlyArray<Pt>; readonly bandwidth: number; readonly of?: Side }
/** The same count as a density chart, raised into hills and seen from `angle` degrees to one side. */
export interface SurfaceSpec extends Common { readonly kind: "surface"; readonly ground: Ground; readonly points: ReadonlyArray<Pt>; readonly bandwidth: number; readonly of?: Side; readonly angle: number }
export interface TracksSpec extends Common { readonly kind: "tracks"; readonly ground: Ground; readonly duration: number; readonly tracks: ReadonlyArray<Track> }
export interface DrivesSpec extends Common { readonly kind: "drives"; readonly ground: Ground; readonly drives: ReadonlyArray<Drive>; readonly shapes: ReadonlyArray<readonly [result: string, shape: Shape]> }
export interface TimelineSpec extends Common {
  readonly kind: "timeline";
  readonly periods: ReadonlyArray<Period>;
  readonly total: number;
  readonly series: ReadonlyArray<{ readonly side?: Side; readonly name: string; readonly points: ReadonlyArray<{ readonly t: number; readonly value: number }> }>;
  readonly min: number;
  readonly max: number;
  readonly baseline?: number;
  readonly step: boolean;
  readonly moments: ReadonlyArray<Moment>;
  readonly shapes: ReadonlyArray<readonly [result: string, shape: Shape]>;
  readonly style: NumberStyle;
}
export interface PeriodsSpec extends Common { readonly kind: "periods"; readonly names: ReadonlyArray<string>; readonly rows: ReadonlyArray<{ readonly side: Side; readonly values: ReadonlyArray<number>; readonly total: number }> }
export interface CompareSpec extends Common { readonly kind: "compare"; readonly stats: ReadonlyArray<{ readonly name: string; readonly values: readonly [number, number]; readonly style: NumberStyle }> }
export type ChartSpec = EventsSpec | ZonesSpec | DensitySpec | SurfaceSpec | TracksSpec | DrivesSpec | TimelineSpec | PeriodsSpec | CompareSpec;
export type GroundSpec = EventsSpec | ZonesSpec | DensitySpec | SurfaceSpec | TracksSpec | DrivesSpec;

const MOST_EVENTS = 2000;
const MOST_TRACKS = 60;
const MOST_STEPS = 600;
/** Each drive has a lane of its own across the ground, and more lanes than this are too thin to tell apart. */
export const MOST_DRIVES = 40;
/** A surface is seen from in front or from one side, never from behind. */
/** A chart kind with its article: "an events", "a zones". */
export const article = (kind: string): string => `${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}`;
export const WIDEST_ANGLE = 70;
export const DEFAULT_ANGLE = -25;

/** Stops with the one line the caller can act on. */
class Stop extends Error {}
const stop = (message: string): never => { throw new Stop(message); };
const need = <A>(value: A | undefined, message: string): A => value ?? stop(message);

/** The sides by id: the listed ones first, then any other a mark names, in the order they come. */
const sidesOf = (raw: Raw) => {
  const sides: Array<Side> = [];
  const add = (id: string, name = id, color?: string): Side => {
    if (sides.length === TONES.length) stop(`a chart has at most ${TONES.length} sides, and "${id}" would be one more`);
    if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color)) stop(`the color of side "${id}" is ${JSON.stringify(color)}; write it as #rrggbb`);
    const side: Side = { id, name, tone: TONES[sides.length]!, ...(color === undefined ? {} : { color }) };
    sides.push(side);
    return side;
  };
  for (const { id, name, color } of raw.sides ?? []) {
    if (sides.some((s) => s.id === id)) stop(`two sides have the id "${id}"`);
    add(id, name, color);
  }
  return { sides, find: (id: string): Side => sides.find((s) => s.id === id) ?? add(id) };
};

/** A shape for each result, the source's choice first and then the next unused one. */
const shapesOf = (raw: Raw) => {
  const given = raw.shapes ?? {};
  const shapes: Array<readonly [string, Shape]> = [];
  const rank = (result: string) => { const i = Object.keys(given).indexOf(result); return i < 0 ? Infinity : i; };
  return {
    /** The results that came up, in the order the source lists them, then as they came. */
    listed: (): ReadonlyArray<readonly [string, Shape]> => shapes.map((shape, i) => [shape, i] as const).sort(([a, i], [b, j]) => rank(a[0]) - rank(b[0]) || i - j).map(([shape]) => shape),
    find: (result: string | undefined): Shape => {
      if (result === undefined) return "dot";
      const known = shapes.find(([name]) => name === result);
      if (known !== undefined) return known[1];
      const taken = new Set([...Object.values(given), ...shapes.map(([, shape]) => shape)]);
      const shape = given[result] ?? SHAPES.find((s) => !taken.has(s)) ?? stop(`there are more results than shapes (${SHAPES.join(", ")}); give two results the same shape in "shapes"`);
      shapes.push([result, shape]);
      return shape;
    },
  };
};

const groundOf = (raw: Raw) => {
  const name = need(raw.surface, `${article(raw.chart)} chart needs "surface": one of ${SURFACE_NAMES.join(", ")}`);
  const flip = raw.yUp ?? false;
  let surface: Surface;
  let onto: (x: number, y: number) => Pt;
  if (name === "plane") {
    const p = need(raw.plane, 'the plane surface needs "plane": {"x": [from, to], "y": [from, to]}');
    if (!(p.x[1] > p.x[0]) || !(p.y[1] > p.y[0])) stop('"plane" needs x and y to run from a lower number to a higher one');
    if (raw.extent !== undefined) stop('"extent" is for the named grounds; a plane takes its numbers as they are');
    surface = plane({ x: p.x, y: p.y, unit: p.unit ?? "", tick: p.tick, lanes: flip ? [...(p.lanes ?? [])].reverse() : (p.lanes ?? []), lines: p.lines ?? [] });
    onto = (x, y) => [x - p.x[0], flip ? p.y[1] - y : y - p.y[0]];
  } else {
    surface = surfaceOf(name);
    const [long, wide] = raw.extent ?? [surface.length, surface.width];
    if (!(long > 0) || !(wide > 0)) stop('"extent" is the length and the width your numbers run to, both above 0');
    onto = (x, y) => [(x * surface.length) / long, ((flip ? wide - y : y) * surface.width) / wide];
  }
  let [x0, x1] = [raw.view === "half" ? surface.length / 2 : 0, surface.length];
  if (raw.span !== undefined) {
    if (raw.view !== undefined) stop('give "view" or "span", not both');
    [x0, x1] = [onto(raw.span[0], 0)[0], onto(raw.span[1], 0)[0]];
    if (!(x0 >= 0 && x1 > x0 && x1 <= surface.length + 1e-9)) stop('"span" is [from, to] along the length, inside the ground, from the lower number to the higher');
  }
  const ground: Ground = { surface, x0, x1, y0: 0, y1: surface.width, up: raw.orient === "up" };
  const slack = 1e-9 * Math.max(surface.length, surface.width);
  const inside = ([x, y]: Pt) => x >= ground.x0 - slack && x <= ground.x1 + slack && y >= ground.y0 - slack && y <= ground.y1 + slack;
  return { ground, onto, inside };
};

const styleOf = (from: { readonly unit?: string; readonly percent?: boolean; readonly decimals?: number }): NumberStyle => ({
  unit: from.unit ?? "",
  percent: from.percent ?? false,
  ...(from.decimals === undefined ? {} : { decimals: Math.max(0, Math.min(6, Math.round(from.decimals))) }),
});

const build = (raw: Raw, source: string): ChartSpec => {
  const { sides, find } = sidesOf(raw);
  const warnings: Array<string> = [];
  const common = () => ({ ...(raw.title === undefined ? {} : { title: raw.title }), ...(raw.note === undefined ? {} : { note: raw.note }), sides, warnings, source });
  const only = raw.side === undefined ? undefined : find(raw.side);
  const eventsOf = () => need(raw.events, `${article(raw.chart)} chart needs "events": a list of {"x", "y"}`);
  /** The events a chart of one side counts: that side's, and those that name no side, which the chart's "side" speaks for. */
  const ofSide = () => {
    const events = eventsOf();
    if (only === undefined) return events;
    const own = events.filter((e) => e.side === undefined || e.side === only.id);
    if (own.length === 0 && events.length > 0) stop(`"side" is "${only.id}", and none of the ${events.length} events is that side's`);
    return own;
  };
  const dropped = (count: number, all: number, what: string) => { if (count > 0) warnings.push(`${count} of ${all} ${what} ${count === 1 ? "is" : "are"} outside the view and ${count === 1 ? "is" : "are"} not drawn`); };

  switch (raw.chart) {
    case "events": {
      const { ground, onto, inside } = groundOf(raw);
      const events = eventsOf();
      if (events.length > MOST_EVENTS) stop(`${events.length} events are too many to read; draw ${MOST_EVENTS} at most, or use zones or density`);
      const { listed, find: shapeOf } = shapesOf(raw);
      const marks = events.flatMap((e, i): ReadonlyArray<Mark> => {
        if (e.value !== undefined && e.value < 0) stop(`event ${i + 1} has the value ${e.value}; a value sets a mark's size, so it is 0 or more`);
        const at = onto(e.x, e.y);
        if (!inside(at)) return [];
        return [{ at, shape: shapeOf(e.result), ...(e.to === undefined ? {} : { to: onto(e.to[0], e.to[1]) }), ...(e.side === undefined ? {} : { side: find(e.side) }), ...(e.result === undefined ? {} : { result: e.result }), ...(e.label === undefined ? {} : { label: e.label }), ...(e.value === undefined ? {} : { value: e.value }) }];
      });
      dropped(events.length - marks.length, events.length, "events");
      return { kind: "events", ...common(), ground, marks, shapes: listed(), most: Math.max(0, ...marks.map((m) => m.value ?? 0)) };
    }
    case "zones": {
      const { ground, onto, inside } = groundOf(raw);
      const [cols, rows] = need(raw.grid, 'a zones chart needs "grid": [zones along the length, zones across]');
      if (![cols, rows].every((n) => Number.isInteger(n) && n >= 1 && n <= 24)) stop('"grid" takes two whole numbers from 1 to 24');
      const values = Array.from({ length: rows }, () => Array.from({ length: cols }, () => 0));
      if (raw.cells !== undefined) {
        for (const { col, row, value } of raw.cells) {
          if (!Number.isInteger(col) || !Number.isInteger(row) || col < 1 || col > cols || row < 1 || row > rows) stop(`a cell is at col ${col}, row ${row}; the grid has cols 1 to ${cols} and rows 1 to ${rows}`);
          if (value < 0) stop(`the cell at col ${col}, row ${row} is ${value}; a zone's number is 0 or more`);
          values[row - 1]![col - 1] = value;
        }
      } else {
        const events = ofSide();
        let out = 0;
        for (const e of events) {
          const at = onto(e.x, e.y);
          if (!inside(at)) { out++; continue; }
          const col = Math.min(cols - 1, Math.floor(((at[0] - ground.x0) / (ground.x1 - ground.x0)) * cols));
          const row = Math.min(rows - 1, Math.floor(((at[1] - ground.y0) / (ground.y1 - ground.y0)) * rows));
          values[row]![col]! += 1;
        }
        dropped(out, events.length, "events");
      }
      const top = Math.max(...values.flat());
      if (raw.max !== undefined && raw.max < top) stop(`"max" is ${raw.max}, below the largest zone, ${top}`);
      return { kind: "zones", ...common(), ground, cols, rows, values, max: raw.max ?? (top || 1), ...(only === undefined ? {} : { of: only }), style: styleOf(raw) };
    }
    case "density":
    case "surface": {
      const { ground, onto, inside } = groundOf(raw);
      const events = ofSide();
      const points = events.map((e) => onto(e.x, e.y)).filter(inside);
      dropped(events.length - points.length, events.length, "events");
      if (points.length === 0) stop(`${article(raw.chart)} chart needs at least one event inside the view`);
      if (raw.bandwidth !== undefined && !(raw.bandwidth > 0)) stop('"bandwidth" is how far one event spreads, in the ground\'s units, above 0');
      const long = ground.x1 - ground.x0;
      const spread = (axis: 0 | 1) => { const mean = points.reduce((sum, p) => sum + p[axis], 0) / points.length; return Math.sqrt(points.reduce((sum, p) => sum + (p[axis] - mean) ** 2, 0) / points.length); };
      const scott = 0.9 * ((spread(0) + spread(1)) / 2) * points.length ** -0.2;
      const counted = { ...common(), ground, points, bandwidth: raw.bandwidth ?? Math.min(0.12 * long, Math.max(0.04 * long, scott)), ...(only === undefined ? {} : { of: only }) };
      if (raw.chart === "density") return { kind: "density", ...counted };
      const angle = raw.angle ?? DEFAULT_ANGLE;
      if (!(Math.abs(angle) <= WIDEST_ANGLE)) stop(`"angle" is how far round the ground is seen from, in degrees from -${WIDEST_ANGLE} to ${WIDEST_ANGLE}`);
      return { kind: "surface", ...counted, angle };
    }
    case "tracks": {
      const { ground, onto } = groundOf(raw);
      const given = need(raw.tracks, 'a tracks chart needs "tracks": a list of {"points": [{"t", "x", "y"}]}');
      if (given.length === 0) stop('"tracks" is empty');
      if (given.length > MOST_TRACKS) stop(`${given.length} tracks are too many; draw ${MOST_TRACKS} at most`);
      const tracks = given.map((track, i): Track => {
        if (track.points.length === 0) stop(`track ${i + 1} has no points`);
        if (track.points.length > MOST_STEPS) stop(`track ${i + 1} has ${track.points.length} points; give ${MOST_STEPS} at most`);
        if (track.points.some((p) => p.t < 0)) stop(`track ${i + 1} has a point before 0 seconds`);
        const points = [...track.points].sort((a, b) => a.t - b.t).map(({ t, x, y }) => ({ t, at: onto(x, y) }));
        return { ball: track.ball ?? false, points, ...(track.side === undefined ? {} : { side: find(track.side) }), ...(track.label === undefined ? {} : { label: track.label }) };
      });
      const last = Math.max(...tracks.map((track) => track.points.at(-1)!.t));
      if (raw.duration !== undefined && raw.duration < last) stop(`"duration" is ${raw.duration} seconds, before the last point at ${last}`);
      const duration = raw.duration ?? last;
      if (!(duration > 0)) stop("the tracks never move: give points at more than one time");
      return { kind: "tracks", ...common(), ground, duration, tracks };
    }
    case "drives": {
      const { ground, onto, inside } = groundOf(raw);
      const given = need(raw.drives, 'a drives chart needs "drives": a list of {"from", "to"} along the length');
      const { listed, find: shapeOf } = shapesOf(raw);
      const along = (x: number) => onto(x, 0)[0];
      const drives = given.flatMap((d): ReadonlyArray<Drive> => {
        const [from, to] = [along(d.from), along(d.to)];
        // A drive is drawn whole or not at all, so its start and its end are both in the view.
        if (!inside([from, ground.y0]) || !inside([to, ground.y0])) return [];
        return [{ from, to, shape: shapeOf(d.result), ...(d.side === undefined ? {} : { side: find(d.side) }), ...(d.result === undefined ? {} : { result: d.result }), ...(d.label === undefined ? {} : { label: d.label }) }];
      });
      dropped(given.length - drives.length, given.length, "drives");
      if (drives.length > MOST_DRIVES) stop(`${drives.length} drives are too many to tell apart; draw ${MOST_DRIVES} at most: one period's, or one side's`);
      return { kind: "drives", ...common(), ground, drives, shapes: listed() };
    }
    case "timeline": {
      const given = need(raw.periods, 'a timeline chart needs "periods": a list of {"name", "length"} in seconds');
      let from = 0;
      const periods = given.map((p, i): Period => {
        const length = typeof p === "string" ? undefined : p.length;
        if (length === undefined || !(length > 0)) return stop(`period ${i + 1} needs a "length" in seconds, above 0`);
        const period = { name: typeof p === "string" ? p : p.name, from, length };
        from += length;
        return period;
      });
      if (periods.length === 0) stop('"periods" is empty');
      const total = from;
      const during = (t: number, what: string) => { if (t < 0 || t > total) stop(`${what} is at ${t} seconds, outside the ${total} seconds of the periods`); };
      const series = need(raw.series, 'a timeline chart needs "series": a list of {"points": [{"t", "value"}]}').map((s, i) => {
        if (s.points.length === 0) stop(`series ${i + 1} has no points`);
        for (const p of s.points) during(p.t, `a point of series ${i + 1}`);
        const side = s.side === undefined ? undefined : find(s.side);
        return { name: s.name ?? side?.name ?? `Series ${i + 1}`, points: [...s.points].sort((a, b) => a.t - b.t), ...(side === undefined ? {} : { side }) };
      });
      if (series.length === 0) stop('"series" is empty');
      if (series.length > TONES.length) stop(`a timeline draws at most ${TONES.length} series`);
      const numbers = [...series.flatMap((s) => s.points.map((p) => p.value)), ...(raw.baseline === undefined ? [] : [raw.baseline])];
      const [low, high] = [Math.min(...numbers), Math.max(...numbers)];
      const percent = raw.percent ?? false;
      // With no range given, the axis runs from one round number to another, and from 0 unless a value is below it.
      const roundRange = (): readonly [number, number] => {
        const [from, to] = [Math.min(0, low), high > Math.min(0, low) ? high : Math.min(0, low) + 1];
        const ticks = niceTicks(from, to);
        const by = ticks.length > 1 ? ticks[1]! - ticks[0]! : to - from;
        return [round(Math.floor(from / by + 1e-9) * by, 9), round(Math.ceil(to / by - 1e-9) * by, 9)];
      };
      const [min, max] = raw.range ?? (percent && low >= 0 && high <= 1 ? [0, 1] : roundRange());
      if (!(max > min)) stop('"range" runs from a lower number to a higher one');
      if (low < min || high > max) stop(`the values run from ${low} to ${high}, outside the range ${min} to ${max}`);
      const { listed, find: shapeOf } = shapesOf(raw);
      const moments = (raw.moments ?? []).map((m): Moment => {
        during(m.t, "a moment");
        return { t: m.t, shape: shapeOf(m.result), ...(m.side === undefined ? {} : { side: find(m.side) }), ...(m.result === undefined ? {} : { result: m.result }), ...(m.label === undefined ? {} : { label: m.label }) };
      });
      return { kind: "timeline", ...common(), periods, total, series, min, max, ...(raw.baseline === undefined ? {} : { baseline: raw.baseline }), step: raw.step ?? false, moments, shapes: listed(), style: styleOf(raw) };
    }
    case "periods": {
      const names = need(raw.periods, 'a periods chart needs "periods": the names of the periods').map((p) => (typeof p === "string" ? p : p.name));
      if (names.length === 0) stop('"periods" is empty');
      const scores = need(raw.scores, 'a periods chart needs "scores": a list of {"side", "values"}');
      if (scores.length === 0) stop('"scores" is empty');
      const rows = scores.map(({ side, values, total }) => {
        if (values.length !== names.length) stop(`side "${side}" has ${values.length} values for ${names.length} periods`);
        if (values.some((v) => v < 0)) stop(`side "${side}" has a score below 0`);
        return { side: find(side), values, total: total ?? values.reduce((sum, v) => sum + v, 0) };
      });
      return { kind: "periods", ...common(), names, rows };
    }
    case "compare": {
      if (sides.length !== 2) stop(`a compare chart sets one side against another, so "sides" lists two; it lists ${sides.length}`);
      const stats = need(raw.stats, 'a compare chart needs "stats": a list of {"name", "values": [first side, second side]}');
      if (stats.length === 0) stop('"stats" is empty');
      return {
        kind: "compare", ...common(),
        stats: stats.map((stat) => {
          if (stat.values.some((v) => v < 0)) stop(`"${stat.name}" has a value below 0; a bar's length can't show that`);
          return { name: stat.name, values: stat.values, style: styleOf({ ...stat, ...(stat.unit === undefined && raw.unit !== undefined ? { unit: raw.unit } : {}) }) };
        }),
      };
    }
  }
};

/** What is wrong with the source's shape, in one line: where, and what was expected there. */
const shapeProblem = (error: unknown): string =>
  String(error instanceof Error ? error.message : error)
    .split("\n")
    .map((line) => line.replace(/^[\s│├└─]+/, "").trim())
    .filter((line) => line !== "")
    .slice(0, 3)
    .join(": ");

/** Reads a chart's JSON. Fails with one line that says what to change. */
export const parseChart = Effect.fn("parseChart")(function* (source: string) {
  const json = yield* Effect.try({ try: (): unknown => JSON.parse(source), catch: (e) => new ChartSourceError({ message: `the source is not JSON: ${e instanceof Error ? e.message : String(e)}` }) });
  if (typeof json === "object" && json !== null && "chart" in json && json.chart === "story") return yield* new ChartSourceError({ message: "this is a story, which is drawn on its own: give it to render, not to a page of charts or another story" });
  const raw = yield* Schema.decodeUnknownEffect(Raw)(json, { onExcessProperty: "error" }).pipe(Effect.mapError((e) => new ChartSourceError({ message: shapeProblem(e) })));
  return yield* Effect.try({ try: () => build(raw, source), catch: (e) => (e instanceof Stop ? new ChartSourceError({ message: e.message }) : e) }).pipe(
    Effect.catch((e) => (e instanceof ChartSourceError ? Effect.fail(e) : Effect.die(e))),
  );
});
