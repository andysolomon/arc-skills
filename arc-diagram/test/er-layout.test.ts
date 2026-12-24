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
