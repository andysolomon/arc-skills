/** Where each mark goes. Everything drawn comes from here, so a test can read a number back from its mark. */
import { label, percent, tickLabels, widthOf } from "./numbers.ts";
import { allValues, isNumber, range, type PieSpec, type Slice, type Tone, type XySpec } from "./spec.ts";

export const round = (n: number, places = 2): number => Math.round(n * 10 ** places) / 10 ** places || 0;

export interface Row {
  readonly series: string;
  readonly tone: Tone;
  readonly value: number | null;
  /** Percent of the track. Every bar of a chart is on one scale. */
  readonly length: number;
}
/** The bars of one name: one for each series. */
export interface RowGroup {
  readonly name: string;
  readonly note: string | undefined;
  readonly isKey: boolean;
  readonly bars: ReadonlyArray<Row>;
}

export const layoutRows = (spec: XySpec): ReadonlyArray<RowGroup> => {
  const longest = Math.max(range(allValues(spec)).high, spec.max ?? 0) || 1;
  return spec.names.map((name, i) => ({
    name,
    note: spec.notes.get(name),
    isKey: name === spec.focal,
    bars: spec.series.map(({ name: series, tone, values }) => ({ series, tone, value: values[i]!, length: round(((values[i] ?? 0) / longest) * 100, 3) })),
  }));
};

/** Three to six round ticks that reach from `low` to `high`. */
export const niceTicks = (low: number, high: number): ReadonlyArray<number> => {
  const most = Math.max(Math.abs(low), Math.abs(high));
  // A flat line gets room around it. So does one that differs only past the twelve digits a tick can show.
  const pad = high - low <= Math.max(most * 1e-9, 1e-300) ? (most < 1e-290 ? 1 : most / 10) : 0;
  const span = high - low + 2 * pad;
  const size = 10 ** Math.floor(Math.log10(span / 4));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * size).find((s) => span / s <= 5) ?? 10 * size;
  // A hair of slack, because 0.3 / 0.1 is 2.9999999999999996.
  const from = Math.floor((low - pad) / step + 1e-9);
  const to = Math.ceil((high + pad) / step - 1e-9);
  return Array.from({ length: to - from + 1 }, (_, i) => Number(((from + i) * step).toPrecision(12)));
};

export interface Frame {
  readonly width: number;
  readonly height: number;
  /** Width of one character of the axis at its largest, which sizes what is written. */
  readonly axisChar: number;
  /** The same for the names under the axis, which are smaller on a phone. */
  readonly nameChar: number;
}
/** A phone draws this frame at three quarters of its size, so its text is measured at the phone's 16 and 14 units. */
export const FRAME: Frame = { width: 480, height: 200, axisChar: 9.8, nameChar: 8.5 };

export interface Point {
  readonly x: number;
  readonly y: number;
}
export interface Column extends Point {
  readonly tone: Tone;
  /** The left edge, the end at the number, and the size. A bar below zero hangs from the zero line. */
  readonly width: number;
  readonly height: number;
  readonly below: boolean;
}
export interface Curve {
  readonly tone: Tone;
  /** One for each name. `null` is a gap. */
  readonly points: ReadonlyArray<Point | null>;
  /** The points in unbroken runs, one line each. */
  readonly runs: ReadonlyArray<ReadonlyArray<Point>>;
  /** The last point, and any that stands alone between two gaps, which no line would show. */
  readonly dots: ReadonlyArray<Point>;
}
export interface Word extends Point {
  readonly text: string;
  readonly anchor: "start" | "middle" | "end";
}
export interface Plot {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly ticks: ReadonlyArray<{ readonly value: number; readonly label: string; readonly y: number }>;
  /** Where each name stands, and how much room is its own. */
  readonly stops: ReadonlyArray<number>;
  readonly step: number;
  /** The highest mark at each name, for its read-out. */
  readonly peaks: ReadonlyArray<number>;
  readonly zero: number | undefined;
  readonly columns: ReadonlyArray<Column>;
  readonly curves: ReadonlyArray<Curve>;
  readonly names: ReadonlyArray<Word>;
  /** Every name fits under its column, side by side. */
  readonly namesFit: boolean;
  /** Numbers and words beside the marks. */
  readonly said: ReadonlyArray<Word & { readonly role: "value" | "word" | "end" }>;
}

