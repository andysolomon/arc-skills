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
