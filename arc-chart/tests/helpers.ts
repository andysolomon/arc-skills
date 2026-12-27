import { test } from "node:test";
import { NodeServices } from "@effect/platform-node";
import { Effect, type Scope } from "effect";
import fc from "fast-check";

type Live = NodeServices.NodeServices | Scope.Scope;
export const run = <A, E>(body: Effect.Effect<A, E, Live>): Promise<A> => Effect.runPromise(Effect.scoped(Effect.provide(body, NodeServices.layer)));
export const it = <A, E>(name: string, body: () => Effect.Effect<A, E, Live>, skip: string | false = false) => test(name, { skip }, () => run(Effect.suspend(body)).then(() => undefined));
/** Runs the check on 300 generated values, always the same ones. */
export const holds = <T>(values: fc.Arbitrary<T>, check: (value: T) => Effect.Effect<void, unknown>) =>
  Effect.promise(() => fc.assert(fc.asyncProperty(values, (value) => Effect.runPromise(check(value))), { seed: 20261226, numRuns: 300 }));

/** Any text as Mermaid takes it: what is not a letter or a digit goes in as its code. */
export const written = (text: string) => [...text].map((letter) => (/[\p{L}\p{N} ]/u.test(letter) ? letter : `#${letter.codePointAt(0)};`)).join("");
/** Mermaid takes no exponent. */
export const digits = (n: number) => n.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 6 });

export interface Plot {
  readonly kind: "bar" | "line";
  readonly name?: string;
  readonly values: ReadonlyArray<number>;
  readonly words?: ReadonlyArray<string>;
}
export interface Xy {
  readonly names: ReadonlyArray<string>;
  readonly plots: ReadonlyArray<Plot>;
  readonly horizontal?: boolean;
  readonly title?: string;
  readonly hints?: ReadonlyArray<string>;
  readonly y?: string;
}
export const xy = ({ names, plots, horizontal = false, title = "Chart", hints = [], y = "" }: Xy): string =>
  [
    `xychart${horizontal ? " horizontal" : ""}`,
    ...hints.map((hint) => `  %% @arc ${hint}`),
    `  title "${written(title)}"`,
    `  x-axis [${names.map((name) => `"${written(name)}"`).join(", ")}]`,
    ...(y === "" ? [] : [`  y-axis ${y}`]),
    ...plots.map(({ kind, name, values, words = [] }) => `  ${kind} ${name === undefined ? "" : `"${written(name)}" `}[${values.map((n, i) => `${digits(n)}${words[i] ? ` "${written(words[i])}"` : ""}`).join(", ")}]`),
  ].join("\n");
export const pie = (slices: ReadonlyArray<readonly [string, number]>, { title = "Pie", hints = [], showData = false }: { readonly title?: string; readonly hints?: ReadonlyArray<string>; readonly showData?: boolean } = {}): string =>
  [`pie${showData ? " showData" : ""}`, ...hints.map((hint) => `  %% @arc ${hint}`), `  title ${title}`, ...slices.map(([name, value]) => `  "${written(name)}" : ${digits(value)}`)].join("\n");

export interface Radar {
  readonly axes: ReadonlyArray<string>;
  readonly curves: ReadonlyArray<{ readonly name: string; readonly values: ReadonlyArray<number> }>;
  readonly title?: string;
  readonly hints?: ReadonlyArray<string>;
  /** `max 5`, `graticule polygon` and the like. */
  readonly options?: ReadonlyArray<string>;
}
export const radar = ({ axes, curves, title = "Radar", hints = [], options = [] }: Radar): string =>
  ["radar-beta", ...hints.map((hint) => `  %% @arc ${hint}`), `  title ${title}`, `  axis ${axes.map((name, i) => `a${i}["${written(name)}"]`).join(", ")}`, ...curves.map(({ name, values }, i) => `  curve c${i}["${written(name)}"]{${values.map(digits).join(", ")}}`), ...options.map((option) => `  ${option}`)].join("\n");
