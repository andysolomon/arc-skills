/** Mermaid source in, a chart's numbers out. Mermaid's own parser reads it, without a browser. */
import { Effect } from "effect";
import { createMermaid } from "mermaid";
import { FRAME, layoutPlot } from "./geometry.ts";
import { readHints, type ChartType, type Hints } from "./hints.ts";
import { allValues, ChartSourceError, isNumber, MOST_SERIES, range, seriesTone, type ChartSpec, type PieSpec, type Series, type Slice, type Tone, type XySpec } from "./spec.ts";
import { clean } from "./text.ts";

/** The parts of Mermaid's models that a chart needs (`@mermaid-js/diagram-xychart` and `-pie`, `dist/model.d.ts`). */
interface Said {
  readonly title?: string;
  readonly accTitle: string;
  readonly accDescr: string;
}
interface XyModel extends Said {
  readonly orientation?: "vertical" | "horizontal";
  readonly xAxis: { readonly title: string } & ({ readonly kind: "band"; readonly categories: ReadonlyArray<string> } | { readonly kind: "linear"; readonly min: number; readonly max: number; readonly ast?: string });
  readonly yAxis: { readonly title: string; readonly min: number; readonly max: number; readonly explicit: boolean };
  readonly plots: ReadonlyArray<{ readonly kind: "bar" | "line"; readonly name: string; readonly values: ReadonlyArray<number>; readonly pointLabels?: ReadonlyArray<string> }>;
}
interface PieModel extends Said {
  readonly showData: boolean;
  readonly sections: ReadonlyArray<{ readonly label: string; readonly value: number }>;
}
interface Read {
  readonly diagramType: string;
  readonly model: unknown;
  readonly config: { readonly pie?: { readonly highlightSlice?: string }; readonly xyChart?: { readonly chartOrientation?: string } };
  readonly warnings: ReadonlyArray<string>;
}

const fail = (message: string) => Effect.fail(new ChartSourceError({ message }));

const given = (text: string | undefined): string | undefined => {
  const seen = clean(text ?? "");
  return seen === "" ? undefined : seen;
};

const NOT_A_CHART = "the source is not a Mermaid chart. Start it with xychart or pie";
const read = (source: string): Effect.Effect<Read, ChartSourceError> =>
  Effect.tryPromise({
    try: async () => {
      const mermaid = createMermaid();
      mermaid.initialize({ startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true });
      const { diagramType, parse, config, warnings } = await mermaid.prepare(source);
      return { diagramType, model: (parse as { readonly model?: unknown }).model, config: config as Read["config"], warnings: warnings.map(({ message }) => message) };
    },
    catch: (cause) => {
      const message = cause instanceof Error ? cause.message : String(cause);
      return new ChartSourceError({ message: message.startsWith("No diagram type") ? NOT_A_CHART : message });
    },
  });

const whole = Effect.fnUntraced(function* (hints: Hints, name: "decimals" | "per-row", low: number, high: number) {
  const text = hints.get(name);
  if (text === undefined) return undefined;
  const n = Number(text);
  return Number.isInteger(n) && n >= low && n <= high ? n : yield* fail(`%% @arc ${name} is a whole number from ${low} to ${high}, not ${text}`);
});
const oneOf = Effect.fnUntraced(function* <const T extends string>(hints: Hints, name: "sort" | "tone", choices: ReadonlyArray<T>) {
  const text = hints.get(name);
  return text === undefined ? undefined : (choices.find((choice) => choice === text) ?? (yield* fail(`%% @arc ${name} is ${choices.join(" or ")}, not ${text}`)));
});
const find = (names: ReadonlyArray<string>, name: string, hint: string) => (names.includes(name) ? Effect.succeed(name) : fail(`%% @arc ${hint}: there is no "${name}" in the chart. It has ${names.map((n) => `"${n}"`).join(", ")}`));

const common = Effect.fnUntraced(function* (source: string, model: Said, hints: Hints) {
  const decimals = yield* whole(hints, "decimals", 0, 6);
  return {
    source,
    title: given(model.title) ?? given(model.accTitle),
    description: given(model.accDescr),
    ...(hints.get("unit") === undefined ? {} : { unit: hints.get("unit")! }),
    ...(hints.get("prefix") === undefined ? {} : { prefix: hints.get("prefix")! }),
    ...(decimals === undefined ? {} : { decimals }),
  };
});

