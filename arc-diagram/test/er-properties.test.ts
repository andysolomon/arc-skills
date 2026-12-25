/**
 * Property tests for the curated entity relationship layout. Each property runs on Mermaid
 * source that fast-check generates, through the real Mermaid parser, normalizer and ELK layout.
 *
 * These sample inputs; they prove nothing. A pass means no failure in the runs below.
 * The seed is fixed so a failure reproduces. Set FC_SEED to try other inputs and FC_RUNS
 * to run more: `FC_SEED=$RANDOM FC_RUNS=2000 npm test`. A failure prints its seed and path.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import fc from "fast-check";
import { buildErMxFile } from "../src/diagrams/er/drawio.ts";
import {
  CARDINALITY_MARK,
  CARD_PAD,
  ENTITY_NAME,
  ENTITY_TAG,
  FIELD_COMMENT,
  FIELD_KEY,
  FIELD_NAME,
  FIELD_TYPE,
  keysText,
  layoutErDiagram,
  type ErLayout,
  type PositionedEntity,
  type PositionedErEnd,
  type PositionedRelationship,
} from "../src/diagrams/er/layout.ts";
import { drawnLines } from "../src/diagrams/er/lines.ts";
import { MAX_CURATED_ENTITIES, type ErModel } from "../src/diagrams/er/model.ts";
import { normalizeErModel } from "../src/diagrams/er/normalize.ts";
import { erTextScene } from "../src/diagrams/er/text.ts";
import type { Point, Rect } from "../src/diagrams/flowchart/layout.ts";
import { roundedPath } from "../src/diagrams/flowchart/view.ts";
import { boldTextWidth, estimateTextWidth } from "../src/diagrams/shared/text.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";
import { resolveTheme } from "../src/themes.ts";
import { drawioCells } from "./drawio-cells.ts";
import { textProblems } from "./text-checks.ts";
import { contains, describeRect, isHorizontal, isVertical, overlaps, segmentCrosses, sharedStretch, type Segment } from "./flow-geometry.ts";

const RUNS = Number(process.env["FC_RUNS"] ?? 1000);
const SEED = Number(process.env["FC_SEED"] ?? 20261224);
const params = { numRuns: RUNS, seed: SEED, includeErrorInReport: true };

// ---------------------------------------------------------------- generators

const NAMES = [
  ...["CUSTOMER", "order", "LineItem", "PRODUCT", "address", "Payment", "TAG", "Role", "users", "AUDIT-LOG"],
  ...["Invoice", "SHIPMENT", "refund", "Coupon", "cart", "REVIEW", "Supplier", "warehouse", "STOCK", "Category"],
  ...["team", "PROJECT", "Issue", "comment", "SPRINT", "Label", "session", "DEVICE", "Webhook", "plan"],
];
/** Up to this many entities, most diagrams fit in one row. */
const FEW = 10;

const word = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom("places", "belongs to", "has", "ships", "uses") },
  { weight: 1, arbitrary: fc.integer({ min: 12, max: 60 }).map((n) => "x".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 12 }).map((n) => "認証".repeat(n)) },
);
const text = (max: number) => fc.array(word, { minLength: 1, maxLength: max }).map((ws) => ws.join(" "));

interface GenField {
  /** The entity a foreign key is named after, or -1 for a field of its own. */
  readonly of: number;
  readonly name: string;
  readonly type: string;
  readonly keys: ReadonlyArray<string>;
  readonly comment: string | undefined;
}

interface Diagram {
  readonly dir: string | undefined;
  readonly entities: ReadonlyArray<{ readonly alias: string | undefined; readonly tag: string | undefined; readonly sub: string | undefined; readonly pk: boolean; readonly fields: ReadonlyArray<GenField> }>;
  readonly relationships: ReadonlyArray<{ readonly a: number; readonly b: number; readonly left: string; readonly right: string; readonly line: string; readonly label: string }>;
  readonly focal: ReadonlyArray<number>;
}

/** One in five is large, up to the most that is drawn: those are the ones that get folded into rows. */
const size = fc.oneof({ weight: 4, arbitrary: fc.integer({ min: 1, max: FEW }) }, { weight: 1, arbitrary: fc.integer({ min: FEW + 1, max: MAX_CURATED_ENTITIES }) });

