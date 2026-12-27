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

const text = fc.oneof(fc.string({ minLength: 1, maxLength: 30, unit: "grapheme" }), fc.constantFrom("$&", "<b>&amp;", "constructor", "نور الهدى", "データベース", 'a "quote"')).map((s) => s.trim()).filter((s) => s !== "");
const amount = fc.oneof(fc.integer({ min: 0, max: 2_000_000 }), fc.double({ min: 0, max: 5_000, noNaN: true }), fc.constantFrom(0, 1, 0.001, 1e9));
const any = fc.oneof(amount, amount.map((n) => -n));
const style = fc.constantFrom({}, { unit: " ms" }, { unit: " run| runs" }, { prefix: "$", decimals: 2 });
const labels = fc.uniqueArray(text, { minLength: 1, maxLength: 12 });

export const barsSpec = fc.tuple(labels, fc.infiniteStream(amount), fc.boolean(), style, fc.constantFrom("desc", "asc", "none")).map(([names, numbers, moves, dress, sort]) => ({
  kind: "bars", title: "Bars", ...dress, sort,
  data: names.map((name) => [name, ...numbers.take(moves ? 2 : 1)] as [string, number, number?]),
}));
export const lineSpec = fc.tuple(fc.tuple(text, any), fc.array(fc.tuple(text, fc.option(any, { freq: 6 })), { maxLength: 40 }), fc.tuple(text, any), style).map(([first, middle, last, dress]) => ({ kind: "line", title: "Line", ...dress, data: [first, ...middle, last] }));
export const shareSpec = fc.tuple(fc.nat(100), fc.integer({ min: 1, max: 100 })).map(([a, b]) => ({ part: Math.min(a, b), whole: b }));

/** The text a reader sees for some markup. */
export const plain = (html: string) => html.replace(/<[^>]*>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&");
export const all = (pattern: RegExp, within: string) => [...within.matchAll(pattern)];
