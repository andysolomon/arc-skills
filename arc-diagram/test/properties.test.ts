/**
 * Property tests for the curated sequence layout. Each property runs on Mermaid source that
 * fast-check generates, through the real Mermaid parser, normalizer and layout.
 *
 * These sample inputs; they prove nothing. A pass means no failure in the runs below.
 * The seed is fixed so a failure reproduces. Set FC_SEED to try other inputs and FC_RUNS
 * to run more: `FC_SEED=$RANDOM FC_RUNS=2000 npm test`. A failure prints its seed and path.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import fc from "fast-check";
import { buildSequenceMxFile } from "../src/diagrams/sequence/drawio.ts";
import { layoutSequenceDiagram, type SequenceLayout } from "../src/diagrams/sequence/layout.ts";
import type { SequenceDiagramModel } from "../src/diagrams/sequence/model.ts";
import { normalizeSequenceModel } from "../src/diagrams/sequence/normalize.ts";
import { sequenceTextScene } from "../src/diagrams/sequence/text.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";
import { resolveTheme } from "../src/themes.ts";
import { drawioCells } from "./drawio-cells.ts";
import { textProblems } from "./text-checks.ts";

const RUNS = Number(process.env["FC_RUNS"] ?? 1000);
const SEED = Number(process.env["FC_SEED"] ?? 20261219);
const params = { numRuns: RUNS, seed: SEED, includeErrorInReport: true };
const THEME = await Effect.runPromise(resolveTheme("arc", "light"));

// ---------------------------------------------------------------- generators

type Stmt =
  | { readonly k: "msg"; readonly a: string; readonly b: string; readonly arrow: string; readonly t: string }
  | { readonly k: "note"; readonly place: string; readonly a: string; readonly b: string | undefined; readonly t: string }
  | { readonly k: "frag"; readonly op: string; readonly sections: ReadonlyArray<ReadonlyArray<Stmt>> }
  | { readonly k: "act"; readonly a: string; readonly body: ReadonlyArray<Stmt> }
  | { readonly k: "call"; readonly a: string; readonly b: string; readonly t: string; readonly body: ReadonlyArray<Stmt>; readonly back: string };

interface Diagram {
  readonly ids: ReadonlyArray<string>;
  /** Runs of participants in declaration order; a labelled run is a Mermaid `box`. */
  readonly runs: ReadonlyArray<{ readonly box: string | undefined; readonly ids: ReadonlyArray<string> }>;
  /** `%% @arc box <i> x=.. w=..` overrides, by box index. */
  readonly bounds: ReadonlyArray<{ readonly x: number | undefined; readonly w: number | undefined }>;
  readonly autonumber: boolean;
  readonly statements: ReadonlyArray<Stmt>;
}

const word = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom("get", "token", "ok", "refresh", "POST /v1/items", "200", "retry") },
  { weight: 2, arbitrary: fc.integer({ min: 12, max: 160 }).map((n) => "x".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 40 }).map((n) => "認証".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 20 }).map((n) => "запрос".repeat(n)) },
);
const text = fc.array(word, { minLength: 1, maxLength: 14 }).map((ws) => ws.join(" "));
const arrow = fc.constantFrom("->>", "-->>", "->", "-->", "-x", "--x", "-)", "--)");

