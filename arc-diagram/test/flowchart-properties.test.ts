/**
 * Property tests for the curated flowchart layout. Each property runs on Mermaid source that
 * fast-check generates, through the real Mermaid parser, normalizer and ELK layout.
 *
 * These sample inputs; they prove nothing. A pass means no failure in the runs below.
 * The seed is fixed so a failure reproduces. Set FC_SEED to try other inputs and FC_RUNS
 * to run more: `FC_SEED=$RANDOM FC_RUNS=2000 npm test`. A failure prints its seed and path.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { Effect } from "effect";
import fc from "fast-check";
import { buildFlowchartMxFile } from "../src/diagrams/flowchart/drawio.ts";
import { layoutFlowchart, type FlowchartLayout } from "../src/diagrams/flowchart/layout.ts";
import type { FlowchartModel } from "../src/diagrams/flowchart/model.ts";
import { normalizeFlowchartModel } from "../src/diagrams/flowchart/normalize.ts";
import { flowchartTextScene } from "../src/diagrams/flowchart/text.ts";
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
  isHorizontal,
  isVertical,
  labelsByOtherLines,
  labelsHidingLines,
  outlineDistance,
  overlaps,
  segmentCrosses,
  segmentsOf,
  sharedStretch,
} from "./flow-geometry.ts";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const RUNS = Number(process.env["FC_RUNS"] ?? 1000);
const SEED = Number(process.env["FC_SEED"] ?? 20261220);
const params = { numRuns: RUNS, seed: SEED, includeErrorInReport: true };

// ---------------------------------------------------------------- generators

const SHAPES = [
  ["[", "]"],
  ["(", ")"],
  ["([", "])"],
  ["{", "}"],
  ["((", "))"],
  ["(((", ")))"],
  ["[(", ")]"],
  ["[[", "]]"],
  ["{{", "}}"],
] as const;

const ARROWS = ["-->", "---", "-.->", "==>", "--o", "--x", "<-->", "o--o", "x--x", "~~~", "--->", "---->"] as const;

const word = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom("ingest", "validate", "store", "POST /v1/items", "200", "retry", "ok") },
  { weight: 2, arbitrary: fc.integer({ min: 12, max: 90 }).map((n) => "x".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 20 }).map((n) => "認証".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 12 }).map((n) => "запрос".repeat(n)) },
);
const text = (max: number) => fc.array(word, { minLength: 1, maxLength: max }).map((ws) => ws.join(" "));

interface GenNode {
  readonly shape: number;
  readonly label: string;
  readonly sub: ReadonlyArray<string>;
  readonly tag: string | undefined;
  /** Index into `slots`, or -1 outside every subgraph. */
  readonly slot: number;
}

interface GenEdge {
  readonly a: number;
  readonly b: number;
  readonly arrow: (typeof ARROWS)[number];
  readonly label: string | undefined;
}

interface Diagram {
  readonly dir: string;
  /** Subgraph slots: a top-level subgraph, or one inside the slot at `parent`. */
  readonly slots: ReadonlyArray<{ readonly title: string; readonly parent: number }>;
  readonly nodes: ReadonlyArray<GenNode>;
  readonly edges: ReadonlyArray<GenEdge>;
  readonly focalNodes: ReadonlyArray<number>;
}

const diagram: fc.Arbitrary<Diagram> = fc
  .record({
    dir: fc.constantFrom("TB", "TD", "BT", "LR", "RL"),
    outer: fc.array(fc.record({ title: text(4), inner: fc.option(text(3), { nil: undefined }) }), { maxLength: 3 }),
    count: fc.integer({ min: 1, max: 12 }),
  })
  .chain(({ dir, outer, count }) => {
    const slots: Array<{ title: string; parent: number }> = [];
    for (const o of outer) {
      const parent = slots.length;
      slots.push({ title: o.title, parent: -1 });
      if (o.inner !== undefined) slots.push({ title: o.inner, parent });
    }
    const node = fc.record({
      shape: fc.integer({ min: 0, max: SHAPES.length - 1 }),
      label: text(6),
      sub: fc.array(text(8), { maxLength: 2 }),
      tag: fc.option(fc.constantFrom("db", "api", "queue"), { nil: undefined, freq: 4 }),
      slot: fc.integer({ min: -1, max: slots.length - 1 }),
    });
    const index = fc.integer({ min: 0, max: count - 1 });
    const edge = fc.record({
      a: index,
      b: index,
      arrow: fc.constantFrom(...ARROWS),
      label: fc.option(text(5), { nil: undefined, freq: 3 }),
    });
    return fc.record({
      dir: fc.constant(dir),
      slots: fc.constant(slots),
      nodes: fc.array(node, { minLength: count, maxLength: count }),
      edges: fc.array(edge, { maxLength: 16 }),
      focalNodes: fc.array(index, { maxLength: 3 }),
    });
  });

