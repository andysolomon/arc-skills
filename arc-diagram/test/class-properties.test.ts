/**
 * Property tests for the curated class diagram layout: the rules flowcharts and state diagrams
 * keep, and those of fans and multiplicities, on Mermaid source that fast-check generates, through
 * the real parser, normalizer and ELK layout.
 *
 * These sample inputs; they prove nothing. A pass means no failure in the runs below.
 * FC_SEED and FC_RUNS work as in flowchart-properties.test.ts.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import fc from "fast-check";
import { normalizeClassModel } from "../src/diagrams/class/normalize.ts";
import { buildFlowchartMxFile } from "../src/diagrams/flowchart/drawio.ts";
import { layoutFlowchart, type FlowchartLayout, type Point, type PositionedFlowEdge, type PositionedFlowNode, type Rect } from "../src/diagrams/flowchart/layout.ts";
import type { FlowchartModel } from "../src/diagrams/flowchart/model.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";
import { resolveTheme } from "../src/themes.ts";
import { flowchartTextScene } from "../src/diagrams/flowchart/text.ts";
import { drawioCells } from "./drawio-cells.ts";
import { flowTexts } from "./flow-text-checks.ts";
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
  outlineDistance,
  overlaps,
  segmentCrosses,
  segmentsOf,
  sharedStretch,
} from "./flow-geometry.ts";

const RUNS = Number(process.env["FC_RUNS"] ?? 1000);
const SEED = Number(process.env["FC_SEED"] ?? 20261225);
const params = { numRuns: RUNS, seed: SEED, includeErrorInReport: true };
const THEME = await Effect.runPromise(resolveTheme("arc", "light"));

// ---------------------------------------------------------------- generators

const NAMES = [
  ...["Animal", "Dog", "Cat", "Order", "LineItem", "Repo", "User", "Shape", "Circle", "Queue", "Event"],
  ...["AbstractRepositoryFactoryBeanImplementation", "OAuth2Token", "S3Bucket2", "認証サービス", "Платёж"],
];

const word = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom("owns", "uses", "has", "creates", "POST /v1/items", "200", "ok") },
  { weight: 1, arbitrary: fc.integer({ min: 12, max: 60 }).map((n) => "x".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 14 }).map((n) => "認証".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 8 }).map((n) => "запрос".repeat(n)) },
);
const text = (max: number) => fc.array(word, { minLength: 1, maxLength: max }).map((ws) => ws.join(" "));

const visibility = fc.constantFrom("+", "-", "#", "~", "");
const classifier = fc.constantFrom("", "", "", "$", "*");
const type = fc.constantFrom("int", "String", "bool", "List~int~", "Map~String, Order~", "AbstractRepositoryFactoryBeanImplementation");
const memberName = fc.constantFrom("id", "name", "total", "createdAt", "a_rather_long_member_name_for_a_class", "n");

const attribute = fc
  .record({ visibility, classifier, type, name: memberName, style: fc.constantFrom("type name", "name: type", "name") })
  .map((a) => `${a.visibility}${a.style === "name" ? a.name : a.style === "type name" ? `${a.type} ${a.name}` : `${a.name}: ${a.type}`}${a.classifier}`);

const method = fc
  .record({
    visibility,
    classifier,
    name: memberName,
    parameters: fc.constantFrom("", "", "id", "int a, String b", "List~int~ items", "a, b, c, d"),
    returns: fc.option(type, { nil: undefined }),
  })
  .map((m) => `${m.visibility}${m.name}(${m.parameters})${m.classifier}${m.returns !== undefined ? ` ${m.returns}` : ""}`);

const OPERATORS = ["<|--", "--|>", "<|..", "..|>", "*--", "--*", "o--", "--o", "-->", "<--", "..>", "<..", "--", ".."] as const;
const MANY = ["1", "0..1", "1..*", "0..*", "*", "n", "many", "0..100"] as const;

interface Relation {
  readonly a: number;
  readonly b: number;
  readonly op: (typeof OPERATORS)[number];
  readonly label: string | undefined;
  readonly from: string | undefined;
  readonly to: string | undefined;
}

interface Diagram {
  readonly dir: string | undefined;
  readonly namespaces: ReadonlyArray<string>;
  readonly classes: ReadonlyArray<{
    readonly name: string;
    /** Index of its namespace, or -1. */
    readonly place: number;
    readonly stereotype: string | undefined;
    readonly generic: boolean;
    readonly label: string | undefined;
    readonly attributes: ReadonlyArray<string>;
    readonly methods: ReadonlyArray<string>;
  }>;
  readonly relations: ReadonlyArray<Relation>;
  readonly notes: ReadonlyArray<{ readonly on: number; readonly text: string }>;
}

