import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { Effect } from "effect";
import { CURATED_RENDERERS } from "../src/diagrams/registry.ts";
import { selectorOf } from "../src/diagrams/shared/parts.ts";
import { renderDiagram } from "../src/pipeline.ts";
import { decodeXml } from "./drawio-cells.ts";

/**
 * The parts list is worked out from the layout, apart from the drawing. These tests hold the two
 * together: each part's selector finds its elements in the SVG, its box is where they are drawn,
 * and nothing that is drawn as a node or a line is left out.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// Extensions installed on this machine stay out of the test.
process.env["XDG_CONFIG_HOME"] = join(root, "test/no-config");
const examples = readdirSync(join(root, "examples")).filter((f) => f.endsWith(".mmd"));

const SOURCES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(examples.map((f) => [f, readFileSync(join(root, "examples", f), "utf8")])),
  "every flowchart shape, nested subgraphs, hidden and two-headed lines": `flowchart TB
    subgraph outer [Outer]
      subgraph inner [Inner]
        A[rect] --> B(round)
      end
      B <--> C([stadium])
    end
    C --> D{choice?}
    D -->|yes| E((circle))
    D -->|no| F(((double)))
    E ~~~ F
    E --> G[(store)]
    F --> H[[sub]]
    G --> I{{hex}}
    I --> I`,
  "composite states, a note, a fork and a self transition": `stateDiagram-v2
    [*] --> Idle
    Idle --> Busy: start
    state Busy {
      [*] --> Read
      Read --> Read: retry
      Read --> [*]
    }
    note right of Idle: waits here
    state fork <<fork>>
    Busy --> fork
    fork --> P
    fork --> Q
    P --> [*]`,
  "classes with numbers, a namespace and a link to itself": `classDiagram
    namespace Billing {
      class Invoice { +id: string }
      class Line
    }
    class Customer
    Customer "1" --> "0..*" Invoice : owns
    Invoice "1" *-- "1..*" Line
    Customer --> Customer : refers
    note for Line "one product"`,
  "entities with a self-reference and a dashed line": `erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER }|..|{ PRODUCT : lists
    EMPLOYEE |o--o{ EMPLOYEE : manages`,
  "messages to itself, both ways and in a fragment": `sequenceDiagram
    participant A as Alice
    participant B
    A->>B: hello
    B->>B: think it over
    alt fine
      B-->>A: ok
    else
      B--xA: no
    end
    A<<->>B: a much longer label than the gap between them needs
    Note over A,B: done`,
  "gantt with sections, statuses, milestones, vertical marker and dependencies": `gantt
    %% @arc today: 2026-04-06
    dateFormat YYYY-MM-DD
    axisFormat %b %d
    excludes weekends
    section Plan
    Spec :done, s1, 2026-04-01, 3d
    Sign-off :milestone, m1, after s1, 0d
    section Build
    API :crit, active, b1, after m1, 4d
    Freeze :vert, v1, 2026-04-09, 0d
    QA :b2, after b1, 2d`,
  "treeView with icons, highlight, tags, descriptions and unicode": `---
config:
  treeView:
    showIcons: true
    extensionIcons:
      .tsx: logos:react
      .ts: logos:typescript-icon
---
treeView
    %% @arc node src/index.ts tag=BOOT
    "src/"
      "App.tsx" :::highlight ## main component
      "index.ts" ## entry point
      "styles.css" icon()
    "🚀 launch/"
      "config.yaml"`,
  "json with a focal value, a folded item and odd keys": `json
    %% @arc focal-node: items[0]
    direction TB
    items[1]@{ view: collapsed }
    {"items":[{"a":1},{"b":2}],"a \\"b\\" \\\\ c":{"x":null},"dup":{"n":1},"dup":{"n":2}}`,
  "yaml with an alias": `yaml
base: &base
  a: 1
use:
  <<: *base
  list: [1, [2, 3]]`,
};

const draw = (source: string) =>
  Effect.runPromise(renderDiagram(source, { theme: "arc", mode: "light", fonts: "system", engine: "curated", formats: ["svg", "parts.json"] }));

interface Element { readonly start: number; readonly xml: string }

/** The whole elements one of a selector's attribute tests finds. */
const matching = (svg: string, test: string): ReadonlyArray<Element> => {
  const found = [...svg.matchAll(/<(\w+)([^>]*)>/g)].filter((m) =>
    [...m[2]!.matchAll(/ ([\w-]+)="([^"]*)"/g)].some((a) => selectorOf(decodeXml(a[2]!), a[1]!) === test),
  );
  return found.map((m) => {
    const tags = new RegExp(`<(/?)${m[1]}\\b`, "g");
    tags.lastIndex = m.index;
    let depth = 0;
    for (let t = tags.exec(svg); t !== null; t = tags.exec(svg)) {
      depth += t[1] === "/" ? -1 : 1;
      if (depth === 0) return { start: m.index, xml: svg.slice(m.index, svg.indexOf(">", t.index) + 1) };
    }
    throw new Error(`unclosed <${m[1]}>`);
  });
};
const select = (svg: string, selector: string) => selector.split(/(?<=\]),(?=\[)/).flatMap((test) => matching(svg, test));