const toMermaid = (d: Diagram): string => {
  const out: Array<string> = [`flowchart ${d.dir}`];
  d.focalNodes.forEach((i) => out.push(`  %% @arc focal-node: N${i}`));
  d.nodes.forEach((n, i) => {
    if (n.tag !== undefined) out.push(`  %% @arc node N${i} tag=${n.tag}`);
  });
  const decl = (n: GenNode, i: number): string => {
    const [open, close] = SHAPES[n.shape]!;
    return `N${i}${open}"${[n.label, ...n.sub].join("<br/>")}"${close}`;
  };
  const emitSlot = (slot: number, ind: string): void => {
    out.push(`${ind}subgraph S${slot} ["${d.slots[slot]!.title}"]`);
    d.slots.forEach((s, j) => {
      if (s.parent === slot) emitSlot(j, `${ind}  `);
    });
    d.nodes.forEach((n, i) => {
      if (n.slot === slot) out.push(`${ind}  ${decl(n, i)}`);
    });
    out.push(`${ind}end`);
  };
  d.slots.forEach((s, j) => {
    if (s.parent === -1) emitSlot(j, "  ");
  });
  d.nodes.forEach((n, i) => {
    if (n.slot === -1) out.push(`  ${decl(n, i)}`);
  });
  for (const e of d.edges) {
    const label = e.label !== undefined && e.arrow !== "~~~" ? `|${e.label}|` : "";
    out.push(`  N${e.a} ${e.arrow}${label} N${e.b}`);
  }
  return out.join("\n");
};

interface Rendered {
  readonly model: FlowchartModel;
  readonly layout?: FlowchartLayout;
  readonly declined?: string;
}

const renderFresh = async (d: Diagram): Promise<Rendered> => {
  const prepared = await Effect.runPromise(prepareMermaid(toMermaid(d)));
  const model = await Effect.runPromise(normalizeFlowchartModel(prepared.model, prepared.annotations));
  const result = await Effect.runPromise(layoutFlowchart(model).pipe(Effect.result));
  return result._tag === "Success" ? { model, layout: result.success } : { model, declined: result.failure.reason };
};

// Every property generates the same charts from the same seed, so each is laid out once.
const rendered = new Map<string, Promise<Rendered>>();

/** The layout, or the reason it declined (the pipeline then falls back to Mermaid). */
const render = (d: Diagram): Promise<Rendered> => {
  const source = toMermaid(d);
  const known = rendered.get(source) ?? renderFresh(d);
  rendered.set(source, known);
  return known;
};

/** The layout of `d`; a declined layout skips the run, and the decline test bounds how often. */
const laidOut = async (d: Diagram): Promise<FlowchartLayout> => {
  const { layout } = await render(d);
  fc.pre(layout !== undefined);
  return layout!;
};

// ---------------------------------------------------------------- draw.io

const THEME = await Effect.runPromise(resolveTheme("arc", "light"));

// ---------------------------------------------------------------- properties

