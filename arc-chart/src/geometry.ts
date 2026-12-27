/** Where each mark goes. Everything drawn comes from here, so a test can read a number back from its mark. */
import { tickLabels } from "./numbers.ts";
import { known, range, type BarsSpec, type LineSpec } from "./spec.ts";

export const round = (n: number, places = 2): number => Math.round(n * 10 ** places) / 10 ** places || 0;

export interface Bar {
  readonly label: string;
  readonly note: string | undefined;
  readonly isKey: boolean;
  readonly value: number;
  readonly after: number | undefined;
  /** Percent of the longest bar, on one scale for before and after. */
  readonly length: number;
  readonly afterLength: number | undefined;
}

export const layoutBars = (spec: BarsSpec): ReadonlyArray<Bar> => {
  const rows = spec.data.map(([label, value, after]) => ({ label, value, after }));
  const longest = range(rows.flatMap(({ value, after = 0 }) => [value, after])).high || 1;
  const percentOf = (n: number) => round((n / longest) * 100, 3);
  const sort = spec.sort ?? "desc";
  return rows
    .toSorted((a, b) => (sort === "none" ? 0 : sort === "asc" ? a.value - b.value : b.value - a.value))
    .map(({ label, value, after }) => ({
      label,
      note: spec.notes !== undefined && Object.hasOwn(spec.notes, label) ? spec.notes[label] : undefined,
      isKey: label === spec.key,
      value,
      after,
      length: percentOf(value),
      afterLength: after === undefined ? undefined : percentOf(after),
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
  /** Width of one character of the axis at its largest, which sizes the left margin. */
  readonly axisChar: number;
}
export interface Point {
  readonly label: string;
  /** `null` is a gap, which stands on the axis for its read-out and is not drawn. */
  readonly value: number | null;
  readonly x: number;
  readonly y: number;
}
export interface Plot {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly ticks: ReadonlyArray<{ readonly value: number; readonly label: string; readonly y: number }>;
  readonly points: ReadonlyArray<Point>;
  /** The points in unbroken runs, one line each. */
  readonly runs: ReadonlyArray<ReadonlyArray<Point>>;
  /** The points named under the axis: every one of up to four, else the first, middle and last. */
  readonly named: ReadonlyArray<{ readonly x: number; readonly label: string; readonly anchor: "start" | "middle" | "end" }>;
  readonly end: { readonly x: number; readonly y: number };
}

const cut = (text: string, length: number): string => {
  const letters = [...text];
  return letters.length <= length ? text : `${letters.slice(0, Math.max(1, length - 1)).join("")}…`;
};

export const layoutLine = (spec: LineSpec, { width, height, axisChar }: Frame): Plot => {
  const { low, high } = range(known(spec));
  const ticks = niceTicks(spec.min ?? low, spec.max ?? high);
  const labels = tickLabels(ticks);
  const bottomValue = ticks[0]!;
  const topValue = ticks.at(-1)!;
  const left = Math.ceil(range(labels.map((text) => text.length)).high * axisChar) + 8;
  const [right, top, bottom] = [width - 12, 20, height - 30];
  const last = spec.data.length - 1;
  const x = (i: number) => round(left + (i * (right - left)) / last);
  const y = (value: number) => round(bottom - ((value - bottomValue) / (topValue - bottomValue)) * (bottom - top));
  const points = spec.data.map(([label, value], i) => ({ label, value, x: x(i), y: value === null ? bottom : y(value) }));
  const runs = points.reduce<Array<Array<Point>>>((all, point, i) => (point.value === null ? all : i === 0 || points[i - 1]!.value === null ? [...all, [point]] : (all.at(-1)!.push(point), all)), []);
  const named = last < 4 ? points.map((_, i) => i) : [0, Math.round(last / 2), last];
  const room = Math.floor((right - left) / named.length / axisChar);
  const final = points[last]!;
  // The last value stands on the side the line does not come from, inside the plot.
  const before = points[last - 1]!;
  const below = before.value !== null && before.y < final.y ? final.y + 20 < bottom : final.y - 14 < top;
  return {
    left,
    right,
    top,
    bottom,
    ticks: ticks.map((value, i) => ({ value, label: labels[i]!, y: y(value) })),
    points,
    runs,
    named: named.map((i) => ({ x: points[i]!.x, label: cut(points[i]!.label, room), anchor: i === 0 ? "start" : i === last ? "end" : "middle" })),
    end: { x: right, y: round(final.y + (below ? 18 : -10)) },
  };
};
