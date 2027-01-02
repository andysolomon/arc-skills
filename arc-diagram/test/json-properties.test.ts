/**
 * Property tests for the curated json and yaml layout. Each property runs on Mermaid source that
 * fast-check generates, through the real Mermaid parser, normalizer and layout.
 *
 * These sample inputs; they prove nothing. A pass means no failure in the runs below.
 * The seed is fixed so a failure reproduces. Set FC_SEED to try other inputs and FC_RUNS
 * to run more: `FC_SEED=$RANDOM FC_RUNS=2000 npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import fc from "fast-check";
import type { Point, Rect } from "../src/diagrams/flowchart/layout.ts";
import { buildDocumentMxFile } from "../src/diagrams/json/drawio.ts";
import { CARD, headerWidth, layoutDocument, SWATCH, TAG, VALUE, type DocumentLayout, type PositionedLink } from "../src/diagrams/json/layout.ts";
import { monoWidth } from "../src/diagrams/json/measure.ts";
import type { DocumentModel } from "../src/diagrams/json/model.ts";
import { normalizeDocument } from "../src/diagrams/json/normalize.ts";
import { documentTextScene } from "../src/diagrams/json/text.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";
import { resolveTheme } from "../src/themes.ts";
import { drawioCells } from "./drawio-cells.ts";
import { textProblems } from "./text-checks.ts";

const EPS = 0.01;
const contains = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x - EPS && inner.y >= outer.y - EPS && inner.x + inner.width <= outer.x + outer.width + EPS && inner.y + inner.height <= outer.y + outer.height + EPS;
/** How far apart two boxes are, or less than 0 where they overlap. */
const gap = (a: Rect, b: Rect): number =>
  Math.max(a.x - b.x - b.width, b.x - a.x - a.width, a.y - b.y - b.height, b.y - a.y - a.height);
const show = (r: Rect): string => `[${r.x.toFixed(1)}, ${r.y.toFixed(1)}, ${r.width.toFixed(1)}x${r.height.toFixed(1)}]`;

const RUNS = Number(process.env["FC_RUNS"] ?? 1000);
const SEED = Number(process.env["FC_SEED"] ?? 20270101);
const params = { numRuns: RUNS, seed: SEED, includeErrorInReport: true };
const THEME = await Effect.runPromise(resolveTheme("arc", "light"));

// ---------------------------------------------------------------- generator

type Json = string | number | boolean | null | ReadonlyArray<Json> | { readonly [key: string]: Json };

const word = fc.oneof(
  { weight: 8, arbitrary: fc.constantFrom("id", "name", "status", "database", "services", "LOG_LEVEL", "a b", "x-base", "@scope/pkg") },
  { weight: 1, arbitrary: fc.integer({ min: 14, max: 70 }).map((n) => "W".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 20 }).map((n) => "設定".repeat(n)) },
  { weight: 1, arbitrary: fc.constantFrom("🚀 launch", "👩‍💻👩‍💻👩‍💻👩‍💻", "модуль", "a \"q\" \\ <b>&amp;") },
);
const scalar: fc.Arbitrary<Json> = fc.oneof(
  { weight: 4, arbitrary: word },
  { weight: 2, arbitrary: fc.constantFrom(0, 1, -4.5, 29.99, 1e21) },
  { weight: 2, arbitrary: fc.constantFrom(true, false, null, "", "42", "#ff8800", "  two  spaces ", "line\nbreak") },
  { weight: 1, arbitrary: fc.integer({ min: 8, max: 60 }).map((n) => "lorem ipsum ".repeat(n).trim()) },
);
const { value: jsonValue } = fc.letrec<{ value: Json }>((tie) => ({
  value: fc.oneof(
    { maxDepth: 5, depthSize: "small", withCrossShrink: true },
    { weight: 3, arbitrary: scalar },
    { weight: 3, arbitrary: fc.array(tie("value"), { maxLength: 4 }) },
    { weight: 5, arbitrary: fc.dictionary(word, tie("value"), { maxKeys: 5, noNullPrototype: true }) },
  ),
}));

