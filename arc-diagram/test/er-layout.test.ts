import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Resvg } from "@resvg/resvg-js";
import { Effect } from "effect";
import { ENTITY_NAME, layoutErDiagram, type ErLayout, type PositionedEntity } from "../src/diagrams/er/layout.ts";
import { drawnLines } from "../src/diagrams/er/lines.ts";
import { normalizeErModel } from "../src/diagrams/er/normalize.ts";
import { boldTextWidth } from "../src/diagrams/shared/text.ts";
import { PNG_FONT_FILES } from "../src/export/fonts.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";

const layoutOf = (source: string): Promise<ErLayout> =>
  Effect.runPromise(
    Effect.gen(function* () {
      const prepared = yield* prepareMermaid(`erDiagram\n${source}`);
      return yield* layoutErDiagram(yield* normalizeErModel(prepared.model, prepared.annotations));
    }),
  );

const at = (l: ErLayout, id: string): PositionedEntity => l.entities.find((e) => e.entity.id === id)!;

describe("layoutErDiagram", () => {
  it("lines up the columns of entities that nothing joins", async () => {
    const l = await layoutOf(`
      A ||--|| B : "is exactly one"
      C ||--o{ D : has
      E }o..o{ F : "zero or more"`);
    assert.equal(new Set(["A", "C", "E"].map((id) => at(l, id).x)).size, 1);
    assert.equal(new Set(["B", "D", "F"].map((id) => at(l, id).x)).size, 1);
  });

  it("puts entities with no relationship in rows under the others", async () => {
    const l = await layoutOf("A ||--o{ B : has\n C\n D\n E\n F\n G");
    const lone = ["C", "D", "E", "F", "G"].map((id) => at(l, id));
    assert.ok(lone.every((e) => e.y > at(l, "A").y + at(l, "A").height));
    assert.deepEqual(lone.map((e) => e.y === lone[0]!.y), [true, true, true, true, false]);
    assert.equal(lone[4]!.x, lone[0]!.x);
    assert.equal(lone[0]!.x, at(l, "A").x);
  });

  it("lays out entities with no relationships at all", async () => {
    const l = await layoutOf("A\n B");
    assert.equal(at(l, "A").y, at(l, "B").y);
    assert.ok(at(l, "B").x > at(l, "A").x + at(l, "A").width);
  });

  /** A long line of entities, each with a key to the one before it. */
  const chain = (count: number, more = ""): string =>
    `${Array.from({ length: count }, (_, i) => `E${i} {\n int id PK\n int e${i - 1}_id FK\n }`).join("\n")}\n${Array.from({ length: count - 1 }, (_, i) => `E${i} ||--o{ E${i + 1} : has`).join("\n")}\n${more}`;
  /** The entities of each row, from left to right. Those of one row overlap in height, and rows don't. */
  const rowsOf = (l: ErLayout): ReadonlyArray<ReadonlyArray<string>> => {
    const rows: Array<Array<PositionedEntity>> = [];
    let bottom = -Infinity;
    for (const e of [...l.entities].sort((a, b) => a.y - b.y)) {
      if (e.y > bottom) rows.push([]);
      rows.at(-1)!.push(e);
      bottom = Math.max(bottom, e.y + e.height);
    }
    return rows.map((es) => es.sort((a, b) => a.x - b.x).map((e) => e.entity.id));
  };

  it("folds a wide diagram into rows that run to and fro", async () => {
    const l = await layoutOf(chain(8));
    assert.deepEqual(rowsOf(l), [["E0", "E1", "E2", "E3"], ["E7", "E6", "E5", "E4"]]);
    // The line between the rows turns the corner past both of them.
    const between = l.relationships[3]!;
    assert.equal(between.points.length, 4);
    assert.ok(between.points[1]!.x > at(l, "E3").x + at(l, "E3").width);
    assert.deepEqual([between.start.toward, between.end.toward], [1, 1]);
  });

  it("starts the first row at the right when the diagram runs from there", async () => {
    const l = await layoutOf(`direction RL\n${chain(8)}`);
    assert.deepEqual(rowsOf(l), [["E3", "E2", "E1", "E0"], ["E4", "E5", "E6", "E7"]]);
  });

  it("leaves a diagram that is easy to read in one row", async () => {
    assert.equal(rowsOf(await layoutOf(chain(4))).length, 1);
  });

  it("keeps thirty entities within the width of a page", async () => {
    const l = await layoutOf(chain(30));
    assert.ok(l.width <= 1700, `${l.width} wide`);
    assert.equal(rowsOf(l).length, 6);
  });

  it("gives a line that passes through a row room of its own", async () => {
    const l = await layoutOf(chain(12, "E0 ||--|| E11 : closes"));
    const closing = l.relationships.at(-1)!;
    for (const e of l.entities)
      for (const [i, b] of closing.points.slice(1).entries()) {
        const a = closing.points[i]!;
        const apart = Math.max(a.x, b.x) <= e.x || Math.min(a.x, b.x) >= e.x + e.width || Math.max(a.y, b.y) <= e.y || Math.min(a.y, b.y) >= e.y + e.height;
        assert.ok(apart, `it runs through ${e.entity.id}`);
      }
  });

  /** One entity that all the others lead to, each with a key to it unless they are bare. */
  const hub = (count: number, { bare = false, more = "" } = {}): string =>
    `${bare ? "" : `HUB {\n int id PK\n }\n${Array.from({ length: count }, (_, i) => `E${i} {\n int id PK\n int hub_id FK\n }`).join("\n")}`}\n${Array.from({ length: count }, (_, i) => `HUB ||--o{ E${i} : has`).join("\n")}\n${more}`;
  const columnsOf = (l: ErLayout, ids: ReadonlyArray<string>): ReadonlyArray<ReadonlyArray<string>> => {
    const xs = [...new Set(ids.map((id) => at(l, id).x))].sort((a, b) => a - b);
    return xs.map((x) => ids.filter((id) => at(l, id).x === x).sort((a, b) => at(l, a).y - at(l, b).y));
  };
  const ids = (count: number): ReadonlyArray<string> => Array.from({ length: count }, (_, i) => `E${i}`);

  it("hangs a crowd of entities from their hub in even columns", async () => {
    const l = await layoutOf(hub(24));
    assert.deepEqual(columnsOf(l, ids(24)), [ids(24).slice(0, 12), ids(24).slice(12)]);
    assert.ok(l.height < 1700, `${l.height} tall`);
    // The hub is level with the line along the top, and its mark is drawn once.
    assert.ok(at(l, "HUB").y < at(l, "E0").y);
    assert.equal(new Set(l.relationships.map((r) => `${r.start.at.x} ${r.start.at.y}`)).size, 1);
    assert.equal(drawnLines(l.relationships).filter((d) => d.marks.length === 2).length, 1);
  });

  it("does so on the other side of a hub that is named last, or that runs from the right", async () => {
    const reversed = hub(24).replace(/HUB \|\|--o\{ (E\d+)/g, "$1 }o--|| HUB");
    for (const source of [reversed, `direction RL\n${hub(24)}`]) {
      const l = await layoutOf(source);
      assert.deepEqual(columnsOf(l, ids(24)), [ids(24).slice(12), ids(24).slice(0, 12)]);
      assert.ok(at(l, "HUB").x > at(l, "E0").x);
    }
  });

  it("joins a crowd to the header of a hub with no fields at one point", async () => {
    const l = await layoutOf(hub(29, { bare: true }));
    assert.equal(columnsOf(l, ids(29)).length, 2);
    assert.equal(at(l, "HUB").height, 32);
  });

  it("keeps an entity that leads elsewhere, or in another way, out of the crowd", async () => {
    const l = await layoutOf(hub(24, { more: "E3 ||--o{ OTHER : has\n HUB |o--o{ LAST : has" }));
    const crowd = ids(24).filter((id) => id !== "E3");
    assert.deepEqual(columnsOf(l, crowd).flat(), crowd);
    const inside = (id: string): boolean => crowd.some((c) => at(l, c).x === at(l, id).x && Math.abs(at(l, c).y - at(l, id).y) < at(l, c).height + 40 && at(l, id).y > at(l, "E0").y && at(l, id).y < at(l, crowd[11]!).y);
    assert.ok(!inside("E3") && !inside("LAST"));
    // The hub stays level with the crowd, wherever such an entity ends up.
    const beside = await layoutOf(hub(24, { more: "LAST {\n int hub_id FK\n }\n HUB |o--o{ LAST : has" }));
    assert.ok(at(beside, "HUB").y < at(beside, "E0").y && at(beside, "LAST").y > at(beside, "E11").y);
    assert.equal(at(beside, "LAST").x, Math.min(...beside.relationships[0]!.points.slice(1, -1).map((p) => p.x)));
  });

  it("leaves a few entities around a hub in one column", async () => {
    assert.equal(columnsOf(await layoutOf(hub(8)), ids(8)).length, 1);
  });

  /** A table with a key to each of the others, which lead nowhere else. */
  const star = (count: number, { reversed = false, more = "" } = {}): string =>
    `FACT {\n int id PK\n${ids(count).map((id) => ` int ${id.toLowerCase()}_id FK`).join("\n")}\n }\n${ids(count)
      .map((id) => `${id} {\n int id PK\n text name\n }\n${reversed ? `FACT }o--|| ${id} : by` : `${id} ||--o{ FACT : by`}`)
      .join("\n")}\n${more}`;
  const sidesOf = (l: ErLayout, count: number): { readonly left: ReadonlyArray<string>; readonly right: ReadonlyArray<string> } => ({
    left: ids(count).filter((id) => at(l, id).x < at(l, "FACT").x),
    right: ids(count).filter((id) => at(l, id).x > at(l, "FACT").x),
  });
  const [even, odd] = [ids(18).filter((_, i) => i % 2 === 0), ids(18).filter((_, i) => i % 2 === 1)];

  it("puts the entities around a table with a key to each on both its sides", async () => {
    const l = await layoutOf(star(18));
    assert.deepEqual(sidesOf(l, 18), { left: even, right: odd });
    assert.ok(l.height < 1400, `${l.height} tall`);
    const fact = at(l, "FACT");
    assert.ok(fact.y > at(l, "E0").y && fact.y + fact.height < at(l, "E16").y + at(l, "E16").height);
  });

  it("starts on the side each is on already, whichever way round it is written or drawn", async () => {
    assert.deepEqual(sidesOf(await layoutOf(star(18, { reversed: true })), 18), { left: odd, right: even });
    assert.deepEqual(sidesOf(await layoutOf(`direction RL\n${star(18)}`), 18), { left: odd, right: even });
  });

  it("puts fewer on the side that has other entities", async () => {
    const children = [0, 1, 2].map((i) => `C${i} {\n int id PK\n int fact_id FK\n }\n FACT ||--o{ C${i} : has\n C${i} ||--o{ G${i} : has`).join("\n");
    const { left, right } = sidesOf(await layoutOf(star(16, { more: children })), 16);
    assert.deepEqual([left.length, right.length], [10, 6]);
  });

  it("leaves a few entities, and those around a table that is not crowded, where they are", async () => {
    assert.equal(sidesOf(await layoutOf(star(8)), 8).right.length, 0);
    const l = await layoutOf(star(18, { more: [0, 1, 2].map((i) => `X${i} {\n int e0_id FK\n }\n E0 ||--o{ X${i} : has`).join("\n") }));
    assert.equal(sidesOf(l, 18).right.length > 0, true);
    for (const i of [0, 1, 2]) assert.ok(at(l, `X${i}`).x > at(l, "E0").x);
  });

  const level = (l: ErLayout): boolean => l.relationships.every((r) => r.points.slice(1).every((b, i) => b.x === r.points[i]!.x || b.y === r.points[i]!.y));

  it("draws a line from an entity to itself level, beside a table with entities on both sides", async () => {
    assert.ok(level(await layoutOf(`%% @arc node E0 sub="note"\n${star(18, { more: "E0 ||--o{ E0 : parent" })}`)));
  });

  it("has lines out of one key part once, and not meet again", async () => {
    // ELK lets the line to M13 leave the one to M14 and then run over it again.
    const labels = new Map([[3, "xxxxxxxxxxxx"], [4, "xxxxxxxxxxxx"], [5, ""], [12, ""], [13, "認証"], [14, ""], [19, "認証"], [20, "認証"], [23, "xxxxxxxxxxxx"]]);
    const l = await layoutOf(`
      HUB {\n int id PK\n int m3_id\n }
      M13 {\n int hub_id\n }
      M14 {\n int hub_id\n }
      M21 {\n int status0\n int hub_id "places"\n int hub_id\n int hub_id "xxxxxxxxxxxx places places places places places"\n }
      %% @arc node M22 sub="認証"
      M22 {\n int status0 FK "places"\n }
      %% @arc node M23 sub="places"
      ${Array.from({ length: 24 }, (_, i) => `HUB ||--|| M${i} : "${labels.get(i) ?? "places"}"`).join("\n")}
      M6 ||--|| M14 : "places"\n M15 ||--|| M6 : "places"\n M14 ||--|| M13 : "places"`);
    const out = (r: (typeof l.relationships)[number], from: (typeof r.points)[number]) => (r.points[0]!.x === from.x && r.points[0]!.y === from.y ? r.points : [...r.points].reverse());
    const pieces = (points: ReadonlyArray<{ readonly x: number; readonly y: number }>) => points.slice(1).map((b, i) => ({ a: points[i]!, b }));
    for (const [i, a] of l.relationships.entries())
      for (const b of l.relationships.slice(i + 1)) {
        const key = [a.start.at, a.end.at].find((p) => [b.start.at, b.end.at].some((q) => p.x === q.x && p.y === q.y));
        if (key === undefined) continue;
        const [one, other] = [out(a, key), out(b, key)];
        const apart = one.findIndex((p, k) => p.x !== other[k]?.x || p.y !== other[k]?.y);
        // Past the stretch where one turns off, no piece of either lies along one of the other.
        for (const s of pieces(one).slice(apart))
          for (const t of pieces(other).slice(apart)) {
            const along = s.a.y === s.b.y && t.a.y === t.b.y && s.a.y === t.a.y ? "x" : s.a.x === s.b.x && t.a.x === t.b.x && s.a.x === t.a.x ? "y" : undefined;
            if (along === undefined) continue;
            const shared = Math.min(Math.max(s.a[along], s.b[along]), Math.max(t.a[along], t.b[along])) - Math.max(Math.min(s.a[along], s.b[along]), Math.min(t.a[along], t.b[along]));
            assert.ok(shared <= 1, `${a.relationship.index} and ${b.relationship.index} meet again`);
          }
      }
  });

  it("draws the trunk and mark of a shared key once", async () => {
    const l = await layoutOf(["B", "C", "D"].map((e) => `A ||--o{ ${e} : has\n ${e} {\n int a_id FK\n }`).join("\n") + "\n A {\n int id PK\n }");
    const lines = drawnLines(l.relationships);
    assert.deepEqual(lines.map((d) => d.marks.length), [2, 1, 1]);
    assert.equal(lines.filter((d) => d.path.startsWith(`M ${l.relationships[0]!.start.at.x} `)).length, 1);
  });

  it("measures names as wide as the bundled font draws them", () => {
    const drawn = (text: string): number =>
      new Resvg(
        `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="50"><text x="0" y="30" font-family="Geist" font-weight="600" font-size="${ENTITY_NAME.size}">${text}</text></svg>`,
        { font: { loadSystemFonts: false, fontFiles: [...PNG_FONT_FILES] } },
      ).getBBox()!.width;
    for (const name of ["CUSTOMER_SUBSCRIPTION_RENEWAL_NOTIFICATION_PREFERENCE", "WORKFLOW_MEMBERSHIP_MAPPING", "Bestellposition für Übergrößen", "illicit_filling", "Order 2024"]) {
      const [estimate, actual] = [boldTextWidth(name, ENTITY_NAME.size), drawn(name)];
      assert.ok(estimate >= actual - 1 && estimate <= actual * 1.06 + 8, `${name}: estimated ${estimate}, drawn ${actual}`);
    }
  });
});
