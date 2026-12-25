import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import { normalizeClassModel } from "../src/diagrams/class/normalize.ts";
import type { FlowEdge, FlowchartModel } from "../src/diagrams/flowchart/model.ts";
import type { NormalizeFlowchartOptions } from "../src/diagrams/flowchart/normalize.ts";
import { CuratedRenderUnsupportedError } from "../src/errors.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";

const normalizing = async (source: string, options: NormalizeFlowchartOptions) => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  assert.equal(prepared.diagramType, "classDiagram");
  return normalizeClassModel(prepared.model, prepared.annotations, options);
};

const normalize = async (source: string, options: NormalizeFlowchartOptions = {}): Promise<FlowchartModel> =>
  Effect.runPromise(await normalizing(source, options));

/** The fallback reason, or a failed assertion when the source normalizes. */
const fallbackReason = async (source: string, options: NormalizeFlowchartOptions = {}): Promise<string> => {
  const result = await Effect.runPromise((await normalizing(source, options)).pipe(Effect.result));
  assert.equal(result._tag, "Failure", "expected the class diagram to fall back");
  if (result._tag !== "Failure") return "";
  assert.ok(result.failure instanceof CuratedRenderUnsupportedError);
  return result.failure.reason;
};

const node = (model: FlowchartModel, id: string) => {
  const found = model.nodes.find((n) => n.id === id);
  assert.ok(found !== undefined, `class ${id}`);
  return found;
};

/** A relation as `from mark-line-mark to`, the marks by name. */
const drawn = (e: FlowEdge): string => `${e.from} ${e.headStart}-${e.stroke}-${e.headEnd} ${e.to}`;