describe("flowchart layout properties (fast-check)", () => {
  it("draws nothing off the canvas", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        const off = drawn(l)
          .filter(({ r }) => r.x < 0 || r.y < 0 || r.x + r.width > l.width || r.y + r.height > l.height)
          .map(({ what, r }) => `${what} spans ${describeRect(r)} on a ${l.width}x${l.height} canvas`);
        assert.deepEqual(off, [], toMermaid(d));
      }),
      params,
    );
  });

  // A narrow vertical chart is widened by its legend only when two items sit on a row past the
  // boxes, which the generated diagrams' wider nodes hide at the tighter legend row floor.
  it("draws nothing off the canvas: a narrow chart widened by its legend", async () => {
    const prepared = await Effect.runPromise(prepareMermaid("flowchart TB\n  A([Start]) --> B[(DB)]"));
    const model = await Effect.runPromise(normalizeFlowchartModel(prepared.model, prepared.annotations));
    const l = await Effect.runPromise(layoutFlowchart(model));
    const off = drawn(l)
      .filter(({ r }) => r.x < 0 || r.y < 0 || r.x + r.width > l.width || r.y + r.height > l.height)
      .map(({ what, r }) => `${what} spans ${describeRect(r)} on a ${l.width}x${l.height} canvas`);
    assert.deepEqual(off, []);
  });

  it("keeps nodes, edge labels and subgraph titles from overlapping", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        const clashes: Array<string> = [];
        l.nodes.forEach((a, i) => {
          for (const b of l.nodes.slice(i + 1)) {
            if (overlaps(a, b)) clashes.push(`nodes ${a.node.id} and ${b.node.id}`);
          }
        });
        for (const e of l.edges) {
          if (e.label === undefined) continue;
          for (const n of l.nodes) {
            if (overlaps(e.label, n)) clashes.push(`label of edge ${e.edge.index} and node ${n.node.id}`);
          }
        }
        for (const c of l.clusters) {
          for (const n of l.nodes) {
            if (overlaps(c.titleBox, n)) clashes.push(`title of ${c.cluster.id} and node ${n.node.id}`);
          }
          for (const e of l.edges) {
            if (e.label !== undefined && overlaps(c.titleBox, e.label)) {
              clashes.push(`title of ${c.cluster.id} and label of edge ${e.edge.index}`);
            }
          }
          for (const k of l.clusters) {
            if (k !== c && overlaps(c.titleBox, k.titleBox)) clashes.push(`titles of ${c.cluster.id} and ${k.cluster.id}`);
          }
        }
        assert.deepEqual(clashes, [], toMermaid(d));
      }),
      params,
    );
  });

  it("draws each node inside its subgraphs, and sibling subgraphs apart", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        const byId = new Map(l.clusters.map((c) => [c.cluster.id, c]));
        for (const n of l.nodes) {
          for (const id of ancestors(l, n.node.cluster)) {
            const c = byId.get(id)!;
            assert.ok(contains(c, n), `node ${n.node.id} (${describeRect(n)}) leaves ${id} (${describeRect(c)})\n${toMermaid(d)}`);
          }
        }
        for (const c of l.clusters) {
          assert.ok(contains(c, c.titleBox), `title of ${c.cluster.id} leaves its subgraph\n${toMermaid(d)}`);
          if (c.cluster.parent !== undefined) {
            const p = byId.get(c.cluster.parent)!;
            assert.ok(contains(p, c), `${c.cluster.id} leaves its parent ${p.cluster.id}\n${toMermaid(d)}`);
          }
          for (const k of l.clusters) {
            const related = ancestors(l, c.cluster.id).includes(k.cluster.id) || ancestors(l, k.cluster.id).includes(c.cluster.id);
            if (k !== c && !related) {
              assert.ok(!overlaps(c, k), `subgraphs ${c.cluster.id} and ${k.cluster.id} overlap\n${toMermaid(d)}`);
            }
          }
        }
      }),
      params,
    );
  });

  it("starts each edge on its source's outline and ends it on its target's", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        const byId = new Map(l.nodes.map((n) => [n.node.id, n]));
        for (const e of l.edges) {
          if (e.edge.stroke === "invisible") {
            assert.equal(e.points.length, 0);
            continue;
          }
          assert.ok(e.points.length >= 2, `edge ${e.edge.index} has ${e.points.length} points`);
          const first = e.points[0]!;
          const last = e.points[e.points.length - 1]!;
          for (const [end, node] of [[first, byId.get(e.edge.from)!], [last, byId.get(e.edge.to)!]] as const) {
            const gap = outlineDistance(node, end);
            assert.ok(
              gap <= 1,
              `edge ${e.edge.index} ends ${gap.toFixed(2)}px off ${node.node.id} (${node.node.shape}) at ${end.x},${end.y}\n${toMermaid(d)}`,
            );
          }
        }
      }),
      params,
    );
  });

  it("routes every edge in horizontal and vertical runs only", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        for (const e of l.edges) {
          for (const s of segmentsOf(e)) {
            assert.ok(
              isVertical(s) || isHorizontal(s),
              `edge ${e.edge.index} runs diagonally from ${s.a.x},${s.a.y} to ${s.b.x},${s.b.y}\n${toMermaid(d)}`,
            );
          }
        }
      }),
      params,
    );
  });

  it("runs no edge behind a node it doesn't connect", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        for (const e of l.edges) {
          for (const n of l.nodes) {
            if (n.node.id === e.edge.from || n.node.id === e.edge.to) continue;
            for (const s of segmentsOf(e)) {
              assert.ok(!segmentCrosses(s, n, 1), `edge ${e.edge.index} runs behind node ${n.node.id}\n${toMermaid(d)}`);
            }
          }
        }
      }),
      params,
    );
  });

  it("runs no edge through a subgraph that holds neither of its ends", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        const around = (id: string) => ancestors(l, l.nodes.find((n) => n.node.id === id)!.node.cluster);
        for (const e of l.edges) {
          const own = new Set([...around(e.edge.from), ...around(e.edge.to)]);
          for (const c of l.clusters) {
            const through = !own.has(c.cluster.id) && segmentsOf(e).some((s) => segmentCrosses(s, c, 1));
            assert.ok(!through, `edge ${e.edge.index} runs through ${c.cluster.id}\n${toMermaid(d)}`);
          }
        }
      }),
      params,
    );
  });

  it("runs no edge behind a subgraph title", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        for (const c of l.clusters) {
          for (const e of l.edges) {
            for (const s of segmentsOf(e)) {
              assert.ok(!segmentCrosses(s, c.titleBox, 0.5), `edge ${e.edge.index} runs behind the title "${c.titleText}"\n${toMermaid(d)}`);
            }
          }
        }
      }),
      params,
    );
  });

  it("never lets two edges share a stretch of line", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        for (let i = 0; i < l.edges.length; i += 1) {
          for (let j = i + 1; j < l.edges.length; j += 1) {
            for (const s of segmentsOf(l.edges[i]!)) {
              for (const t of segmentsOf(l.edges[j]!)) {
                const shared = sharedStretch(s, t);
                assert.ok(
                  shared <= 1,
                  `edges ${l.edges[i]!.edge.index} and ${l.edges[j]!.edge.index} share ${shared.toFixed(1)}px of line\n${toMermaid(d)}`,
                );
              }
            }
          }
        }
      }),
      params,
    );
  });

  it("hides part of a line behind an edge label in at most one flowchart in 1,000", async () => {
    const hiding: Array<string> = [];
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const [first] = labelsHidingLines(await laidOut(d));
        if (first !== undefined) hiding.push(`${first}\n${toMermaid(d)}`);
      }),
      params,
    );
    assert.ok(hiding.length <= Math.ceil(RUNS / 1000), `${hiding.length} of ${RUNS}:\n${hiding.slice(0, 3).join("\n")}`);
  });

  for (const side of ["over", "under"] as const) {
    it(`puts an edge label just ${side} another edge's line in at most 2 flowcharts in 1,000`, async () => {
      const misread: Array<string> = [];
      await fc.assert(
        fc.asyncProperty(diagram, async (d) => {
          const [first] = labelsByOtherLines(await laidOut(d), side);
          if (first !== undefined) misread.push(`${first}\n${toMermaid(d)}`);
        }),
        params,
      );
      if (process.env["FC_REPORT"] === "1") console.log(`${side} ${misread.length} of ${RUNS}`);
      assert.ok(misread.length <= Math.ceil((RUNS * 2) / 1000), `${misread.length} of ${RUNS}:\n${misread.slice(0, 3).join("\n")}`);
    });
  }

  it("keeps every edge label off every edge's line", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        for (const owner of l.edges) {
          if (owner.label === undefined) continue;
          for (const e of l.edges) {
            for (const s of segmentsOf(e)) {
              assert.ok(
                !segmentCrosses(s, owner.label, 0.5),
                `edge ${e.edge.index} runs through the label of edge ${owner.edge.index}\n${toMermaid(d)}`,
              );
            }
          }
        }
      }),
      params,
    );
  });

  it("keeps every edge label off every arrowhead", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        const heads = l.edges.flatMap((e) => arrowheads(e).map((r) => ({ index: e.edge.index, r })));
        for (const { edge, label } of l.edges) {
          const on = heads.find(({ r }) => label !== undefined && overlaps(r, label));
          assert.ok(on === undefined, `the label of edge ${edge.index} is on the head of edge ${on?.index}\n${toMermaid(d)}`);
        }
      }),
      params,
    );
  });

  // A long label can run out of clear spots, and is then drawn over a border: three labels in 15,000
  // generated charts, the shortest 472px wide.
  it("keeps every edge label of up to 200px off every subgraph's border", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        for (const e of l.edges) {
          if (e.label === undefined || e.label.width > 200) continue;
          for (const c of l.clusters) {
            assert.ok(
              !overlaps(e.label, c) || contains(c, e.label),
              `the label of edge ${e.edge.index} is on the border of ${c.cluster.id}\n${toMermaid(d)}`,
            );
          }
        }
      }),
      params,
    );
  });

  it("exports each node, subgraph and visible edge to draw.io, in place and attached", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const { model, layout } = await render(d);
        fc.pre(layout !== undefined);
        const l = layout!;
        const cells = drawioCells(buildFlowchartMxFile(model, l, THEME));
        const at = (id: string): { readonly x: number; readonly y: number } => {
          const c = cells.get(id)!;
          const up = c.parent === "1" ? { x: 0, y: 0 } : at(c.parent);
          return { x: up.x + c.x, y: up.y + c.y };
        };
        const boxes = [...l.nodes.map((n) => [`n-${n.node.id}`, n] as const), ...l.clusters.map((c) => [`c-${c.cluster.id}`, c] as const)];
        const visible = model.edges.filter((e) => e.stroke !== "invisible");
        assert.equal([...cells.values()].filter((c) => c.kind === "vertex").length, boxes.length, toMermaid(d));
        assert.equal([...cells.values()].filter((c) => c.kind === "edge").length, visible.length, toMermaid(d));
        for (const [id, r] of boxes) {
          assert.ok(cells.has(id), `${id} is missing\n${toMermaid(d)}`);
          const p = at(id);
          assert.ok(Math.abs(p.x - r.x) < 0.01 && Math.abs(p.y - r.y) < 0.01, `${id} moved\n${toMermaid(d)}`);
        }
        for (const e of visible) {
          const c = cells.get(`e-${e.index}`)!;
          assert.equal(c.source, `n-${e.from}`);
          assert.equal(c.target, `n-${e.to}`);
        }
      }),
      params,
    );
  });

  it("fits every node's text inside its shape", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const l = await laidOut(d);
        for (const n of l.nodes) {
          const t = n.textBox;
          assert.ok(contains(n, t), `text of ${n.node.id} leaves its box\n${toMermaid(d)}`);
          const corners = [
            { x: t.x, y: t.y },
            { x: t.x + t.width, y: t.y },
            { x: t.x, y: t.y + t.height },
            { x: t.x + t.width, y: t.y + t.height },
          ];
          for (const c of corners) {
            const dx = Math.abs(c.x - n.cx) / (n.width / 2);
            const dy = Math.abs(c.y - n.cy) / (n.height / 2);
            if (n.node.shape === "diamond") assert.ok(dx + dy <= 1.0001, `text of ${n.node.id} leaves its diamond`);
            if (n.node.shape === "circle" || n.node.shape === "doublecircle") {
              assert.ok(Math.hypot(dx, dy) <= 1.0001, `text of ${n.node.id} leaves its circle`);
            }
          }
        }
      }),
      params,
    );
  });

  it("declines rarely: under 1% of generated flowcharts fall back for layout", async () => {
    const reasons: Array<string> = [];
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const { declined } = await render(d);
        if (declined !== undefined) reasons.push(declined);
      }),
      params,
    );
    if (process.env["FC_REPORT"] === "1") console.log(`declined ${reasons.length} of ${RUNS}`, [...new Set(reasons.map((r) => r.replace(/"[^"]*"/g, "…")))]);
    assert.ok(reasons.length <= RUNS / 100, `${reasons.length} of ${RUNS} declined:\n${reasons.slice(0, 5).join("\n")}`);
  });

  it("gives the same layout for the same source", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const a = await render(d);
        const b = await renderFresh(d);
        assert.deepEqual(a, b);
      }),
      { ...params, numRuns: Math.max(1, Math.floor(RUNS / 10)) },
    );
  });
});

