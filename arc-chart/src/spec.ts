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
export type ChartSpec = XySpec | PieSpec;

/** What the markup calls it, in `data-arc-chart`. */
export const kindOf = (spec: ChartSpec): "bars" | "line" | "donut" | "units" => (spec.kind === "pie" ? spec.shape : spec.series.some(({ kind }) => kind === "line") ? "line" : "bars");

export const range = (values: ReadonlyArray<number>) =>
  values.reduce(({ low, high }, value) => ({ low: Math.min(low, value), high: Math.max(high, value) }), { low: Infinity, high: -Infinity });
export const isNumber = (value: number | null): value is number => value !== null;
export const allValues = (spec: XySpec): ReadonlyArray<number> => spec.series.flatMap(({ values }) => values.filter(isNumber));