const diagram: fc.Arbitrary<Diagram> = fc
  .array(
    fc.record({
      boxed: fc.boolean(),
      size: fc.integer({ min: 1, max: 2 }),
      label: fc.constantFrom("Edge", "Core services", "Data"),
    }),
    { minLength: 1, maxLength: 4 },
  )
  .chain((spec) => {
    let n = 0;
    const runs = spec.map((r) => ({
      box: r.boxed ? r.label : undefined,
      ids: Array.from({ length: r.size }, () => `P${n++}`),
    }));
    const ids = runs.flatMap((r) => r.ids);
    const boxCount = runs.filter((r) => r.box !== undefined).length;
    const id = fc.constantFrom(...ids);
    const leaves: ReadonlyArray<fc.Arbitrary<Stmt>> = [
      fc.record({ k: fc.constant("msg" as const), a: id, b: id, arrow, t: text }),
      fc.record({
        k: fc.constant("note" as const),
        place: fc.constantFrom("over", "left of", "right of"),
        a: id,
        b: fc.option(id, { nil: undefined }),
        t: text,
      }),
    ];
    // Curated rendering takes fragments two levels deep; deeper ones fall back to Mermaid
    // (normalize.ts), so the generator stays within what the layout is asked to draw.
    const stmtAt = (level: number, fragDepth: number): fc.Arbitrary<Stmt> => {
      if (level >= 3) return fc.oneof(...leaves);
      const inner = stmtAt(level + 1, fragDepth);
      return fc.oneof(
        ...leaves,
        ...(fragDepth < 2
          ? [
              fc.record({
                k: fc.constant("frag" as const),
                op: fc.constantFrom("alt", "opt", "loop", "par", "critical", "break"),
                sections: fc.array(fc.array(stmtAt(level + 1, fragDepth + 1), { minLength: 1, maxLength: 3 }), {
                  minLength: 1,
                  maxLength: 2,
                }),
              }),
            ]
          : []),
        fc.record({ k: fc.constant("act" as const), a: id, body: fc.array(inner, { maxLength: 2 }) }),
        fc.record({
          k: fc.constant("call" as const),
          a: id,
          b: id,
          t: text,
          body: fc.array(inner, { maxLength: 2 }),
          back: text,
        }),
      );
    };
    const stmt = stmtAt(0, 0);
    return fc.record({
      ids: fc.constant(ids),
      runs: fc.constant(runs),
      bounds: fc.array(
        fc.record({
          x: fc.option(fc.integer({ min: -40, max: 1400 }), { nil: undefined }),
          w: fc.option(fc.integer({ min: 0, max: 1400 }), { nil: undefined }),
        }),
        { minLength: boxCount, maxLength: boxCount },
      ),
      autonumber: fc.boolean(),
      statements: fc.array(stmt, { minLength: 1, maxLength: 6 }),
    });
  });

/** Only alt, par and critical take more than one section; the rest keep their first. */
const sectionsOf = (s: Extract<Stmt, { k: "frag" }>): ReadonlyArray<ReadonlyArray<Stmt>> =>
  ["alt", "par", "critical"].includes(s.op) ? s.sections : s.sections.slice(0, 1);

const toMermaid = (d: Diagram): string => {
  const out = ["sequenceDiagram"];
  if (d.autonumber) out.push("  autonumber");
  for (const run of d.runs) {
    if (run.box !== undefined) out.push(`  box ${run.box}`);
    for (const p of run.ids) out.push(`    participant ${p}`);
    if (run.box !== undefined) out.push("  end");
  }
  d.bounds.forEach((b, i) => {
    const kv = [b.x !== undefined ? `x=${b.x}` : "", b.w !== undefined ? `w=${b.w}` : ""].filter(Boolean);
    if (kv.length > 0) out.push(`  %% @arc box ${i} ${kv.join(" ")}`);
  });
  const sectionWord = (op: string): string => (op === "par" ? "and" : op === "critical" ? "option" : "else");
  const emit = (xs: ReadonlyArray<Stmt>, ind: string): void => {
    for (const s of xs) {
      switch (s.k) {
        case "msg":
          out.push(`${ind}${s.a}${s.arrow}${s.b}: ${s.t}`);
          break;
        case "note":
          out.push(`${ind}Note ${s.place} ${s.a}${s.place === "over" && s.b !== undefined ? `,${s.b}` : ""}: ${s.t}`);
          break;
        case "frag": {
          sectionsOf(s).forEach((body, i) => {
            out.push(i === 0 ? `${ind}${s.op} guard ${i}` : `${ind}${sectionWord(s.op)} guard ${i}`);
            emit(body, `${ind}  `);
          });
          out.push(`${ind}end`);
          break;
        }
        case "act":
          out.push(`${ind}activate ${s.a}`);
          emit(s.body, `${ind}  `);
          out.push(`${ind}deactivate ${s.a}`);
          break;
        case "call":
          if (s.a === s.b) {
            emit([{ k: "act", a: s.a, body: s.body }], ind);
          } else {
            out.push(`${ind}${s.a}->>+${s.b}: ${s.t}`);
            emit(s.body, `${ind}  `);
            out.push(`${ind}${s.b}-->>-${s.a}: ${s.back}`);
          }
          break;
      }
    }
  };
  emit(d.statements, "  ");
  return out.join("\n");
};