// Shrunk counterexamples that fast-check found, kept as plain examples.
describe("flowchart text export properties (fast-check)", () => {
  it("writes every label whole in characters, and none over another", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const { model, layout } = await render(d);
        fc.pre(layout !== undefined);
        assert.deepEqual(textProblems(flowchartTextScene(model, layout!, THEME), flowTexts(layout!)), [], toMermaid(d));
      }),
      params,
    );
  });

  it("draws every arrowhead in characters", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const { model, layout } = await render(d);
        fc.pre(layout !== undefined);
        assert.deepEqual(flowArrowProblems(layout!, flowchartTextScene(model, layout!, THEME)), [], toMermaid(d));
      }),
      params,
    );
  });
});

describe("flowchart layout regressions", () => {
  it("keeps a subgraph title clear of an edge label entering the subgraph", async () => {
    // The title was drawn at the subgraph's left edge, where another rank's edge label sat.
    const source = `flowchart TD
  subgraph S0 ["ok POST /v1/items ${"x".repeat(28)}"]
    N0["認証"]
    N1["запрос"]
    N5["ingest"]
  end
  subgraph S1 ["200 POST /v1/items"]
    subgraph S2 ["POST /v1/items retry ${"запрос".repeat(11)}"]
      N4["ingest"]
    end
    N3["${"x".repeat(12)}"]
  end
  N3 ----> N0
  N4 -->|ingest| N0`;
    const prepared = await Effect.runPromise(prepareMermaid(source));
    const model = await Effect.runPromise(normalizeFlowchartModel(prepared.model, prepared.annotations));
    const l = await Effect.runPromise(layoutFlowchart(model));
    for (const c of l.clusters) {
      for (const e of l.edges) {
        if (e.label !== undefined) assert.ok(!overlaps(c.titleBox, e.label), `title of ${c.cluster.id} and label of edge ${e.edge.index}`);
      }
      for (const n of l.nodes) assert.ok(!overlaps(c.titleBox, n), `title of ${c.cluster.id} and node ${n.node.id}`);
    }
  });

  it("keeps or declines a node the layout engine placed outside its subgraph", async () => {
    // dagre put N4 outside S1 (seed 31337). ELK holds members by construction; the layout
    // still checks, and declines rather than draw a node outside its subgraph.
    const source = `flowchart TD
  subgraph S0 ["ok retry"]
    subgraph S1 ["store"]
      N1["${"x".repeat(12)}"]
      N4["${"x".repeat(12)}"]
      N6["ingest"]
    end
    N0["запрос"]
    N2["ingest"]
    N3["${"x".repeat(12)}"]
    N7["ingest"]
    N8["${"x".repeat(12)}"]
    N10["ingest"]
  end
  subgraph S2 ["${"x".repeat(86)}"]
    subgraph S3 ["POST /v1/items 200"]
    end
    N5["ingest"]
    N9["запрос"]
  end
  N7 --> N10
  N2 --> N10
  N6 --> N2
  N4 --> N5
  N7 --> N1`;
    const prepared = await Effect.runPromise(prepareMermaid(source));
    const model = await Effect.runPromise(normalizeFlowchartModel(prepared.model, prepared.annotations));
    const result = await Effect.runPromise(layoutFlowchart(model).pipe(Effect.result));
    if (result._tag === "Failure") {
      assert.match(result.failure.reason, /could not keep/);
      return;
    }
    const l = result.success;
    const s1 = l.clusters.find((c) => c.cluster.id === "S1")!;
    for (const n of l.nodes.filter((k) => k.node.cluster === "S1")) {
      assert.ok(contains(s1, n), `node ${n.node.id} leaves S1`);
    }
  });

  it("keeps self-loop labels off every line, beside a narrow node too", async () => {
    // Self-loop labels sat inside other loops (ELK's own loops), then spilled past the room
    // reserved for them when wider than the node.
    const sources = [
      `flowchart TD
  N0["ingest"]
  N0 -->|запрос| N0
  N0 --> N0
  N0 --> N0
  N0 --> N0`,
      `flowchart LR
  subgraph S0 ["запрос"]
    subgraph S1 ["認証認証認証認証認証認証 ingest"]
    end
    N0["ingest"]
    N1["ingest"]
  end
  N0 --> N1
  N0 --> N0
  N0 -->|${"x".repeat(50)}| N0
  N0 -->|retry| N1
  N1 --> N0
  N0 --> N1
  N1 --> N1`,
      `flowchart RL
  subgraph S0 ["200 запрос validate"]
    N0["ingest<br/>ingest"]
  end
  N1["ingest"]
  N1 --> N0
  N1 -->|запрос validate ingest| N1
  N0 --> N1`,
    ];
    for (const source of sources) {
      const prepared = await Effect.runPromise(prepareMermaid(source));
      const model = await Effect.runPromise(normalizeFlowchartModel(prepared.model, prepared.annotations));
      const l = await Effect.runPromise(layoutFlowchart(model));
      for (const owner of l.edges) {
        if (owner.label === undefined) continue;
        for (const n of l.nodes) assert.ok(!overlaps(owner.label, n), `label of edge ${owner.edge.index} on node ${n.node.id}`);
        for (const e of l.edges) {
          for (const s of segmentsOf(e)) {
            assert.ok(!segmentCrosses(s, owner.label, 0.5), `edge ${e.edge.index} through the label of edge ${owner.edge.index}`);
          }
        }
      }
    }
  });

  it("draws the delivery flow's back edge as one straight line", async () => {
    // ELK left a 10px sideways step where "approved" leaves arc-pr-review-loop.
    const source = readFileSync(join(rootDir, "..", "docs", "delivery-skills-flow.mmd"), "utf8");
    const prepared = await Effect.runPromise(prepareMermaid(source));
    const model = await Effect.runPromise(normalizeFlowchartModel(prepared.model, prepared.annotations));
    const l = await Effect.runPromise(layoutFlowchart(model));
    const approved = l.edges.find((e) => e.edge.label === "approved")!;
    assert.equal(approved.points.length, 2, JSON.stringify(approved.points));
  });

  const layoutOf = async (source: string) => {
    const prepared = await Effect.runPromise(prepareMermaid(source));
    const model = await Effect.runPromise(normalizeFlowchartModel(prepared.model, prepared.annotations));
    return Effect.runPromise(layoutFlowchart(model));
  };

  it("keeps an edge label from reading as the label of a line under it", async () => {
    // "after 7 days", beside its own line up from Submitted, sat just over the line of "reopen".
    const l = await layoutOf(`flowchart TD
      Queued -->|"after 7 days"| Paid
      Paid --> Active
      Active --> InReview
      InReview --> Submitted
      Submitted -->|"after 7 days"| OnHold
      OnHold --> Submitted
      Paid -->|"reopen"| OnHold
      Active --> Retry
      Retry --> Active
      InReview --> Retry
      Submitted -->|"timeout"| Active`);
    assert.deepEqual(labelsByOtherLines(l, "over"), []);
  });

  it("moves a label off one line without hanging it just under another", async () => {
    // The label of n4 --> n0 has to move, and the first free spot is right under n4 --> n5.
    const l = await layoutOf(`flowchart TB
      subgraph g0 [Group 0]
        n1([End 1])
        n4[Longer step name 4]
        n6[Longer step name 6]
        n7{Check 7?}
      end
      n0[Longer step name 0]
      n0 --> n1
      n1 -.-> n2
      n2 -->|"reject"| n3
      n3 <-->|"再試行"| n4
      n4 --> n5
      n5 --- n6
      n6 -->|"manual review needed"| n7
      n4 -->|"承認済みの注文を送る"| n0
      n6 ---|"resume"| n3`);
    assert.deepEqual([...labelsByOtherLines(l, "over"), ...labelsByOtherLines(l, "under")], []);
  });

  const SKILL_FLOW = [
    "%% @arc focal-node: Skill",
    "%% @arc focal-edge: Q2->Skill",
    "flowchart TD",
    "  Start([New workflow]) --> Manual[Do it manually once]",
    "  Manual --> Q1{Will you repeat<br/>it >3 times?}",
    "  Q1 -->|no| OneOff([One-off])",
    "  Q1 -->|yes| Q2{Reusable across<br/>projects?}",
    "  Q2 -->|no| Note([Project note])",
    "  Q2 -->|yes| Skill([Write a skill])",
  ];
  const finder = (l: FlowchartLayout) => ({
    edge: (from: string, to: string) => l.edges.find((e) => e.edge.from === from && e.edge.to === to)!,
    node: (id: string) => l.nodes.find((n) => n.node.id === id)!,
  });

  it("runs a decision's main exit straight on and puts a dead end beside it, on its row", async () => {
    const l = await layoutOf(SKILL_FLOW.join("\n"));
    const { edge, node } = finder(l);
    for (const [from, to] of [["Start", "Manual"], ["Manual", "Q1"], ["Q1", "Q2"], ["Q2", "Skill"]] as const) {
      const pts = edge(from, to).points;
      assert.equal(pts.length, 2, `${from}->${to}: ${JSON.stringify(pts)}`);
      assert.ok(Math.abs(pts[0]!.x - pts[1]!.x) < 0.5, `${from}->${to} is not vertical`);
    }
    for (const [from, to] of [["Q1", "OneOff"], ["Q2", "Note"]] as const) {
      const pts = edge(from, to).points;
      const d = node(from);
      assert.equal(pts.length, 2, `${from}->${to}: ${JSON.stringify(pts)}`);
      assert.ok(Math.abs(pts[0]!.x - d.x - d.width) < 0.5 && Math.abs(pts[0]!.y - d.cy) < 0.5, `${from}->${to} leaves from ${JSON.stringify(pts[0])}`);
      assert.ok(Math.abs(node(to).cy - d.cy) < 0.5, `${to} is not on ${from}'s row`);
    }
  });

  it("keeps steps an even distance apart, whether or not the line between them has a label", async () => {
    const l = await layoutOf(SKILL_FLOW.join("\n"));
    const { edge } = finder(l);
    const lengths = ([["Start", "Manual"], ["Manual", "Q1"], ["Q1", "Q2"], ["Q2", "Skill"]] as const).map(([from, to]) => {
      const [a, b] = edge(from, to).points;
      return Math.round(b!.y - a!.y);
    });
    assert.deepEqual(lengths, [40, 40, 40, 40]);
  });

  it("sends a side exit that leads on out of a side vertex, where ELK places its target", async () => {
    const l = await layoutOf([...SKILL_FLOW, "  OneOff --> Archive[Archive it]"].join("\n"));
    const { edge, node } = finder(l);
    const start = edge("Q1", "OneOff").points[0]!;
    const d = node("Q1");
    const atSide = Math.abs(start.y - d.cy) < 0.5 && Math.min(Math.abs(start.x - d.x), Math.abs(start.x - d.x - d.width)) < 0.5;
    assert.ok(atSide, `Q1->OneOff leaves from ${JSON.stringify(start)}, not a side vertex`);
    assert.ok(node("OneOff").y > d.y + d.height, "OneOff is not below Q1");
  });

  it("keeps the ingest example's focal path in one straight line", async () => {
    const l = await layoutOf(readFileSync(join(rootDir, "examples", "ingest-pipeline.mmd"), "utf8"));
    const path = ["API", "Q", "Validate", "Store", "Done"];
    const ys = new Set<number>();
    for (let i = 1; i < path.length; i++) {
      const e = l.edges.find((k) => k.edge.from === path[i - 1] && k.edge.to === path[i])!;
      assert.equal(e.points.length, 2, `${path[i - 1]}->${path[i]}: ${JSON.stringify(e.points)}`);
      ys.add(Math.round(e.points[0]!.y));
      ys.add(Math.round(e.points[1]!.y));
    }
    assert.equal(ys.size, 1, `the path bends: ${[...ys].join(", ")}`);
  });

  it("lays a chart out again without side exits when one leaves a label no room", async () => {
    // The decision's side exit ran a long line through the only room beside the label.
    const l = await layoutOf(
      [
        "flowchart RL",
        '  N0["ingest"]',
        '  N1{"認証"}',
        '  N2["認証"]',
        '  N3["ingest"]',
        '  N4["ingest"]',
        "  N4 --> N1",
        "  N1 --> N3",
        "  N1 --> N0",
        "  N2 -->|xxxxxxxxxxxx ingest| N0",
      ].join("\n"),
    );
    const labelled = l.edges.find((e) => e.label !== undefined)!;
    for (const e of l.edges) {
      for (const sg of segmentsOf(e)) {
        assert.ok(!segmentCrosses(sg, labelled.label!, 0.5), `edge ${e.edge.index} runs through the label`);
      }
    }
  });
});
