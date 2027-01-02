/** A flowchart drawn as a before/after comparison, and the names a source gives its legend. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import fc from "fast-check";
import { layoutComparison } from "../src/diagrams/flowchart/compare.ts";
import type { FlowchartLayout } from "../src/diagrams/flowchart/layout.ts";
import type { FlowchartModel } from "../src/diagrams/flowchart/model.ts";
import { normalizeFlowchartModel } from "../src/diagrams/flowchart/normalize.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";
import { renderDiagram } from "../src/pipeline.ts";
import { ancestors, contains, describeRect, drawn, isHorizontal, isVertical, outlineDistance, overlaps, segmentCrosses, segmentsOf } from "./flow-geometry.ts";

const RUNS = Number(process.env["FC_RUNS"] ?? 1000);
const SEED = Number(process.env["FC_SEED"] ?? 20261226);
const params = { numRuns: RUNS, seed: SEED, includeErrorInReport: true };

const modelOf = async (source: string): Promise<FlowchartModel> => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  return Effect.runPromise(normalizeFlowchartModel(prepared.model, prepared.annotations));
};
const layoutOf = (model: FlowchartModel): Promise<FlowchartLayout> => Effect.runPromise(layoutComparison(model));
const render = (source: string, formats: ReadonlyArray<"svg" | "ascii"> = ["svg"]) => Effect.runPromise(renderDiagram(source, { formats, theme: "arc", mode: "light" }));

const UPLOADS = (dir = "TB") => `flowchart ${dir}
  %% @arc compare: before->after
  %% @arc match: BS3=AR2
  subgraph before [Before]
    BWeb([Browser]) -->|upload| BApi[API<br/>resizes]
    BApi -->|both sizes| BS3[(S3)]
    BApi --> BLog[Old log]
  end
  subgraph after [After]
    AWeb([Browser]) -->|upload| AApi[API<br/>accepts]
    AApi -->|original| AR2[(R2)]
    AApi -.->|job| AQueue[Queue]
  end`;

describe("before/after comparison", () => {
  it("marks what was added, changed and removed, and pairs renamed parts the source matches", async () => {
    const model = await modelOf(UPLOADS());
    const changes = Object.fromEntries(model.nodes.map((n) => [n.id, n.change]));
    assert.deepEqual(changes, { BWeb: "same", BApi: "same", BS3: "removed", BLog: "removed", AWeb: "same", AApi: "changed", AR2: "changed", AQueue: "added" });
    const tags = Object.fromEntries(model.nodes.map((n) => [n.id, n.tag]));
    assert.equal(tags["AQueue"], "NEW");
    assert.equal(tags["AR2"], "CHANGED · DB");
    assert.equal(tags["BLog"], "REMOVED");
    assert.equal(tags["BS3"], "REPLACED · DB");
    assert.equal(tags["BApi"], undefined);
    assert.deepEqual(model.edges.map((e) => e.change), ["same", "same", "removed", "same", "changed", "added"]);
    assert.match(model.description, / Added: Queue\. Changed: API\. Replaced: S3 by R2\. Removed: Old log\.$/);
    assert.deepEqual(model.warnings, []);
  });

  it("lines the pairs up in rows beside each other, or in columns when the flow runs across", async () => {
    for (const [dir, axis, other] of [["TB", "y", "x"], ["BT", "y", "x"], ["LR", "x", "y"], ["RL", "x", "y"]] as const) {
      // Without the old log, so that the two sides fit a page.
      const layout = await layoutOf(await modelOf(UPLOADS(dir).replace("    BApi --> BLog[Old log]\n", "")));
      const at = (id: string) => layout.nodes.find((n) => n.node.id === id)!;
      for (const [b, a] of [["BWeb", "AWeb"], ["BApi", "AApi"], ["BS3", "AR2"]] as const) {
        assert.equal(at(b)[axis], at(a)[axis], `${dir}: ${b} and ${a}`);
        assert.ok(at(b)[other] < at(a)[other], `${dir}: ${b} comes before ${a}`);
        assert.equal(at(b).width, at(a).width);
        assert.equal(at(b).height, at(a).height);
      }
    }
  });

  it("sets sides too wide for a page one above the other, in line", async () => {
    const wide = (id: string, more: string) => `subgraph ${id}\n ${id}A[Gateway] -->|a label that needs its room| ${id}B[Orders]\n ${id}A -->|another one as long as that| ${id}C[Payments]\n${more} end`;
    const layout = await layoutOf(await modelOf(`flowchart TB\n %% @arc compare: b->a\n ${wide("b", "")}\n ${wide("a", " aA -->|and one more of them| aD[Mail]\n")}`));
    const at = (id: string) => layout.nodes.find((n) => n.node.id === id)!;
    for (const k of ["A", "B", "C"]) {
      assert.equal(at(`b${k}`).cx, at(`a${k}`).cx);
      assert.ok(at(`b${k}`).y < at(`a${k}`).y);
    }
  });

  it("says a part went to another group, and keeps the group both sides share in one place", async () => {
    const model = await modelOf(`flowchart TB
      %% @arc compare: b->a
      subgraph b [Before]
        subgraph bh [Host]
          b1[API] --> b2[(Store)]
        end
        subgraph bo [Old rack]
          b3[Job]
        end
      end
      subgraph a [After]
        subgraph ah [Host]
          a1[API] --> a2[(Store)]
          a3[Job]
        end
      end`);
    assert.equal(model.nodes.find((n) => n.id === "a3")!.change, "moved");
    const layout = await layoutOf(model);
    const group = (id: string) => layout.clusters.find((c) => c.cluster.id === id)!;
    // Too wide to go beside each other, so it is in the same columns.
    assert.equal(group("bh").x, group("ah").x);
    assert.equal(group("bh").width, group("ah").width);
  });

  it("draws an ordinary flowchart, and says why, when the sides aren't two separate groups", async () => {
    for (const [source, why] of [
      ["flowchart TB\n %% @arc compare: b->x\n subgraph b\n A\n end\n subgraph a\n B\n end", /two top-level subgraphs/],
      ["flowchart TB\n %% @arc compare: b->a\n subgraph b\n A\n end\n subgraph a\n B\n end\n C", /"C" is on neither side/],
      ["flowchart TB\n %% @arc compare: b->a\n subgraph b\n A\n end\n subgraph a\n B\n end\n A --> B", /from one side to the other/],
    ] as const) {
      const model = await modelOf(source);
      assert.equal(model.comparison, undefined);
      assert.ok(model.warnings.some((w) => why.test(w)), model.warnings.join("; "));
    }
  });

  it("warns about focal accents, matches that name nothing, and comments it can't read", async () => {
    const { warnings } = await render(`${UPLOADS()}\n  %% @arc focal-node: AQueue\n  %% @arc match: BLog=Nope\n  %% @arc compare: before, after`);
    assert.ok(warnings.some((w) => w.includes("ignored the focal accents")), warnings.join("; "));
    assert.ok(warnings.some((w) => w.includes("ignored the match BLog=Nope")));
    assert.ok(warnings.some((w) => w.includes('couldn\'t read "%% @arc compare: before, after"')));
  });

  it("shows the marks in the SVG and the text drawing", async () => {
    const { svg, ascii } = await render(UPLOADS(), ["svg", "ascii"]);
    for (const word of ["NEW", "CHANGED", "REMOVED", "Added", "Changed", "Removed", "Unchanged"]) assert.ok(svg.includes(`>${word}`), word);
    assert.match(ascii!, /NEW/);
    assert.match(ascii!, /REMOVED/);
  });
});

// ---------------------------------------------------------------- properties

const SHAPES = [["[", "]"], ["([", "])"], ["{", "}"], ["((", "))"], ["[(", ")]"], ["[[", "]]"], ["{{", "}}"]] as const;
const words = fc.array(fc.constantFrom("ingest", "validate", "POST /v1/items", "retry", "認証", "x".repeat(30)), { minLength: 1, maxLength: 4 }).map((w) => w.join(" "));

/** A set of parts, and for each side which it has, in which group, under which text and shape. */
const comparison = fc.integer({ min: 1, max: 7 }).chain((count) => {
  const index = fc.integer({ min: 0, max: count - 1 });
  const side = fc.record({
    parts: fc.array(
      fc.record({ there: fc.boolean(), group: fc.integer({ min: -1, max: 1 }), sub: fc.option(words, { nil: undefined }), shape: fc.integer({ min: 0, max: SHAPES.length - 1 }) }),
      { minLength: count, maxLength: count },
    ),
    edges: fc.array(fc.record({ a: index, b: index, arrow: fc.constantFrom("-->", "-.->", "==>", "---", "~~~"), label: fc.option(words, { nil: undefined }) }), { maxLength: 8 }),
  });
  return fc.record({ dir: fc.constantFrom("TB", "BT", "LR", "RL"), names: fc.array(words, { minLength: count, maxLength: count }), before: side, after: side });
});

