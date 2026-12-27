/** What a chart holds once its Mermaid source is read. mermaid.ts makes it, and every drawing starts from it. */
import { Schema } from "effect";
import type { NumberStyle } from "./numbers.ts";

export class ChartSourceError extends Schema.TaggedError<ChartSourceError>()("ChartSourceError", { message: Schema.String }) {}

/** Colours that can be told apart side by side. More than these would have to repeat. */
export const MOST_SERIES = 6;
/** `s1` is the theme's accent. `rest` is what a focal slice stands against. */
export type Tone = "s1" | "s2" | "s3" | "s4" | "s5" | "s6" | "dim" | "rest" | "bad" | "ok" | "warn";
export const seriesTone = (index: number): Tone => `s${index + 1}` as Tone;

interface Common extends NumberStyle {
  readonly source: string;
  readonly title: string | undefined;
  /** `accDescr`: a screen reader says it before the numbers. */
  readonly description: string | undefined;
  /** What the drawing does differently from what the source asked for. */
  readonly warnings: ReadonlyArray<string>;
}

export interface Series {
  readonly kind: "bar" | "line";
  /** Its name, or a plain one when the source gives none. */
  readonly name: string;
  readonly tone: Tone;
  /** One for each name on the axis. `null` is no data. */
  readonly values: ReadonlyArray<number | null>;
  /** The words beside a line's points, one for each value, "" for none. */
  readonly words: ReadonlyArray<string>;
}

/** An `xychart`. */
export interface XySpec extends Common {
  readonly kind: "xy";
  /** `rows` are bars that run across, one under the other. `plot` has a value axis on the left. */
  readonly shape: "rows" | "plot";
  readonly names: ReadonlyArray<string>;
  readonly series: ReadonlyArray<Series>;
  readonly named: boolean;
  readonly xTitle: string;
  readonly yTitle: string;
  /** What the value axis has to reach. */
  readonly min: number | undefined;
  readonly max: number | undefined;
  /** The bar the chart is about. */
  readonly focal: string | undefined;
  readonly notes: ReadonlyMap<string, string>;
  /** The words beside a switch from the first bars to the second. */
  readonly switch: string | undefined;
  readonly sort: "asc" | "desc" | undefined;
}

export interface Slice {
  readonly name: string;
  readonly value: number;
  readonly tone: Tone;
}

/** A `pie`. */
export interface PieSpec extends Common {
  readonly kind: "pie";
  /** `units` draws one cell for each thing counted. */
  readonly shape: "donut" | "units";
  readonly slices: ReadonlyArray<Slice>;
  readonly total: number;
  /** The slice whose share stands in the middle. */
  readonly focal: Slice | undefined;
  readonly perRow: number;
  readonly showData: boolean;
}

/** A `radar-beta`. */
export interface RadarSpec extends Common {
  readonly kind: "radar";
  readonly axes: ReadonlyArray<string>;
  /** One value for each axis. */
  readonly curves: ReadonlyArray<{ readonly name: string; readonly tone: Tone; readonly values: ReadonlyArray<number>; readonly isFilled: boolean }>;
  /** The value in the middle, and the one at the outer ring when the source gives it. */
  readonly min: number;
  readonly max: number | undefined;
  /** How many rings share out `max`. */
  readonly rings: number;
  readonly graticule: "circle" | "polygon";
  readonly showLegend: boolean;
}

/** What an axis says at its two ends. */
export interface Ends {
  readonly start: string | undefined;
  readonly end: string | undefined;
}
export interface Spot {
  readonly name: string;
  /** Both from 0 to 1. */
  readonly x: number;
  readonly y: number;
  /** 0 is top right, then the others against the clock, as Mermaid counts them. */
  readonly quadrant: number;
  readonly isKey: boolean;
}
/** A `quadrantChart`. */
export interface QuadrantSpec extends Common {
  readonly kind: "quadrant";
  readonly x: Ends;
  readonly y: Ends;
  readonly quadrants: ReadonlyArray<string | undefined>;
  readonly spots: ReadonlyArray<Spot>;
}
export type ChartSpec = XySpec | PieSpec | RadarSpec | QuadrantSpec;

/** What the markup calls it, in `data-arc-chart`. */
export const kindOf = (spec: ChartSpec): "bars" | "line" | "donut" | "units" | "radar" | "quadrant" =>
  spec.kind === "pie" ? spec.shape : spec.kind !== "xy" ? spec.kind : spec.series.some(({ kind }) => kind === "line") ? "line" : "bars";

export const range = (values: ReadonlyArray<number>) =>
  values.reduce(({ low, high }, value) => ({ low: Math.min(low, value), high: Math.max(high, value) }), { low: Infinity, high: -Infinity });
export const isNumber = (value: number | null): value is number => value !== null;
export const allValues = (spec: XySpec): ReadonlyArray<number> => spec.series.flatMap(({ values }) => values.filter(isNumber));
