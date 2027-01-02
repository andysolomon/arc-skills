import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect, Result } from "effect";
import { MAX_CARDS, type DocumentCard, type DocumentModel } from "../src/diagrams/json/model.ts";
import { normalizeDocument, type NormalizeDocumentOptions } from "../src/diagrams/json/normalize.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";

const attempt = (source: string, options: Partial<NormalizeDocumentOptions> = {}) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const p = yield* prepareMermaid(source);
      const { json: config } = p.prepared.config as { readonly json?: NormalizeDocumentOptions["config"] };
      return yield* Effect.result(normalizeDocument(p.model, p.annotations, { language: p.diagramType.toUpperCase(), config, ...options }));
    }),
  );
const read = async (source: string, options: Partial<NormalizeDocumentOptions> = {}): Promise<DocumentModel> => {
  const result = await attempt(source, options);
  assert.ok(Result.isSuccess(result), Result.isFailure(result) ? result.failure.reason : "");
  return result.success;
};
const reasonOf = async (source: string): Promise<string> => {
  const result = await attempt(source);
  assert.ok(Result.isFailure(result));
  return result.failure.reason;
};
const values = (card: DocumentCard | undefined): Record<string, string> => Object.fromEntries((card?.rows ?? []).map((r) => [r.key ?? "", r.value]));
const named = (model: DocumentModel, id: string): DocumentCard => {
  const card = model.cards.find((c) => c.id === id);
  assert.ok(card !== undefined, `no card ${id} in ${model.cards.map((c) => c.id).join(", ")}`);
  return card;
};