interface GenDocument {
  readonly yaml: boolean;
  readonly value: Json;
  readonly direction: string;
  readonly title: string | null;
  readonly picks: ReadonlyArray<readonly [which: number, what: "focal" | "fold" | "tag" | "style" | "store"]>;
  readonly anchor: boolean;
  readonly legend: string | null;
}
const genDocument: fc.Arbitrary<GenDocument> = fc.record({
  yaml: fc.boolean(),
  value: fc.oneof({ weight: 1, arbitrary: jsonValue }, { weight: 6, arbitrary: fc.dictionary(word, jsonValue, { minKeys: 2, maxKeys: 6, noNullPrototype: true }) }),
  direction: fc.constantFrom("LR", "RL", "TB", "BT"),
  title: fc.option(fc.constantFrom("Order", "A title that is a good deal longer than what is in the card under it"), { freq: 3 }),
  picks: fc.array(fc.tuple(fc.nat(40), fc.constantFrom("focal" as const, "fold" as const, "tag" as const, "style" as const, "store" as const)), { maxLength: 4 }),
  anchor: fc.boolean(),
  legend: fc.option(fc.constant("The values that this pull request changes, and where in the document to find them"), { freq: 4 }),
});

/** The paths of a document that the hints can name: those without spaces, commas or quotes. */
const pathsOf = (value: Json, at = ""): ReadonlyArray<string> => {
  const here = at === "" ? [] : [at];
  if (Array.isArray(value)) return [...here, ...value.flatMap((v, i) => pathsOf(v, `${at === "" ? "$" : at}[${i}]`))];
  if (value === null || typeof value !== "object") return here;
  return [...here, ...Object.entries(value).flatMap(([k, v]) => (/^[A-Za-z_]\w*$/.test(k) ? pathsOf(v, at === "" ? k : `${at}.${k}`) : []))];
};

const toMermaid = (doc: GenDocument): string => {
  const paths = pathsOf(doc.value);
  const hints: Array<string> = [];
  const statements: Array<string> = [`direction ${doc.direction}`];
  for (const [which, what] of doc.picks) {
    const path = paths[which % Math.max(1, paths.length)];
    if (path === undefined) continue;
    if (what === "focal") hints.push(`%% @arc focal-node: ${path}`);
    else if (what === "tag") hints.push(`%% @arc node ${path} tag=CHANGED`);
    else if (what === "store") hints.push(`%% @arc node ${path} role=store`);
    else if (what === "fold") statements.push(`${path}@{ view: collapsed }`);
    else statements.push(`style ${path} fill:#fff5ad,stroke:#ca8a04`);
  }
  if (doc.legend !== null && hints.some((h) => h.includes("focal"))) hints.push(`%% @arc legend "Focal path"="${doc.legend}"`);
  const top = doc.value !== null && typeof doc.value === "object" && !Array.isArray(doc.value) ? Object.entries(doc.value) : undefined;
  // A YAML mapping may hold JSON, so each top-level key is written as one, which leaves room for an anchor.
  const body =
    doc.yaml && top !== undefined && top.length > 0
      ? [...top.map(([k, v], i) => `${JSON.stringify(k)}: ${doc.anchor && i === 0 ? "&first " : ""}${JSON.stringify(v)}`), ...(doc.anchor ? ["again: *first"] : [])].join("\n")
      : JSON.stringify(doc.value, null, 1);
  return [...(doc.title !== null ? ["---", `title: ${doc.title}`, "---"] : []), doc.yaml ? "yaml" : "json", ...hints, ...statements, body].join("\n");
};

const build = async (source: string): Promise<{ readonly model: DocumentModel; readonly layout: DocumentLayout } | undefined> => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  const read = await Effect.runPromise(Effect.result(normalizeDocument(prepared.model, prepared.annotations, { language: prepared.diagramType.toUpperCase() })));
  if (read._tag === "Failure") {
    assert.match(read.failure.reason, /^the document has over/, source);
    return undefined;
  }
  return { model: read.success, layout: layoutDocument(read.success, { legendNames: prepared.annotations.legendNames }) };
};

// ---------------------------------------------------------------- checks

