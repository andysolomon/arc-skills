/**
 * Property tests for the curated state diagram layout: the rules flowcharts keep, on Mermaid
 * source that fast-check generates, through the real parser, normalizer and ELK layout.
 *
 * These sample inputs; they prove nothing. A pass means no failure in the runs below.
 * FC_SEED and FC_RUNS work as in flowchart-properties.test.ts.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import fc from "fast-check";
import { buildFlowchartMxFile } from "../src/diagrams/flowchart/drawio.ts";
import { layoutFlowchart, type FlowchartLayout, type PositionedFlowEdge, type PositionedFlowNode, type Rect } from "../src/diagrams/flowchart/layout.ts";
import type { FlowchartModel } from "../src/diagrams/flowchart/model.ts";
import { flowchartTextScene } from "../src/diagrams/flowchart/text.ts";
import { normalizeStateModel } from "../src/diagrams/state/normalize.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";
import { resolveTheme } from "../src/themes.ts";
import { drawioCells } from "./drawio-cells.ts";
import { flowArrowProblems, flowTexts } from "./flow-text-checks.ts";
import { textProblems } from "./text-checks.ts";
import {
  ancestors,
  arrowheads,
  contains,
  describeRect,
  drawn,
  framesOf,
  isHorizontal,
  isVertical,
  labelsByOtherLines,
  labelsHidingLines,
  outlineDistance,
  overlaps,
  segmentCrosses,
  segmentsOf,
  sharedStretch,
  type Segment,
} from "./flow-geometry.ts";

const RUNS = Number(process.env["FC_RUNS"] ?? 1000);
const SEED = Number(process.env["FC_SEED"] ?? 20261223);
const params = { numRuns: RUNS, seed: SEED, includeErrorInReport: true };
const THEME = await Effect.runPromise(resolveTheme("arc", "light"));

// ---------------------------------------------------------------- generators

const word = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom("idle", "queued", "running", "POST /v1/items", "200", "retry", "ok") },
  { weight: 1, arbitrary: fc.integer({ min: 12, max: 60 }).map((n) => "x".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 14 }).map((n) => "認証".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 8 }).map((n) => "запрос".repeat(n)) },
);
const text = (max: number) => fc.array(word, { minLength: 1, maxLength: max }).map((ws) => ws.join(" "));

/** Where a state can be: the chart itself, a composite, or one region of a composite. */
interface Place {
  readonly title: string;
  /** Index of the place around this one, or -1. */
  readonly parent: number;
  /** For a region, the place of its composite. Undefined for a composite. */
  readonly regionOf?: number | undefined;
}

interface Diagram {
  readonly dir: string;
  readonly chain: boolean;
  readonly places: ReadonlyArray<Place>;
  readonly states: ReadonlyArray<{
    readonly kind: "plain" | "fork" | "join" | "choice";
    readonly descriptions: ReadonlyArray<string>;
    readonly tag: string | undefined;
    readonly place: number;
    /** Whether the initial marker around it leads here, and whether it leads to the final one. */
    readonly initial: boolean;
    readonly final: boolean;
  }>;
  /** Transitions between states, or composites where an index is past the last state. */
  readonly transitions: ReadonlyArray<{ readonly a: number; readonly b: number; readonly label: string | undefined }>;
  readonly notes: ReadonlyArray<{ readonly on: number; readonly side: "left" | "right"; readonly lines: ReadonlyArray<string> }>;
  readonly focal: ReadonlyArray<number>;
  readonly bands?: ReadonlyArray<{ readonly side: "above" | "below"; readonly title: string; readonly states: ReadonlyArray<number> }>;
}

const diagram: fc.Arbitrary<Diagram> = fc
  .record({
    dir: fc.constantFrom("TB", "BT", "LR", "RL"),
    chain: fc.constantFrom(true, false, false),
    outer: fc.array(
      fc.record({
        title: text(3),
        regions: fc.constantFrom(0, 0, 0, 2, 3),
        inner: fc.option(text(3), { nil: undefined }),
      }),
      { maxLength: 3 },
    ),
    count: fc.integer({ min: 1, max: 10 }),
  })
  .chain(({ dir, chain, outer, count }) => {
    const places: Array<Place> = [];
    for (const o of outer) {
      const own = places.length;
      places.push({ title: o.title, parent: -1 });
      for (let r = 0; r < o.regions; r += 1) places.push({ title: "", parent: own, regionOf: own });
      // A composite inside goes into the last region, when there are any.
      if (o.inner !== undefined) places.push({ title: o.inner, parent: places.length - 1 });
    }
    const composites = places.filter((p) => p.regionOf === undefined).length;
    const state = fc.record({
      kind: fc.constantFrom("plain", "plain", "plain", "plain", "plain", "fork", "join", "choice"),
      descriptions: fc.array(text(5), { maxLength: 3 }),
      tag: fc.option(fc.constantFrom("db", "api"), { nil: undefined, freq: 6 }),
      place: fc.integer({ min: -1, max: chain ? 0 : places.length - 1 }).map((n) => Math.min(n, places.length - 1)),
      initial: fc.boolean(),
      final: fc.constantFrom(true, false, false),
    });
    const end = fc.integer({ min: 0, max: count + composites - 1 });
    return fc.record({
      dir: fc.constant(dir),
      chain: fc.constant(chain),
      places: fc.constant(places),
      states: fc.array(state, { minLength: count, maxLength: count }),
      transitions: fc.array(fc.record({ a: end, b: end, label: fc.option(text(4), { nil: undefined, freq: 3 }) }), { maxLength: chain ? 3 : 14 }),
      notes: fc.array(
        fc.record({ on: end, side: fc.constantFrom("left", "right"), lines: fc.array(text(8), { minLength: 1, maxLength: 3 }) }),
        { maxLength: 3 },
      ),
      focal: fc.array(fc.integer({ min: 0, max: count - 1 }), { maxLength: 2 }),
    });
  }) as fc.Arbitrary<Diagram>;

/** Where a state goes when its place is a composite with regions, which holds states only in those. */
const settle = (d: Diagram, place: number): number => {
  const region = d.places.findIndex((p) => p.regionOf === place);
  return place >= 0 && region >= 0 ? region : place;
};

/** The names transitions and notes can use, with the place each is in: states, then composites. */
const endsOf = (d: Diagram): ReadonlyArray<{ readonly id: string; readonly place: number }> => [
  ...d.states.map((s, i) => ({ id: `s${i}`, place: settle(d, s.place) })),
  ...d.places.flatMap((p, i) => (p.regionOf === undefined ? [{ id: `C${i}`, place: p.parent }] : [])),
];

const placesAround = (d: Diagram, place: number): ReadonlyArray<number> =>
  place < 0 ? [] : [place, ...placesAround(d, d.places[place]!.parent)];

/** Whether two places are in the same outermost composite, or both in none. */
const together = (d: Diagram, a: number, b: number): boolean => placesAround(d, a).at(-1) === placesAround(d, b).at(-1);