const sourceOf = (c: typeof comparison extends fc.Arbitrary<infer T> ? T : never): string => {
  const lines = [`flowchart ${c.dir}`, "  %% @arc compare: before->after"];
  for (const id of ["before", "after"] as const) {
    const { parts, edges } = c[id];
    const has = (i: number): boolean => parts[i]!.there || i === 0;
    const node = (i: number): string => {
      const [open, close] = SHAPES[parts[i]!.shape]!;
      return `${id}${i}${open}"${i} ${c.names[i]}${parts[i]!.sub !== undefined ? `<br/>${parts[i]!.sub}` : ""}"${close}`;
    };
    lines.push(`  subgraph ${id} [${id}]`);
    for (const group of [-1, 0, 1]) {
      const members = parts.flatMap((p, i) => (has(i) && p.group === group ? [node(i)] : []));
      if (members.length === 0) continue;
      lines.push(...(group === -1 ? members : [`subgraph ${id}g${group} [Group ${group}]`, ...members, "end"]));
    }
    lines.push("  end");
    for (const e of edges) if (has(e.a) && has(e.b)) lines.push(`  ${id}${e.a} ${e.arrow}${e.label !== undefined && e.arrow !== "~~~" ? `|${e.label}|` : ""} ${id}${e.b}`);
  }
  return lines.join("\n");
};