const diagram: fc.Arbitrary<Diagram> = fc.integer({ min: 1, max: 12 }).chain((count) => {
  const index = fc.integer({ min: 0, max: count - 1 });
  const many = fc.constantFrom(...MANY);
  const ends = fc.oneof(
    { weight: 4, arbitrary: fc.constant({ from: undefined, to: undefined }) },
    { weight: 2, arbitrary: fc.record({ from: many, to: many }) },
    { weight: 1, arbitrary: fc.record({ from: fc.option(many, { nil: undefined, freq: 1 }), to: fc.option(many, { nil: undefined, freq: 1 }) }) },
  );
  const relation: fc.Arbitrary<Relation> = fc
    .record({ a: index, b: index, op: fc.constantFrom(...OPERATORS), label: fc.option(text(4), { nil: undefined, freq: 2 }), ends })
    .map(({ ends: e, ...r }) => ({ ...r, ...e }));
  const plain = (a: number, b: number, op: Relation["op"]): Relation => ({ a, b, op, label: undefined, from: undefined, to: undefined });
  /** Several classes that are all kinds of one, so their lines leave it as a fan. */
  const family: fc.Arbitrary<ReadonlyArray<Relation>> =
    count < 4
      ? fc.constant([])
      : fc.oneof(
          { weight: 2, arbitrary: fc.constant([]) },
          {
            weight: 1,
            arbitrary: fc
              .record({ members: fc.shuffledSubarray([...Array(count).keys()], { minLength: 4 }), op: fc.constantFrom("<|--", "<|--", "<|..") })
              .map(({ members, op }) => members.slice(1, 8).map((child) => plain(members[0]!, child, op as Relation["op"]))),
          },
        );
  /** A class that extends one and implements another. */
  const both: fc.Arbitrary<ReadonlyArray<Relation>> =
    count < 3
      ? fc.constant([])
      : fc.oneof(
          { weight: 4, arbitrary: fc.constant([]) },
          { weight: 1, arbitrary: fc.shuffledSubarray([...Array(count).keys()], { minLength: 3, maxLength: 3 }).map(([a, b, c]) => [plain(a!, c!, "<|--"), plain(b!, c!, "<|..")]) },
        );
  const relations = fc
    .record({
      family,
      both,
      free: fc.array(relation, { maxLength: 14 }),
      again: fc.array(fc.record({ of: fc.nat(13), op: fc.constantFrom(...OPERATORS) }), { maxLength: 2 }),
    })
    .map(({ family: f, both: b, free, again }) => {
      const first = [...f, ...b, ...free];
      const repeated = again.flatMap(({ of, op }) => (first.length > 0 ? [{ ...first[of % first.length]!, op }] : []));
      return [...f, ...b, ...repeated, ...free].slice(0, 14);
    });

  return fc
    .record({
      dir: fc.option(fc.constantFrom("LR", "RL", "BT", "TB"), { nil: undefined, freq: 1 }),
      namespaces: fc.oneof({ weight: 3, arbitrary: fc.constant([]) }, { weight: 1, arbitrary: fc.constantFrom(["Billing"], ["Billing", "Auth"], ["BillingAndInvoicingForEveryRegionWeSellIn", "Auth"]) }),
      names: fc.shuffledSubarray(NAMES, { minLength: count, maxLength: count }),
      classes: fc.array(
        fc.record({
          place: fc.integer({ min: -1, max: 1 }),
          stereotype: fc.option(fc.constantFrom("interface", "abstract"), { nil: undefined, freq: 5 }),
          generic: fc.constantFrom(false, false, false, false, false, true),
          label: fc.option(text(3), { nil: undefined, freq: 5 }),
          attributes: fc.oneof(fc.constant([]), fc.array(attribute, { maxLength: 5 })),
          methods: fc.oneof(fc.constant([]), fc.array(method, { maxLength: 5 })),
        }),
        { minLength: count, maxLength: count },
      ),
      relations,
      notes: fc.oneof({ weight: 3, arbitrary: fc.constant([]) }, { weight: 1, arbitrary: fc.array(fc.record({ on: index, text: text(8) }), { minLength: 1, maxLength: 2 }) }),
    })
    .map(({ dir, namespaces, names, classes, relations: rs, notes }) => {
      // Real diagrams have one or two relations between a pair of classes, or from a class to
      // itself. More than fit beside the class fall back, so they are left out here: two for a
      // pair, and one for a class to itself when a note has one of its sides.
      const drawn = new Map<string, number>();
      const relations = rs.filter((r) => {
        const pair = `${Math.min(r.a, r.b)}-${Math.max(r.a, r.b)}`;
        const noted = (notes as ReadonlyArray<{ readonly on: number }>).some((n) => n.on === r.a);
        const most = r.a === r.b && noted ? 1 : 2;
        drawn.set(pair, (drawn.get(pair) ?? 0) + 1);
        return drawn.get(pair)! <= most;
      });
      return {
        dir,
        namespaces,
        classes: classes.map((c, i) => ({ ...c, name: names[i]!, place: c.place < namespaces.length ? c.place : -1 })),
        relations,
        notes,
      };
    });
});