/** The same diagrams running across, with some of the states outside every composite put in bands. */
const banded: fc.Arbitrary<Diagram> = fc
  .record({
    d: diagram,
    dir: fc.constantFrom("LR", "RL"),
    bands: fc.array(fc.record({ side: fc.constantFrom("above", "below"), title: text(3) }), { minLength: 1, maxLength: 3 }),
    bandOf: fc.array(fc.constantFrom(-1, -1, -1, 0, 0, 1, 2), { minLength: 10, maxLength: 10 }),
  })
  .map(({ d, dir, bands, bandOf }) => {
    const inBand = d.states.map((_, i) => (i === 0 ? 0 : bandOf[i]! < bands.length ? bandOf[i]! : -1));
    const placed = { ...d, dir, states: d.states.map((s, i) => (inBand[i]! >= 0 ? { ...s, place: -1 } : s)) };
    const ends = endsOf(placed);
    return {
      ...placed,
      transitions: d.transitions.filter((t) => together(placed, ends[t.a]!.place, ends[t.b]!.place)),
      bands: bands.map((b, k) => ({ ...b, states: d.states.flatMap((_, i) => (inBand[i] === k ? [i] : [])) })).filter((b) => b.states.length > 0),
    };
  }) as fc.Arbitrary<Diagram>;

const toMermaid = (d: Diagram): string => {
  const out: Array<string> = ["stateDiagram-v2", `  direction ${d.dir}`];
  for (const b of d.bands ?? []) out.push(`  %% @arc band ${b.side} "${b.title}": ${b.states.map((i) => `s${i}`).join(", ")}`);
  for (const i of d.focal) out.push(`  %% @arc focal-node: s${i}`);
  d.states.forEach((s, i) => {
    if (s.tag !== undefined) out.push(`  %% @arc node s${i} tag=${s.tag}`);
  });
  const emit = (place: number, ind: string): void => {
    d.states.forEach((s, i) => {
      if (settle(d, s.place) !== place) return;
      if (s.kind === "plain") {
        out.push(`${ind}s${i}`);
        for (const line of s.descriptions) out.push(`${ind}s${i} : ${line}`);
      } else out.push(`${ind}state s${i} <<${s.kind}>>`);
      if (s.initial) out.push(`${ind}[*] --> s${i}`);
      if (s.final) out.push(`${ind}s${i} --> [*]`);
    });
    let first = true;
    d.places.forEach((p, j) => {
      if (p.parent !== place) return;
      if (p.regionOf !== undefined) {
        if (!first) out.push(`${ind}--`);
        first = false;
        emit(j, ind);
        return;
      }
      out.push(`${ind}state "${p.title}" as C${j} {`);
      emit(j, `${ind}  `);
      out.push(`${ind}}`);
    });
  };
  emit(-1, "  ");
  const ends = endsOf(d);
  const placeIn = (end: { readonly id: string }) => (end.id.startsWith("C") ? Number(end.id.slice(1)) : -2);
  const free = d.states.flatMap((s, i) => (settle(d, s.place) === -1 ? [i] : []));
  const links = d.chain ? free.slice(1).map((b, i) => ({ a: free[i]!, b, label: d.states[b]!.descriptions[0]?.slice(0, 24) })) : [];
  for (const t of [...links, ...d.transitions]) {
    const [a, b] = [ends[t.a]!, ends[t.b]!];
    // A transition between a composite and something in it falls back.
    // So does one from a fork or join to itself, which means nothing.
    if (t.a === t.b && ["fork", "join"].includes(d.states[t.a]?.kind ?? "")) continue;
    if (placesAround(d, a.place).includes(placeIn(b)) || placesAround(d, b.place).includes(placeIn(a))) continue;
    out.push(`  ${a.id} --> ${b.id}${t.label !== undefined ? ` : ${t.label}` : ""}`);
  }
  // As does a state with notes on both sides and a transition to itself.
  const looped = new Set(d.transitions.filter((t) => t.a === t.b).map((t) => t.a));
  const sides = new Map<number, string>();
  for (const n of d.notes) {
    const side = looped.has(n.on) ? (sides.get(n.on) ?? n.side) : n.side;
    sides.set(n.on, side);
    out.push(`  note ${side} of ${ends[n.on]!.id}`, ...n.lines.map((l) => `    ${l}`), "  end note");
  }
  return out.join("\n");
};

interface Rendered {
  readonly model: FlowchartModel;
  readonly layout?: FlowchartLayout;
  readonly declined?: string;
}

const renderFresh = async (source: string): Promise<Rendered> => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  const model = await Effect.runPromise(normalizeStateModel(prepared.model, prepared.annotations));
  const result = await Effect.runPromise(layoutFlowchart(model).pipe(Effect.result));
  return result._tag === "Success" ? { model, layout: result.success } : { model, declined: result.failure.reason };
};

// Every property generates the same diagrams from the same seed, so each is laid out once.
const rendered = new Map<string, Promise<Rendered>>();
const render = (source: string): Promise<Rendered> => {
  const known = rendered.get(source) ?? renderFresh(source);
  rendered.set(source, known);
  return known;
};

/** Runs a check on every generated diagram the layout accepts; the decline test counts the rest. */
const onEach = (from: fc.Arbitrary<Diagram>) => (check: (l: FlowchartLayout, m: FlowchartModel) => void) => async () => {
  await fc.assert(
    fc.asyncProperty(from, async (d) => {
      const source = toMermaid(d);
      const { model, layout } = await render(source);
      fc.pre(layout !== undefined);
      try {
        check(layout!, model);
      } catch (e) {
        throw new Error(`${(e as Error).message}\n${source}`);
      }
    }),
    params,
  );
};

/** The composites around a state or composite, and a composite itself. */
const compositesOf = (l: FlowchartLayout, id: string): ReadonlyArray<string> =>
  ancestors(l, l.clusters.some((c) => c.cluster.id === id) ? id : l.nodes.find((n) => n.node.id === id)!.node.cluster);

const turnOf = (e: PositionedFlowEdge, m: FlowchartModel): Segment | undefined => {
  if (e.back === true || e.edge.from === e.edge.to || (m.direction !== "LR" && m.direction !== "RL")) return undefined;
  const ahead = m.direction === "LR" ? 1 : -1;
  return segmentsOf(e).find((s) => isHorizontal(s) && (s.b.x - s.a.x) * ahead < 0);
};

/** The shape or frame an edge ends on. */
const endOf = (l: FlowchartLayout, id: string): PositionedFlowNode => {
  const n = l.nodes.find((k) => k.node.id === id);
  if (n !== undefined) return n;
  const c = l.clusters.find((k) => k.cluster.id === id)!;
  const at = { x: c.x, y: c.y, width: c.width, height: c.height, cx: c.x + c.width / 2, cy: c.y + c.height / 2 };
  return { ...at, node: { id, label: "", shape: "round", role: "backend" }, textBox: at, labelLines: [], sublabelLines: [] };
};

// ---------------------------------------------------------------- properties

/**
 * @param most The most diagrams in 1,000 where a label may cover part of a line (`hiding`), or sit
 *   just over or under another transition's line.
 */