/** How many activation bars the source opens. */
const activationsIn = (xs: ReadonlyArray<Stmt>): number =>
  xs.reduce((n, s) => {
    switch (s.k) {
      case "act":
        return n + 1 + activationsIn(s.body);
      case "call":
        return n + 1 + activationsIn(s.body);
      case "frag":
        return n + sectionsOf(s).reduce((m, sec) => m + activationsIn(sec), 0);
      default:
        return n;
    }
  }, 0);

const render = async (d: Diagram): Promise<{ readonly model: SequenceDiagramModel; readonly layout: SequenceLayout }> => {
  const prepared = await Effect.runPromise(prepareMermaid(toMermaid(d)));
  const model = await Effect.runPromise(normalizeSequenceModel(prepared.model, prepared.annotations));
  return { model, layout: layoutSequenceDiagram(model) };
};

// ---------------------------------------------------------------- properties

interface Rect {
  readonly what: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Every rectangle the SVG view draws from the layout, by its layout fields. */
const drawnRects = (l: SequenceLayout): ReadonlyArray<Rect> => [
  ...l.actors.map((a) => ({ what: `actor ${a.actor.id}`, x: a.x, y: a.y, width: a.width, height: a.height })),
  ...l.messages.map((m) => ({ what: `label of message ${m.index} "${m.displayText.slice(0, 24)}"`, x: m.maskX, y: m.maskY, width: m.maskWidth, height: m.maskHeight })),
  ...l.messages
    .filter((m) => m.isSelf)
    .map((m) => ({ what: `self-loop of message ${m.index}`, x: m.x1, y: m.y, width: m.selfLoopWidth, height: m.selfLoopHeight })),
  ...l.notes.map((n, i) => ({ what: `note ${i} "${(n.lines[0] ?? "").slice(0, 24)}"`, x: n.x, y: n.y, width: n.width, height: n.height })),
  ...l.fragments.map((f) => ({ what: `${f.operator} fragment`, x: f.x, y: f.y, width: f.width, height: f.height })),
  ...l.boxes.map((b) => ({ what: `box "${b.label}"`, x: b.x, y: b.y, width: b.width, height: b.height })),
  ...l.activations.map((a) => ({ what: `activation on ${a.actorId}`, x: a.x, y: a.y, width: a.width, height: a.height })),
];

const offCanvas = (l: SequenceLayout): ReadonlyArray<string> =>
  drawnRects(l)
    .filter((r) => r.x < 0 || r.y < 0 || r.x + r.width > l.width || r.y + r.height > l.height)
    .map((r) => `${r.what} spans x ${r.x}..${r.x + r.width}, y ${r.y}..${r.y + r.height} on a ${l.width}x${l.height} canvas`);

describe("sequence layout properties (fast-check)", () => {
  it("draws nothing off the canvas", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const { layout } = await render(d);
        assert.deepEqual(offCanvas(layout), [], toMermaid(d));
      }),
      params,
    );
  });

  it("places messages down the page in source order", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const { layout } = await render(d);
        for (let i = 1; i < layout.messages.length; i += 1) {
          const prev = layout.messages[i - 1]!;
          const cur = layout.messages[i]!;
          assert.ok(cur.index > prev.index, `message ${cur.index} follows ${prev.index}`);
          assert.ok(cur.y > prev.y, `message ${cur.index} at y=${cur.y} is not below message ${prev.index} at y=${prev.y}`);
        }
      }),
      params,
    );
  });

  it("draws each group box around exactly its members' lifelines", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const { layout } = await render(d);
        const declared = d.runs.filter((r) => r.box !== undefined);
        assert.equal(layout.boxes.length, declared.length);
        layout.boxes.forEach((box, i) => {
          assert.deepEqual(box.participants, declared[i]!.ids);
          const right = box.x + box.width;
          for (const a of layout.actors) {
            const inside = a.cx >= box.x && a.cx <= right;
            const member = box.participants.includes(a.actor.id);
            assert.equal(inside, member, `${a.actor.id} (cx ${a.cx}) vs box "${box.label}" ${box.x}..${right}`);
          }
        });
      }),
      params,
    );
  });

  it("closes every activation bar on its own lifeline", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const { layout } = await render(d);
        assert.equal(layout.activations.length, activationsIn(d.statements));
        const cxOf = new Map(layout.actors.map((a) => [a.actor.id, a.cx]));
        for (const bar of layout.activations) {
          const cx = cxOf.get(bar.actorId);
          assert.ok(cx !== undefined, `bar on unknown actor ${bar.actorId}`);
          assert.ok(bar.height > 0, `bar on ${bar.actorId} has height ${bar.height}`);
          assert.ok(bar.depth >= 0);
          assert.equal(bar.x, cx - 4 + bar.depth * 4, `bar on ${bar.actorId} at depth ${bar.depth}`);
          assert.ok(bar.y >= layout.lifelineTopY, `bar on ${bar.actorId} starts above its lifeline`);
        }
      }),
      params,
    );
  });

  it("exports everything it draws to draw.io, in place, attached to actors, with labels clear of their lines", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const { model, layout: l } = await render(d);
        const cells = drawioCells(buildSequenceMxFile(model, l, THEME));
        const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 0.01, `${what}: ${a}, want ${b}\n${toMermaid(d)}`);
        const at = (id: string): { readonly x: number; readonly y: number } => {
          const c = cells.get(id)!;
          const up = c.parent === "1" ? { x: 0, y: 0 } : at(c.parent);
          return { x: up.x + c.x, y: up.y + c.y };
        };
        const styleNum = (style: string, key: string): number => {
          const m = new RegExp(`(?:^|;)${key}=([^;]+)`).exec(style);
          assert.ok(m !== null, `${key} missing from ${style}\n${toMermaid(d)}`);
          return Number(m[1]);
        };
        const actorById = new Map(l.actors.map((a) => [a.actor.id, a]));
        const boxByParticipant = new Map<string, string>();
        l.boxes.forEach((b, i) => b.participants.forEach((p) => boxByParticipant.set(p, `b-${i}`)));

        const placed: ReadonlyArray<readonly [string, { readonly x: number; readonly y: number }]> = [
          ...l.actors.map((a) => [`a-${a.actor.id}`, a] as const),
          ...l.boxes.map((b, i) => [`b-${i}`, b] as const),
          ...l.fragments.map((f, i) => [`f-${i}`, f] as const),
          ...l.activations.map((a, i) => [`x-${i}`, a] as const),
          ...l.notes.map((n, i) => [`n-${i}`, n] as const),
        ];
        for (const [id, r] of placed) {
          assert.ok(cells.has(id), `${id} is missing\n${toMermaid(d)}`);
          const p = at(id);
          near(p.x, r.x, `${id} x`);
          near(p.y, r.y, `${id} y`);
        }
        for (const a of l.actors) {
          const id = `a-${a.actor.id}`;
          assert.equal(cells.get(id)!.parent, boxByParticipant.get(a.actor.id) ?? "1");
          const tag = cells.get(`${id}-tag`)!;
          assert.equal(tag.parent, id);
          assert.equal(tag.html, a.actor.tag);
          const lifeline = cells.get(`l-${a.actor.id}`)!;
          assert.equal(lifeline.parent, id);
          const origin = at(id);
          near(origin.x + lifeline.points["sourcePoint"]!.x, a.cx, `lifeline ${a.actor.id} top x`);
          near(origin.y + lifeline.points["sourcePoint"]!.y, l.lifelineTopY, `lifeline ${a.actor.id} top y`);
          near(origin.x + lifeline.points["targetPoint"]!.x, a.cx, `lifeline ${a.actor.id} bottom x`);
          near(origin.y + lifeline.points["targetPoint"]!.y, l.lifelineBottomY, `lifeline ${a.actor.id} bottom y`);
        }
        for (const [i, act] of l.activations.entries()) {
          assert.equal(cells.get(`x-${i}`)!.parent, `a-${act.actorId}`);
        }
        assert.equal([...cells.keys()].filter((id) => id.startsWith("m-")).length, l.messages.length);
        for (const m of l.messages) {
          const cell = cells.get(`m-${m.index}`)!;
          assert.equal(cell.parent, "1");
          assert.equal(cell.source, `a-${m.fromId}`);
          assert.equal(cell.target, `a-${m.toId}`);
          const from = actorById.get(m.fromId)!;
          const to = actorById.get(m.toId)!;
          const fromAt = at(`a-${m.fromId}`);
          const toAt = at(`a-${m.toId}`);
          const sx = fromAt.x + styleNum(cell.style, "exitX") * from.width + styleNum(cell.style, "exitDx");
          const sy = fromAt.y + styleNum(cell.style, "exitY") * from.height + styleNum(cell.style, "exitDy");
          const tx = toAt.x + styleNum(cell.style, "entryX") * to.width + styleNum(cell.style, "entryDx");
          const ty = toAt.y + styleNum(cell.style, "entryY") * to.height + styleNum(cell.style, "entryDy");
          near(sx, m.x1, `message ${m.index} start x`);
          near(sy, m.y, `message ${m.index} start y`);
          near(tx, m.x2, `message ${m.index} end x`);
          near(ty, m.isSelf ? m.y + m.selfLoopHeight : m.y, `message ${m.index} end y`);
          if (m.isSelf) {
            assert.match(cell.style, /loopStyle=entityRelationEdgeStyle;/);
            near(styleNum(cell.style, "segment"), m.selfLoopWidth, `self-loop ${m.index} width`);
          }
          const { offset } = cell.points;
          // draw.io centers a label on the offset from the middle of the line.
          const mid = m.isSelf ? { x: m.x1 + m.selfLoopWidth, y: m.y + m.selfLoopHeight / 2 } : { x: (m.x1 + m.x2) / 2, y: m.y };
          near(mid.x + offset!.x, m.maskX + m.maskWidth / 2, `label ${m.index} x`);
          near(mid.y + offset!.y, m.maskY + m.maskHeight / 2, `label ${m.index} y`);
          if (m.isSelf) assert.ok(mid.x + offset!.x - m.maskWidth / 2 >= mid.x, `label ${m.index} is on its loop`);
          else assert.ok(m.y + offset!.y + m.maskHeight / 2 <= m.y, `label ${m.index} is on its line`);
        }
      }),
      params,
    );
  });
});