const toMermaid = (d: Diagram): string => {
  const out: Array<string> = ["classDiagram"];
  if (d.dir !== undefined) out.push(`  direction ${d.dir}`);
  const declare = (c: Diagram["classes"][number], ind: string): void => {
    const head = `${ind}class ${c.name}${c.generic ? "~T~" : ""}${c.label !== undefined ? `["${c.label}"]` : ""}`;
    const rows = [...(c.stereotype !== undefined ? [`<<${c.stereotype}>>`] : []), ...c.attributes, ...c.methods];
    if (rows.length === 0) out.push(head);
    else out.push(`${head} {`, ...rows.map((row) => `${ind}  ${row}`), `${ind}}`);
  };
  d.namespaces.forEach((name, i) => {
    const own = d.classes.filter((c) => c.place === i);
    if (own.length === 0) return;
    out.push(`  namespace ${name} {`);
    for (const c of own) declare(c, "    ");
    out.push("  }");
  });
  for (const c of d.classes) if (c.place < 0) declare(c, "  ");
  for (const r of d.relations) {
    const from = r.from !== undefined ? ` "${r.from}"` : "";
    const to = r.to !== undefined ? ` "${r.to}"` : "";
    out.push(`  ${d.classes[r.a]!.name}${from} ${r.op}${to} ${d.classes[r.b]!.name}${r.label !== undefined ? ` : ${r.label}` : ""}`);
  }
  for (const n of d.notes) out.push(`  note for ${d.classes[n.on]!.name} "${n.text}"`);
  return out.join("\n");
};

interface Rendered {
  /** Undefined when the normaliser refused the source. */
  readonly model?: FlowchartModel;
  readonly refused?: string;
  readonly layout?: FlowchartLayout;
  readonly declined?: string;
}

const renderFresh = async (source: string): Promise<Rendered> => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  const normalized = await Effect.runPromise(normalizeClassModel(prepared.model, prepared.annotations).pipe(Effect.result));
  if (normalized._tag === "Failure") return { refused: normalized.failure.reason };
  const model = normalized.success;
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
const always = (check: (l: FlowchartLayout, m: FlowchartModel) => void) => async () => {
  await fc.assert(
    fc.asyncProperty(diagram, async (d) => {
      const source = toMermaid(d);
      const { model, layout } = await render(source);
      fc.pre(layout !== undefined);
      try {
        check(layout!, model!);
      } catch (e) {
        throw new Error(`${(e as Error).message}\n${source}`);
      }
    }),
    params,
  );
};

// ---------------------------------------------------------------- geometry

const nodeOf = (l: FlowchartLayout, id: string): PositionedFlowNode => l.nodes.find((n) => n.node.id === id)!;

const endLabelsOf = (e: PositionedFlowEdge) =>
  [["start", e.startLabel, e.points[0]!], ["end", e.endLabel, e.points.at(-1)!]] as const;

/** Every label written on a relation: its name and its multiplicities. */
const labelsOf = (l: FlowchartLayout): ReadonlyArray<readonly [string, Rect]> =>
  l.edges.flatMap((e) => [
    ...(e.label !== undefined ? [[`label of ${e.edge.index}`, e.label] as const] : []),
    ...endLabelsOf(e).flatMap(([end, r]) => (r !== undefined ? [[`${end} label of ${e.edge.index}`, r] as const] : [])),
  ]);