const layoutRules = (from: fc.Arbitrary<Diagram>, most: { readonly hiding: number; readonly over: number; readonly under: number }) => (): void => {
  const always = onEach(from);

  it("draws nothing off the canvas", always((l) => {
    const off = drawn(l).filter(({ r }) => r.x < 0 || r.y < 0 || r.x + r.width > l.width || r.y + r.height > l.height);
    assert.deepEqual(off.map(({ what, r }) => `${what} spans ${describeRect(r)} on ${l.width}x${l.height}`), []);
  }));

  it("keeps states, notes, labels and titles from overlapping", always((l) => {
    const boxes: ReadonlyArray<readonly [string, Rect]> = [
      ...l.nodes.map((n) => [n.node.id, n] as const),
      ...framesOf(l).map((f) => [`title of ${f.name}`, f.titleBox] as const),
      ...l.edges.flatMap((e) => (e.label !== undefined ? [[`label of ${e.edge.index}`, e.label] as const] : [])),
    ];
    const clashes = boxes.flatMap(([a, r], i) => boxes.slice(i + 1).flatMap(([b, s]) => (overlaps(r, s) ? [`${a} and ${b}`] : [])));
    assert.deepEqual(clashes, []);
  }));

  it("draws each state and note inside its composites, and other composites apart", always((l) => {
    const byId = new Map(l.clusters.map((c) => [c.cluster.id, c]));
    for (const n of l.nodes) {
      const own = ancestors(l, n.node.cluster);
      for (const c of l.clusters) {
        if (own.includes(c.cluster.id)) assert.ok(contains(c, n), `${n.node.id} leaves ${c.cluster.id}`);
        else assert.ok(!overlaps(c, n), `${n.node.id} is on ${c.cluster.id}`);
      }
    }
    for (const c of l.clusters) {
      assert.ok(contains(c, c.titleBox), `title of ${c.cluster.id} leaves it`);
      if (c.cluster.parent !== undefined) assert.ok(contains(byId.get(c.cluster.parent)!, c), `${c.cluster.id} leaves its parent`);
      for (const k of l.clusters) {
        const related = ancestors(l, c.cluster.id).includes(k.cluster.id) || ancestors(l, k.cluster.id).includes(c.cluster.id);
        if (!related) assert.ok(!overlaps(c, k), `${c.cluster.id} and ${k.cluster.id} overlap`);
      }
    }
  }));

  it("parts a composite's regions with a line that crosses none of its states", always((l, m) => {
    for (const c of l.clusters) {
      const regions = (m.regions ?? []).filter((r) => r.cluster === c.cluster.id).length;
      const own = (l.dividers ?? []).filter((d) => d.cluster === c.cluster.id);
      assert.equal(own.length, Math.max(0, regions - 1), `${c.cluster.id} has ${regions} regions`);
      for (const d of own) {
        const line = { a: d.from, b: d.to };
        assert.ok(isVertical(line) || isHorizontal(line));
        for (const n of l.nodes) assert.ok(!segmentCrosses(line, n, 0), `a divider of ${c.cluster.id} crosses ${n.node.id}`);
        for (const k of l.clusters) {
          if (ancestors(l, k.cluster.parent).includes(c.cluster.id)) assert.ok(!segmentCrosses(line, k, 0), `a divider crosses ${k.cluster.id}`);
        }
        for (const e of l.edges) if (e.label !== undefined) assert.ok(!segmentCrosses(line, e.label, 0.5), `a divider crosses label ${e.edge.index}`);
      }
      // Any two states of different regions have a divider between them.
      const inside = l.nodes.filter((n) => n.node.cluster === c.cluster.id);
      inside.forEach((n, i) => {
        for (const k of inside.slice(i + 1)) {
          const parted = own.some((d) =>
            isVertical({ a: d.from, b: d.to })
              ? n.cx > d.from.x !== k.cx > d.from.x && [n, k].some((s) => s.cy > d.from.y && s.cy < d.to.y)
              : n.cy > d.from.y !== k.cy > d.from.y && [n, k].some((s) => s.cx > d.from.x && s.cx < d.to.x),
          );
          if (n.node.region !== k.node.region) assert.ok(parted, `no divider parts ${n.node.id} from ${k.node.id}`);
        }
      });
    }
  }));

  it("keeps a composite's regions in source order, unless a transition joins two of them", always((l, m) => {
    const placed = [
      ...l.nodes.map((n) => ({ ...n.node, r: n as Rect })),
      ...l.clusters.map((c) => ({ id: c.cluster.id, cluster: c.cluster.parent, region: c.cluster.region, r: c as Rect })),
    ];
    /** The region of a composite that holds a state or composite, however deep. */
    const regionIn = (composite: string, id: string | undefined): string | undefined => {
      const at = placed.find((p) => p.id === id);
      return at === undefined || at.cluster === composite ? at?.region : regionIn(composite, at.cluster);
    };
    const across = m.direction === "LR" || m.direction === "RL";
    for (const c of m.clusters) {
      const joined = m.edges.some((e) => {
        const [a, b] = [regionIn(c.id, e.from), regionIn(c.id, e.to)];
        return a !== undefined && b !== undefined && a !== b;
      });
      if (joined) continue;
      const spans = (m.regions ?? [])
        .filter((r) => r.cluster === c.id)
        .map((r) => {
          const own = placed.filter((p) => p.region === r.id).map((p) => p.r);
          return across
            ? { from: Math.min(...own.map((o) => o.y)), to: Math.max(...own.map((o) => o.y + o.height)) }
            : { from: Math.min(...own.map((o) => o.x)), to: Math.max(...own.map((o) => o.x + o.width)) };
        });
      spans.slice(1).forEach((s, i) => assert.ok(spans[i]!.to < s.from, `region ${i + 2} of ${c.id} comes before region ${i + 1}`));
    }
  }));

  it("starts and ends each transition on the outline of a state or composite", always((l) => {
    for (const e of l.edges) {
      for (const [p, id] of [[e.points[0]!, e.edge.from], [e.points[e.points.length - 1]!, e.edge.to]] as const) {
        const gap = outlineDistance(endOf(l, id), p);
        assert.ok(gap <= 1, `edge ${e.edge.index} ends ${gap.toFixed(2)}px off ${id}`);
      }
    }
  }));

  it("keeps the ends of transitions on one state or bar 8px apart", always((l) => {
    for (const n of l.nodes) {
      if (n.node.shape !== "round" && n.node.shape !== "bar") continue;
      const ends = l.edges
        .filter((e) => e.edge.note === undefined)
        .flatMap((e) => [
          ...(e.edge.from === n.node.id ? [e.points[0]!] : []),
          ...(e.edge.to === n.node.id ? [e.points.at(-1)!] : []),
        ]);
      ends.forEach((p, i) => {
        for (const q of ends.slice(i + 1)) {
          const gap = Math.hypot(p.x - q.x, p.y - q.y);
          assert.ok(gap >= 7.99, `two transitions end ${gap.toFixed(1)}px apart on ${n.node.id}`);
        }
      });
    }
  }));

  it("routes every edge in horizontal and vertical runs, behind no state", always((l) => {
    for (const e of l.edges) {
      for (const s of segmentsOf(e)) {
        assert.ok(isVertical(s) || isHorizontal(s), `edge ${e.edge.index} runs diagonally`);
        for (const n of l.nodes) {
          if (n.node.id === e.edge.from || n.node.id === e.edge.to) continue;
          assert.ok(!segmentCrosses(s, n, 1), `edge ${e.edge.index} runs behind ${n.node.id}`);
        }
      }
    }
  }));

  // The layout widens a composite to get its title clear, and keeps the drawing it has when that
  // can't be done: the line breaks behind the title. One in about 20,000 diagrams came to that.
  it("runs an edge behind a title in at most one diagram in 1,000", async () => {
    const behind: Array<string> = [];
    await fc.assert(
      fc.asyncProperty(from, async (d) => {
        const source = toMermaid(d);
        const { layout: l } = await render(source);
        const crossed = l && framesOf(l).find((f) => l.edges.some((e) => segmentsOf(e).some((s) => segmentCrosses(s, f.titleBox, 0.5))));
        if (crossed !== undefined) behind.push(`the title of ${crossed.name}\n${source}`);
      }),
      params,
    );
    assert.ok(behind.length <= Math.ceil(RUNS / 1000), `${behind.length} of ${RUNS}:\n${behind.slice(0, 3).join("\n")}`);
  });

  it("runs no edge through a composite it neither enters nor leaves", always((l) => {
    for (const e of l.edges) {
      const inside = new Set([...compositesOf(l, e.edge.from), ...compositesOf(l, e.edge.to)]);
      for (const c of l.clusters) {
        if (inside.has(c.cluster.id)) continue;
        for (const s of segmentsOf(e)) assert.ok(!segmentCrosses(s, c, 1), `edge ${e.edge.index} runs through ${c.cluster.id}`);
      }
    }
  }));

  it("never lets two edges share a stretch of line", always((l) => {
    l.edges.forEach((a, i) => {
      for (const b of l.edges.slice(i + 1)) {
        for (const s of segmentsOf(a)) {
          for (const t of segmentsOf(b)) assert.ok(sharedStretch(s, t) <= 1, `edges ${a.edge.index} and ${b.edge.index} share a line`);
        }
      }
    });
  }));

  // A longer label can run out of clear spots: eight in 15,000 generated diagrams were drawn over a
  // frame, the shortest 248px wide.
  it("keeps every edge label off every line, and up to 200px wide off every frame", always((l) => {
    for (const { edge, label } of l.edges) {
      if (label === undefined) continue;
      for (const e of l.edges) {
        for (const s of segmentsOf(e)) assert.ok(!segmentCrosses(s, label, 0.5), `edge ${e.edge.index} runs through the label of ${edge.index}`);
      }
      if (label.width > 200) continue;
      for (const { name, r } of framesOf(l)) assert.ok(!overlaps(label, r) || contains(r, label), `the label of ${edge.index} is on the frame of ${name}`);
    }
  }));

  it(`hides part of a line behind an edge label in at most ${most.hiding} in 1,000 diagrams`, async () => {
    const hidden: Array<string> = [];
    await fc.assert(
      fc.asyncProperty(from, async (d) => {
        const source = toMermaid(d);
        const { layout: l } = await render(source);
        const [first] = l === undefined ? [] : labelsHidingLines(l);
        if (first !== undefined) hidden.push(`${first}\n${source}`);
      }),
      params,
    );
    assert.ok(hidden.length <= Math.ceil((RUNS * most.hiding) / 1000), `${hidden.length} of ${RUNS}:\n${hidden.slice(0, 3).join("\n")}`);
  });

  for (const side of ["over", "under"] as const) {
    it(`puts a label just ${side} another transition's line in at most ${most[side]} in 1,000 diagrams`, async () => {
      const misread: Array<string> = [];
      await fc.assert(
        fc.asyncProperty(from, async (d) => {
          const source = toMermaid(d);
          const { layout: l } = await render(source);
          const [first] = l === undefined ? [] : labelsByOtherLines(l, side);
          if (first !== undefined) misread.push(`${first}\n${source}`);
        }),
        params,
      );
      if (process.env["FC_REPORT"] === "1") console.log(`${side} ${misread.length} of ${RUNS}`);
      assert.ok(misread.length <= Math.ceil((RUNS * most[side]) / 1000), `${misread.length} of ${RUNS}:\n${misread.slice(0, 3).join("\n")}`);
    });
  }

  it("keeps every edge label off every arrowhead", always((l) => {
    for (const { edge, label } of l.edges) {
      if (label === undefined) continue;
      for (const e of l.edges) {
        for (const head of arrowheads(e)) assert.ok(!overlaps(head, label), `the label of ${edge.index} is on the head of ${e.edge.index}`);
      }
    }
  }));

  it("marks a transition as going back when it runs against the flow, and only then", always((l, m) => {
    for (const e of l.edges) {
      const [from, to] = [endOf(l, e.edge.from), endOf(l, e.edge.to)];
      const [a, b] = [compositesOf(l, e.edge.from), compositesOf(l, e.edge.to)];
      const ordered = a[0] === b[0] && e.edge.from !== e.edge.to && e.edge.note === undefined;
      const unfolded = m.direction === "TB" || m.direction === "BT";
      if (!ordered || !unfolded) continue;
      const back = m.direction === "TB" ? to.cy < from.cy - 0.5 : to.cy > from.cy + 0.5;
      assert.equal(e.back === true, back, `edge ${e.edge.index} from ${e.edge.from} to ${e.edge.to}`);
    }
  }));

  it("folds a chart only where a single transition joins the two rows", always((l, m) => {
    for (const e of l.edges) {
      const y = turnOf(e, m)?.a.y;
      if (y === undefined) continue;
      for (const { what, r } of drawn({ ...l, legend: undefined })) {
        if (what.endsWith(`edge ${e.edge.index}`)) continue;
        assert.ok(r.y > y || r.y + r.height < y, `${what} is on the turn of edge ${e.edge.index}`);
      }
      for (const k of l.edges) {
        const sides = new Set(k.points.map((p) => p.y > y));
        assert.ok(k === e || sides.size <= 1, `edges ${e.edge.index} and ${k.edge.index} both join the rows`);
      }
    }
  }));

  it("puts each note beside its state, on the side it was asked for", always((l, m) => {
    const across = m.direction === "LR" || m.direction === "RL";
    for (const e of l.edges) {
      if (e.edge.note === undefined) continue;
      const state = endOf(l, e.edge.from);
      const note = endOf(l, e.edge.to);
      assert.equal(e.points.length, 2);
      if (across) {
        assert.ok(Math.abs(note.cx - state.cx) < 0.01);
        assert.ok(e.edge.note === "left" ? note.y + note.height < state.y : note.y > state.y + state.height);
      } else {
        assert.ok(Math.abs(note.cy - state.cy) < 0.01);
        assert.ok(e.edge.note === "left" ? note.x + note.width < state.x : note.x > state.x + state.width);
      }
    }
  }));

  it("draws an initial marker before the state it leads to", always((l, m) => {
    const along = (n: PositionedFlowNode): number => ({ TB: n.cy, BT: -n.cy, LR: n.cx, RL: -n.cx })[m.direction];
    for (const e of l.edges) {
      const from = endOf(l, e.edge.from);
      if (from.node.shape === "start") assert.ok(along(from) < along(endOf(l, e.edge.to)), `${e.edge.from} is past ${e.edge.to}`);
    }
  }));

  it("exports every state, composite, note and transition to draw.io, in place and attached", always((l, m) => {
    const cells = drawioCells(buildFlowchartMxFile(m, l, THEME));
    const at = (id: string): { readonly x: number; readonly y: number } => {
      const c = cells.get(id)!;
      const up = c.parent === "1" ? { x: 0, y: 0 } : at(c.parent);
      return { x: up.x + c.x, y: up.y + c.y };
    };
    const boxes: ReadonlyArray<readonly [string, Rect]> = [
      ...l.nodes.map((n) => [`n-${n.node.id}`, n] as const),
      ...l.clusters.map((c) => [`c-${c.cluster.id}`, c] as const),
      ...(l.bands ?? []).map((b, i) => [`b-${i}`, b] as const),
    ];
    const count = (kind: string) => [...cells.values()].filter((c) => c.kind === kind).length;
    assert.equal(count("vertex"), boxes.length);
    assert.equal(count("edge"), m.edges.length + (l.dividers ?? []).length);
    for (const [id, r] of boxes) {
      const p = at(id);
      assert.ok(Math.abs(p.x - r.x) < 0.01 && Math.abs(p.y - r.y) < 0.01, `${id} moved`);
    }
    for (const e of m.edges) {
      const cell = cells.get(`e-${e.index}`)!;
      for (const [end, id] of [[cell.source, e.from], [cell.target, e.to]] as const) {
        assert.equal(end, `${m.clusters.some((c) => c.id === id) ? "c" : "n"}-${id}`);
      }
    }
  }));

  it("writes every label whole in characters, and none over another", always((l, m) => {
    assert.deepEqual(textProblems(flowchartTextScene(m, l, THEME), flowTexts(l)), []);
  }));

  it("draws every arrowhead in characters", always((l, m) => {
    assert.deepEqual(flowArrowProblems(l, flowchartTextScene(m, l, THEME)), []);
  }));

  it("declines rarely: under 1% of generated state diagrams fall back for layout", async () => {
    const reasons: Array<string> = [];
    await fc.assert(
      fc.asyncProperty(from, async (d) => {
        const source = toMermaid(d);
        const { declined } = await render(source);
        if (declined !== undefined) reasons.push(`${declined}\n${source}`);
      }),
      params,
    );
    if (process.env["FC_REPORT"] === "1") console.log(`declined ${reasons.length} of ${RUNS}`, reasons.map((r) => r.split("\n")[0]));
    assert.ok(reasons.length <= RUNS / 100, `${reasons.length} of ${RUNS} declined:\n${reasons.slice(0, 5).join("\n")}`);
  });

  it("gives the same layout for the same source", async () => {
    await fc.assert(
      fc.asyncProperty(from, async (d) => {
        assert.deepEqual(await renderFresh(toMermaid(d)), await render(toMermaid(d)));
      }),
      { ...params, numRuns: Math.max(1, Math.floor(RUNS / 10)) },
    );
  });
};

