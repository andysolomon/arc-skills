/** Where each mark goes. Everything drawn comes from here, so a test can read a number back from its mark. */
import { label, percent, tickLabels, widthOf } from "./numbers.ts";
import { allValues, isNumber, range, type Ends, type PieSpec, type QuadrantSpec, type RadarSpec, type Slice, type Tone, type XySpec } from "./spec.ts";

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

/** How wide a radar and a quadrant chart are laid out. A phone shows them at about this size. */
export const SQUARE = 380;
/** Width of one character of the words around them, and the height of a line. */
const TAG = { char: 7.9, line: 15 };
const tagSize = (text: string) => (widthOf(text, 1) / 0.62) * TAG.char;

/** One line, or two of about the same length when it is longer than `room`. What still does not fit is cut. */
const fold = (text: string, room: number, short = room): ReadonlyArray<string> => {
  const parts = text.split(/\s+/);
  if (tagSize(text) <= short || parts.length === 1) return [cut(text, room, TAG.char)];
  const pairs = parts.slice(1).map((_, i) => [parts.slice(0, i + 1).join(" "), parts.slice(i + 1).join(" ")] as const);
  const wide = (pair: readonly [string, string]) => Math.max(...pair.map(tagSize));
  return pairs.reduce((best, pair) => (wide(pair) < wide(best) ? pair : best)).map((line) => cut(line, room, TAG.char));
};

export interface Tag {
  readonly x: number;
  /** The baseline of its first line. */
  readonly y: number;
  readonly lines: ReadonlyArray<string>;
  readonly anchor: Word["anchor"];
}
export interface Radar {
  readonly height: number;
  readonly middle: Point;
  readonly radius: number;
  /** From the middle out. The label is empty where it would lie on another. */
  readonly rings: ReadonlyArray<{ readonly value: number; readonly radius: number; readonly label: string }>;
  /** One for each axis: which way it goes, its outer end and its name. */
  readonly spokes: ReadonlyArray<{ readonly angle: number; readonly end: Point; readonly name: Tag }>;
  readonly curves: ReadonlyArray<{ readonly tone: Tone; readonly isFilled: boolean; readonly points: ReadonlyArray<Point> }>;
}

const ringValues = ({ curves, min, max, rings }: RadarSpec): ReadonlyArray<number> => {
  const { low, high } = range(curves.flatMap(({ values }) => values));
  // The source's own scale, when it holds every value. A score out of 5 ends at 5.
  if (max !== undefined && max >= high && min <= low) return Array.from({ length: rings + 1 }, (_, i) => Number((min + ((max - min) * i) / rings).toPrecision(12)));
  const from = Math.min(min, low);
  const to = Math.max(high, max ?? high);
  return niceTicks(from, to === from ? from + 1 : to);
};

export const layoutRadar = (spec: RadarSpec, width: number): Radar => {
  const count = spec.axes.length;
  const ways = spec.axes.map((_, i) => ({ angle: (2 * Math.PI * i) / count - Math.PI / 2 })).map(({ angle }) => ({ angle, cos: round(Math.cos(angle), 9), sin: round(Math.sin(angle), 9) }));
  const most = width * 0.29;
  const names = spec.axes.map((name) => fold(name, most, 80));
  const wide = names.map((lines) => Math.max(...lines.map(tagSize)));
  // The names take what they need on each side, and the rings get the rest.
  const reach = (radius: number, side: 1 | -1) => Math.max(radius, ...ways.map(({ cos }, i) => (cos === 0 ? wide[i]! / 2 : cos * side > 0 ? (radius + 10) * Math.abs(cos) + wide[i]! : 0)));
  let radius = Math.floor(width * 0.34);
  while (radius > 40 && reach(radius, 1) + reach(radius, -1) > width) radius--;
  const x = round(reach(radius, -1) + (width - reach(radius, -1) - reach(radius, 1)) / 2);

  const blocks = ways.map(({ cos, sin }, i) => {
    // Straight up or down, a name shares its line with the two beside it.
    const lines = cos === 0 ? names[i]!.map((line) => cut(line, 2 * (radius + 10) * Math.sin((2 * Math.PI) / count) - 8, TAG.char)) : names[i]!;
    const tall = lines.length * TAG.line;
    const top = cos === 0 ? (sin < 0 ? -radius - 7 - tall : radius + 5) : (radius + 10) * sin - tall / 2;
    return { lines, top, bottom: top + tall };
  });
  const above = Math.max(radius + 1, ...blocks.map(({ top }) => -top));
  const y = round(above + 1);
  const values = ringValues(spec);
  const [first, last] = [values[0]!, values.at(-1)!];
  const at = (value: number) => ((value - first) / (last - first)) * radius;
  const texts = tickLabels(values);
  const every = Math.ceil(13 / at(values[1]!));
  return {
    height: Math.ceil(y + Math.max(radius + 1, ...blocks.map(({ bottom }) => bottom))),
    middle: { x, y },
    radius,
    rings: values.map((value, i) => ({ value, radius: round(at(value)), label: (values.length - 1 - i) % every === 0 && (i > 0 || first !== 0) ? texts[i]! : "" })),
    spokes: ways.map(({ angle, cos, sin }, i) => ({
      angle,
      end: { x: round(x + radius * cos), y: round(y + radius * sin) },
      name: { x: round(cos === 0 ? x : x + (radius + 10) * cos), y: round(y + blocks[i]!.top + 11), lines: blocks[i]!.lines, anchor: cos === 0 ? "middle" : cos > 0 ? "start" : "end" },
    })),
    curves: spec.curves.map(({ tone, isFilled, values: own }) => ({ tone, isFilled, points: own.map((value, i) => ({ x: round(x + at(value) * ways[i]!.cos), y: round(y + at(value) * ways[i]!.sin) })) })),
  };
};

