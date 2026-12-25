/**
 * Property tests for what the user has placed by hand: random `pos` and `pad` comments on random
 * diagrams, through the real parser, normalizers and ELK. They sample inputs and prove nothing.
 * `FC_SEED` and `FC_RUNS` work as in the other property tests.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import fc from "fast-check";
import { layoutErDiagram } from "../src/diagrams/er/layout.ts";
import { normalizeErModel } from "../src/diagrams/er/normalize.ts";
import { layoutFlowchart, type FlowchartLayout, type Point, type Rect } from "../src/diagrams/flowchart/layout.ts";
import { normalizeFlowchartModel } from "../src/diagrams/flowchart/normalize.ts";
import { normalizeStateModel } from "../src/diagrams/state/normalize.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";
import { pinErLayout, pinFlowchartLayout, type PinnedLayout } from "../src/pinned-layout.ts";
import { readPositions } from "../src/positions.ts";
import { SIDES } from "../src/group-resize.ts";
import { ancestors, contains, describeRect, drawn, isHorizontal, isVertical, outlineDistance, overlaps, segmentsOf } from "./flow-geometry.ts";

const RUNS = Number(process.env["FC_RUNS"] ?? 1000);
const SEED = Number(process.env["FC_SEED"] ?? 20261225);
const params = { numRuns: RUNS, seed: SEED, includeErrorInReport: true };

const label = fc.constantFrom("ingest", "validate the order", "POST /v1/items", "認証サービス", "x".repeat(40), "ok");
const at = fc.record({ x: fc.integer({ min: -300, max: 1400 }), y: fc.integer({ min: -300, max: 900 }) });
const pad = fc.array(fc.integer({ min: -60, max: 160 }), { minLength: 4, maxLength: 4 });
const maybe = <T>(a: fc.Arbitrary<T>, freq: number) => fc.option(a, { nil: undefined, freq });

/** A flowchart or state diagram with up to nine boxes in up to three groups, one of which may be in another. */
const grouped = (kind: "flowchart" | "state"): fc.Arbitrary<string> =>
  fc
    .record({
      dir: fc.constantFrom("TB", "LR", "RL"),
      groups: fc.array(fc.record({ pad: maybe(pad, 2), nested: fc.boolean() }), { maxLength: 3 }),
      count: fc.integer({ min: 1, max: 9 }),
    })
    .chain(({ dir, groups, count }) =>
      fc
        .record({
          boxes: fc.array(fc.record({ label, shape: fc.integer({ min: 0, max: 4 }), group: fc.integer({ min: -1, max: groups.length - 1 }), at: maybe(at, 2) }), {
            minLength: count,
            maxLength: count,
          }),
          lines: fc.array(fc.record({ a: fc.integer({ min: 0, max: count - 1 }), b: fc.integer({ min: 0, max: count - 1 }), label: maybe(label, 3) }), { maxLength: 11 }),
        })
        .map(({ boxes, lines }) => {
          const flow = kind === "flowchart";
          const out = [flow ? `flowchart ${dir}` : `stateDiagram-v2\n  direction ${dir}`];
          boxes.forEach((b, i) => b.at !== undefined && out.push(`  %% @arc pos N${i} ${b.at.x} ${b.at.y}`));
          groups.forEach((g, i) => g.pad !== undefined && out.push(`  %% @arc pad G${i} ${g.pad.join(" ")}`));
          const shapes = [["[", "]"], ["([", "])"], ["{", "}"], ["[(", ")]"], ["((", "))"]] as const;
          const box = (i: number): string => {
            const [open, close] = shapes[boxes[i]!.shape]!;
            return flow ? `  N${i}${open}"${boxes[i]!.label}"${close}` : `  state "${boxes[i]!.label}" as N${i}`;
          };
          const group = (g: number): void => {
            out.push(flow ? `  subgraph G${g} [Group ${g}]` : `  state G${g} {`);
            boxes.forEach((b, i) => b.group === g && out.push(box(i)));
            if (g === 0 && groups[1]?.nested === true) group(1);
            out.push(flow ? "  end" : "  }");
          };
          groups.forEach((g, i) => (i === 1 && g.nested ? undefined : group(i)));
          boxes.forEach((b, i) => b.group === -1 && out.push(box(i)));
          for (const l of lines) out.push(flow ? `  N${l.a} -->${l.label === undefined ? "" : `|${l.label}|`} N${l.b}` : `  N${l.a} --> N${l.b}${l.label === undefined ? "" : ` : ${l.label}`}`);
          return out.join("\n");
        }),
    );