const diagram: fc.Arbitrary<Diagram> = size.chain((count) => {
  const index = fc.integer({ min: 0, max: count - 1 });
  const field = fc.record({
    of: fc.oneof(fc.constant(-1), index),
    name: fc.constantFrom("status", "total", "createdAt", "a_rather_long_field_name_for_a_column", "n"),
    type: fc.constantFrom("int", "varchar(255)", "timestamp", "text"),
    keys: fc.constantFrom([], ["FK"], ["FK"], ["PK", "FK"], ["UK"], ["FK", "UK"]),
    comment: fc.option(text(8), { nil: undefined, freq: 5 }),
  });
  const relationship = fc.record({
    a: index,
    b: index,
    left: fc.constantFrom("||", "|o", "}|", "}o"),
    right: fc.constantFrom("||", "o|", "|{", "o{"),
    line: fc.constantFrom("--", "--", ".."),
    label: fc.oneof({ weight: 4, arbitrary: text(3) }, { weight: 1, arbitrary: fc.constant("") }),
  });
  const anywhere = fc.array(relationship, count > FEW ? { minLength: count >> 1, maxLength: count + 12 } : { maxLength: 14 });
  /** The first entity leads to nearly every other one, mostly in the same way, and a few more lines go anywhere. */
  const around = fc.record({ lines: fc.array(relationship, { minLength: count - 1, maxLength: count + 3 }), alike: fc.integer({ min: 40, max: 100 }) }).map(({ lines, alike }) =>
    lines.map((l, i) => (i >= count - 1 ? l : (i * 37) % 100 < alike ? { ...l, a: 0, b: i + 1, left: "||" } : l.a % 2 === 0 ? { ...l, a: 0, b: i + 1 } : { ...l, a: i + 1, b: 0 })),
  );
  return fc.record({
    dir: fc.option(fc.constantFrom("TB", "LR", "RL"), { nil: undefined }),
    entities: fc.array(
      fc.record({
        alias: fc.option(text(3), { nil: undefined, freq: 5 }),
        tag: fc.option(fc.constantFrom("core", "read only"), { nil: undefined, freq: 5 }),
        sub: fc.option(text(3), { nil: undefined, freq: 5 }),
        pk: fc.boolean(),
        fields: fc.array(field, { maxLength: 7 }),
      }),
      { minLength: count, maxLength: count },
    ),
    relationships: count > FEW ? fc.oneof(anywhere, around, around) : anywhere,
    focal: fc.array(index, { maxLength: 3 }),
  });
});

const toMermaid = (d: Diagram): string => {
  const out = ["erDiagram"];
  if (d.dir !== undefined) out.push(`  direction ${d.dir}`);
  for (const i of d.focal) out.push(`  %% @arc focal-node: ${NAMES[i]}`);
  d.entities.forEach((e, i) => {
    const hints = [...(e.tag !== undefined ? [`tag="${e.tag}"`] : []), ...(e.sub !== undefined ? [`sub="${e.sub}"`] : [])];
    if (hints.length > 0) out.push(`  %% @arc node ${NAMES[i]} ${hints.join(" ")}`);
    const name = `${NAMES[i]}${e.alias !== undefined ? `["${e.alias}"]` : ""}`;
    const fields = [
      ...(e.pk ? ["    int id PK"] : []),
      ...e.fields.map((f, k) => {
        const own = f.of < 0 ? `${f.name}${k}` : `${NAMES[f.of]!.replace("-", "_").toLowerCase()}_id`;
        return `    ${f.type} ${own}${f.keys.length > 0 ? ` ${f.keys.join(", ")}` : ""}${f.comment !== undefined ? ` "${f.comment}"` : ""}`;
      }),
    ];
    out.push(...(fields.length > 0 ? [`  ${name} {`, ...fields, "  }"] : [`  ${name}`]));
  });
  for (const r of d.relationships) out.push(`  ${NAMES[r.a]} ${r.left}${r.line}${r.right} ${NAMES[r.b]} : "${r.label}"`);
  return out.join("\n");
};

interface Rendered {
  readonly model: ErModel;
  readonly layout: ErLayout;
}

// Every property generates the same diagrams from the same seed, so each is laid out once.
const rendered = new Map<string, Promise<Rendered>>();

const render = (d: Diagram): Promise<Rendered> => {
  const source = toMermaid(d);
  const known =
    rendered.get(source) ??
    Effect.runPromise(
      Effect.gen(function* () {
        const prepared = yield* prepareMermaid(source);
        const model = yield* normalizeErModel(prepared.model, prepared.annotations);
        return { model, layout: yield* layoutErDiagram(model) };
      }),
    );
  rendered.set(source, known);
  return known;
};

const holds = (check: (r: Rendered) => ReadonlyArray<string>) =>
  fc.assert(
    fc.asyncProperty(diagram, async (d) => {
      assert.deepEqual(check(await render(d)), [], toMermaid(d));
    }),
    params,
  );