const pie = Effect.fnUntraced(function* (source: string, { model: raw, config, warnings }: Read, hints: Hints) {
  const model = raw as PieModel;
  const parts = model.sections.map(({ label, value }) => ({ name: clean(label), value }));
  const total = parts.reduce((sum, { value }) => sum + value, 0);
  if (total <= 0) return yield* fail("the pie has no slice above zero");
  if (parts.length > MOST_SERIES) return yield* fail(`${parts.length} slices are too many to tell apart; ${MOST_SERIES} is the most. Put the small ones together, or draw xychart horizontal with one bar for each`);
  const names = parts.map(({ name }) => name);
  const asked = hints.get("focal");
  const lit = config.pie?.highlightSlice === undefined ? undefined : names.find((name) => name === clean(config.pie!.highlightSlice!));
  // Of two slices the first is the one counted, and the other is what is left.
  const about = asked !== undefined ? yield* find(names, asked, "focal") : (lit ?? (parts.length <= 2 ? names[0] : undefined));
  const accent: Tone = (yield* oneOf(hints, "tone", ["bad", "ok", "warn"])) ?? "s1";
  let next = about === undefined ? 0 : 1;
  const slices = parts.map((part): Slice => ({ ...part, tone: part.name === about ? accent : parts.length <= 2 ? "rest" : seriesTone(next++) }));
  const shape = hints.get("units") === undefined ? "donut" : "units";
  if (shape === "donut" && hints.get("per-row") !== undefined) return yield* fail("%% @arc per-row goes with %% @arc units");
  if (shape === "units" && (total > 100 || parts.some(({ value }) => !Number.isInteger(value)))) return yield* fail("%% @arc units draws one cell for each thing: whole numbers, 100 in all at most. Leave it out for a ring");
  return {
    kind: "pie",
    shape,
    ...(yield* common(source, model, hints)),
    slices,
    total,
    focal: slices.find(({ name }) => name === about),
    perRow: (yield* whole(hints, "per-row", 1, 20)) ?? (total <= 20 ? total : 10),
    showData: model.showData,
    warnings,
  } satisfies PieSpec;
});

/** The names along the x axis. A range has none of its own, so its ends are shared out. */
const axisNames = ({ xAxis, plots }: XyModel): ReadonlyArray<string> => {
  if (xAxis.kind === "band") return xAxis.categories.map(clean);
  const count = Math.max(...plots.map(({ values }) => values.length));
  const { min, max } = xAxis.ast === undefined ? { min: 1, max: count } : xAxis;
  return Array.from({ length: count }, (_, i) => String(Number((count === 1 ? min : min + (i * (max - min)) / (count - 1)).toPrecision(6))));
};