/** Whether two edges are lines of one fan: kinds of one class, in the same stroke. */
const oneFan = (a: PositionedFlowEdge, b: PositionedFlowEdge): boolean =>
  [a, b].every((e) => e.edge.headStart === "triangle" && e.edge.headEnd === "none" && e.edge.from !== e.edge.to) &&
  a.edge.from === b.edge.from &&
  a.edge.stroke === b.edge.stroke;

/** How far along two paths, from their starts, they are the same line. */
const commonStart = (a: ReadonlyArray<Point>, b: ReadonlyArray<Point>): number => {
  const at = (points: ReadonlyArray<Point>, along: number): Point | undefined => {
    let left = along;
    for (let i = 1; i < points.length; i += 1) {
      const [p, q] = [points[i - 1]!, points[i]!];
      const long = Math.hypot(q.x - p.x, q.y - p.y);
      if (long > 0 && left <= long) return { x: p.x + ((q.x - p.x) * left) / long, y: p.y + ((q.y - p.y) * left) / long };
      left -= long;
    }
    return undefined;
  };
  let along = 0;
  for (;;) {
    const [p, q] = [at(a, along), at(b, along)];
    if (p === undefined || q === undefined || Math.hypot(p.x - q.x, p.y - q.y) >= 1) return along;
    along += 0.5;
  }
};

/** How far along `e` the far side of its overlap with `t` is, on its segment number `i`. */
const overlapReach = (e: PositionedFlowEdge, i: number, t: { readonly a: Point; readonly b: Point }): number => {
  const s = segmentsOf(e)[i]!;
  const before = segmentsOf(e)
    .slice(0, i)
    .reduce((sum, k) => sum + Math.hypot(k.b.x - k.a.x, k.b.y - k.a.y), 0);
  const axis = isVertical(s) ? "y" : "x";
  const [low, high] = [Math.max(Math.min(s.a[axis], s.b[axis]), Math.min(t.a[axis], t.b[axis])), Math.min(Math.max(s.a[axis], s.b[axis]), Math.max(t.a[axis], t.b[axis]))];
  return before + Math.max(Math.abs(low - s.a[axis]), Math.abs(high - s.a[axis]));
};

// ---------------------------------------------------------------- properties