describe("comparison layout properties (fast-check)", () => {
  let declined = 0;
  it("keeps every part on the canvas, in its groups, apart, joined to its lines and level with its pair", async () => {
    await fc.assert(
      fc.asyncProperty(comparison, async (c) => {
        const source = sourceOf(c);
        const model = await modelOf(source);
        assert.ok(model.comparison !== undefined, `${model.warnings.join("; ")}\n${source}`);
        const result = await Effect.runPromise(layoutComparison(model).pipe(Effect.result));
        if (result._tag === "Failure") {
          declined += 1;
          return;
        }
        const l = result.success;
        const problems: Array<string> = [];
        for (const { what, r } of drawn(l)) {
          if (r.x < 0 || r.y < 0 || r.x + r.width > l.width || r.y + r.height > l.height) problems.push(`${what} spans ${describeRect(r)} on ${l.width}x${l.height}`);
        }
        const nodeById = new Map(l.nodes.map((n) => [n.node.id, n]));
        const clusterById = new Map(l.clusters.map((k) => [k.cluster.id, k]));
        l.nodes.forEach((a, i) => {
          for (const b of l.nodes.slice(i + 1)) if (overlaps(a, b)) problems.push(`nodes ${a.node.id} and ${b.node.id} overlap`);
          for (const id of ancestors(l, a.node.cluster)) if (!contains(clusterById.get(id)!, a)) problems.push(`node ${a.node.id} leaves ${id}`);
          for (const k of l.clusters) if (overlaps(k.titleBox, a)) problems.push(`title of ${k.cluster.id} is on ${a.node.id}`);
          if (!contains(a, a.textBox)) problems.push(`the text of ${a.node.id} is wider than its box`);
        });
        for (const e of l.edges) {
          if (e.points.length === 0) continue;
          for (const [p, id] of [[e.points[0]!, e.edge.from], [e.points.at(-1)!, e.edge.to]] as const) {
            if (outlineDistance(nodeById.get(id)!, p) > 1) problems.push(`edge ${e.edge.index} ends off ${id}`);
          }
          for (const s of segmentsOf(e)) {
            if (!isVertical(s) && !isHorizontal(s)) problems.push(`edge ${e.edge.index} runs diagonally`);
            for (const n of l.nodes) if (n.node.id !== e.edge.from && n.node.id !== e.edge.to && segmentCrosses(s, n, 1)) problems.push(`edge ${e.edge.index} runs behind ${n.node.id}`);
          }
          if (e.label !== undefined) for (const n of l.nodes) if (overlaps(e.label, n)) problems.push(`the label of edge ${e.edge.index} is on ${n.node.id}`);
        }
        // In rows when the sides are beside each other, else in columns.
        const [first, second] = [clusterById.get("before")!, clusterById.get("after")!];
        const axis = first.y === second.y ? "cy" : "cx";
        if (axis === "cy" && l.width > 696 && l.legend === undefined) problems.push(`${l.width} wide side by side`);
        for (const [b, a] of model.comparison.aligned) {
          const [was, is] = [nodeById.get(b), nodeById.get(a)];
          if (was !== undefined && is !== undefined && Math.abs(was[axis] - is[axis]) > 0.01) problems.push(`${b} and ${a} are not level`);
        }
        assert.deepEqual(problems, [], source);
      }),
      params,
    );
  });
  it("rarely declines", () => assert.ok(declined <= RUNS * 0.03, `declined ${declined} of ${RUNS}`));
});

