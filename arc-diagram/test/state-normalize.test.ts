import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import type { FlowchartModel } from "../src/diagrams/flowchart/model.ts";
import type { NormalizeFlowchartOptions } from "../src/diagrams/flowchart/normalize.ts";
import { normalizeStateModel } from "../src/diagrams/state/normalize.ts";
import { CuratedRenderUnsupportedError } from "../src/errors.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";

const normalizing = async (source: string, options: NormalizeFlowchartOptions) => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  assert.equal(prepared.diagramType, "stateDiagram");
  return normalizeStateModel(prepared.model, prepared.annotations, options);
};

const normalize = async (source: string, options: NormalizeFlowchartOptions = {}): Promise<FlowchartModel> =>
  Effect.runPromise(await normalizing(source, options));

/** The fallback reason, or a failed assertion when the source normalizes. */
const fallbackReason = async (source: string, options: NormalizeFlowchartOptions = {}): Promise<string> => {
  const result = await Effect.runPromise((await normalizing(source, options)).pipe(Effect.result));
  assert.equal(result._tag, "Failure", "expected the state diagram to fall back");
  if (result._tag !== "Failure") return "";
  assert.ok(result.failure instanceof CuratedRenderUnsupportedError);
  return result.failure.reason;
};

const node = (model: FlowchartModel, id: string) => {
  const found = model.nodes.find((n) => n.id === id);
  assert.ok(found !== undefined, `state ${id}`);
  return found;
};

/** Each transition as `from>to`, with markers by their shape. */
const transitions = (model: FlowchartModel): ReadonlyArray<string> => {
  const name = (id: string): string => {
    const n = model.nodes.find((m) => m.id === id);
    return n?.shape === "start" || n?.shape === "end" ? n.shape : id;
  };
  return model.edges.filter((e) => e.note === undefined).map((e) => `${name(e.from)}>${name(e.to)}`);
};