/** Everything drawn in a card, which has to be inside it. */
const textBoxes = (c: DocumentLayout["cards"][number]): ReadonlyArray<readonly [string, Rect]> => {
  const right = c.x + c.width - CARD.pad;
  const line = (y: number) => ({ y: y - 6, height: 12 });
  const header = c.y + c.headerHeight / 2;
  return [
    ...(c.card.header !== undefined ? [[`header ${c.card.header}`, { x: c.x + CARD.pad, width: headerWidth(c.card.header), ...line(header) }] as const] : []),
    ...(c.card.tag !== undefined ? [[`tag ${c.card.tag}`, { x: right - monoWidth(c.card.tag, TAG.size), width: monoWidth(c.card.tag, TAG.size), ...line(header) }] as const] : []),
    ...c.rows.flatMap(({ row, cy }) => [
      ...(row.key !== undefined ? [[`key ${row.key}`, { x: c.x + CARD.pad, width: monoWidth(row.key, VALUE.size), ...line(cy) }] as const] : []),
      ...row.lines.map((text, i) => {
        const swatch = row.swatch !== undefined ? SWATCH.size + SWATCH.gap : 0;
        return [`value ${text}`, { x: c.valueX, width: swatch + monoWidth(text, VALUE.size), ...line(cy + i * CARD.line) }] as const;
      }),
      ...(row.note !== undefined ? [[`note ${row.note}`, { x: right - monoWidth(row.note, VALUE.size), width: monoWidth(row.note, VALUE.size), ...line(cy) }] as const] : []),
    ]),
  ];
};

const checkCanvas = (layout: DocumentLayout, source: string): void => {
  const canvas: Rect = { x: 0, y: 0, width: layout.width, height: layout.height };
  const mustHold = (what: string, rect: Rect) => assert.ok(contains(canvas, rect), `${what} ${show(rect)} is outside canvas ${layout.width}x${layout.height}\n${source}`);
  for (const c of layout.cards) {
    mustHold(`card ${c.card.id}`, c);
    for (const [what, box] of textBoxes(c)) assert.ok(contains(c, box), `${what} ${show(box)} is outside card ${c.card.id} ${show(c)}\n${source}`);
  }
  for (const l of layout.links) for (const p of l.points) mustHold(`line ${l.from} to ${l.to}`, { ...p, width: 0, height: 0 });
  for (const item of layout.legend?.items ?? []) mustHold(`legend "${item.label}"`, { x: item.x, y: item.y - 8, width: item.width, height: 16 });
};

const stretches = (points: ReadonlyArray<Point>): ReadonlyArray<Rect> =>
  points.slice(1).map((b, i) => {
    const a = points[i]!;
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
  });
const rowOf = (l: PositionedLink): string => `${l.row} ${l.from}`;

// ---------------------------------------------------------------- properties