/** Where the shapes in some elements are drawn. Text and arrowheads are left out. */
const drawnBox = (elements: ReadonlyArray<Element>, width: number, height: number) => {
  const shapes = elements.map((e) => e.xml).join("").replace(/<text[\s\S]*?<\/text>/g, "").replace(/ marker-(start|end)="[^"]*"/g, "");
  const box = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${shapes}</svg>`, { font: { loadSystemFonts: false } }).getBBox();
  assert.ok(box !== undefined);
  return box;
};

describe("a drawing's parts", () => {
  it("are tried on every curated type", async () => {
    // A renderer can be registered under more than one of Mermaid's names for its type.
    const tried = new Set<unknown>();
    for (const f of examples) {
      const out = await draw(SOURCES[f]!);
      if (out.parts !== undefined) tried.add(CURATED_RENDERERS.get(out.diagramType));
    }
    assert.deepEqual([...CURATED_RENDERERS].filter(([, r]) => !tried.has(r)).map(([type]) => type), [], "these types need an example in examples/");
  });

  for (const [name, source] of Object.entries(SOURCES)) {
    it(`are where they are drawn: ${name}`, async () => {
      const { svg, parts, width, height, engine, fallbackReason } = await draw(source);
      assert.ok(parts !== undefined, `${engine}: ${fallbackReason}`);
      const ids = new Set(parts.nodes.map((n) => n.id));
      assert.equal(ids.size, parts.nodes.length, "two nodes share an id");
      assert.ok(parts.edges.length > 0);

      const seen = new Set<number>();
      for (const part of [...parts.nodes, ...parts.edges]) {
        const what = "id" in part ? `node ${part.id}` : `edge ${part.index}`;
        const elements = select(svg, part.selector);
        assert.ok(elements.length > 0, `${what}: ${part.selector} finds nothing`);
        for (const e of elements) seen.add(e.start);
        const { box } = part;
        const drawn = drawnBox(elements, width, height);
        const slack = 1.5; // half of a thick line, and rounding
        const sides = [
          [box.x, drawn.x],
          [box.y, drawn.y],
          [-(box.x + box.width), -(drawn.x + drawn.width)],
          [-(box.y + box.height), -(drawn.y + drawn.height)],
        ] as const;
        // A line's box also goes around the numbers at its ends, which are only text, and the
        // stretch of an entity line that the first line at its key draws.
        const marks = elements.flatMap((e) => e.xml.match(/data-cardinality=/g) ?? []).length;
        const exact = !part.selector.includes("data-edge-end") && !(part.selector.includes("data-relationship") && marks < 2);
        for (const [listed, real] of sides) {
          assert.ok(listed <= real + slack && (!exact || listed >= real - slack), `${what}: listed ${JSON.stringify(box)}, drawn ${JSON.stringify([drawn.x, drawn.y, drawn.width, drawn.height])}`);
        }
      }
      for (const n of parts.nodes) if (n.parent !== undefined) assert.equal(parts.nodes.find((p) => p.id === n.parent)?.kind, "group");
      for (const e of parts.edges) assert.ok(ids.has(e.from) && ids.has(e.to), `edge ${e.index} joins ${e.from} and ${e.to}`);

      const marked = [...svg.matchAll(/<\w+[^>]* data-(?:node-id|cluster-id|cluster-title|entity-id|actor-id|edge-index|edge-label|edge-end|relationship-index|relationship-label|message-line|message-index|gantt-task-id|gantt-section-id|gantt-dep-index|tree-node-id|tree-edge-index)="[^>]*>/g)];
      assert.deepEqual(marked.filter((m) => !seen.has(m.index)).map((m) => m[0]), [], "drawn, and in no part");
    });
  }

  it("escape an id that would end the selector's string", () => {
    assert.equal(selectorOf('a"b\\c', "data-node-id"), '[data-node-id="a\\"b\\\\c"]');
  });

  it("are written by the CLI, and are said to be missing when Mermaid draws", () => {
    const dir = mkdtempSync(join(tmpdir(), "arc-parts-"));
    const run = (input: string, name: string) =>
      execFileSync(process.execPath, [join(root, "src/cli.ts"), "render", "-", "--out-dir", dir, "--name", name, "--formats", "svg,parts"], { input, encoding: "utf8" });
    try {
      run(SOURCES["order-states.mmd"]!, "order");
      const file = JSON.parse(readFileSync(join(dir, "order.parts.json"), "utf8"));
      assert.equal(file.layout, "graph");
      assert.match(file.colors.accent, /^#/);
      assert.ok(file.nodes.some((n: { readonly kind: string }) => n.kind === "start"));
      assert.match(run("gitGraph\n  commit\n  commit", "git"), /\[parts\.json\] not written/);
      assert.ok(!readdirSync(dir).includes("git.parts.json"));
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