const xychart = Effect.fnUntraced(function* (source: string, { model: raw, config, warnings: theirs }: Read, hints: Hints) {
  const model = raw as XyModel;
  const names = axisNames(model);
  const warnings = [...theirs];
  const { plots } = model;
  if (plots.length > MOST_SERIES) return yield* fail(`${plots.length} series are too many to tell apart; ${MOST_SERIES} is the most. Split the chart`);
  for (const name of hints.gaps) yield* find(names, name, "gap");
  const kinds = { bar: plots.filter(({ kind }) => kind === "bar").length, line: plots.filter(({ kind }) => kind === "line").length };
  const seriesNames = plots.map(({ name, kind }, i) => given(name) ?? (kinds[kind] === 1 ? kind : `${kind} ${plots.slice(0, i + 1).filter((plot) => plot.kind === kind).length}`));

  const focal = hints.get("focal");
  // One set of bars is about its names, so `focal` is one of them. Otherwise it is a series.
  const byName = kinds.bar === 1 || hints.get("switch") !== undefined;
  if (focal !== undefined) yield* find(byName ? names : seriesNames, focal, "focal");
  const first = byName ? -1 : seriesNames.indexOf(focal ?? "");
  let next = first < 0 ? 0 : 1;
  const series: Array<Series> = [];
  for (const [i, plot] of plots.entries()) {
    const name = seriesNames[i]!;
    if (plot.values.length > names.length) return yield* fail(`${name} has ${plot.values.length} values for ${names.length} names on the x-axis`);
    if (plot.values.length < names.length) warnings.push(`${name} has ${plot.values.length} values for ${names.length} names, so the last ${names.length - plot.values.length} show no data`);
    const values = names.map((at, n) => (hints.gaps.includes(at) ? null : (plot.values[n] ?? null)));
    if (!values.some(isNumber)) return yield* fail(`${name} has no value left to draw`);
    const tone: Tone = plot.kind === "bar" && byName ? "dim" : i === first ? "s1" : seriesTone(next++);
    series.push({ kind: plot.kind, name, tone, values, words: names.map((_, n) => clean(plot.pointLabels?.[n] ?? "")) });
  }

  const label = hints.get("switch");
  if (label !== undefined && (kinds.bar !== 2 || kinds.line > 0)) return yield* fail("%% @arc switch goes from the first bar line to the second, so it needs two of them and no line");
  for (const name of hints.notes.keys()) yield* find(names, name, "note");
  const spec: XySpec = {
    kind: "xy",
    shape: "plot",
    ...(yield* common(source, model, hints)),
    names,
    series,
    named: plots.some(({ name }) => given(name) !== undefined),
    xTitle: clean(model.xAxis.title),
    yTitle: clean(model.yAxis.title),
    min: model.yAxis.explicit ? Math.min(model.yAxis.min, model.yAxis.max) : undefined,
    max: model.yAxis.explicit ? Math.max(model.yAxis.min, model.yAxis.max) : undefined,
    focal: byName ? focal : undefined,
    notes: hints.notes,
    switch: label,
    sort: yield* oneOf(hints, "sort", ["asc", "desc"]),
    warnings,
  };

  const { low, high } = range(allValues(spec));
  if (spec.max !== undefined && spec.max < high) warnings.push(`the y-axis stops at ${spec.max}, and ${high} is past it, so the axis goes on`);
  if (spec.min !== undefined && spec.min > low) warnings.push(`the y-axis starts at ${spec.min}, and ${low} is below it, so the axis starts lower`);
  if (kinds.bar > 0 && spec.min !== undefined && spec.min > 0) warnings.push(`the bars start at 0 and not at ${spec.min}: a bar's length is its number`);

  const across = (model.orientation ?? config.xyChart?.chartOrientation) === "horizontal";
  const rowsOnly = label !== undefined ? "a switch" : hints.notes.size > 0 ? "a note" : undefined;
  if (kinds.line > 0) {
    if (across) warnings.push("a line runs from left to right, so horizontal is left out");
    if (rowsOnly !== undefined || spec.sort !== undefined) return yield* fail(`%% @arc ${rowsOnly?.slice(2) ?? "sort"} is for bars without a line`);
    return spec;
  }
  if (low < 0) {
    if (across) warnings.push("bars below zero stand in columns, so horizontal is left out");
    return rowsOnly === undefined ? sorted(spec) : yield* fail(`${rowsOnly} needs bars that run across, and those can't go below zero`);
  }
  // Names that can't stand side by side on a phone go beside their bars.
  return across || rowsOnly !== undefined || !layoutPlot(spec, FRAME).namesFit ? { ...sorted(spec), shape: "rows" as const } : sorted(spec);
});

/** The names in the order of the first series. */
const sorted = (spec: XySpec): XySpec => {
  if (spec.sort === undefined) return spec;
  const by = spec.series[0]!.values;
  const order = by.map((_, i) => i).toSorted((a, b) => (by[a] === null ? 1 : by[b] === null ? -1 : spec.sort === "asc" ? by[a]! - by[b]! : by[b]! - by[a]!));
  const pick = <T>(list: ReadonlyArray<T>) => order.map((i) => list[i]!);
  return { ...spec, names: pick(spec.names), series: spec.series.map((s) => ({ ...s, values: pick(s.values), words: pick(s.words) })) };
};

const TYPES: Readonly<Record<string, ChartType>> = { xychart: "xychart", pie: "pie" };

export const parseChart = Effect.fn("parseChart")(function* (source: string) {
  const text = source.trim();
  if (text === "") return yield* fail(NOT_A_CHART);
  const made = yield* read(text);
  const type = Object.hasOwn(TYPES, made.diagramType) ? TYPES[made.diagramType]! : undefined;
  if (type === undefined) return yield* fail(`arc-chart draws xychart and pie. arc-diagram draws ${made.diagramType}`);
  const hints = yield* readHints(text, type);
  const spec: ChartSpec = type === "pie" ? yield* pie(text, made, hints) : yield* xychart(text, made, hints);
  return spec;
});
