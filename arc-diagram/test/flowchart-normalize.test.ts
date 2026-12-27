import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import type { FlowchartModel } from "../src/diagrams/flowchart/model.ts";
import {
  normalizeFlowchartModel,
  type NormalizeFlowchartOptions,
} from "../src/diagrams/flowchart/normalize.ts";
import { CuratedRenderUnsupportedError } from "../src/errors.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";

const normalize = async (
  source: string,
  options: NormalizeFlowchartOptions = {},
): Promise<FlowchartModel> => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  assert.equal(prepared.diagramType, "flowchart-v2");
  return Effect.runPromise(normalizeFlowchartModel(prepared.model, prepared.annotations, options));
};

/** The fallback reason, or a failed assertion when the source normalizes. */
const fallbackReason = async (
  source: string,
  options: NormalizeFlowchartOptions = {},
): Promise<string> => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  const result = await Effect.runPromise(
    normalizeFlowchartModel(prepared.model, prepared.annotations, options).pipe(Effect.result),
  );
  assert.equal(result._tag, "Failure", "expected the flowchart to fall back");
  if (result._tag !== "Failure") return "";
  assert.ok(result.failure instanceof CuratedRenderUnsupportedError);
  return result.failure.reason;
};

const node = (model: FlowchartModel, id: string) => {
  const found = model.nodes.find((n) => n.id === id);
  assert.ok(found !== undefined, `node ${id}`);
  return found;
};