export type Spot = readonly [name: string, x: number, y: number];
export const quadrant = (spots: ReadonlyArray<Spot>, { title = "Quadrants", hints = [], more = [] }: { readonly title?: string; readonly hints?: ReadonlyArray<string>; readonly more?: ReadonlyArray<string> } = {}): string =>
  ["quadrantChart", ...hints.map((hint) => `  %% @arc ${hint}`), `  title ${title}`, ...more.map((line) => `  ${line}`), ...spots.map(([name, x, y]) => `  "${written(name)}": [${digits(x)}, ${digits(y)}]`)].join("\n");

const text = fc
  .oneof(fc.string({ minLength: 1, maxLength: 24, unit: "grapheme" }), fc.string({ minLength: 1, maxLength: 3, unit: fc.constantFrom(..."abcXYZ0189") }), fc.constantFrom("$&", "<b>&amp;", "constructor", "نور الهدى", "データベース", 'a "quote"', "a, b", "100%"))
  .map((s) => s.replace(/\s+/g, " ").trim())
  // A backtick at both ends is Mermaid's markdown, and <br> its line break.
  .filter((s) => s !== "" && !/^`.*`$|<br|#\w+;/i.test(s));
const amount = fc.oneof(fc.integer({ min: 0, max: 2_000_000 }), fc.double({ min: 0, max: 5_000, noNaN: true }), fc.constantFrom(0, 1, 0.001, 1e9)).map((n) => Number(digits(n)));
const any = fc.oneof(amount, amount.map((n) => (n === 0 ? 0 : -n)));

export const STYLES = [
  { hints: [], style: {} },
  { hints: ["unit: ms"], style: { unit: " ms" } },
  { hints: ["unit: run|runs"], style: { unit: " run| runs" } },
  { hints: ["prefix: $", "decimals: 2"], style: { prefix: "$", decimals: 2 } },
] as const;
const style = fc.constantFrom(...STYLES);
const names = fc.uniqueArray(text, { minLength: 1, maxLength: 12 });
const plotsOf = (kinds: ReadonlyArray<"bar" | "line">, count: number, numbers: fc.Arbitrary<number>) => fc.tuple(...kinds.map((kind, i) => fc.array(numbers, { minLength: count, maxLength: count }).map((values): Plot => ({ kind, name: `series ${i + 1}`, values }))));

export const rowsChart = fc.tuple(names, fc.integer({ min: 1, max: 6 }), style).chain(([list, count, look]) => plotsOf(Array(count).fill("bar"), list.length, amount).map((plots) => ({ names: list, plots, look, horizontal: true })));
export const plotChart = fc
  .tuple(fc.array(text, { minLength: 1, maxLength: 30 }), fc.integer({ min: 0, max: 3 }), fc.integer({ min: 1, max: 3 }), style)
  .chain(([list, bars, lines, look]) => plotsOf([...Array(bars).fill("bar"), ...Array(lines).fill("line")], list.length, any).map((plots) => ({ names: list, plots, look })));
export const slices = fc.uniqueArray(fc.tuple(text, amount), { minLength: 1, maxLength: 6, selector: ([name]) => name }).filter((list) => list.some(([, value]) => value > 0));
export const counts = fc.uniqueArray(fc.tuple(text, fc.nat(16)), { minLength: 1, maxLength: 6, selector: ([name]) => name }).filter((list) => list.some(([, value]) => value > 0));

export const radarChart = fc
  .tuple(fc.array(text, { minLength: 3, maxLength: 12 }), fc.integer({ min: 1, max: 6 }), style, fc.constantFrom([], ["graticule polygon"], ["max 2000000000", "ticks 4"], ["min 0.0005"]))
  .chain(([axes, count, look, options]) => plotsOf(Array(count).fill("line"), axes.length, amount).map((plots) => ({ axes, curves: plots.map(({ name, values }) => ({ name: name!, values })), look, options })));
const share = fc.oneof(fc.integer({ min: 0, max: 100 }).map((n) => n / 100), fc.constantFrom(0, 0.5, 1));
export const quadrantChart = fc.array(fc.tuple(text, share, share), { minLength: 1, maxLength: 20 });

/** The text a reader sees for some markup. */
export const plain = (html: string) => html.replace(/<[^>]*>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&");
export const all = (pattern: RegExp, within: string) => [...within.matchAll(pattern)];