describe("json and yaml layout properties (fast-check)", () => {
  it("draws nothing off the canvas", async () => {
    await fc.assert(
      fc.asyncProperty(genDocument, async (doc) => {
        const source = toMermaid(doc);
        const built = await build(source);
        if (built !== undefined) checkCanvas(built.layout, source);
      }),
      params,
    );
  });

  it("draws nothing off the canvas on a narrow document with a long legend", async () => {
    const source = 'json\n%% @arc focal-node: a\n%% @arc legend "Focal path"="The values that this pull request changes, and where to find them"\n{"a":1}';
    checkCanvas((await build(source))!.layout, source);
  });

  it("keeps cards and the text in them apart, and lines off cards and off each other", async () => {
    await fc.assert(
      fc.asyncProperty(genDocument, async (doc) => {
        const source = toMermaid(doc);
        const built = await build(source);
        if (built === undefined) return;
        const { cards, links } = built.layout;
        cards.forEach((a, i) => cards.slice(i + 1).forEach((b) => assert.ok(gap(a, b) >= 20, `cards ${a.card.id} and ${b.card.id} are ${gap(a, b)} apart\n${source}`)));
        for (const c of cards) {
          const texts = textBoxes(c);
          texts.forEach(([what, box], i) => texts.slice(i + 1).forEach(([other, o]) => assert.ok(gap(box, o) >= 3 - EPS, `${what} runs into ${other} in card ${c.card.id}\n${source}`)));
        }
        const lines = links.map((l) => ({ l, parts: stretches(l.points) }));
        for (const { l, parts } of lines) {
          for (const c of cards) {
            for (const s of parts) assert.ok(gap(c, s) >= (c.card.id === l.from || c.card.id === l.to ? -EPS : 10), `line ${l.from} to ${l.to} runs ${gap(c, s)} from card ${c.card.id}\n${source}`);
          }
          // Lines of one row share their start. Those of two rows never meet.
          for (const other of lines) {
            if (other.l.index <= l.index || rowOf(other.l) === rowOf(l)) continue;
            for (const s of parts) for (const o of other.parts) assert.ok(gap(s, o) >= 9, `lines to ${l.to} and ${other.l.to} are ${gap(s, o)} apart\n${source}`);
          }
        }
      }),
      { ...params, numRuns: Math.min(RUNS, 500) },
    );
  });

  it("leads from the side of each row to the near side of each of its cards, straight across or up and down", async () => {
    await fc.assert(
      fc.asyncProperty(genDocument, async (doc) => {
        const source = toMermaid(doc);
        const built = await build(source);
        if (built === undefined) return;
        const { model, layout } = built;
        const at = new Map(layout.cards.map((c) => [c.card.id, c]));
        assert.deepEqual(
          layout.links.map((l) => `${l.from} ${l.row} ${l.to}`).sort(),
          model.cards.flatMap((c) => c.rows.flatMap((r, i) => r.children.map((child) => `${c.id} ${i} ${child}`))).sort(),
        );
        assert.equal(layout.links.length, layout.cards.length - 1);
        for (const l of layout.links) {
          const [from, to] = [at.get(l.from)!, at.get(l.to)!];
          const [start, end] = [l.points[0]!, l.points[l.points.length - 1]!];
          assert.ok(start.y === from.rows[l.row]!.cy && (start.x === from.x || start.x === from.x + from.width), `line to ${l.to} starts off its row\n${source}`);
          const arrives = { LR: end.x === to.x, RL: end.x === to.x + to.width, TB: end.y === to.y, BT: end.y === to.y + to.height }[model.direction];
          assert.ok(arrives && contains(to, { ...end, width: 0, height: 0 }), `line ends off card ${l.to}\n${source}`);
          for (const s of stretches(l.points)) assert.ok(s.width < EPS || s.height < EPS, `line to ${l.to} is slanted\n${source}`);
        }
      }),
      { ...params, numRuns: Math.min(RUNS, 300) },
    );
  });

  it("exports valid draw.io cells for every card, row and line", async () => {
    await fc.assert(
      fc.asyncProperty(genDocument, async (doc) => {
        const source = toMermaid(doc);
        const built = await build(source);
        if (built === undefined) return;
        const { model, layout } = built;
        const cells = drawioCells(buildDocumentMxFile(model, layout, THEME));
        layout.cards.forEach((c, i) => {
          const cell = cells.get(`n-${i}`);
          assert.ok(cell?.kind === "vertex" && cell.x === c.x && Math.abs(cell.y - c.y) < EPS, `card ${c.card.id} is not where it is drawn\n${source}`);
          c.rows.forEach((_, k) => assert.ok(cells.has(`f-${i}-${k}-v`), `row ${k} of ${c.card.id} is missing\n${source}`));
        });
        for (const l of layout.links) {
          const cell = cells.get(`e-${l.index}`);
          assert.ok(cell?.kind === "edge" && cells.has(cell.source!) && cells.has(cell.target!), `line to ${l.to} is loose\n${source}`);
        }
      }),
      { ...params, numRuns: Math.min(RUNS, 100) },
    );
  });

  it("writes every key and value whole in Unicode and ASCII text", async () => {
    await fc.assert(
      fc.asyncProperty(genDocument, async (doc) => {
        const source = toMermaid(doc);
        const built = await build(source);
        if (built === undefined) return;
        const expected = built.model.cards.flatMap((c) => [c.header ?? "", ...c.rows.flatMap((r) => [r.key ?? "", r.note ?? ""])]);
        const scene = documentTextScene(built.layout, THEME);
        assert.deepEqual(textProblems(scene, expected.filter((t) => !/ {2}/.test(t))), [], source);
      }),
      { ...params, numRuns: Math.min(RUNS, 150) },
    );
  });
});