describe("json and yaml normalization", () => {
  it("makes a card of each object and list, and leads to the items of a list of objects directly", async () => {
    const model = await read(`json\n{"id":"o1","who":{"name":"Ada"},"items":[{"a":1},{"b":2}],"tags":["x",["y"]],"none":[],"nil":{}}`);
    assert.deepEqual(model.cards.map((c) => [c.id, c.depth, c.header]), [
      ["$", 0, undefined],
      ["who", 1, "who"],
      ["items[0]", 1, "items[0]"],
      ["items[1]", 1, "items[1]"],
      ["tags", 1, "tags"],
      ["tags[1]", 2, "tags[1]"],
    ]);
    assert.deepEqual(values(model.cards[0]), { id: "o1", who: "{1 key}", items: "[2 items]", tags: "[2 items]", none: "[]", nil: "{}" });
    assert.deepEqual(model.cards[0]!.rows.map((r) => r.children), [[], ["who"], ["items[0]", "items[1]"], ["tags"], [], []]);
  });

  it("keeps a number as written, and quotes a string that reads as something else", async () => {
    const model = await read(`json\n{"n":1.50,"big":12345678901234567890,"s":"1.50","t":"true","e":""," k":" pad","u":"a\\nb\\u0007","ok":true,"nil":null,"v":"1.2.3"}`);
    assert.deepEqual(values(model.cards[0]), {
      n: "1.50", big: "12345678901234567890", s: '"1.50"', t: '"true"', e: '""', '" k"': '" pad"', u: "a\\nb\\u0007", ok: "true", nil: "null", v: "1.2.3",
    });
    assert.deepEqual(model.cards[0]!.rows.map((r) => r.kind), ["number", "number", "string", "string", "string", "string", "string", "boolean", "null", "string"]);
  });

  it("quotes a YAML string that YAML would read as something else without its quotes", async () => {
    const model = await read(`yaml\na: '0xFF'\nb: "TRUE"\nc: '+12'\nd: '.inf'\ne: 'Null'\nf: "{}"\ng: 1_000\nh: v1.2\ni: 0xFF`);
    assert.deepEqual(values(model.cards[0]), { a: '"0xFF"', b: '"TRUE"', c: '"+12"', d: '".inf"', e: '"Null"', f: '"{}"', g: "1_000", h: "v1.2", i: "0xFF" });
  });

  it("shows an empty key, the spaces around a key, and characters that are invisible or turn text around", async () => {
    const source = { "": { x: 1 }, " pad ": "a\u200bb", turned: "abc\u202edef", mark: "\ufeffx", family: "👩‍👩‍👧" };
    const model = await read(`json\n${JSON.stringify(source)}`);
    assert.deepEqual(values(model.cards[0]), { '""': "{1 key}", '" pad "': "a\\u200bb", turned: "abc\\u202edef", mark: '"\\ufeffx"', family: "👩‍👩‍👧" });
    assert.equal(model.cards[1]!.header, '""');
  });

  it("follows hints to keys with spaces, commas, dots and quotes", async () => {
    const source = { "a b": { c: 1 }, "x, y": { z: 2 }, 'q"[1]': 3, "k.v": 4 };
    const hints = String.raw`%% @arc focal-node: ["a b"].c, ["x, y"]
%% @arc node ["a b"] tag="Two words"
%% @arc node ["q\"[1]"] tag=Q
%% @arc node $["k.v"] tag=DOT`;
    const model = await read(`json\n${hints}\n${JSON.stringify(source)}`);
    assert.deepEqual(model.warnings, []);
    assert.deepEqual(model.cards.map((c) => [c.header, c.tag, c.role, c.rows.filter((r) => r.focal).map((r) => r.key)]), [
      [undefined, undefined, "backend", []],
      ["a b", "Two words", "backend", ["c"]],
      ["x, y", undefined, "focal", []],
    ]);
    assert.deepEqual(model.cards[0]!.rows.map((r) => r.note), [undefined, undefined, "Q", "DOT"]);
  });

  it("draws a document that is a single value, or empty", async () => {
    for (const [source, value] of [['json\n"hi"', "hi"], ["json\n42", "42"], ["json\n{}", "{}"], ["yaml\n[]", "[]"]] as const) {
      const model = await read(source);
      assert.deepEqual(model.cards.map((c) => c.rows.map((r) => [r.key, r.value])), [[[undefined, value]]], source);
    }
  });

  it("keeps every value of a key used twice", async () => {
    const model = await read('json\n{"a":{"x":1},"a":{"x":2}}');
    assert.deepEqual(model.cards.map((c) => c.id), ["$", "a", "a@2"]);
  });

  it("names a YAML anchor where its value is, and an alias where it is used", async () => {
    const model = await read(`yaml
base: &b
  a: 1
port: &p 80
list: &l [{x: 1}]
use:
  <<: *b
  port: *p
  all: *l`);
    assert.equal(named(model, "base").tag, "&b");
    assert.deepEqual(model.cards[0]!.rows.map((r) => r.note), [undefined, "&p", "&l", undefined]);
    assert.deepEqual(named(model, "use").rows.map((r) => [r.key, r.value, r.note, r.kind]), [
      ["<<", "*b", undefined, "alias"],
      ["port", "80", "*p", "number"],
      ["all", "*l", undefined, "alias"],
    ]);
  });

  it("keeps the lines of YAML block text and wraps long values", async () => {
    const model = await read(`yaml
run: |
  if a; then
      b
  fi
long: ${"word ".repeat(30)}
hash: ${"f".repeat(120)}`);
    const [run, long, hash] = model.cards[0]!.rows;
    assert.deepEqual(run!.lines, ["if a; then", "    b", "fi"]);
    assert.ok(long!.lines.length > 2 && long!.lines.join(" ") === "word ".repeat(30).trim());
    assert.ok(hash!.lines.length > 2 && hash!.lines.join("") === "f".repeat(120));
    const narrow = await read(`---\nconfig:\n  json:\n    maxValueWidth: 100\n---\njson\n{"a":"${"word ".repeat(6).trim()}"}`);
    assert.equal(narrow.cards[0]!.rows[0]!.lines.length, 2);
  });

  it("keeps the paragraphs of folded YAML text", async () => {
    const model = await read("yaml\na: >\n  one\n  line\n\n  two\nb: >-\n  no end\nc: \"kept\\nas is\"");
    assert.deepEqual(model.cards[0]!.rows.map((r) => r.lines), [["one line", "two"], ["no end"], ["kept\\nas is"]]);
  });

  it("leaves out what is folded, and says so", async () => {
    const model = await read(`json\na@{ view: collapsed }\nitems[1]@{ view: collapsed }\n{"a":{"b":{"c":1}},"items":[{"x":1},{"y":2}]}`);
    assert.deepEqual(model.cards.map((c) => [c.id, c.header, c.rows.length]), [["$", undefined, 2], ["items[0]", "items[0]", 1], ["items[1]", "items[1] …", 0]]);
    assert.equal(model.cards[0]!.rows[0]!.value, "{1 key} …");

    const limited = (open: string) => read(`---\nconfig:\n  json:\n    collapseDepth: 1\n---\njson\n${open}{"a":{"b":{"c":{"d":1}}},"z":{"y":{"x":1}}}`);
    assert.deepEqual((await limited("")).cards.map((c) => c.id), ["$", "a", "z"]);
    assert.deepEqual((await limited("a.b@{ view: expanded }\n")).cards.map((c) => c.id), ["$", "a", "a.b", "a.b.c", "z"]);
  });

  it("draws the source's own fills, strokes and text colors", async () => {
    const model = await read(`json
classDef default stroke:#123456
classDef hot fill:#fff5ad,stroke:rgb(1\\,2\\,3),stroke-width:2px,stroke-dasharray:4 3
class a,n hot
style a color:navy
{"a":{"b":1},"n":1,"m":2}`);
    assert.deepEqual(model.cards[0]!.style, { stroke: "#123456" });
    assert.deepEqual(named(model, "a").style, { fill: "#fff5ad", stroke: "rgb(1,2,3)", strokeWidth: 2, dash: "4,3", color: "#000080" });
    // A value with a card of its own is styled there, not in its row
    assert.deepEqual(model.cards[0]!.rows.map((r) => r.style?.fill), [undefined, "#fff5ad", undefined]);
  });

  it("reads rgb() with or without escaped commas", async () => {
    const model = await read('json\nclassDef k fill:rgb(10,200,30),stroke:rgba(0, 0, 0, 0.5)\nclass a k\nstyle b fill:#eee,color:rgb(1\\,2\\,3)\n{"a":{"x":1},"b":2}');
    assert.deepEqual(named(model, "a").style, { fill: "rgb(10,200,30)", stroke: "rgba(0,0,0,0.5)" });
    assert.deepEqual(model.cards[0]!.rows[1]!.style, { fill: "#eee", color: "rgb(1,2,3)" });
  });

  it("leaves a style it can't draw to Mermaid, unless it is told to draw", async () => {
    const source = "json\nstyle a fill:hsl(1\\,2%\\,3%),stroke:#fff\n{\"a\":1}";
    assert.match(await reasonOf(source), /only Mermaid draws \(fill:hsl\(1,2%,3%\)\)/);
    const forced = await read(source, { forced: true });
    assert.deepEqual(forced.cards[0]!.rows[0]!.style, { stroke: "#fff" });
    assert.match(forced.warnings.join(), /dropped the source's own styles/);
    assert.match((await read('json\nclass a nope\n{"a":1}')).warnings.join(), /no classDef names the class "nope"/);
  });

  it("marks a focal value and the path to it, and warns about hints it can't follow", async () => {
    const model = await read(`json
%% @arc focal-node: a.b.c, $.z
%% @arc node a tag=API
%% @arc node a.b role=store
%% @arc node gone tag=X
%% @arc node z role=store
%% @arc node q sub="more"
%% @arc focal-node: q
{"a":{"b":{"c":1}},"z":2,"q":3}`);
    assert.deepEqual(model.cards.map((c) => [c.id, c.onFocalPath, c.role, c.tag]), [
      ["$", true, "backend", undefined],
      ["a", true, "backend", "API"],
      ["a.b", true, "store", undefined],
    ]);
    assert.deepEqual(model.cards.flatMap((c) => c.rows.filter((r) => r.focal).map((r) => r.id)), ["z", "a.b.c"]);
    assert.deepEqual(model.warnings, [
      "no value has the path gone",
      "z has no card of its own, so only the role focal shows on it",
      "a value has no sublabel; use tag= for q",
      "only 2 focal values are drawn; ignored q",
    ]);
    assert.match((await read('json\n%% @arc focal-node: a.b\na@{ view: collapsed }\n{"a":{"b":1}}')).warnings.join(), /a\.b is in a folded part/);
  });

  it("takes the title, direction and descriptions from the source", async () => {
    const model = await read(`---\ntitle: Order\n---\njson\ndirection BT\naccDescr: An order\n{"a":1}`);
    assert.deepEqual([model.title, model.cards[0]!.header, model.direction, model.description, model.eyebrow], ["Order", "Order", "BT", "An order", "JSON · Arc Diagram"]);
    const plain = await read("yaml\na: 1\nb: 2");
    assert.deepEqual([plain.title, plain.cards[0]!.header, plain.description], ["YAML document", undefined, "YAML document with 2 top-level values: a, b."]);
  });

  it("leaves a document that is too large to Mermaid, and draws it once a part is folded", async () => {
    const list = `{"items":[${Array.from({ length: MAX_CARDS }, (_, i) => `{"i":${i}}`).join(",")}]}`;
    assert.match(await reasonOf(`json\n${list}`), /over 60 objects and lists; fold a part/);
    assert.match(await reasonOf(`json\n[${Array.from({ length: 301 }, (_, i) => i).join(",")}]`), /over 300 values/);
    assert.equal((await read(`json\nitems@{ view: collapsed }\n${list}`)).cards.length, 1);
  });
});