describe("flowchart normalizer", () => {
  it("reads both graph and flowchart keywords and every direction", async () => {
    for (const [keyword, dir, want] of [
      ["graph", "TD", "TB"],
      ["flowchart", "TB", "TB"],
      ["flowchart", "BT", "BT"],
      ["flowchart", "LR", "LR"],
      ["graph", "RL", "RL"],
    ] as const) {
      const model = await normalize(`${keyword} ${dir}\n  A --> B`);
      assert.equal(model.direction, want, `${keyword} ${dir}`);
    }
  });

  it("maps each supported shape, including the @{ shape } aliases", async () => {
    const model = await normalize(`flowchart TD
      A[box] --> B(round) --> C([stadium]) --> D{diamond} --> E((circle))
      E --> F(((double))) --> G[(db)] --> H[[sub]] --> I{{hex}} --> J
      J --> K@{ shape: rect, label: "r" } --> L@{ shape: rounded } --> M@{ shape: diam }`);
    const shapes = Object.fromEntries(model.nodes.map((n) => [n.id, n.shape]));
    assert.deepEqual(shapes, {
      A: "rect",
      B: "round",
      C: "stadium",
      D: "diamond",
      E: "circle",
      F: "doublecircle",
      G: "cylinder",
      H: "subroutine",
      I: "hexagon",
      J: "rect",
      K: "rect",
      L: "round",
      M: "diamond",
    });
  });

  it("splits <br/> into a label and a sublabel, and decodes entities", async () => {
    const model = await normalize(`flowchart TD
      A[arc-planning-work<br/>plan an existing item<br/>docs/ plan + progress files]
      B["Fish <b>&amp;</b> chips #9829; #59; #amp;lt;x#amp;gt;"]
      A --> B`);
    assert.equal(node(model, "A").label, "arc-planning-work");
    assert.equal(node(model, "A").sublabel, "plan an existing item\ndocs/ plan + progress files");
    assert.equal(node(model, "B").label, "Fish & chips ♥ ; &lt;x&gt;");
    assert.equal(node(model, "B").sublabel, undefined);
  });

  it("keeps every <br/> line of a decision in its name", async () => {
    const model = await normalize(`flowchart TD
      Q{Will you repeat<br/>it >3 times?}
      A([One-off<br/>keep manual])
      Q --> A`);
    assert.equal(node(model, "Q").label, "Will you repeat\nit >3 times?");
    assert.equal(node(model, "Q").sublabel, undefined);
    assert.equal(node(model, "A").label, "One-off");
    assert.equal(node(model, "A").sublabel, "keep manual");
    assert.equal(model.title, "Will you repeat it >3 times? → One-off flow");
  });

  it("reads heads, strokes, labels and length from each edge type", async () => {
    const model = await normalize(`flowchart LR
      A --> B
      A --- C
      A --o D
      A --x E
      A <--> F
      A o--o G
      A x--x H
      A -.-> B
      A ==> C
      A ~~~ D
      A ---->|far| E`);
    const summary = model.edges.map((e) => [e.to, e.headStart, e.headEnd, e.stroke, e.minlen, e.label]);
    assert.deepEqual(summary, [
      ["B", "none", "arrow", "normal", 1, undefined],
      ["C", "none", "none", "normal", 1, undefined],
      ["D", "none", "circle", "normal", 1, undefined],
      ["E", "none", "cross", "normal", 1, undefined],
      ["F", "arrow", "arrow", "normal", 1, undefined],
      ["G", "circle", "circle", "normal", 1, undefined],
      ["H", "cross", "cross", "normal", 1, undefined],
      ["B", "none", "arrow", "dotted", 1, undefined],
      ["C", "none", "arrow", "thick", 1, undefined],
      ["D", "none", "none", "invisible", 1, undefined],
      ["E", "none", "arrow", "normal", 3, "far"],
    ]);
    assert.deepEqual(model.edges.map((e) => e.index), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("places nodes in their innermost subgraph, parents listed first", async () => {
    const model = await normalize(`flowchart TD
      subgraph outer [Outer stage]
        subgraph inner [Inner]
          B
        end
        C
      end
      A --> B --> C`);
    assert.deepEqual(model.clusters, [
      { id: "outer", title: "Outer stage", depth: 1 },
      { id: "inner", title: "Inner", parent: "outer", depth: 2 },
    ]);
    assert.equal(node(model, "A").cluster, undefined);
    assert.equal(node(model, "B").cluster, "inner");
    assert.equal(node(model, "C").cluster, "outer");
  });

  it("applies node hints and caps focal nodes at two and focal edges at four", async () => {
    const model = await normalize(`flowchart TD
      %% @arc node A role=input tag=app sub="Web client"
      %% @arc node B role=focal
      %% @arc focal-node: C, D, E, F
      %% @arc focal-edge: A->B, B-->C, C->D, D-->E, E-->F
      A --> B --> C --> D
      E[(Orders)]
      D --> E
      F[Finish]
      E --> F`);
    assert.equal(node(model, "A").role, "input");
    assert.equal(node(model, "A").tag, "APP");
    assert.equal(node(model, "A").sublabel, "Web client");
    assert.deepEqual(
      model.nodes.filter((n) => n.role === "focal").map((n) => n.id),
      ["B", "C"],
    );
    assert.equal(node(model, "D").role, "backend");
    assert.equal(node(model, "E").role, "store");
    assert.equal(node(model, "E").tag, "DB");
    assert.equal(node(model, "F").role, "backend");
    assert.deepEqual(
      model.edges.filter((e) => e.focal).map((e) => `${e.from}->${e.to}`),
      ["A->B", "B->C", "C->D", "D->E"],
    );
    assert.equal(model.warnings.length, 4);
  });

  it("keeps click links and tooltips, and takes the title from accTitle", async () => {
    const model = await normalize(`flowchart LR
      accTitle: Checkout flow
      accDescr: How an order is paid
      A --> B
      click B href "https://example.com/b" "Open B"`);
    assert.equal(model.title, "Checkout flow");
    assert.equal(model.description, "How an order is paid");
    assert.equal(node(model, "B").link, "https://example.com/b");
    assert.equal(node(model, "B").tooltip, "Open B");
  });

  it("falls back on what the curated view does not draw", async () => {
    const cases: ReadonlyArray<readonly [string, RegExp]> = [
      ["flowchart TD\n  A[/lean/] --> B", /"lean_right" shape/],
      ['flowchart TD\n  A["`**md**`"] --> B', /markdown label/],
      ["flowchart TD\n  subgraph S\n    direction LR\n    A\n  end\n  A --> B", /own direction/],
      ["flowchart TD\n  subgraph S\n    A\n  end\n  B --> S", /connects to subgraph "S"/],
      [
        "flowchart TD\n  subgraph a\n    subgraph b\n      subgraph c\n        X\n      end\n    end\n  end\n  X --> Y",
        /nested 3 levels/,
      ],
      [
        `flowchart TD\n${Array.from({ length: 41 }, (_, i) => `  N${i} --> N${i + 1}`).join("\n")}`,
        /42 nodes \(40 at most\)/,
      ],
    ];
    for (const [source, reason] of cases) {
      assert.match(await fallbackReason(source), reason);
    }
  });

  it("falls back when the source sets its own styles, unless forced", async () => {
    const styled = [
      ["  style A fill:#f00", /style A/],
      ["  classDef hot fill:#f00\n  class A hot", /classDef, class on A/],
      ["  linkStyle 0 stroke:#f00", /linkStyle 0/],
      ["  linkStyle default stroke:#f00", /linkStyle default/],
    ] as const;
    for (const [line, what] of styled) {
      const source = `flowchart TD\n  A --> B\n${line}`;
      const reason = await fallbackReason(source);
      assert.match(reason, what);
      assert.match(reason, /--engine curated/);
      const forced = await normalize(source, { forced: true });
      assert.match(forced.warnings.join("\n"), /dropped the source's own styles/);
    }
  });
});