const entities: fc.Arbitrary<string> = fc.integer({ min: 1, max: 8 }).chain((count) =>
  fc
    .record({
      cards: fc.array(fc.record({ fields: fc.integer({ min: 0, max: 5 }), at: maybe(at, 2) }), { minLength: count, maxLength: count }),
      lines: fc.array(fc.record({ a: fc.integer({ min: 0, max: count - 1 }), b: fc.integer({ min: 0, max: count - 1 }), label }), { maxLength: 9 }),
    })
    .map(({ cards, lines }) =>
      [
        "erDiagram",
        ...cards.flatMap((c, i) => (c.at === undefined ? [] : [`  %% @arc pos E${i} ${c.at.x} ${c.at.y}`])),
        ...cards.map((c, i) => `  E${i} {\n${Array.from({ length: c.fields }, (_, f) => `    string field_${f}${f === 0 ? " PK" : ""}`).join("\n")}\n  }`),
        ...lines.map((l) => `  E${l.a} ||--o{ E${l.b} : "${l.label}"`),
      ].join("\n"),
    ),
);

const known = new Map<string, Promise<unknown>>();
const once = <T>(source: string, make: () => Promise<T>): Promise<T> => {
  const p = (known.get(source) as Promise<T> | undefined) ?? make();
  known.set(source, p);
  return p;
};

type Flow = PinnedLayout<FlowchartLayout>;
const flow = (source: string): Promise<Flow | undefined> =>
  once(source, async () => {
    const prepared = await Effect.runPromise(prepareMermaid(source));
    const normalize = source.startsWith("flowchart") ? normalizeFlowchartModel : normalizeStateModel;
    const model = await Effect.runPromise(normalize(prepared.model, prepared.annotations));
    const base = await Effect.runPromise(layoutFlowchart(model).pipe(Effect.result));
    const { pins, pads } = readPositions(source);
    return base._tag === "Success" ? pinFlowchartLayout(model, base.success, pins, { pads }) : undefined;
  });

const off = (l: { readonly width: number; readonly height: number }, r: Rect): boolean =>
  !(r.x >= 0 && r.y >= 0 && r.x + r.width <= l.width + 0.01 && r.y + r.height <= l.height + 0.01);
const near = (a: Point, b: Point): boolean => Math.hypot(a.x - b.x, a.y - b.y) < 0.05;

/** How many labels there are, and how many of them have the line of another one through them. */
const labelsCrossed = (lines: ReadonlyArray<{ readonly points: ReadonlyArray<Point>; readonly label?: Rect | undefined }>) => {
  const runs = lines.map((l) => l.points.slice(1).map((q, i) => ({ q, p: l.points[i]! })).map(({ p, q }) => ({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), width: Math.abs(p.x - q.x), height: Math.abs(p.y - q.y) })));
  const labelled = lines.flatMap((l, i) => (l.label === undefined ? [] : [{ label: l.label, i }]));
  return { all: labelled.length, crossed: labelled.filter(({ label: at, i }) => runs.some((of, j) => j !== i && of.some((run) => overlaps(at, run)))).length };
};