// ---------------------------------------------------------------- legends

describe("legend names", () => {
  const named = (type: string, comments: string) => render(`${type.split("\n")[0]}\n${comments}\n${type.split("\n").slice(1).join("\n")}`);

  it("renames items and leaves out the ones renamed to nothing, in every type with a legend", async () => {
    for (const [source, from] of [
      ["flowchart TB\n A[A] -.-> B[(B)]\n A --> C[C]", "Dotted link"],
      ["stateDiagram-v2\n [*] --> A\n A --> [*]", "Initial"],
      ["classDiagram\n A <|-- B\n A --> C", "Inheritance"],
      ["sequenceDiagram\n A->>B: hi\n B-->>A: ok", "Sync call"],
      ["erDiagram\n A ||--o{ B : has", "Exactly one"],
      ["gantt\n dateFormat YYYY-MM-DD\n A :done, a, 2026-01-01, 2d\n B :active, b, after a, 2d", "Done"],
      ["treeView\n  src/\n    App.tsx :::highlight", "Highlighted"],
      ['json\n%% @arc focal-node: a\n{"a":{"b":1}}', "Focal path"],
    ] as const) {
      const plain = await render(source);
      assert.ok(plain.svg.includes(`>${from}<`), `${from} in ${source}`);
      const renamed = await named(source, `%% @arc legend "${from.toLowerCase()}"="My own words"`);
      assert.ok(renamed.svg.includes(">My own words<") && !renamed.svg.includes(`>${from}<`), source);
      assert.deepEqual(renamed.warnings, plain.warnings);
      const hidden = await named(source, `%% @arc legend "${from}"=""`);
      assert.ok(!hidden.svg.includes(`>${from}<`), source);
    }
  });

  it("lists the names there are when one isn't in the legend, and reports a comment it can't read", async () => {
    const source = "flowchart TB\n A[A] -.-> B[(B)]";
    const { warnings } = await named(source, '%% @arc legend "Queue"="Jobs"');
    assert.deepEqual(warnings, ['the legend has no "Queue" to rename: it has "Step", "Data store", "Dotted link"']);
    const unread = await named(source, "%% @arc legend dotted=Async");
    assert.deepEqual(unread.warnings, ['couldn\'t read "%% @arc legend dotted=Async"']);
  });
});