describe("state diagram layout properties (fast-check)", layoutRules(diagram, { hiding: 1, over: 6, under: 3 }));
// Three or more transitions can share one side of a small choice, too close for a label between them.
describe("state diagram layout properties, with bands (fast-check)", layoutRules(banded, { hiding: 5, over: 25, under: 12 }));

describe("state diagram band properties (fast-check)", () => {
  const always = onEach(banded);

  /** How far out from the main row the band around a state is, negative above. The main row is 0. */
  const laneOf = (m: FlowchartModel, id: string): number => {
    const band = m.bands!.find((b) => b.nodes.includes(id));
    if (band === undefined) return 0;
    const beside = m.bands!.filter((b) => b.side === band.side);
    return band.side === "above" ? beside.indexOf(band) - beside.length : beside.indexOf(band) + 1;
  };

  it("holds each band's states and their notes, and nothing else", always((l, m) => {
    for (const { band, ...r } of l.bands!) {
      for (const n of l.nodes) {
        if (band.nodes.includes(n.node.id)) assert.ok(contains(r, n), `${n.node.id} leaves band "${band.title}"`);
        else assert.ok(!overlaps(r, n), `${n.node.id} is on band "${band.title}"`);
      }
      for (const c of l.clusters) assert.ok(!overlaps(r, c), `${c.cluster.id} is on band "${band.title}"`);
    }
    for (const e of m.edges) if (e.note !== undefined) assert.equal(laneOf(m, e.from), laneOf(m, e.to));
  }));

  it("stacks the bands from one side of the chart to the other, in the order written, around the main row", always((l, m) => {
    const written = (side: string) => m.bands!.filter((b) => b.side === side);
    assert.deepEqual(l.bands!.map((b) => b.band), [...written("above"), ...written("below")]);
    const main = [...l.nodes.filter((n) => laneOf(m, n.node.id) === 0), ...l.clusters];
    const rows = [
      ...l.bands!.filter((b) => b.band.side === "above"),
      ...(main.length === 0 ? [] : [{ y: Math.min(...main.map((r) => r.y)), height: Math.max(...main.map((r) => r.y + r.height)) - Math.min(...main.map((r) => r.y)) }]),
      ...l.bands!.filter((b) => b.band.side === "below"),
    ];
    rows.slice(1).forEach((r, i) => assert.ok(r.y >= rows[i]!.y + rows[i]!.height + 23.99, `rows ${i} and ${i + 1} are too close`));
    const rest = drawn({ ...l, bands: [], legend: undefined }).filter(({ what }) => !what.startsWith("label"));
    for (const b of l.bands!) {
      assert.equal(b.x, l.bands![0]!.x);
      assert.equal(b.width, l.bands![0]!.width);
      for (const { what, r } of rest) assert.ok(r.x >= b.x && r.x + r.width <= b.x + b.width, `${what} is past the end of band "${b.band.title}"`);
    }
  }));

  it("runs no transition through a band further out than the states it joins", always((l, m) => {
    for (const e of l.edges) {
      const ends = [laneOf(m, e.edge.from), laneOf(m, e.edge.to)];
      const [out, down] = [Math.min(0, ...ends), Math.max(0, ...ends)];
      for (const { band, ...r } of l.bands!) {
        const lane = laneOf(m, band.nodes[0]!);
        if (lane >= out && lane <= down) continue;
        for (const s of segmentsOf(e)) assert.ok(!segmentCrosses(s, r, 0.5), `edge ${e.edge.index} runs through band "${band.title}"`);
      }
    }
  }));
});