describe("state diagram normalizer", () => {
  it("reads both state diagram keywords and every direction", async () => {
    assert.equal((await normalize("stateDiagram-v2\n  A --> B")).direction, "TB");
    assert.equal((await normalize("stateDiagram\n  A --> B")).direction, "TB");
    for (const dir of ["TB", "BT", "LR", "RL"]) {
      const model = await normalize(`stateDiagram-v2\n  direction ${dir}\n  A --> B`);
      assert.equal(model.kind, "state");
      assert.equal(model.direction, dir);
    }
  });

  it("draws markers, bars and choices without text, and states as rounded boxes", async () => {
    const model = await normalize(`stateDiagram-v2
      state split <<fork>>
      state merge <<join>>
      state pick <<choice>>
      [*] --> A
      A --> split
      split --> B
      split --> C
      B --> merge
      C --> merge
      merge --> pick
      pick --> [*]`);
    assert.deepEqual(
      model.nodes.map((n) => [n.label, n.shape]).sort(),
      [["", "bar"], ["", "bar"], ["", "diamond"], ["", "end"], ["", "start"], ["A", "round"], ["B", "round"], ["C", "round"]],
    );
    assert.deepEqual(transitions(model), [
      "start>A", "A>split", "split>B", "split>C", "B>merge", "C>merge", "merge>pick", "pick>end",
    ]);
    assert.ok(model.edges.every((e) => e.headEnd === "arrow" && e.headStart === "none" && e.stroke === "normal"));
  });

  it("names a state by its first description and keeps the rest as details", async () => {
    const model = await normalize(`stateDiagram-v2
      A --> B : go<br/>now
      A : Waiting
      A : for a worker
      A : up to 5 minutes
      state "Long name" as B
      B --> C`);
    assert.equal(node(model, "A").label, "Waiting");
    assert.equal(node(model, "A").sublabel, "for a worker\nup to 5 minutes");
    assert.equal(node(model, "B").label, "Long name");
    assert.equal(node(model, "B").sublabel, undefined);
    assert.equal(node(model, "C").label, "C");
    assert.equal(model.edges[0]!.label, "go · now");
    assert.equal(model.edges[1]!.label, undefined);
  });

  it("makes composite states subgraphs, two levels deep, with their own markers", async () => {
    const model = await normalize(`stateDiagram-v2
      [*] --> Outer
      state "The outer one" as Outer {
        [*] --> Inner
        state Inner {
          [*] --> Deep
        }
      }`);
    assert.deepEqual(model.clusters, [
      { id: "Outer", title: "The outer one", depth: 1 },
      { id: "Inner", title: "Inner", parent: "Outer", depth: 2 },
    ]);
    assert.deepEqual(transitions(model), ["start>Outer", "start>Inner", "start>Deep"]);
    assert.deepEqual(
      model.nodes.map((n) => [n.shape, n.cluster]),
      [["start", undefined], ["start", "Outer"], ["start", "Inner"], ["round", "Inner"]],
    );
  });

  it("keeps parallel regions in order, and drops an empty one", async () => {
    const model = await normalize(`stateDiagram-v2
      state Active {
        [*] --> A
        --
        --
        [*] --> B
      }`);
    assert.equal(model.regions?.length, 2);
    assert.ok(model.regions.every((r) => r.cluster === "Active"));
    assert.equal(node(model, "A").region, model.regions[0]!.id);
    assert.equal(node(model, "B").region, model.regions[1]!.id);
    assert.equal(node(model, "B").cluster, "Active");
  });

  it("draws an empty composite state as a plain one", async () => {
    const model = await normalize("stateDiagram-v2\n  A --> B\n  state B {\n  }");
    assert.deepEqual(model.clusters, []);
    assert.equal(node(model, "B").shape, "round");
  });

  it("makes each note a box tied to its state, one per side", async () => {
    const model = await normalize(`stateDiagram-v2
      state Outer {
        A --> B
      }
      note right of A : first
      note right of A
        second
        third
      end note
      note left of A : other side
      note left of Outer : on a composite`);
    const notes = model.nodes.filter((n) => n.shape === "note");
    assert.deepEqual(notes.map((n) => [n.label, n.cluster]), [
      ["first\nsecond\nthird", "Outer"],
      ["other side", "Outer"],
      ["on a composite", undefined],
    ]);
    assert.deepEqual(
      model.edges.filter((e) => e.note !== undefined).map((e) => [e.from, e.to, e.note, e.stroke, e.headEnd]),
      [
        ["A", notes[0]!.id, "right", "dotted", "none"],
        ["A", notes[1]!.id, "left", "dotted", "none"],
        ["Outer", notes[2]!.id, "left", "dotted", "none"],
      ],
    );
  });

  it("applies role, tag and sublabel hints, and focal states and transitions", async () => {
    const model = await normalize(`stateDiagram-v2
      %% @arc node A role=input tag=api sub="Billing"
      %% @arc focal-node: B
      %% @arc focal-edge: A->B
      A --> B
      B --> C`);
    assert.deepEqual(
      [node(model, "A").role, node(model, "A").tag, node(model, "A").sublabel],
      ["input", "API", "Billing"],
    );
    assert.equal(node(model, "B").role, "focal");
    assert.deepEqual(model.edges.map((e) => e.focal), [true, false]);
  });

  it("takes [*] in a focal-edge comment as the start or end marker", async () => {
    const source = (edge: string) => `stateDiagram-v2
      %% @arc focal-edge: ${edge}
      [*] --> A
      A --> [*]`;
    assert.deepEqual((await normalize(source("[*]->A"))).edges.map((e) => e.focal), [true, false]);
    assert.deepEqual((await normalize(source("A->[*]"))).edges.map((e) => e.focal), [false, true]);
  });

  it("keeps click links and their tooltips", async () => {
    const model = await normalize(`stateDiagram-v2
      A --> B
      click A "https://example.com/a" "Open A"
      click B href "https://example.com/b"`);
    assert.deepEqual([node(model, "A").link, node(model, "A").tooltip], ["https://example.com/a", "Open A"]);
    assert.deepEqual([node(model, "B").link, node(model, "B").tooltip], ["https://example.com/b", undefined]);
  });

  it("titles the diagram from the flag, the comment, the front matter, accTitle, then its states", async () => {
    const plain = "stateDiagram-v2\n  accTitle: From accTitle\n  [*] --> A\n  A --> B";
    const fronted = `---\ntitle: From front matter\n---\n${plain}`;
    const commented = fronted.replace("stateDiagram-v2", "stateDiagram-v2\n  %% @arc title: From a comment");
    assert.equal((await normalize(commented, { title: "From the flag" })).title, "From the flag");
    assert.equal((await normalize(commented)).title, "From a comment");
    assert.equal((await normalize(fronted)).title, "From front matter");
    assert.equal((await normalize(plain)).title, "From accTitle");
    const bare = await normalize("stateDiagram-v2\n  [*] --> A\n  A --> B");
    assert.equal(bare.title, "A → B states");
    assert.equal(bare.description, "State diagram of 2 states and 2 transitions.");
  });

  it("falls back for a source that sets its own styles, unless the curated engine is forced", async () => {
    const styled = "stateDiagram-v2\n  classDef hot fill:#f00\n  A --> B\n  class A hot";
    assert.match(await fallbackReason(styled), /sets its own styles \(classDef, class on A\)/);
    const forced = await normalize(styled, { forced: true });
    assert.deepEqual(transitions(forced), ["A>B"]);
    assert.ok(forced.warnings.some((w) => w.includes("dropped the source's own styles")));
  });

  it("falls back, with the reason, for what the curated renderer does not draw", async () => {
    const cases: ReadonlyArray<readonly [string, RegExp]> = [
      ["direction LR\n A --> C\n state C {\n direction TB\n B --> D\n }", /composite state "C" sets its own direction/],
      ["state A {\n state B {\n state C {\n D --> E\n }\n }\n }", /composite state "C" is nested 3 levels deep/],
      ["state C {\n A --> B\n }\n C --> A", /a transition joins composite state "C" to a state inside it/],
      ["state C {\n A --> B\n }\n B --> C", /a transition joins composite state "C" to a state inside it/],
      ["A --> A\n note left of A : x\n note right of A : y", /state "A" has notes on both sides and a transition to itself/],
      [Array.from({ length: 41 }, (_, i) => `S${i} --> S${i + 1}`).join("\n"), /has 42 states \(40 at most/],
    ];
    for (const [body, want] of cases) assert.match(await fallbackReason(`stateDiagram-v2\n ${body}`), want);
  });

  it("draws a composite whose own direction is the diagram's", async () => {
    const model = await normalize("stateDiagram-v2\n direction LR\n state C {\n direction LR\n A --> B\n }");
    assert.equal(model.direction, "LR");
    assert.equal(model.clusters.length, 1);
  });
});