const cut = (text: string, room: number, char: number): string => {
  const letters = [...text];
  while (letters.length > 1 && (widthOf(letters.join(""), 1) / 0.62) * char > room) letters.pop();
  return letters.length === [...text].length ? text : `${letters.slice(0, Math.max(1, letters.length - 1)).join("")}…`;
};

const curveOf = (tone: Tone, points: ReadonlyArray<Point | null>): Curve => {
  const runs = points.reduce<Array<Array<Point>>>((all, point, i) => (point === null ? all : i === 0 || points[i - 1] === null ? [...all, [point]] : (all.at(-1)!.push(point), all)), []);
  return { tone, points, runs, dots: [...runs.slice(0, -1).flatMap((run) => (run.length === 1 ? run : [])), runs.at(-1)!.at(-1)!] };
};

export const layoutPlot = (spec: XySpec, { width, height, axisChar, nameChar }: Frame): Plot => {
  const sizeOf = (text: string) => (widthOf(text, 1) / 0.62) * axisChar;
  const nameSize = (text: string) => (widthOf(text, 1) / 0.62) * nameChar;
  const bars = spec.series.filter(({ kind }) => kind === "bar");
  const lines = spec.series.filter(({ kind }) => kind === "line");
  const { low, high } = range([...allValues(spec), ...(bars.length > 0 ? [0] : []), ...(spec.min === undefined ? [] : [spec.min]), ...(spec.max === undefined ? [] : [spec.max])]);
  const ticks = niceTicks(low, high);
  const tickText = tickLabels(ticks);
  const [bottomValue, topValue] = [ticks[0]!, ticks.at(-1)!];
  const left = Math.ceil(range(tickText.map((text) => text.length)).high * axisChar) + 8;
  const [right, top, bottom] = [width - 12, 20, height - 30];
  const count = spec.names.length;
  // Bars need room on both sides of their name. A line alone goes from edge to edge.
  const step = (right - left) / (bars.length > 0 || count === 1 ? count : count - 1);
  const x = (i: number) => round(bars.length > 0 || count === 1 ? left + (i + 0.5) * step : left + i * step);
  const y = (value: number) => round(bottom - ((value - bottomValue) / (topValue - bottomValue)) * (bottom - top));
  const stops = spec.names.map((_, i) => x(i));
  const zero = bars.length > 0 ? y(0) : undefined;

  const thick = Math.min(30, (step * 0.76 - 2 * (bars.length - 1)) / bars.length);
  const bar = Math.max(1, thick);
  const pitch = thick < 1 ? (step * 0.76) / bars.length : bar + 2;
  const columns = bars.flatMap(({ values, tone }, nth) =>
    values.flatMap((value, i): ReadonlyArray<Column> => {
      if (value === null || value === 0) return [];
      const size = Math.max(1.5, Math.abs(y(value) - zero!));
      return [{ tone: spec.names[i] === spec.focal ? "s1" : tone, x: round(stops[i]! - (pitch * (bars.length - 1) + bar) / 2 + nth * pitch), y: round(value < 0 ? zero! : zero! - size), width: round(bar), height: round(size), below: value < 0 }];
    }),
  );
  const curves = lines.map(({ values, tone }) => curveOf(tone, values.map((value, i) => (value === null ? null : { x: stops[i]!, y: y(value) }))));
  const peaks = spec.names.map((_, i) => Math.min(bottom, ...spec.series.flatMap(({ values }) => (isNumber(values[i]!) ? [y(values[i]!)] : []))));

  const namesFit = spec.names.every((name) => nameSize(name) + 5 <= step);
  const every = namesFit ? 1 : Math.max(1, Math.ceil((Math.max(...spec.names.map((name) => Math.min(nameSize(name), 12 * nameChar))) + nameChar) / step));
  const last = count - 1;
  const shown = bars.length > 0 || namesFit ? spec.names.flatMap((_, i) => (i % every === 0 ? [i] : [])) : [...new Set(last < 4 ? spec.names.map((_, i) => i) : [0, Math.round(last / 2), last])];
  const room = bars.length > 0 ? every * step : (right - left) / shown.length;
  const atEdge = bars.length === 0 && count > 1;
  const names = shown.map((i): Word => ({ x: stops[i]!, y: height - 8, text: cut(spec.names[i]!, room, nameChar), anchor: atEdge && i === 0 ? "start" : atEdge && i === last ? "end" : "middle" }));

  // What is written beside the marks: a number on each bar when all of them fit, a line's last number, then the source's own words.
  const said: Array<Plot["said"][number]> = [];
  const taken: Array<readonly [number, number, number]> = [];
  const place = (role: "word" | "end", at: Point, full: string, prefersBelow: boolean, must: boolean) => {
    // The read-out and the table have all of it.
    const text = cut(full, right - left, axisChar);
    const wide = sizeOf(text);
    const anchor = at.x - wide / 2 < left ? "start" : at.x + wide / 2 > right ? "end" : "middle";
    const from = anchor === "start" ? at.x : anchor === "end" ? at.x - wide : at.x - wide / 2;
    const heights = (prefersBelow ? [18, -10, 34, -26] : [-10, 18, -26, 34]).map((by) => at.y + by).filter((base) => base > 12 && base < bottom);
    const free = heights.find((base) => taken.every(([a, b, other]) => from > b || from + wide < a || Math.abs(base - other) > 15));
    const base = free ?? (must ? at.y - 10 : undefined);
    if (base === undefined) return;
    taken.push([from, from + wide, base]);
    said.push({ role, x: at.x, y: round(base), text, anchor });
  };
  if (bars.length === 1 && lines.length === 0) {
    const texts = bars[0]!.values.map((value) => (value === null ? "" : label(value, spec)));
    if (texts.every((text) => sizeOf(text) + 3 <= step)) {
      bars[0]!.values.forEach((value, i) => value !== null && said.push({ role: "value", x: stops[i]!, y: round(value < 0 ? y(value) + 13 : y(value) - 5), text: texts[i]!, anchor: "middle" }));
    }
  }
  if (curves.length === 1 && bars.length === 0) {
    const end = lines[0]!.values.findLastIndex(isNumber);
    const point = curves[0]!.points[end]!;
    const before = curves[0]!.points[end - 1];
    // The number stands on the side the line does not come from.
    place("end", point, label(lines[0]!.values[end]!, spec), before != null && before.y < point.y, true);
  }
  lines.forEach(({ words }, n) => words.forEach((text, i) => { const point = curves[n]!.points[i]; if (text !== "" && point != null) place("word", point, text, false, false); }));

  return { left, right, top, bottom, ticks: ticks.map((value, i) => ({ value, label: tickText[i]!, y: y(value) })), stops, step, peaks, zero, columns, curves, names, namesFit, said };
};

/** Its circumference is 100, so a dash is a percentage. */
export const RING_RADIUS = 15.9155;
export interface Arc extends Slice {
  /** In percent of the ring, clockwise from the top. */
  readonly from: number;
  readonly share: number;
  readonly percent: string;
}
export const layoutRing = ({ slices, total }: PieSpec): ReadonlyArray<Arc> => {
  let sum = 0;
  return slices.map((slice) => {
    const from = round((sum / total) * 100, 3);
    sum += slice.value;
    return { ...slice, from, share: round((slice.value / total) * 100, 3), percent: percent(slice.value, total) };
  });
};
/** Where a hairline parts two slices, in degrees. One beside a sliver would hide it. */
export const seams = (arcs: ReadonlyArray<Arc>): ReadonlyArray<number> => {
  const drawn = arcs.filter(({ share }) => share > 0);
  return drawn.length < 3 ? [] : drawn.flatMap((arc, i) => (arc.share < 2 || drawn.at(i - 1)!.share < 2 ? [] : [round(arc.from * 3.6)]));
};