for (const kind of ["flowchart", "state"] as const) {
  const always = (find: (p: Flow) => ReadonlyArray<string>) => () =>
    fc.assert(
      fc.asyncProperty(grouped(kind), async (source) => {
        const p = await flow(source);
        fc.pre(p !== undefined);
        assert.deepEqual(find(p!), [], source);
      }),
      params,
    );

  describe(`a ${kind} with things placed by hand (fast-check)`, () => {
    it("has something placed by hand in most of the diagrams", async () => {
      const made = await Promise.all(fc.sample(grouped(kind), { numRuns: 100, seed: SEED }).map(flow));
      const count = (has: (p: Flow) => boolean): number => made.filter((p) => p !== undefined && has(p)).length;
      assert.ok(count((p) => Object.keys(p.pins).length > 0) > 60);
      assert.ok(count((p) => Object.values(p.groups).some((g) => Object.values(g.pad).some((n) => n !== 0))) > 20);
    });

    it("draws nothing off the canvas", always(({ layout: l }) => drawn(l).flatMap(({ what, r }) => (off(l, r) ? [`${what} at ${describeRect(r)} on ${l.width}x${l.height}`] : []))));

    it("puts each pinned box where it was put", always(({ layout: l, pins, offset }) =>
      Object.entries(pins).flatMap(([id, pin]) => {
        const n = l.nodes.find((k) => k.node.id === id)!;
        return near({ x: n.cx, y: n.cy }, { x: pin.x + offset.x, y: pin.y + offset.y }) ? [] : [`${id} is at ${n.cx},${n.cy}`];
      })));

    it("moves every other box clear, but for one a resized group pushes onto its pinned neighbour in at most 6 in 1,000", async () => {
      const found: Array<string> = [];
      await always(({ layout: l, pins, groups }) => {
        const over = l.nodes.flatMap((a, i) => l.nodes.slice(i + 1).flatMap((b) => (overlaps(a, b) && !(a.node.id in pins && b.node.id in pins) ? [[a, b] as const] : [])));
        const pushed = Object.values(groups).some((g) => SIDES.some((side) => g.pad[side] > g.least[side]));
        if (over.length > 0) found.push("");
        return over.flatMap(([a, b]) => (pushed && (a.node.cluster ?? b.node.cluster) !== undefined ? [] : [`${a.node.id} and ${b.node.id}`]));
      })();
      assert.ok(found.length <= Math.max(1, Math.ceil(RUNS * 0.006)), `${found.length} of ${RUNS}`);
    });

    it("keeps each box inside its groups", always(({ layout: l }) =>
      l.nodes.flatMap((n) => ancestors(l, n.node.cluster).flatMap((id) => (contains(l.clusters.find((c) => c.cluster.id === id)!, n) ? [] : [`${n.node.id} leaves ${id}`])))));

    it("keeps the label of every line clear of the boxes", always(({ layout: l }) =>
      l.edges.flatMap((e) => (e.label === undefined ? [] : l.nodes.filter((n) => overlaps(e.label!, n)).map((n) => `label of edge ${e.edge.index} on ${n.node.id}`)))));

    it("moves a label off a line drawn through it, unless there is nowhere to go, in at most 1 of 13", async () => {
      let [all, crossed] = [0, 0];
      await always(({ layout: l }) => {
        const found = labelsCrossed(l.edges);
        all += found.all;
        crossed += found.crossed;
        return [];
      })();
      assert.ok(crossed / all <= 1 / 13, `${crossed} of ${all}`);
    });

    it("runs every line straight across and up, from one outline to the other", always(({ layout: l }) =>
      l.edges.filter((e) => e.points.length > 0).flatMap((e) => {
        // Between two boxes put on top of each other, the shortest line there is.
        const [a, b] = [e.edge.from, e.edge.to].map((id) => l.nodes.find((k) => k.node.id === id));
        if (a !== undefined && b !== undefined && a !== b && overlaps(a, { x: b.x - 1, y: b.y - 1, width: b.width + 2, height: b.height + 2 })) return [];
        const bent = segmentsOf(e).some((s) => !isVertical(s) && !isHorizontal(s)) ? [`edge ${e.edge.index} is slanted`] : [];
        const ends = ([[e.edge.from, e.points[0]!], [e.edge.to, e.points.at(-1)!]] as const).flatMap(([id, p]) => {
          const n = l.nodes.find((k) => k.node.id === id);
          return n !== undefined && outlineDistance(n, p) > 1 ? [`edge ${e.edge.index} ends ${outlineDistance(n, p).toFixed(1)}px from ${id}`] : [];
        });
        return [...bent, ...ends];
      })));
  });
}

describe("an entity relationship diagram with things placed by hand (fast-check)", () => {
  it("puts each pinned entity where it was put, the others and the labels clear, and everything on the canvas", async () => {
    let [all, crossed] = [0, 0];
    await fc.assert(
      fc.asyncProperty(entities, async (source) => {
        const prepared = await Effect.runPromise(prepareMermaid(source));
        const model = await Effect.runPromise(normalizeErModel(prepared.model, prepared.annotations));
        const base = await Effect.runPromise(layoutErDiagram(model).pipe(Effect.result));
        fc.pre(base._tag === "Success");
        const { layout: l, pins, offset } = pinErLayout(model, (base as Extract<typeof base, { _tag: "Success" }>).success, readPositions(source).pins);
        const wrong: Array<string> = [];
        for (const e of l.entities) {
          const pin = pins[e.entity.id];
          if (pin !== undefined && !near({ x: e.x + e.width / 2, y: e.y + e.height / 2 }, { x: pin.x + offset.x, y: pin.y + offset.y })) wrong.push(`${e.entity.id} moved`);
          if (off(l, e)) wrong.push(`${e.entity.id} is off the canvas`);
        }
        l.entities.forEach((a, i) => {
          for (const b of l.entities.slice(i + 1)) if (overlaps(a, b) && !(a.entity.id in pins && b.entity.id in pins)) wrong.push(`${a.entity.id} and ${b.entity.id} overlap`);
        });
        for (const r of l.relationships) {
          if (r.points.some((p) => off(l, { ...p, width: 0, height: 0 }))) wrong.push(`relationship ${r.relationship.index} is off the canvas`);
          for (const e of l.entities) if (r.label !== undefined && overlaps(r.label, e)) wrong.push(`the label of ${r.relationship.index} is on ${e.entity.id}`);
          if (r.label !== undefined && off(l, r.label)) wrong.push(`the label of ${r.relationship.index} is off the canvas`);
          r.points.slice(1).forEach((p, i) => {
            const q = r.points[i]!;
            if (Math.abs(p.x - q.x) > 0.01 && Math.abs(p.y - q.y) > 0.01) wrong.push(`relationship ${r.relationship.index} is slanted`);
          });
        }
        const found = labelsCrossed(l.relationships);
        all += found.all;
        crossed += found.crossed;
        assert.deepEqual(wrong, [], source);
      }),
      params,
    );
    assert.ok(crossed / all <= 1 / 13, `${crossed} of ${all}`);
  });
});
