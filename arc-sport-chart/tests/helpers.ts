import { test } from "node:test";
import { NodeServices } from "@effect/platform-node";
import { Effect, type Scope } from "effect";
import { isTrue } from "effect/testing/Assert";
import fc from "fast-check";

type Live = NodeServices.NodeServices | Scope.Scope;
export const run = <A, E>(body: Effect.Effect<A, E, Live>): Promise<A> => Effect.runPromise(Effect.scoped(Effect.provide(body, NodeServices.layer)));
export const it = <A, E>(name: string, body: () => Effect.Effect<A, E, Live>, skip: string | false = false) => test(name, { skip }, () => run(Effect.suspend(body)).then(() => undefined));
/** Runs the check on 120 generated values, always the same ones. */
export const holds = <T>(values: fc.Arbitrary<T>, check: (value: T) => Effect.Effect<void, unknown>) =>
  Effect.promise(() => fc.assert(fc.asyncProperty(values, (value) => Effect.runPromise(check(value))), { seed: 20261227, numRuns: 120 }));

export const all = (pattern: RegExp, text: string) => [...text.matchAll(pattern)];
export const near = (actual: number, wanted: number, slack: number, what: string) => isTrue(Math.abs(actual - wanted) <= slack, `${what}: drawn ${actual}, wanted ${wanted}`);
export const numberIn = (tag: string, name: string) => Number(new RegExp(`\\b${name}="([^"]*)"`).exec(tag)![1]);
export const plain = (html: string) => html.replace(/<[^>]+>/g, "").replaceAll("&amp;", "&").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#39;", "'");
export const tableOf = (html: string) => all(/<tr>(.*?)<\/tr>/gs, html).map(([, row]) => all(/<t[hd][^>]*>(.*?)<\/t[hd]>/gs, row!).map(([, text]) => plain(text!)));

/** Where the drawing says its ground is, and which part of the ground that is. */
export const groundIn = (svg: string) => {
  const [name, x0, x1, y0, y1, way] = /data-ground="([^"]*)"/.exec(svg)![1]!.split(" ");
  const [left, top, width, height] = /data-box="([^"]*)"/.exec(svg)![1]!.split(" ").map(Number);
  return { name: name!, x0: Number(x0), x1: Number(x1), y0: Number(y0), y1: Number(y1), up: way === "up", left: left!, top: top!, width: width!, height: height! };
};
export type Drawn = ReturnType<typeof groundIn>;
/** Where a spot of the ground must be in that drawing: along the length to the right, or to the top when the ground is turned up. */
export const spotIn = (g: Drawn, [x, y]: readonly [number, number]): readonly [number, number] =>
  g.up
    ? [g.left + ((y - g.y0) / (g.y1 - g.y0)) * g.width, g.top + ((g.x1 - x) / (g.x1 - g.x0)) * g.height]
    : [g.left + ((x - g.x0) / (g.x1 - g.x0)) * g.width, g.top + ((y - g.y0) / (g.y1 - g.y0)) * g.height];

export const SIZES = { football: [120, 160 / 3], soccer: [105, 68], basketball: [94, 50], hockey: [200, 85], lacrosse: [110, 60] } as const;
export type Named = keyof typeof SIZES;
export const named = fc.constantFrom<Named>("football", "soccer", "basketball", "hockey", "lacrosse");

/** How a source may say where its ground is and how its numbers run. */
export const layout = fc.record({
  surface: named,
  view: fc.constantFrom("full" as const, "half" as const),
  orient: fc.constantFrom("across" as const, "up" as const),
  yUp: fc.boolean(),
  extent: fc.constantFrom<readonly [number, number] | undefined>(undefined, [100, 100], [120, 80]),
});
export type Layout = typeof layout extends fc.Arbitrary<infer T> ? T : never;
export const header = ({ surface, view, orient, yUp, extent }: Layout) => ({ surface, view, orient, yUp, ...(extent === undefined ? {} : { extent }) });
/** A source's spot in the ground's own units. */
export const onGround = ({ surface, yUp, extent }: Layout, x: number, y: number): readonly [number, number] => {
  const [long, wide] = SIZES[surface];
  const [el, ew] = extent ?? [long, wide];
  return [(x * long) / el, ((yUp ? ew - y : y) * wide) / ew];
};
export const inView = ({ surface, view }: Layout, [x, y]: readonly [number, number]) => {
  const [long, wide] = SIZES[surface];
  // A spot on the edge is inside, whatever the last digit of the arithmetic that put it there.
  return x >= (view === "half" ? long / 2 : 0) - 1e-7 && x <= long + 1e-7 && y >= -1e-7 && y <= wide + 1e-7;
};
/** A share of the way along and across, so a spot fits any ground. A few fall outside. */
export const share = fc.double({ min: -0.1, max: 1.1, noNaN: true }).map((n) => Math.round(n * 1000) / 1000);
export const spotOf = ({ surface, extent }: Layout, a: number, b: number): readonly [number, number] => {
  const [long, wide] = extent ?? SIZES[surface];
  return [Math.round(a * long * 100) / 100, Math.round(b * wide * 100) / 100];
};