describe("class diagram layout properties (fast-check)", () => {
  const offCanvas = (l: FlowchartLayout): ReadonlyArray<string> =>
    drawn(l)
      .filter(({ r }) => r.x < 0 || r.y < 0 || r.x + r.width > l.width || r.y + r.height > l.height)
      .map(({ what, r }) => `${what} spans ${describeRect(r)} on ${l.width}x${l.height}`);

  it("draws nothing off the canvas", always((l) => assert.deepEqual(offCanvas(l), [])));

  // A namespace reaches past its classes only for its name, which the generated diagrams' wide
  // legends hide. Kept as a plain example.
  it("draws nothing off the canvas: a namespace made wider by its name", async () => {
    const { layout } = await render(`classDiagram
  namespace BillingAndInvoicingForEveryRegionWeSellIn {
    class Order
  }
  class Cart
  Cart --> Order`);
    assert.deepEqual(offCanvas(layout!), []);
  });

  it("keeps classes, notes, labels, multiplicities and titles from overlapping", always((l) => {
    const boxes: ReadonlyArray<readonly [string, Rect]> = [
      ...l.nodes.map((n) => [n.node.id, n] as const),
      ...framesOf(l).map((f) => [`title of ${f.name}`, f.titleBox] as const),
      ...labelsOf(l),
    ];
    const clashes = boxes.flatMap(([a, r], i) => boxes.slice(i + 1).flatMap(([b, s]) => (overlaps(r, s) ? [`${a} and ${b}`] : [])));
    assert.deepEqual(clashes, []);
  }));

  it("draws each class and note inside its namespace, and other namespaces apart", always((l) => {
    for (const n of l.nodes) {
      const own = ancestors(l, n.node.cluster);
      for (const c of l.clusters) {
        if (own.includes(c.cluster.id)) assert.ok(contains(c, n), `${n.node.id} leaves ${c.cluster.id}`);
        else assert.ok(!overlaps(c, n), `${n.node.id} is on ${c.cluster.id}`);
      }
    }
    l.clusters.forEach((c, i) => {
      assert.ok(contains(c, c.titleBox), `title of ${c.cluster.id} leaves it`);
      for (const k of l.clusters.slice(i + 1)) assert.ok(!overlaps(c, k), `${c.cluster.id} and ${k.cluster.id} overlap`);
    });
  }));

  it("starts and ends each relation on the outline of its classes", always((l) => {
    for (const e of l.edges) {
      for (const [p, id] of [[e.points[0]!, e.edge.from], [e.points.at(-1)!, e.edge.to]] as const) {
        const gap = outlineDistance(nodeOf(l, id), p);
        assert.ok(gap <= 1, `edge ${e.edge.index} ends ${gap.toFixed(2)}px off ${id}`);
      }
    }
  }));

  it("routes every relation in horizontal and vertical runs, behind no class or note", always((l) => {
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

  it("never lets two relations share a stretch of line, except a fan from its start", always((l) => {
    l.edges.forEach((a, i) => {
      for (const b of l.edges.slice(i + 1)) {
        const fan = oneFan(a, b);
        const together = fan ? commonStart(a.points, b.points) : 0;
        segmentsOf(a).forEach((s, j) => {
          segmentsOf(b).forEach((t, k) => {
            if (sharedStretch(s, t) <= 1) return;
            assert.ok(fan, `edges ${a.edge.index} and ${b.edge.index} share a line`);
            const reach = Math.max(overlapReach(a, j, t), overlapReach(b, k, s));
            assert.ok(reach <= together + 1, `fan edges ${a.edge.index} and ${b.edge.index} meet again after parting at ${together}px (${reach}px)`);
          });
        });
      }
    });
  }));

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

  it("keeps every multiplicity off every line", always((l) => {
    for (const own of l.edges) {
      for (const [end, label] of endLabelsOf(own)) {
        if (label === undefined) continue;
        for (const e of l.edges) {
          for (const s of segmentsOf(e)) assert.ok(!segmentCrosses(s, label, 0.5), `edge ${e.edge.index} runs through the ${end} label of ${own.edge.index}`);
        }
      }
    }
  }));

  it("keeps every label and multiplicity off every mark at a line's end", always((l) => {
    for (const [what, label] of labelsOf(l)) {
      for (const e of l.edges) {
        for (const head of arrowheads(e)) assert.ok(!overlaps(head, label), `the ${what} is on a mark of ${e.edge.index}`);
      }
    }
  }));

  it("writes each multiplicity within 24px of its own end of the line", always((l) => {
    for (const e of l.edges) {
      for (const [end, label, p] of endLabelsOf(e)) {
        const asked = end === "start" ? e.edge.startLabel : e.edge.endLabel;
        assert.equal(label?.text, asked, `the ${end} label of ${e.edge.index}`);
        if (label === undefined) continue;
        const gap = Math.hypot(Math.max(label.x - p.x, 0, p.x - label.x - label.width), Math.max(label.y - p.y, 0, p.y - label.y - label.height));
        assert.ok(gap <= 24, `the ${end} label of ${e.edge.index} is ${gap.toFixed(1)}px from its end`);
      }
    }
  }));

  // A fan is a nicety: when the layout it leads to can't be used, the diagram is laid out again
  // with a line and a triangle for each class.
  it("starts the lines of every fan at the same point, or sets them all apart", always((l) => {
    const gaps = l.edges.flatMap((a, i) =>
      l.edges.slice(i + 1).flatMap((b) =>
        oneFan(a, b) ? [{ pair: `${a.edge.index} and ${b.edge.index}`, gap: Math.hypot(a.points[0]!.x - b.points[0]!.x, a.points[0]!.y - b.points[0]!.y) }] : [],
      ),
    );
    if (gaps.every(({ gap }) => gap >= 12)) return;
    assert.deepEqual(gaps.flatMap(({ pair, gap }) => (gap < 0.01 ? [] : [`fan edges ${pair} start ${gap.toFixed(2)}px apart`])), []);
  }));

  it("exports every class, namespace, note and relation to draw.io, in place and attached", always((l, m) => {
    const cells = drawioCells(buildFlowchartMxFile(m, l, THEME));
    const at = (id: string): { readonly x: number; readonly y: number } => {
      const c = cells.get(id)!;
      const up = c.parent === "1" ? { x: 0, y: 0 } : at(c.parent);
      return { x: up.x + c.x, y: up.y + c.y };
    };
    const boxes: ReadonlyArray<readonly [string, Rect]> = [
      ...l.nodes.map((n) => [`n-${n.node.id}`, n] as const),
      ...l.clusters.map((c) => [`c-${c.cluster.id}`, c] as const),
    ];
    const ids = (kind: string) => [...cells].flatMap(([id, c]) => (c.kind === kind ? [id] : [])).sort();
    // A card's tag, rows and types are cells of their own, and so is each multiplicity.
    const parts = [
      ...l.nodes.flatMap((n) => {
        const rows = [...(n.node.card?.attributes ?? []), ...(n.node.card?.methods ?? [])];
        return [
          ...(n.node.card !== undefined && n.node.tag !== undefined ? [`n-${n.node.id}-tag`] : []),
          ...rows.flatMap((r, k) => [`n-${n.node.id}-m${k}`, ...(r.type !== undefined ? [`n-${n.node.id}-m${k}-t`] : [])]),
        ];
      }),
      ...m.edges.flatMap((e) => [...(e.startLabel !== undefined ? [`e-${e.index}-s`] : []), ...(e.endLabel !== undefined ? [`e-${e.index}-t`] : [])]),
    ];
    assert.deepEqual(ids("vertex"), [...boxes.map(([id]) => id), ...parts].sort());
    assert.deepEqual(ids("edge"), m.edges.map((e) => `e-${e.index}`).sort());
    for (const n of l.nodes) {
      const rows = [...(n.node.card?.attributes ?? []), ...(n.node.card?.methods ?? [])];
      rows.forEach((_, k) => {
        const row = cells.get(`n-${n.node.id}-m${k}`)!;
        assert.equal(row.parent, `n-${n.node.id}`);
        assert.ok(row.y >= 0 && row.y < n.height, `row ${k} of ${n.node.id} leaves it`);
      });
    }
    for (const [id, r] of boxes) {
      const p = at(id);
      assert.ok(Math.abs(p.x - r.x) < 0.01 && Math.abs(p.y - r.y) < 0.01, `${id} moved`);
    }
    for (const e of m.edges) {
      const cell = cells.get(`e-${e.index}`)!;
      assert.equal(cell.source, `n-${e.from}`);
      assert.equal(cell.target, `n-${e.to}`);
      for (const [suffix, label] of [["s", e.startLabel], ["t", e.endLabel]] as const) {
        if (label !== undefined) assert.equal(cells.get(`e-${e.index}-${suffix}`)!.parent, `e-${e.index}`);
      }
    }
  }));

  it("writes every name, member, label and number whole in characters, and none over another", always((l, m) => {
    const texts = [
      ...flowTexts(l),
      ...l.nodes.flatMap((n) => [...(n.node.card?.attributes ?? []), ...(n.node.card?.methods ?? [])].flatMap((r) => [r.name, ...(r.type !== undefined ? [r.type] : [])])),
      ...l.edges.flatMap((e) => [e.startLabel, e.endLabel].flatMap((r) => (r !== undefined ? [r.text] : []))),
    ];
    assert.deepEqual(textProblems(flowchartTextScene(m, l, THEME), texts), []);
  }));

  it("declines rarely: under 1% of generated class diagrams fall back for layout", async () => {
    const reasons: Array<string> = [];
    const refusals: Array<string> = [];
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const source = toMermaid(d);
        const { declined, refused } = await render(source);
        if (declined !== undefined) reasons.push(`${declined}\n${source}`);
        if (refused !== undefined) refusals.push(`${refused}\n${source}`);
      }),
      params,
    );
    if (process.env["FC_REPORT"] === "1") console.log(`declined ${reasons.length} of ${RUNS}`, reasons.map((r) => r.split("\n")[0]));
    assert.equal(refusals.length, 0, `${refusals.length} of ${RUNS} refused by the normaliser:\n${refusals.slice(0, 5).join("\n")}`);
    assert.ok(reasons.length <= RUNS / 100, `${reasons.length} of ${RUNS} declined:\n${reasons.slice(0, 5).join("\n")}`);
  });

  it("gives the same layout for the same source", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        assert.deepEqual(await renderFresh(toMermaid(d)), await render(toMermaid(d)));
      }),
      { ...params, numRuns: Math.max(1, Math.floor(RUNS / 10)) },
    );
  });
});
