/** The chart source: JSON that names a kind and holds its numbers. Anything wrong in it is a `ChartSourceError`. */
import { Effect, Schema } from "effect";

export class ChartSourceError extends Schema.TaggedError<ChartSourceError>()("ChartSourceError", { message: Schema.String }) {}

export const KINDS = ["bars", "line", "donut", "units"] as const;
export type Kind = (typeof KINDS)[number];

const Text = Schema.Trimmed.check(Schema.isNonEmpty());
const common = {
  title: Text,
  /** What the chart shows, in words: a screen reader says it before the numbers. */
  description: Schema.optionalKey(Text),
};
const numbers = {
  /** Added after each value as it is: " ms", "%", or " run| runs" for one and many. */
  unit: Schema.optionalKey(Schema.String),
  /** Added before each value: "$". */
  prefix: Schema.optionalKey(Schema.String),
  /** A fixed number of decimals in the labels. The table keeps every digit. */
  decimals: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 }))),
  /** The table's column names. */
  columns: Schema.optionalKey(Schema.Array(Text)),
};

const Bars = Schema.Struct({
  kind: Schema.Literal("bars"),
  ...common,
  ...numbers,
  /** `[label, value]`, or `[label, before, after]` for bars that move when a switch is flipped. */
  data: Schema.Array(Schema.Tuple([Text, Schema.Finite, Schema.optionalKey(Schema.Finite)])),
  /** The label of the bar the chart is about. */
  key: Schema.optionalKey(Text),
  /** A few words under a bar's label, by label. */
  notes: Schema.optionalKey(Schema.Record(Schema.String, Text)),
  sort: Schema.optionalKey(Schema.Literals(["desc", "asc", "none"])),
  /** The words beside the switch. */
  switch: Schema.optionalKey(Text),
});
const Line = Schema.Struct({
  kind: Schema.Literal("line"),
  ...common,
  ...numbers,
  /** `[label, value]` in order. Points stand at equal distances, so a missing one is `[label, null]`: a gap in the line. */
  data: Schema.Array(Schema.Tuple([Text, Schema.NullOr(Schema.Finite)])),
  /** What the axis has to reach, at the bottom and the top. */
  min: Schema.optionalKey(Schema.Finite),
  max: Schema.optionalKey(Schema.Finite),
});
const Donut = Schema.Struct({
  kind: Schema.Literal("donut"),
  ...common,
  part: Schema.Finite,
  whole: Schema.Finite,
  noun: Schema.optionalKey(Text),
});
const Units = Schema.Struct({
  kind: Schema.Literal("units"),
  ...common,
  part: Schema.Int,
  whole: Schema.Int,
  /** What the coloured cells are, and the others. */
  hit: Text,
  miss: Schema.optionalKey(Text),
  noun: Schema.optionalKey(Text),
  tone: Schema.optionalKey(Schema.Literals(["accent", "bad", "ok", "warn"])),
  perRow: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
});

export type BarsSpec = typeof Bars.Type;
export type LineSpec = typeof Line.Type;
export type DonutSpec = typeof Donut.Type;
export type UnitsSpec = typeof Units.Type;
export type ChartSpec = BarsSpec | LineSpec | DonutSpec | UnitsSpec;

const schemas = { bars: Bars, line: Line, donut: Donut, units: Units } as const;
const isKind = (value: unknown): value is Kind => KINDS.some((kind) => kind === value);

/** What the types can't say. Returns the problem, or nothing. */
const problem = (spec: ChartSpec): string | undefined => {
  if (spec.kind === "donut" && (spec.whole <= 0 || spec.part < 0 || spec.part > spec.whole)) return "part goes from 0 to whole, and whole is more than 0";
  if (spec.kind === "units" && (spec.whole < 1 || spec.whole > 100 || spec.part < 0 || spec.part > spec.whole)) return "part goes from 0 to whole, and whole from 1 to 100; for more, draw a donut";
  if (spec.kind === "line") {
    if (spec.data.length < 2) return "a line needs at least 2 points";
    if (spec.data[0]![1] === null || spec.data.at(-1)![1] === null) return "the first and the last point need a number";
    const { low, high } = range(known(spec));
    if (spec.min !== undefined && spec.min > low) return `min is ${spec.min}, which cuts off ${low}`;
    if (spec.max !== undefined && spec.max < high) return `max is ${spec.max}, which cuts off ${high}`;
  }
  if (spec.kind === "bars") {
    if (spec.data.length === 0) return "data is empty";
    if (new Set(spec.data.map((row) => row.length)).size > 1) return "either every row has a third number or none has";
    const labels = new Set(spec.data.map(([label]) => label));
    if (labels.size < spec.data.length) return "two bars have the same label";
    if (spec.data.some(([, value, after]) => value < 0 || (after ?? 0) < 0)) return "a bar can't show a negative number; draw a line or write a table";
    for (const name of [...(spec.key === undefined ? [] : [spec.key]), ...Object.keys(spec.notes ?? {})]) if (!labels.has(name)) return `"${name}" is not one of the labels`;
    if (spec.switch !== undefined && spec.data[0]!.length < 3) return "switch needs a third number in every row: [label, before, after]";
  }
  if ((spec.kind === "bars" || spec.kind === "line") && spec.columns !== undefined) {
    const wanted = spec.data[0]!.length;
    if (spec.columns.length !== wanted) return `columns takes ${wanted} names`;
  }
  return undefined;
};

export const range = (values: ReadonlyArray<number>) =>
  values.reduce(({ low, high }, value) => ({ low: Math.min(low, value), high: Math.max(high, value) }), { low: Infinity, high: -Infinity });

/** A line's numbers, without its gaps. */
export const known = (spec: LineSpec): ReadonlyArray<number> => spec.data.flatMap(([, value]) => (value === null ? [] : [value]));

const fail = (message: string) => Effect.fail(new ChartSourceError({ message }));

/** Reads a chart from JSON text, or from a value that is already parsed. */
export const parseChart = Effect.fn("parseChart")(function* (source: unknown) {
  const value = typeof source === "string" ? yield* Effect.try({ try: (): unknown => JSON.parse(source), catch: (cause) => new ChartSourceError({ message: `the source is not JSON: ${String(cause)}` }) }) : source;
  const kind = typeof value === "object" && value !== null && "kind" in value ? value.kind : undefined;
  if (!isKind(kind)) return yield* fail(`kind is one of ${KINDS.join(", ")}${kind === undefined ? "" : `, not ${JSON.stringify(kind)}`}`);
  const decode = Schema.decodeUnknownEffect(schemas[kind] as Schema.Codec<ChartSpec>, { errors: "all", onExcessProperty: "error" });
  const spec = yield* decode(value).pipe(Effect.catch((error) => fail(`${kind}: ${error.message.replace(/\n +at /g, " at ").replace(/\n/g, "; ")}`)));
  const wrong = problem(spec);
  return wrong === undefined ? spec : yield* fail(`${kind}: ${wrong}`);
});