// ---------------------------------------------------------------- geometry

const segments = (r: PositionedRelationship): ReadonlyArray<Segment> => r.points.slice(1).map((b, i) => ({ a: r.points[i]!, b }));

const markBox = ({ at, toward }: PositionedErEnd): Rect => ({
  x: toward === 1 ? at.x : at.x - CARDINALITY_MARK.length,
  y: at.y - CARDINALITY_MARK.half,
  width: CARDINALITY_MARK.length,
  height: 2 * CARDINALITY_MARK.half,
});

const drawn = (l: ErLayout): ReadonlyArray<{ readonly what: string; readonly r: Rect }> => [
  ...l.entities.map((e) => ({ what: `entity ${e.entity.id}`, r: e as Rect })),
  ...l.relationships.flatMap((r) => [
    ...(r.label !== undefined ? [{ what: `label of ${r.relationship.index}`, r: r.label as Rect }] : []),
    ...[r.start, r.end].map((e) => ({ what: `mark of ${r.relationship.index}`, r: markBox(e) })),
    ...r.points.map((p) => ({ what: `point of ${r.relationship.index}`, r: { ...p, width: 0, height: 0 } })),
  ]),
  ...(l.legend?.items ?? []).map((i) => ({ what: `legend "${i.label}"`, r: { x: i.x, y: i.y - 8, width: 44 + estimateTextWidth(i.label, 9, 0.62), height: 16 } })),
];

const same = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;

/** Whether two relationships leave from the same key, and so may share their first stretch. */
const fanOut = (a: PositionedRelationship, b: PositionedRelationship): boolean =>
  [a.start, a.end].some((p) => [b.start, b.end].some((q) => same(p.at, q.at)));

/** The straight pieces of a path, and the points where it starts, bends and ends. */
const readPath = (d: string): { readonly straight: ReadonlyArray<Segment>; readonly stops: ReadonlyArray<Point> } => {
  const straight: Array<Segment> = [];
  const stops: Array<Point> = [];
  for (const [, command, rest] of d.matchAll(/([MLQ]) ([^MLQ]+)/g)) {
    const n = rest!.trim().split(" ").map(Number);
    const to = { x: n.at(-2)!, y: n.at(-1)! };
    if (command === "L") straight.push({ a: stops.at(-1)!, b: to });
    stops.push(to);
  }
  return { straight, stops };
};

const THEME = await Effect.runPromise(resolveTheme("arc", "light"));

// ---------------------------------------------------------------- properties

