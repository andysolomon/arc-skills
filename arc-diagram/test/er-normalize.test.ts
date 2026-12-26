import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import type { ErModel, ErRelationship } from "../src/diagrams/er/model.ts";
import { normalizeErModel, type NormalizeErOptions } from "../src/diagrams/er/normalize.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";

const attempt = (source: string, options?: NormalizeErOptions) =>
  Effect.gen(function* () {
    const prepared = yield* prepareMermaid(`erDiagram\n${source}`);
    return yield* normalizeErModel(prepared.model, prepared.annotations, options);
  });

const normalize = (source: string, options?: NormalizeErOptions): Promise<ErModel> => Effect.runPromise(attempt(source, options));

const reasonFor = async (source: string): Promise<string> => {
  const failure = await Effect.runPromise(attempt(source).pipe(Effect.flip));
  assert.equal(failure._tag, "CuratedRenderUnsupportedError");
  return (failure as { readonly reason: string }).reason;
};

/** `CUSTOMER.id - ORDER.customer_id`, with the entity alone where a line meets the header. */
const joins = (m: ErModel): ReadonlyArray<string> => {
  const at = ({ entity, field }: ErRelationship["from"]): string =>
    field === undefined ? entity : `${entity}.${m.entities.find((e) => e.id === entity)!.fields[field]!.name}`;
  return m.relationships.map((r) => `${at(r.from)} - ${at(r.to)}`);
};