// ---------------------------------------------------------------- shrunk failures and choices kept

describe("state diagram layout, by example", () => {
  const laidOut = async (body: string): Promise<{ readonly l: FlowchartLayout; readonly m: FlowchartModel }> => {
    const { model, layout, declined } = await render(`stateDiagram-v2\n${body}`);
    assert.ok(layout !== undefined, declined);
    return { l: layout, m: model };
  };
  const at = (l: FlowchartLayout, id: string): PositionedFlowNode => {
    const n = l.nodes.find((k) => k.node.id === id);
    assert.ok(n !== undefined, id);
    return n;
  };

  it("puts a cycle's states in the order they follow the initial marker", async () => {
    // Left to itself, ELK breaks a cycle where it likes, which can put the first state last.
    const { l, m } = await laidOut(`
      Failed --> Idle : reset
      Busy --> Idle : done
      [*] --> Idle
      Idle --> Busy : start
      Busy --> Failed : error`);
    const start = m.nodes.find((n) => n.shape === "start")!.id;
    const down = [start, "Idle", "Busy", "Failed"].map((id) => at(l, id).cy);
    assert.deepEqual(down, [...down].sort((a, b) => a - b));
    assert.equal(at(l, start).cx, at(l, "Idle").cx);
  });

  it("keeps parallel regions in the order they were written, one line between each two", async () => {
    const regions = (dir: string) => `
      direction ${dir}
      state Active {
        [*] --> A
        --
        [*] --> B
        --
        [*] --> C
      }`;
    const down = await laidOut(regions("TB"));
    assert.ok(at(down.l, "A").cx < at(down.l, "B").cx && at(down.l, "B").cx < at(down.l, "C").cx);
    const across = await laidOut(regions("LR"));
    assert.ok(at(across.l, "A").cy < at(across.l, "B").cy && at(across.l, "B").cy < at(across.l, "C").cy);
    for (const { l } of [down, across]) assert.equal(l.dividers?.length, 2);
  });

  it("draws no pocket and no line for a region with nothing in it", async () => {
    const { l } = await laidOut(`
      state Active {
        A --> B
        --
        --
        C --> D
      }`);
    assert.equal(l.dividers?.length, 1);
  });

  it("makes a choice big enough to keep its exits apart and square", async () => {
    const { l } = await laidOut(`
      state pick <<choice>>
      Asked --> pick
      ${["A", "B", "C", "D", "E", "F", "G"].map((s, i) => `pick --> ${s} : case ${i + 1}`).join("\n      ")}`);
    const exits = l.edges.filter((e) => e.edge.from === "pick");
    for (const s of exits.flatMap(segmentsOf)) assert.ok(isHorizontal(s) || isVertical(s));
    for (const [i, a] of exits.entries()) {
      for (const b of exits.slice(i + 1)) {
        assert.ok(Math.hypot(a.points[0]!.x - b.points[0]!.x, a.points[0]!.y - b.points[0]!.y) >= 4, `${a.edge.to} and ${b.edge.to}`);
      }
    }
  });

  it("makes a state long enough for all its transitions out", async () => {
    const { l } = await laidOut(`
      direction LR
      ${["A", "B", "C", "D", "E", "F", "G"].map((s) => `Asked --> ${s}`).join("\n      ")}`);
    const down = l.edges.map((e) => e.points[0]!.y).sort((a, b) => a - b);
    down.slice(1).forEach((y, i) => assert.ok(y - down[i]! >= 12, `${y - down[i]!}px apart`));
  });

  it("makes a state long enough for its transitions to itself, beside a note", async () => {
    const { l } = await laidOut(`
      Busy --> Busy : tick
      Busy --> Busy : retry
      Busy --> Busy : reload
      note right of Busy : Runs once a minute`);
    const busy = at(l, "Busy");
    const ends = l.edges.filter((e) => e.edge.to === "Busy").flatMap((e) => [e.points[0]!, e.points.at(-1)!]);
    assert.equal(ends.length, 6);
    // The note has the right side, so all three are on the left.
    for (const p of ends) assert.ok(p.x < busy.cx && outlineDistance(busy, p) <= 1);
  });

  it("leaves a transition's last bend in when a straight line would run through a composite", async () => {
    const { l } = await laidOut(`
      direction TB
      %% @arc focal-node: s8
      s3
      s3 --> [*]
      state "running" as C0 {
        s2
        s2 : idle
        s2 : ${"запрос".repeat(5)}
        [*] --> s2
        s2 --> [*]
        s4
        s4 --> [*]
        s5
        s5 --> [*]
        s6
        s8
        [*] --> s8
        s8 --> [*]
        state "${"запрос".repeat(6)} retry" as C1 {
          s0
          s0 --> [*]
          state s1 <<join>>
          s7
          s7 : ${"x".repeat(35)} idle
        }
      }
      s1 --> s2
      s3 --> s2`);
    const c1 = l.clusters.find((c) => c.cluster.id === "C1")!;
    const past = l.edges.find((e) => e.edge.from === "s3" && e.edge.to === "s2")!;
    for (const s of segmentsOf(past)) assert.ok(!segmentCrosses(s, c1, 0.5));
  });

  it("sends a choice's main exit onward, not back up the flow", async () => {
    const { l } = await laidOut(`
      state pick <<choice>>
      [*] --> Draft
      Draft --> Review
      Review --> pick
      pick --> Draft : changes asked for
      pick --> Merged : approved
      Merged --> [*]`);
    assert.equal(at(l, "Merged").cx, at(l, "pick").cx);
    assert.equal(l.edges.find((e) => e.edge.to === "Merged")!.points.length, 2);
  });

  const ticket = (dir: string) => `
      direction ${dir}
      [*] --> New
      New --> Triaged : assign priority
      Triaged --> Assigned : pick an owner
      Assigned --> Working : start
      Working --> Waiting : ask the customer
      Waiting --> Working : reply
      Working --> Resolved : fix found
      Resolved --> Closed : after 7 days
      Closed --> [*]`;

  const names = ["New", "Triaged", "Assigned", "Working", "Waiting", "Resolved", "Closed"];

  it("folds a long chart that runs across into rows, each starting where the first does", async () => {
    for (const dir of ["LR", "RL"]) {
      const { l, m } = await laidOut(ticket(dir));
      const turns = l.edges.filter((e) => turnOf(e, m) !== undefined).map((e) => `${e.edge.from} to ${e.edge.to}`);
      assert.deepEqual(turns, ["Assigned to Working"]);
      assert.ok(l.width < 1000, `${l.width}px wide`);
      const ahead = (id: string): number => (dir === "LR" ? at(l, id).cx : -at(l, id).cx);
      for (const row of [names.slice(0, 3), names.slice(3)]) {
        assert.deepEqual(row.map(ahead), row.map(ahead).sort((a, b) => a - b));
      }
      assert.ok(ahead("Working") < ahead("Triaged"));
      const lowest = Math.max(...names.slice(0, 3).map((id) => at(l, id).y + at(l, id).height));
      for (const id of names.slice(3)) assert.ok(at(l, id).y > lowest, `${id} is on the first row`);
    }
  });

  it("folds a chart between composites, never inside one, and leaves no choice in a row alone", async () => {
    const steps = (name: string) => `state ${name} {
        ${[1, 2, 3, 4, 5, 6].map((n) => `${name}${n} --> ${name}${n + 1} : step`).join("\n        ")}
      }`;
    const { l, m } = await laidOut(`
      direction LR
      state ready <<choice>>
      ${steps("Plan")}
      ${steps("Build")}
      Plan --> ready
      ready --> Build`);
    assert.equal(l.edges.filter((e) => turnOf(e, m) !== undefined).length, 1);
    const [plan, build] = ["Plan", "Build"].map((id) => l.clusters.find((c) => c.cluster.id === id)!);
    assert.ok(plan!.y + plan!.height < build!.y);
    for (const c of [plan!, build!]) {
      const row = l.nodes.filter((n) => n.node.cluster === c.cluster.id).map((n) => n.cy);
      assert.equal(new Set(row).size, 1);
    }
  });

  it("keeps a chart that runs down, or a short one, unfolded", async () => {
    const down = await laidOut(ticket("TB"));
    const middles = names.map((id) => at(down.l, id).cy);
    assert.deepEqual(middles, [...middles].sort((a, b) => a - b));
    const short = await laidOut(ticket("LR").split("\n").slice(0, 6).join("\n"));
    assert.equal(new Set(short.l.nodes.map((n) => n.cy)).size, 1);
    const leaves = (from: string) => ["a", "b", "c", "d", "e"].map((n) => `${from} --> ${from}${n}`).join("\n      ");
    const wide = await laidOut(`
      Asked --> Left
      Asked --> Right
      ${leaves("Left")}
      ${leaves("Right")}`);
    assert.ok(wide.l.width > 1000);
    assert.equal(at(wide.l, "Left").cy, at(wide.l, "Right").cy);
  });

  it("gives a transition the length its label needs, and little more", async () => {
    const TWO_LAYER_GAPS = 66;
    for (const [dir, side] of [["LR", "width"], ["TB", "height"]] as const) {
      const { l } = await laidOut(`
      direction ${dir}
      Draft --> Review : ready for an editor to read`);
      const [from, to, label] = [at(l, "Draft"), at(l, "Review"), l.edges[0]!.label!];
      const gap = dir === "LR" ? to.x - (from.x + from.width) : to.y - (from.y + from.height);
      assert.ok(gap >= label[side] && gap <= Math.max(TWO_LAYER_GAPS, label[side] + 24), `${dir}: ${gap}px for a label of ${label[side]}px`);
    }
  });

  it("lengthens a transition whose label would hide part of a parallel one", async () => {
    for (const dir of ["LR", "RL"]) {
      const { l } = await laidOut(`
      direction ${dir}
      Approved --> Published
      Approved --> Published : retry
      Approved --> Published : timeout`);
      assert.deepEqual(labelsHidingLines(l), []);
    }
  });

  it("draws a crowded composite even when a label can only fit against a line", async () => {
    const { l } = await laidOut(`
      direction RL
      state "Paused phase" as C0 {
        s1 : Refund requested
        s2 : Archived
        state s3 <<choice>>
      }
      s1 --> s2 : POST /v1/items
      s2 --> s3 : yes
      s1 --> s2 : submit
      s3 --> s1
      s1 --> s2 : payment captured by provider`);
    assert.equal(l.edges.filter((e) => e.label !== undefined).length, 4);
  });

  it("puts a note on its side when the chart runs down, and above or below when it runs across", async () => {
    const notes = (dir: string) => `
      direction ${dir}
      [*] --> A
      A --> [*]
      note left of A : before
      note right of A : after`;
    const { l: down } = await laidOut(notes("TB"));
    assert.ok(at(down, "note:1").cx < at(down, "A").x && at(down, "note:2").x > at(down, "A").cx);
    assert.equal(at(down, "note:1").cy, at(down, "A").cy);
    const { l: across } = await laidOut(notes("LR"));
    assert.ok(at(across, "note:1").cy < at(across, "A").y && at(across, "note:2").y > at(across, "A").cy);
    assert.equal(at(across, "note:1").cx, at(across, "A").cx);
  });

  const banded = (dir: string) => `
      direction ${dir}
      %% @arc band above "Waiting": Asked, Escalated
      %% @arc band below "Closed": Duplicate, Closed
      [*] --> New
      New --> Assigned : assign
      Assigned --> Working : start
      Working --> Resolved : fix
      Resolved --> Closed : confirmed
      New --> Duplicate : same as another
      Assigned --> Asked : question
      Asked --> Assigned : answered
      Working --> Escalated : needs the vendor
      Escalated --> Working : patched`;

  it("keeps the main row between bands on one line, and joins it to them by its tops and bottoms", async () => {
    for (const dir of ["LR", "RL"]) {
      const { l } = await laidOut(banded(dir));
      const from = (a: string, b: string) => l.edges.find((e) => e.edge.from === a && e.edge.to === b)!.points;
      const main = ["New", "Assigned", "Working", "Resolved"];
      assert.equal(new Set(main.map((id) => at(l, id).cy)).size, 1);
      main.slice(1).forEach((id, i) => assert.equal(from(main[i]!, id).length, 2));
      assert.equal(from("Assigned", "Asked")[0]!.y, at(l, "Assigned").y);
      assert.equal(from("Asked", "Assigned").at(-1)!.y, at(l, "Assigned").y);
      assert.equal(from("New", "Duplicate")[0]!.y, at(l, "New").y + at(l, "New").height);
      const beside = [from("Assigned", "Asked").at(-1)!, from("Asked", "Assigned")[0]!].map((p) => p.y - at(l, "Asked").cy);
      assert.ok(beside[0]! < 0 && beside[0] === -beside[1]!, `Asked's ends are ${beside.join(" and ")} from its middle`);
    }
  });

  it("draws a chart with bands the same from right to left as from left to right", async () => {
    const [{ l: right }, { l: left }] = [await laidOut(banded("LR")), await laidOut(banded("RL"))];
    assert.deepEqual([left.width, left.height], [right.width, right.height]);
    for (const n of right.nodes) {
      const mirrored = at(left, n.node.id);
      assert.deepEqual([mirrored.cx, mirrored.cy], [right.width - n.cx, n.cy]);
    }
  });

  it("keeps a long chart with bands in one row", async () => {
    const { l } = await laidOut(ticket("LR").replace("[*] --> New", '%% @arc band above "Paused": Waiting\n      [*] --> New'));
    const main = names.filter((id) => id !== "Waiting").map((id) => at(l, id));
    assert.equal(new Set(main.map((n) => n.cy)).size, 1);
    assert.ok(at(l, "Waiting").cy < main[0]!.y);
  });

  it("crosses no transitions of a chart with bands that it can keep apart", async () => {
    const past = `
      direction RL
      %% @arc band below "Ended": OnHold
      Done --> Shipped
      Shipped --> Draft : cancel
      Done --> OnHold : assign owner`;
    const up = `
      direction LR
      %% @arc band above "Waiting": Rejected, Retry
      Done --> Queued : timeout
      Queued --> Paid : escalate
      Done --> Rejected : cancel
      Queued --> Retry : escalate`;
    for (const body of [past, up]) {
      const { l } = await laidOut(body);
      const [upright, level] = [isVertical, isHorizontal].map((along) => l.edges.flatMap(segmentsOf).filter(along));
      for (const s of upright!) {
        for (const t of level!) {
          const [x, y] = [s.a.x, t.a.y];
          const met = [[s.a.y, s.b.y, y], [t.a.x, t.b.x, x]].every(([a, b, c]) => Math.min(a!, b!) < c! - 0.5 && Math.max(a!, b!) > c! + 0.5);
          assert.ok(!met, `two transitions cross at ${x},${y}`);
        }
      }
    }
  });

  it("writes a label over its own line where lines run side by side above the main row", async () => {
    const { l } = await laidOut(`
      direction LR
      %% @arc band above "Waiting": Held
      %% @arc band below "Closed": Void
      Draft --> Review
      Review --> Approved
      Approved --> Published
      Published --> Held
      Published --> Void
      Draft --> Held
      Draft --> Published : fast track
      Approved --> Draft : start over`);
    for (const e of l.edges.filter((k) => k.label !== undefined)) {
      const middle = e.label!.x + e.label!.width / 2;
      const along = segmentsOf(e).filter((s) => isHorizontal(s) && Math.min(s.a.x, s.b.x) < middle && middle < Math.max(s.a.x, s.b.x));
      assert.ok(along.some((s) => s.a.y >= e.label!.y + e.label!.height), e.label!.text);
    }
  });

  it("keeps a label from reading as the label of a line under it", async () => {
    const { l } = await laidOut(`
      direction TB
      Done --> Approved
      Approved --> Delivered : approve
      Done --> OnHold
      OnHold --> Delivered : start
      Delivered --> Done`);
    assert.deepEqual(labelsByOtherLines(l, "over"), []);
  });

  it("keeps a label from reading as the label of a line above it", async () => {
    // "after 7 days", to the right of its own line down, hung just under the line of "retry".
    const { l } = await laidOut(`
      direction TB
      Approved --> Submitted : after 7 days
      Approved --> Cancelled : retry
      Cancelled --> Approved`);
    assert.deepEqual(labelsByOtherLines(l, "under"), []);
  });

  it("doesn't take a stub of a label's own line under one end for the line it sits over", async () => {
    // The label of Submitted --> Shipped hung just under the line to Paid, over 6px of its own.
    const { l } = await laidOut(`
      direction LR
      %% @arc band above "Exceptions": Paid, Refunded
      Escalated --> InReview : escalate to legal team
      Escalated --> Delivered
      Delivered --> Submitted
      Submitted --> Paid
      Submitted --> Shipped : escalate to legal team
      Delivered --> Shipped
      Shipped --> Shipped`);
    assert.deepEqual(labelsByOtherLines(l, "under"), []);
  });

  it("keeps a label of a chart with bands from reading as the label of a line under it", async () => {
    const { l } = await laidOut(`
      direction LR
      %% @arc band above "Paused": Held, Lost
      Work --> Held
      Held --> Work : assign owner
      Work --> Lost : no reply`);
    const over = (id: string) => l.edges.find((e) => e.edge.to === id && e.label !== undefined)!;
    const [assign, reply] = [over("Work").label!, over("Lost").label!];
    const line = segmentsOf(over("Lost")).filter(isHorizontal).at(-1)!.a.y;
    assert.ok(reply.y + reply.height <= line, "over its own line");
    assert.ok(assign.y + assign.height <= reply.y, "clear of the other line's label");
  });

  it("leaves a label over the middle of its own line when another line runs close under that", async () => {
    const { l } = await laidOut(`
      direction LR
      %% @arc band below "Side": Lost, Held
      Open --> Work
      Work --> Done
      Work --> Held : rejected by reviewer
      Held --> Work : ok
      Open --> Lost
      Lost --> [*]
      Done --> [*]`);
    const ok = l.edges.find((e) => e.edge.from === "Held" && e.edge.to === "Work")!;
    const length = (s: Segment): number => Math.abs(s.a.x - s.b.x) + Math.abs(s.a.y - s.b.y);
    const longest = [...segmentsOf(ok)].sort((s, t) => length(t) - length(s))[0]!;
    assert.ok(isHorizontal(longest));
    assert.equal(ok.label!.x + ok.label!.width / 2, (longest.a.x + longest.b.x) / 2);
    assert.ok(ok.label!.y + ok.label!.height < longest.a.y);
  });

  it("draws no bands where transitions between two markers would lie on top of each other", async () => {
    const { declined } = await render(`stateDiagram-v2
      direction LR
      %% @arc band above "One": In0, In1, In2, In3, Out0
      %% @arc band above "Two": In4, Out1
      ${[0, 1, 2, 3, 4].map((i) => `[*] --> In${i}`).join("\n      ")}
      Out0 --> [*]
      Out1 --> [*]`);
    assert.equal(declined, "two transitions would lie on top of each other");
  });

  it("keeps transitions into a state in a band 8px from its transitions to itself", async () => {
    const { l } = await laidOut(`
      direction LR
      %% @arc band above "Paused": Held
      Held --> [*]
      Work --> [*]
      ${"Held --> Held\n      ".repeat(6)}
      ${"Work --> Held\n      ".repeat(4)}
      note left of Held : Once a day`);
    const loops = l.edges.filter((e) => e.edge.from === "Held" && e.edge.to === "Held").flatMap((e) => [e.points[0]!, e.points.at(-1)!]);
    const into = l.edges.filter((e) => e.edge.from === "Work" && e.edge.to === "Held").map((e) => e.points.at(-1)!);
    for (const p of into) for (const q of loops) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= 8);
  });

  it("makes room between columns for the labels of a chart with bands, whichever way it runs", async () => {
    const right = `
      direction LR
      %% @arc band below "Ended": Cancelled, Expired
      Submitted --> Running : timeout
      Running --> InReview : error
      Running --> Retry : retry
      Expired --> InReview : cancel
      InReview --> Running : after 7 days
      Submitted --> InReview : error`;
    const left = `
      direction RL
      %% @arc band below "Ended": OnHold
      Active --> Delivered : resume
      Active --> OnHold : assign owner
      Delivered --> Active : assign owner
      note right of Active : Checked once a day`;
    for (const body of [right, left]) assert.deepEqual(labelsHidingLines((await laidOut(body)).l), []);
  });

  it("leaves a transition that turns up into a small choice room to turn", async () => {
    const { l } = await laidOut(`
      direction LR
      %% @arc band below "Running": s0
      %% @arc node s2 tag=db
      %% @arc node s3 tag=db
      [*] --> s0
      s0 --> [*]
      s2 : running
      s2 : retry ${"認証".repeat(14)} idle
      s2 : queued ${"x".repeat(35)}
      s2 --> [*]
      [*] --> s3
      state s6 <<choice>>
      [*] --> s6
      s2 --> s6`);
    for (const s of l.edges.flatMap(segmentsOf)) assert.ok(isVertical(s) || isHorizontal(s));
  });
});