describe("class diagram normalization", () => {
  it("makes a card of each class, with its members in two sections", async () => {
    const model = await normalize(`classDiagram
      class Shape {
        +String name
        #sides: int
        -cache
        +area() float
        +draw(Canvas c) void
      }`);
    assert.equal(model.kind, "class");
    const shape = node(model, "Shape");
    assert.equal(shape.shape, "card");
    assert.deepEqual(
      shape.card?.attributes.map((m) => [m.visibility, m.name, m.type]),
      [["+", "name", "String"], ["#", "sides", "int"], ["-", "cache", undefined]],
    );
    assert.deepEqual(
      shape.card?.methods.map((m) => [m.visibility, m.name, m.type]),
      [["+", "area()", "float"], ["+", "draw(Canvas c)", "void"]],
    );
  });

  it("reads members written after the class, and one with no mark of who can see it", async () => {
    const model = await normalize(`classDiagram
      class Duck
      Duck : +int age
      Duck : quack()`);
    const duck = node(model, "Duck");
    assert.deepEqual(duck.card?.attributes.map((m) => [m.visibility, m.name, m.type]), [["+", "age", "int"]]);
    assert.deepEqual(duck.card?.methods.map((m) => [m.visibility, m.name, m.type]), [[undefined, "quack()", undefined]]);
  });

  it("marks static and abstract members, and an abstract class or interface", async () => {
    const model = await normalize(`classDiagram
      class Shape {
        <<abstract>>
        +int count$
        +area()* float
        +of(int n)$ Shape
      }
      class Drawable {
        <<interface>>
        +draw() void
      }
      class Colour {
        <<enumeration>>
        RED
      }`);
    const shape = node(model, "Shape");
    assert.equal(shape.tag, "ABSTRACT");
    assert.equal(shape.card?.isAbstract, true);
    assert.deepEqual(shape.card?.attributes.map((m) => m.isStatic), [true]);
    assert.deepEqual(shape.card?.methods.map((m) => [m.isAbstract, m.isStatic]), [[true, false], [false, true]]);
    assert.equal(node(model, "Drawable").tag, "INTERFACE");
    assert.equal(node(model, "Drawable").card?.isAbstract, true);
    assert.equal(node(model, "Colour").tag, "ENUMERATION");
    assert.equal(node(model, "Colour").card?.isAbstract, false);
  });

  it("writes a generic type in angle brackets, and uses a class's label for its name", async () => {
    const model = await normalize(`classDiagram
      class Box~T~ {
        +List~T~ items
        +first() Optional~T~
      }
      class Repo["Shape repository"]`);
    const box = node(model, "Box");
    assert.equal(box.label, "Box<T>");
    assert.deepEqual(box.card?.attributes.map((m) => [m.name, m.type]), [["items", "List<T>"]]);
    assert.deepEqual(box.card?.methods.map((m) => m.type), ["Optional<T>"]);
    assert.equal(node(model, "Repo").label, "Shape repository");
  });

  it("nests generic types, and sets ones side by side apart", async () => {
    const model = await normalize(`classDiagram
      class Cache {
        +Map~String, List~int~~ byKey
        +pair(Pair~int~ a, Pair~String~ b) Map~String, List~Pair~int~~~
        ~touch() void
      }`);
    const { attributes, methods } = node(model, "Cache").card!;
    assert.deepEqual(attributes.map((m) => [m.name, m.type]), [["byKey", "Map<String, List<int>>"]]);
    assert.deepEqual(methods.map((m) => [m.visibility, m.name, m.type]), [
      ["+", "pair(Pair<int> a, Pair<String> b)", "Map<String, List<Pair<int>>>"],
      ["~", "touch()", "void"],
    ]);
  });

  it("gives each kind of relation its mark and line", async () => {
    const model = await normalize(`classDiagram
      A <|-- B
      A <|.. C
      A *-- D
      A o-- E
      A --> F
      A ..> G
      A -- H
      A .. I`);
    assert.deepEqual(model.edges.map(drawn), [
      "A triangle-normal-none B",
      "A triangle-dotted-none C",
      "A diamond-normal-none D",
      "A diamondHollow-normal-none E",
      "A none-normal-open F",
      "A none-dotted-open G",
      "A none-normal-none H",
      "A none-dotted-none I",
    ]);
  });

  it("draws the class another is a kind of, or a part of, first, whichever way round it is written", async () => {
    const model = await normalize(`classDiagram
      Dog --|> Animal
      Wheel --* Car
      Book --o Shelf
      Cache <-- Repo
      Plugin <.. App`);
    assert.deepEqual(model.edges.map(drawn), [
      "Animal triangle-normal-none Dog",
      "Car diamond-normal-none Wheel",
      "Shelf diamondHollow-normal-none Book",
      "Repo none-normal-open Cache",
      "App none-dotted-open Plugin",
    ]);
  });

  it("keeps the numbers with their ends when a relation is turned round", async () => {
    const model = await normalize(`classDiagram
      Order "1" *-- "1..*" Line : holds
      Wheel "4" --* "1" Car
      Customer "1" <-- "0..*" Order`);
    assert.deepEqual(
      model.edges.map((e) => [e.from, e.startLabel, e.to, e.endLabel, e.label]),
      [
        ["Order", "1", "Line", "1..*", "holds"],
        ["Car", "1", "Wheel", "4", undefined],
        ["Order", "0..*", "Customer", "1", undefined],
      ],
    );
  });

  it("leaves a relation with a mark at both ends as written", async () => {
    const model = await normalize(`classDiagram
      A <|--|> B
      C *--o D`);
    assert.deepEqual(model.edges.map(drawn), ["A triangle-normal-triangle B", "C diamond-normal-diamondHollow D"]);
  });

  it("makes a group of each namespace, with its classes in it", async () => {
    const model = await normalize(`classDiagram
      namespace Billing {
        class Invoice
        class Payment
      }
      class Customer
      Customer --> Invoice`);
    assert.deepEqual(model.clusters.map((c) => [c.id, c.title, c.depth]), [["Billing", "Billing", 1]]);
    assert.equal(node(model, "Invoice").cluster, "Billing");
    assert.equal(node(model, "Customer").cluster, undefined);
  });

  it("puts the notes about one class in one box beside it", async () => {
    const model = await normalize(`classDiagram
      class Shape
      note for Shape "The base"
      note for Shape "of everything"`);
    const notes = model.nodes.filter((n) => n.shape === "note");
    assert.deepEqual(notes.map((n) => n.label), ["The base\nof everything"]);
    const line = model.edges.find((e) => e.note !== undefined);
    assert.deepEqual([line?.from, line?.to, line?.stroke], ["Shape", notes[0]!.id, "dotted"]);
  });

  it("takes the direction, the title and the description from the source", async () => {
    const model = await normalize(`---
title: Shapes
---
classDiagram
      direction LR
      accDescr: What a shape is
      class Shape`);
    assert.deepEqual([model.direction, model.title, model.description], ["LR", "Shapes", "What a shape is"]);
    const plain = await normalize("classDiagram\n  A <|-- B\n  class C");
    assert.deepEqual([plain.direction, plain.title], ["TB", "A · B · C classes"]);
    assert.equal(plain.description, "Class diagram of 3 classes and 1 relation.");
  });

  it("accents the classes and relations the comments ask for, two of each at most", async () => {
    const model = await normalize(`classDiagram
      %% @arc focal-node: Shape
      %% @arc focal-edge: Circle->Shape
      Circle --|> Shape
      Square --|> Shape`);
    assert.equal(node(model, "Shape").role, "focal");
    assert.equal(node(model, "Circle").role, "backend");
    assert.deepEqual(model.edges.map((e) => e.focal), [true, false]);
  });

  it("carries a class's link and tooltip", async () => {
    const model = await normalize(`classDiagram
      class Shape
      click Shape href "https://example.com/shape" "The base class"`);
    assert.equal(node(model, "Shape").link, "https://example.com/shape");
    assert.equal(node(model, "Shape").tooltip, "The base class");
  });

  it("falls back for what it does not draw, and says why", async () => {
    assert.match(await fallbackReason("classDiagram\n  class A\n  bar ()-- A"), /lollipop/);
    assert.match(await fallbackReason('classDiagram\n  class A\n  note "about nothing"'), /not about any class/);
    assert.match(await fallbackReason("classDiagram\n  class A\n  style A fill:#f9f"), /sets its own styles \(style A\)/);
    assert.match(await fallbackReason("classDiagram\n  class A:::hot\n  classDef hot fill:#f00"), /sets its own styles/);
    const many = Array.from({ length: 41 }, (_, i) => `  class C${i}`).join("\n");
    assert.match(await fallbackReason(`classDiagram\n${many}`), /41 classes \(40 at most\)/);
  });

  it("draws a styled source curated when told to, and says what it dropped", async () => {
    const model = await normalize("classDiagram\n  class A\n  style A fill:#f9f", { forced: true });
    assert.deepEqual(model.warnings, ["dropped the source's own styles: style A"]);
  });
});