describe("normalizeErModel", () => {
  it("reads entities, fields, keys and cardinalities", async () => {
    const m = await normalize(`
      CUSTOMER ||--o{ ORDER : "places &amp; pays"
      ORDER }|..o| "Line Item" : has
      ORDER {
        string(40) ref PK "Shown to the buyer"
        int customer_id FK, UK
      }`);
    assert.deepEqual(m.entities.map((e) => e.label), ["CUSTOMER", "ORDER", "Line Item"]);
    assert.deepEqual(m.entities[1]!.fields, [
      { name: "ref", type: "string(40)", keys: ["PK"], comment: "Shown to the buyer" },
      { name: "customer_id", type: "int", keys: ["FK", "UK"] },
    ]);
    assert.deepEqual(m.relationships.map((r) => [r.from.cardinality, r.to.cardinality, r.identifying, r.label]), [
      ["onlyOne", "zeroOrMore", true, "places & pays"],
      ["oneOrMore", "zeroOrOne", false, "has"],
    ]);
  });

  it("joins a line to the foreign key named after the other entity, however it is written", async () => {
    for (const [parent, key] of [
      ["CUSTOMER", "customer_id"],
      ["customers", "customerId"],
      ["Category", "category_uuid"],
      ["categories", "fk_category"],
      ["LineItem", "line_item_id"],
      ["CUSTOMER", "billing_customer_id"],
    ] as const) {
      const m = await normalize(`${parent} ||--o{ ORDER : x\n ${parent} {\n int id PK\n }\n ORDER {\n int id PK\n int ${key} FK\n int other_id FK\n }`);
      assert.deepEqual(joins(m), [`${parent}.id - ORDER.${key}`]);
    }
  });

  it("finds the key on whichever side is many, or on either when both are one", async () => {
    const tables = "USER {\n int id PK\n }\n PROFILE {\n int id PK\n int user_id FK\n }";
    assert.deepEqual(joins(await normalize(`PROFILE }o--|| USER : of\n ${tables}`)), ["PROFILE.user_id - USER.id"]);
    assert.deepEqual(joins(await normalize(`PROFILE |o--|| USER : of\n ${tables}`)), ["PROFILE.user_id - USER.id"]);
    assert.deepEqual(joins(await normalize(`USER ||--o| PROFILE : has\n ${tables}`)), ["USER.id - PROFILE.user_id"]);
  });

  it("tells two keys to one entity apart by the relationship's name", async () => {
    const m = await normalize(`
      USER |o--o{ ISSUE : "is assigned"
      USER ||--o{ ISSUE : reports
      USER {
        int id PK
      }
      ISSUE {
        int reporter_id FK
        int assignee_id FK
      }`);
    assert.deepEqual(joins(m), ["USER.id - ISSUE.assignee_id", "USER.id - ISSUE.reporter_id"]);
  });

  it("gives the last key left to the last relationship left, such as a self-reference", async () => {
    const m = await normalize(`
      EMPLOYEE ||--o{ EMPLOYEE : "reports to"
      TEAM ||--o{ EMPLOYEE : has
      TEAM {
        int id PK
      }
      EMPLOYEE {
        int id PK
        int team_id FK
        int boss_id FK
      }`);
    assert.deepEqual(joins(m), ["EMPLOYEE.id - EMPLOYEE.boss_id", "TEAM.id - EMPLOYEE.team_id"]);
  });

  it("joins headers when no key fits, or more than one does", async () => {
    const m = await normalize(`
      USER ||--o{ POST : has
      USER }o--o{ GROUP : in
      TAG ||--o{ POST : marks
      USER {
        int id PK
      }
      GROUP {
        int user_id FK
      }
      POST {
        int first_id FK
        int second_id FK
      }`);
    assert.deepEqual(joins(m), ["USER - POST", "USER - GROUP", "TAG - POST"]);
    // The one key left is named after an entity the relationship doesn't touch.
    const other = await normalize("A ||--o{ B : has\n C ||--o{ A : has\n B {\n int c_id FK\n }");
    assert.equal(joins(other)[0], "A - B");
  });

  it("joins the header of an entity with no key, or a key of several fields", async () => {
    const m = await normalize("A ||--o{ B : has\n A {\n int x PK\n int y PK\n }\n B {\n int a_id FK\n }");
    assert.deepEqual(joins(m), ["A - B.a_id"]);
  });

  it("marks a join table: two or more foreign keys and no key of its own", async () => {
    const m = await normalize(`
      POST ||--o{ POST_TAG : x
      POST_TAG {
        int post_id PK, FK
        int tag_id PK, FK
      }
      POST {
        int id PK
        int author_id FK
        int blog_id FK
      }`);
    assert.deepEqual(m.entities.map((e) => [e.id, e.join, e.tag]), [["POST", false, undefined], ["POST_TAG", true, "JOIN"]]);
  });

  it("applies @arc hints, four focal accents at most, and names the ones it can't place", async () => {
    const m = await normalize(`
      %% @arc title: Tables
      %% @arc node A role=store tag=core sub="read only"
      %% @arc focal-node: B, C, LINE-ITEM, A, D, NOPE
      %% @arc focal-edge: LINE-ITEM->A
      A ||--o{ LINE-ITEM : x
      A ||--o{ B : y
      B ||--o{ C : z
      C ||--o{ D : w`);
    assert.equal(m.title, "Tables");
    assert.deepEqual(m.entities.map((e) => [e.id, e.role]), [["A", "focal"], ["LINE-ITEM", "focal"], ["B", "focal"], ["C", "focal"], ["D", "backend"]]);
    assert.deepEqual([m.entities[0]!.tag, m.entities[0]!.sublabel], ["CORE", "read only"]);
    assert.deepEqual(m.relationships.map((r) => r.focal), [true, false, false, false]);
    assert.deepEqual(m.warnings, [
      "no entity is named NOPE; ignored its @arc hint",
      "only 4 focal entities are drawn; ignored D",
    ]);
  });

  it("uses an alias as the name, and accTitle and accDescr as the title and description", async () => {
    const m = await normalize('accTitle: People\n accDescr: Who works where\n p["Person"] {\n int id PK\n }');
    assert.deepEqual([m.title, m.description, m.entities[0]!.label], ["People", "Who works where", "Person"]);
  });

  it("falls back with a reason, and drops own styles only when forced", async () => {
    const styled = "A ||--o{ B : x\n classDef hot fill:#f00\n class A hot";
    assert.match(await reasonFor(styled), /sets its own styles \(classDef, class on A\)/);
    assert.match((await normalize(styled, { forced: true })).warnings[0]!, /dropped the source's own styles/);
    assert.match(await reasonFor(Array.from({ length: 31 }, (_, i) => `E${i}`).join("\n")), /31 entities \(30 at most\)/);
  });
});