export interface Quadrants {
  readonly height: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  /** What the four quadrants are called, top right first. */
  readonly names: ReadonlyArray<Tag | undefined>;
  /** `isUp` runs from the bottom to the top. */
  readonly ends: ReadonlyArray<Tag & { readonly isUp: boolean }>;
  /** `leader` is where a line from the point meets its name, and `isOver` a name on one of the lines. */
  readonly spots: ReadonlyArray<Point & { readonly isKey: boolean; readonly said: (Tag & { readonly leader: Point | undefined; readonly isOver: boolean }) | undefined }>;
}
interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}
const DOT = 5;
const apart = (a: Box, b: Box) => a.left >= b.right || b.left >= a.right || a.top >= b.bottom || b.top >= a.bottom;
const boxOf = ({ x, y, lines, anchor }: Tag): Box => {
  const wide = Math.max(...lines.map(tagSize));
  const left = anchor === "start" ? x : anchor === "end" ? x - wide : x - wide / 2;
  return { left, right: left + wide, top: y - 11, bottom: y - 11 + lines.length * TAG.line };
};

export const layoutQuadrant = (spec: QuadrantSpec, width: number): Quadrants => {
  const lone = ({ start, end }: Ends) => start === undefined || end === undefined;
  const ends = (axis: Ends, long: number) => [axis.start, axis.end].map((text) => (text === undefined ? [] : fold(text, long / (lone(axis) ? 1 : 2) - 6)));
  const tall = Math.round(width * 0.82);
  const up = ends(spec.y, tall);
  const [left, right, top] = [Math.max(...up.map((lines) => lines.length)) * TAG.line + (up.every((lines) => lines.length === 0) ? DOT + 1 : 8), width - DOT - 1, DOT + 1];
  const bottom = top + tall;
  const along = ends(spec.x, right - left);
  const [x, y] = [(value: number) => round(left + value * (right - left)), (value: number) => round(bottom - value * (bottom - top))];
  const [acrossAt, upAt] = [x(0.5), y(0.5)];

  const dots = spec.spots.map((spot) => ({ x: x(spot.x), y: y(spot.y) }));
  const around = ({ x: at, y: down }: Point, size: number): Box => ({ left: at - size, right: at + size, top: down - size, bottom: down + size });
  const taken: Array<Box> = dots.map((dot) => around(dot, DOT + 2));
  const isFree = (box: Box) => taken.every((other) => apart(box, other));

  // A quadrant's name stands in its outer corner, or in the next one that no point is in.
  const names = spec.quadrants.map((name, i): Tag | undefined => {
    if (name === undefined) return undefined;
    const [isRight, isUpper] = [i === 0 || i === 3, i < 2];
    const [from, to] = isRight ? [acrossAt, right] : [left, acrossAt];
    const lines = fold(name, to - from - 16);
    const rows = (isUpper ? [top, upAt] : [upAt, bottom]).map((edge, nth) => (nth === 0 ? edge + 18 : edge - 9 - (lines.length - 1) * TAG.line));
    const sides = [{ x: from + 8, anchor: "start" }, { x: to - 8, anchor: "end" }, { x: (from + to) / 2, anchor: "middle" }] as const;
    const places = (isUpper ? rows : rows.toReversed()).flatMap((base) => (isRight ? [sides[1], sides[0], sides[2]] : sides).map((side): Tag => ({ ...side, y: round(base), lines })));
    const place = spec.spots.length === 0 ? { x: (from + to) / 2, y: round((isUpper ? top + upAt : upAt + bottom) / 2 + 4 - ((lines.length - 1) * TAG.line) / 2), lines, anchor: "middle" as const } : (places.find((tag) => dots.every((dot) => apart(boxOf(tag), around(dot, 14)))) ?? places.find((tag) => isFree(boxOf(tag))) ?? places[0]!);
    taken.push(boxOf(place));
    return place;
  });

  const said = new Map<number, Quadrants["spots"][number]["said"]>();
  const order = [...spec.spots.keys()].toSorted((a, b) => Number(spec.spots[b]!.isKey) - Number(spec.spots[a]!.isKey));
  for (const i of order) {
    const dot = dots[i]!;
    const lines = [cut(spec.spots[i]!.name, (right - left) * 0.48, TAG.char)];
    // Beside the point, then over and under it, then further off with a line to it.
    const inside = (tag: Tag): Tag => {
      const box = boxOf(tag);
      return { ...tag, x: tag.x + Math.max(0, left + 4 - box.left) - Math.max(0, box.right - right + 4), y: tag.y + Math.max(0, top + 3 - box.top) - Math.max(0, box.bottom - bottom + 3) };
    };
    const places = [0, 14, 28, 42].flatMap((off): ReadonlyArray<Tag> => {
      const [near, far] = [DOT + 5 + off * 0.7, DOT + off];
      return [
        ...(off === 0 ? [{ x: dot.x + near, y: dot.y + 4, lines, anchor: "start" as const }, { x: dot.x - near, y: dot.y + 4, lines, anchor: "end" as const }] : []),
        ...([["middle", 0], ["start", off === 0 ? -DOT : near], ["end", off === 0 ? DOT : -near]] as const).flatMap(([anchor, by]) => [{ x: dot.x + by, y: dot.y - far - 6, lines, anchor }, { x: dot.x + by, y: dot.y + far + 14, lines, anchor }]),
      ].map(inside);
    });
    // The line runs to the nearest edge of the name, and over nothing else.
    const lineTo = (box: Box): ReadonlyArray<Point> => {
      const end = { x: Math.min(Math.max(dot.x, box.left), box.right), y: Math.min(Math.max(dot.y, box.top + 1), box.bottom - 2) };
      const long = Math.hypot(end.x - dot.x, end.y - dot.y);
      if (long <= DOT + 8) return [];
      const steps = Math.ceil(long / 2);
      return Array.from({ length: steps }, (_, n) => ({ x: dot.x + ((end.x - dot.x) * (n + 1)) / steps, y: dot.y + ((end.y - dot.y) * (n + 1)) / steps }));
    };
    const others = taken.filter((_, n) => n !== i);
    const isClear = (box: Box) => lineTo(box).every((point) => others.every((other) => apart(around(point, 0.5), other)));
    const open = places.filter((tag) => { const box = boxOf(tag); return isFree(box) && isClear(box); });
    const isOver = (tag: Tag) => { const box = boxOf(tag); return (box.left < acrossAt && box.right > acrossAt) || (box.top < upAt && box.bottom > upAt); };
    const place = open.find((tag) => !isOver(tag)) ?? open[0];
    if (place === undefined) continue;
    const box = boxOf(place);
    const line = lineTo(box);
    const end = line.at(-1);
    taken.push(box, ...line.map((point) => around(point, 0.5)));
    said.set(i, { ...place, x: round(place.x), y: round(place.y), isOver: isOver(place), leader: end === undefined ? undefined : { x: round(end.x), y: round(end.y) } });
  }

  const axisEnds = (lines: ReadonlyArray<ReadonlyArray<string>>, axis: Ends, isUp: boolean) =>
    lines.flatMap((own, i) => {
      if (own.length === 0) return [];
      const share = lone(axis) ? 0.5 : i === 0 ? 0 : 1;
      const anchor = lone(axis) ? ("middle" as const) : i === 0 ? ("start" as const) : ("end" as const);
      return [{ isUp, lines: own, anchor, ...(isUp ? { x: 11, y: y(share) } : { x: x(share), y: bottom + 18 }) }];
    });
  return {
    height: Math.ceil(bottom + (along.every((lines) => lines.length === 0) ? DOT + 1 : 8 + Math.max(...along.map((lines) => lines.length)) * TAG.line)),
    left, right, top, bottom, names,
    ends: [...axisEnds(along, spec.x, false), ...axisEnds(up, spec.y, true)],
    spots: dots.map((dot, i) => ({ ...dot, isKey: spec.spots[i]!.isKey, said: said.get(i) })),
  };
};