describe("small text", () => {
  it("is never set under 9.5px in a curated diagram", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const dir = new URL("../examples/", import.meta.url);
    for (const file of readdirSync(dir)) {
      const { svg } = await render(readFileSync(new URL(file, dir), "utf8"));
      const sizes = [...svg.matchAll(/font-size="([\d.]+)/g)].map((m) => Number(m[1]));
      assert.ok(sizes.length > 0 && Math.min(...sizes) >= 9.5, `${file}: ${Math.min(...sizes)}px`);
    }
  });

  it("keeps only the markers and dark-mode rules the drawing uses", async () => {
    const { svg } = await render("flowchart TB\n A[Start] --> B[End]");
    const markerIds = [...svg.matchAll(/<marker\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]!);
    assert.ok(markerIds.length > 0);
    for (const id of markerIds) assert.ok(svg.includes(`url(#${id})`), `${id} is unused`);
    const unused = [...svg.matchAll(/<marker\b[^>]*\bid="([^"]+)"/g)].length;
    assert.ok(unused < 18, `kept ${unused} of 18 markers`);
    for (const role of ["external", "optional"]) assert.ok(!svg.includes(`.arc-node-box-${role}`), role);
  });

  it("leaves off a tag that only repeats the node name, and marks added, changed and moved apart", async () => {
    const { svg } = await render("flowchart TB\n %% @arc node Cache role=store tag=cache\n Cache[(Cache)] --> DB[(DB)]");
    assert.ok(!svg.includes("CACHE"), "repeated tag kept");
    const compare = await render(`flowchart TB
      %% @arc compare: before->after
      subgraph before [Before]
        BApi[API<br/>resizes] --> BOld[Old log]
      end
      subgraph after [After]
        AApi[API<br/>accepts] --> ANew[Queue]
      end`);
    assert.ok(compare.svg.includes(">Moved<") === false && compare.svg.includes(">Changed<"));
    assert.match(compare.svg, /arc-node-box-changed[^>]*fill="#ffffff"[^>]*stroke-dasharray="5,3"|arc-node-box-changed[^>]*stroke-dasharray="5,3"/);
    assert.match(compare.svg, /arc-node-box-added/);
  });

  it("preserves case in edge labels with paths, domains, ports or code identifiers, while uppercasing plain labels", async () => {
    const { svg } = await render(`flowchart TB
      A[Client] -->|HTTPS :443 POST /internal/prices| B[API]
      B -->|HTTPS :port · *.ts.net| C[Proxy]
      C -.->|pg_dump / tar · unknown| D[(Backup)]
      B -->|DO binding| D`);
    assert.ok(svg.includes(">HTTPS :443 POST /internal/prices<"), "URL path uppercased");
    assert.ok(svg.includes(">HTTPS :port · *.ts.net<"), "domain/port uppercased");
    assert.ok(svg.includes(">pg_dump / tar · unknown<"), "snake_case uppercased");
    assert.ok(svg.includes(">DO BINDING<"), "plain label not uppercased");
  });

  it("keeps changed synchronous edges solid so they stay distinct from async dotted edges", async () => {
    const { svg } = await render(UPLOADS());
    // Edge 4 is AApi -->|original| AR2 (changed sync); edge 5 is AApi -.->|job| AQueue (added async).
    const changedSync = /<path[^>]*data-edge-index="4"[^>]*>/.exec(svg)?.[0] ?? "";
    const addedAsync = /<path[^>]*data-edge-index="5"[^>]*>/.exec(svg)?.[0] ?? "";
    assert.ok(changedSync.includes('class="arc-edge-accent"'), changedSync);
    assert.ok(!changedSync.includes("stroke-dasharray"), `changed sync edge should be solid: ${changedSync}`);
    assert.ok(addedAsync.includes('stroke-dasharray="4,4"'), `async edge should be dashed: ${addedAsync}`);
  });
});