// Shrunk counterexamples that fast-check or a probe found, kept as plain examples.
describe("sequence text export properties (fast-check)", () => {
  it("writes every actor, message, guard and note whole in characters, and none over another", async () => {
    await fc.assert(
      fc.asyncProperty(diagram, async (d) => {
        const { layout } = await render(d);
        const expected = [
          ...layout.actors.map((a) => a.actor.label),
          ...layout.messages.map((m) => m.text),
          ...layout.notes.flatMap((n) => n.lines),
          ...layout.boxes.map((b) => b.label),
          ...layout.fragments.flatMap((f) => [f.operatorLabel, f.firstGuardText, ...f.dividers.map((v) => v.guardText)]),
        ];
        assert.deepEqual(textProblems(sequenceTextScene(layout, THEME), expected), [], toMermaid(d));
      }),
      params,
    );
  });
});

describe("sequence layout regressions", () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    [
      "a long label between the last two actors",
      `sequenceDiagram\n  participant A\n  participant B\n  participant C\n  C->>B: ${"word ".repeat(24).trim()}`,
    ],
    [
      "a long label between two actors, with CJK",
      `sequenceDiagram\n  participant P0\n  participant P1\n  P0->>P1: ${"x".repeat(70)} ${"認証".repeat(8)}\n  P0->>P0: 認証`,
    ],
    [
      "an unbroken word in a note over the first actor",
      `sequenceDiagram\n  participant A\n  participant B\n  Note over A: https://example.com/${"x".repeat(110)}`,
    ],
  ];
  for (const [name, source] of cases) {
    it(`keeps ${name} on the canvas`, async () => {
      const prepared = await Effect.runPromise(prepareMermaid(source));
      const model = await Effect.runPromise(normalizeSequenceModel(prepared.model, prepared.annotations));
      assert.deepEqual(offCanvas(layoutSequenceDiagram(model)), []);
    });
  }
});