describe("entity relationship layout properties (fast-check)", () => {
  it("draws nothing off the canvas", () =>
    holds(({ layout: l }) =>
      drawn(l)
        .filter(({ r }) => r.x < 0 || r.y < 0 || r.x + r.width > l.width || r.y + r.height > l.height)
        .map(({ what, r }) => `${what} spans ${describeRect(r)} on a ${l.width}x${l.height} canvas`),
    ));

  it("keeps entities, labels and marks from overlapping", () =>
    holds(({ layout: l }) => {
      const clashes: Array<string> = [];
      l.entities.forEach((a, i) => {
        for (const b of l.entities.slice(i + 1)) if (overlaps(a, b)) clashes.push(`${a.entity.id} and ${b.entity.id}`);
      });
      const marks = l.relationships.flatMap((r) => [r.start, r.end].map((end) => ({ r, end })));
      marks.forEach((a, i) => {
        for (const b of marks.slice(i + 1)) {
          if (same(a.end.at, b.end.at)) {
            if (a.end.cardinality !== b.end.cardinality) clashes.push(`different marks of ${a.r.relationship.index} and ${b.r.relationship.index} on one key`);
          } else if (overlaps(markBox(a.end), markBox(b.end))) clashes.push(`marks of ${a.r.relationship.index} and ${b.r.relationship.index}`);
        }
      });
      l.relationships.forEach(({ label, relationship: { index } }, i) => {
        if (label === undefined) return;
        for (const e of l.entities) if (overlaps(label, e)) clashes.push(`label of ${index} and ${e.entity.id}`);
        for (const m of marks) if (overlaps(label, markBox(m.end))) clashes.push(`label of ${index} and a mark of ${m.r.relationship.index}`);
        for (const o of l.relationships.slice(i + 1)) if (o.label !== undefined && overlaps(label, o.label)) clashes.push(`labels of ${index} and ${o.relationship.index}`);
      });
      return clashes;
    }));

  it("keeps labels off every line, and within reach of their own", () =>
    holds(({ layout: l }) =>
      l.relationships.flatMap(({ label, relationship: { index }, ...own }) => {
        if (label === undefined) return [];
        const hidden = l.relationships.filter((o) => segments(o).some((s) => segmentCrosses(s, label, 0))).map((o) => `the label of ${index} hides ${o.relationship.index}`);
        const near = segments({ ...own, relationship: l.relationships.find((o) => o.relationship.index === index)!.relationship }).some((s) => segmentCrosses(s, label, -12));
        return near ? hidden : [...hidden, `the label of ${index} is away from its line`];
      }),
    ));

  it("routes lines straight across and up, clear of the entities", () =>
    holds(({ layout: l }) =>
      l.relationships.flatMap((r) =>
        segments(r).flatMap((s) => [
          ...(isVertical(s) || isHorizontal(s) ? [] : [`${r.relationship.index} runs at a slant`]),
          ...l.entities.filter((e) => segmentCrosses(s, e, 0.5)).map((e) => `${r.relationship.index} runs through ${e.entity.id}`),
        ]),
      ),
    ));

  it("runs no two lines over each other, except out of a shared key", () =>
    holds(({ layout: l }) =>
      l.relationships.flatMap((a, i) =>
        l.relationships.slice(i + 1).flatMap((b) =>
          !fanOut(a, b) && segments(a).some((s) => segments(b).some((t) => sharedStretch(s, t) > 1)) ? [`${a.relationship.index} and ${b.relationship.index}`] : [],
        ),
      ),
    ));

  it("draws a stretch that lines share once, and each line from a card or another line", () =>
    holds(({ layout: l }) => {
      const wrong: Array<string> = [];
      const lines = drawnLines(l.relationships).map((d) => ({ ...d, ...readPath(d.path), r: d.line.relationship }));
      lines.forEach((a, i) => {
        for (const b of lines.slice(i + 1)) {
          // A dashed line can't stand in for a solid one, so an accented one may be drawn over it.
          if (!a.r.identifying && b.r.identifying) continue;
          if (a.straight.some((s) => b.straight.some((t) => sharedStretch(s, t) > 0.1))) wrong.push(`${a.r.index} and ${b.r.index} are drawn over each other`);
        }
        const ends = [a.line.start.at, a.line.end.at];
        const [first, last] = [a.stops[0]!, a.stops.at(-1)!];
        if (a.marks.length === 2) {
          if (!same(first, ends[0]!) || !same(last, ends[1]!)) wrong.push(`${a.r.index} is cut short`);
          return;
        }
        if (!same(last, a.marks[0]!.at)) wrong.push(`${a.r.index} doesn't reach its mark`);
        // From where it starts, it is the line's own route to the end.
        const whole = [a.line.points, [...a.line.points].reverse()].map(roundedPath).find((d) => d.endsWith(a.path.replace(/^M \S+ \S+ /, "")));
        const before = whole === undefined ? undefined : readPath(whole).stops.at(-a.stops.length);
        const next = a.stops[1]!;
        const along = before !== undefined && Math.abs(Math.hypot(first.x - before.x, first.y - before.y) + Math.hypot(next.x - first.x, next.y - first.y) - Math.hypot(next.x - before.x, next.y - before.y)) < 0.01;
        if (before === undefined || !(same(first, before) || along)) wrong.push(`${a.r.index} leaves its route`);
        const on = (s: Segment): boolean => segmentCrosses(s, { x: first.x - 0.1, y: first.y - 0.1, width: 0.2, height: 0.2 }, 0);
        if (!lines.slice(0, i).some((o) => o.straight.some(on))) wrong.push(`${a.r.index} starts in the open`);
        const other = ends.find((e) => !same(e, last))!;
        if (!lines.slice(0, i).some((o) => o.marks.some((m) => same(m.at, other)))) wrong.push(`the shared mark of ${a.r.index} is missing`);
      });
      return wrong;
    }));

  it("ends each line at the field that holds its key, or else at the header", () =>
    holds(({ model, layout: l }) => {
      const at = new Map(l.entities.map((e) => [e.entity.id, e]));
      return l.relationships.flatMap(({ relationship: r, points, start, end }) =>
        ([["from", start, points[1]!], ["to", end, points.at(-2)!]] as const).flatMap(([which, { at: p, toward }, next]) => {
          const { entity, field } = r[which];
          const e = at.get(entity)!;
          const row = field !== undefined ? e.fields[field]! : { y: e.y, height: e.headerHeight };
          const wrong: Array<string> = [];
          if (Math.abs(p.x - (toward === 1 ? e.x + e.width : e.x)) > 0.01) wrong.push(`${r.index} doesn't touch the side of ${entity}`);
          if (p.y - CARDINALITY_MARK.half < row.y - 0.01 || p.y + CARDINALITY_MARK.half > row.y + row.height + 0.01) wrong.push(`${r.index} leaves its row in ${entity}`);
          if ((next.x - p.x) * toward < CARDINALITY_MARK.length + 2) wrong.push(`${r.index} bends inside its mark at ${entity}`);
          if (r.foreignKey === which && !["FK"].some((k) => model.entities.find((m) => m.id === entity)!.fields[field!]!.keys.includes("FK")) && !/id$/i.test(e.entity.fields[field!]!.name)) wrong.push(`${r.index} meets a field that is no key`);
          return wrong;
        }),
      );
    }));

  it("keeps an entity's text inside its card, in rows that don't meet", () =>
    holds(({ layout: l }) => {
      const width = (t: string, f: { readonly size: number; readonly advance: number; readonly spacing?: number }) => estimateTextWidth(t, f.size, f.advance, f.spacing ?? 0);
      const inside = (e: PositionedEntity): ReadonlyArray<string> => {
        const wrong: Array<string> = [];
        const room = e.width - 2 * CARD_PAD;
        if (boldTextWidth(e.entity.label, ENTITY_NAME.size) + (e.entity.tag !== undefined ? 12 + width(e.entity.tag, ENTITY_TAG) : 0) > room) wrong.push(`the header of ${e.entity.id}`);
        let bottom = e.y + e.headerHeight;
        for (const f of e.fields) {
          if (f.y < bottom - 0.01) wrong.push(`${f.field.name} of ${e.entity.id} is over the row above`);
          bottom = f.y + f.height;
          if (f.field.keys.length > 0 && e.x + CARD_PAD + width(keysText(f.field), FIELD_KEY) > e.nameX) wrong.push(`the keys of ${f.field.name}`);
          if (e.nameX + width(f.field.name, FIELD_NAME) + 12 + width(f.field.type, FIELD_TYPE) > e.x + e.width - CARD_PAD) wrong.push(`${f.field.name} of ${e.entity.id}`);
          for (const c of f.commentLines) if (e.nameX + width(c, FIELD_COMMENT) > e.x + e.width - CARD_PAD) wrong.push(`a comment in ${e.entity.id}`);
        }
        return bottom > e.y + e.height ? [...wrong, `the rows of ${e.entity.id}`] : wrong;
      };
      return l.entities.flatMap(inside);
    }));

  it("writes every name, field and label whole in characters, and none over another", () =>
    holds(({ layout }) =>
      textProblems(erTextScene(layout, THEME), [
        ...layout.entities.flatMap((e) => [e.entity.label, ...e.fields.flatMap((f) => [f.field.name, f.field.type, ...f.field.keys, ...f.commentLines])]),
        ...layout.relationships.flatMap((r) => (r.label !== undefined ? [r.relationship.label ?? r.label.text] : [])),
      ]),
    ));

  it("exports the same drawing to draw.io", () =>
    holds(({ model, layout: l }) => {
      const cells = drawioCells(buildErMxFile(model, l, THEME));
      const wrong: Array<string> = [];
      l.entities.forEach((e, i) => {
        const cell = cells.get(`n-${i}`)!;
        if (Math.abs(cell.x - e.x) > 0.01 || Math.abs(cell.y - e.y) > 0.01) wrong.push(`${e.entity.id} is elsewhere`);
        e.fields.forEach((f, k) => {
          const row = cells.get(`f-${i}-${k}`)!;
          if (row.parent !== `n-${i}` || !row.html.includes(f.field.name)) wrong.push(`row ${k} of ${e.entity.id}`);
          if (!contains(e, { x: e.x, y: e.y + row.y, width: e.width, height: f.height })) wrong.push(`row ${k} leaves ${e.entity.id}`);
        });
      });
      for (const { relationship: r } of l.relationships) {
        const cell = cells.get(`e-${r.index}`)!;
        const cellOf = (end: typeof r.from): string => {
          const i = l.entities.findIndex((e) => e.entity.id === end.entity);
          return end.field !== undefined ? `f-${i}-${end.field}` : `n-${i}`;
        };
        if (cell.source !== cellOf(r.from) || cell.target !== cellOf(r.to)) wrong.push(`${r.index} joins other cells`);
      }
      return wrong;
    }));
});
