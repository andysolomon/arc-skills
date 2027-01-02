import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Effect } from "effect";
import { contrastRatio } from "../src/contrast.ts";
import { renderSvgToPng } from "../src/export/png.ts";
import { renderDiagram } from "../src/pipeline.ts";
import { resolveFonts, THEME_NAMES, THEMES } from "../src/themes.ts";
import { decodeXml, drawioCells } from "./drawio-cells.ts";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

describe("end-to-end rendering pipeline", () => {
  it("renders curated sequence diagram to SVG, drawio.svg, HTML, and PNG", async () => {
    const source = readFileSync(join(rootDir, "examples", "oauth-refresh.mmd"), "utf8");
    const out = await Effect.runPromise(
      renderDiagram(source, { theme: "chalk", mode: "dark", dots: true }),
    );

    assert.equal(out.diagramType, "sequence");
    assert.equal(out.engine, "curated-sequence");
    assert.equal(out.fallbackReason, undefined);
    assert.equal(out.theme.name, "chalk");
    assert.equal(out.theme.mode, "dark");

    // SVG checks
    assert.ok(out.svg.startsWith("<svg "));
    assert.match(out.svg, /<title id="arc-diagram-title">Bearer call with token refresh<\/title>/);
    assert.match(out.svg, /<desc id="arc-diagram-desc">/);
    assert.match(out.svg, /data-arc-diagram="sequence"/);
    assert.match(out.svg, /data-fragment="alt"/);
    assert.match(out.svg, /arc-diagram-mermaid-source/);

    // drawio.svg checks
    assert.ok(out.drawioSvg !== undefined);
    assert.match(out.drawioSvg, /content="&lt;mxfile /);
    assert.match(out.drawioSvg, /mxGraphModel/);
    assert.match(out.drawioSvg, /mxCell/);

    // HTML checks (Effect UI SSR, zero JS, embedded Mermaid source)
    assert.ok(out.html !== undefined);
    assert.ok(out.html.startsWith("<!doctype html>"));
    assert.doesNotMatch(out.html, /<script\b/i);
    assert.match(out.html, /<svg /);
    assert.match(out.html, /POST \/token · refresh/);

    // PNG checks
    assert.ok(out.png !== undefined);
    assert.ok(out.png.byteLength > 5_000);
    assert.deepEqual(Buffer.from(out.png.subarray(0, 4)), PNG_MAGIC);
  });

  it("handles boxes, notes, autonumber, opt, loop, self-messages, cross, and bidirectional arrows", async () => {
    const source = `sequenceDiagram
      autonumber
      box Core
        participant C as Client
        participant S as Service
      end
      participant DB as Postgres
      C->>+S: POST /orders
      S->>S: Validate payload
      S<<->>DB: Sync transaction
      opt cache warm
        S--)DB: Async stats
      end
      loop retry <= 2
        S-xDB: Timeout probe
      end
      Note over C,S: Order confirmed
      S-->>-C: 201 Created
    `;
    const out = await Effect.runPromise(
      renderDiagram(source, { theme: "arc", mode: "dark" }),
    );
    assert.equal(out.engine, "curated-sequence");
    assert.match(out.svg, /data-box="Core"/);
    assert.match(out.svg, /data-note="true"/);
    assert.match(out.svg, /data-fragment="opt"/);
    assert.match(out.svg, /data-fragment="loop"/);
    assert.match(out.svg, /01 · POST \/ORDERS/);
    assert.match(out.svg, /arc-arrow-cross/);
    assert.match(out.svg, /arc-arrow-start/);
    assert.ok(out.png !== undefined && out.png.byteLength > 5_000);
  });

  it("automatically falls back to themed mermaid.js for diagram types with no curated renderer", async () => {
    const pie = `pie
      "Ducks" : 3
      "Geese" : 1
    `;
    const out = await Effect.runPromise(
      renderDiagram(pie, { theme: "amber", mode: "dark", title: "Animals" }),
    );
    assert.equal(out.engine, "mermaid-fallback");
    assert.ok(out.fallbackReason?.includes("no curated renderer yet"));
    assert.match(out.svg, /<svg /);
    assert.match(out.svg, /arc-diagram-engine: mermaid-fallback/);
    assert.ok(out.drawioSvg !== undefined && out.drawioSvg.includes("content=\"&lt;mxfile"));
    assert.ok(out.html !== undefined && out.html.includes("mermaid fallback"));
    assert.ok(out.png !== undefined && Buffer.from(out.png.subarray(0, 4)).equals(PNG_MAGIC));
  });

  it("draws a source that has three hyphens in a row", async () => {
    const sources = [
      "flowchart LR\n  A --- B",
      "---\ntitle: Orders\n---\nflowchart LR\n  A --> B",
      "sequenceDiagram\n  A->>B: before --- after",
    ];
    for (const source of sources) {
      const out = await Effect.runPromise(renderDiagram(source, { formats: ["svg", "png"] }));
      assert.ok(out.png !== undefined && Buffer.from(out.png.subarray(0, 4)).equals(PNG_MAGIC), source);
    }
  });

  it("draws a flowchart with the curated flowchart engine in all four formats", async () => {
    const source = readFileSync(join(rootDir, "..", "docs", "delivery-skills-flow.mmd"), "utf8");
    const out = await Effect.runPromise(renderDiagram(source, { theme: "amber", mode: "dark" }));
    assert.equal(out.engine, "curated-flowchart");
    assert.equal(out.fallbackReason, undefined);
    assert.match(out.svg, /arc-diagram-engine: curated-flowchart/);
    assert.match(out.svg, /3 — EXECUTE &amp; SHIP/);
    assert.match(out.svg, /arc-pr-review-loop/);
    assert.ok(out.drawioSvg !== undefined && out.drawioSvg.includes("content=\"&lt;mxfile"));
    assert.ok(out.html !== undefined && out.html.includes("Mermaid source · curated (amber / dark)"));
    assert.ok(out.png !== undefined && Buffer.from(out.png.subarray(0, 4)).equals(PNG_MAGIC));
  });

  it("supports --mode auto on curated flowcharts", async () => {
    const flowchart = `flowchart LR
      A[Client] -->|ok| B[(Store)]
    `;
    const out = await Effect.runPromise(renderDiagram(flowchart, { theme: "cobalt", mode: "auto" }));
    assert.equal(out.engine, "curated-flowchart");
    assert.match(out.svg, /data-arc-mode="auto"/);
    assert.match(out.svg, /@media \(prefers-color-scheme: dark\)/);
    assert.ok(out.html !== undefined && out.html.includes("color-scheme: light dark"));
  });

  it("draws a state diagram with the curated state engine in all four formats", async () => {
    const source = readFileSync(join(rootDir, "examples", "order-states.mmd"), "utf8");
    const out = await Effect.runPromise(renderDiagram(source, { theme: "amber", mode: "dark" }));
    assert.equal(out.engine, "curated-state");
    assert.equal(out.fallbackReason, undefined);
    assert.match(out.svg, /arc-diagram-engine: curated-state/);
    assert.match(out.svg, /data-arc-diagram="state"/);
    assert.match(out.svg, /FULFILMENT/i);
    assert.match(out.svg, /Expires after 30 minutes/);
    assert.equal(out.svg.match(/<path[^>]*stroke-dasharray="6,4"[^>]*data-edge-index/g)?.length, 1);
    assert.match(out.svg, /Goes back/);
    assert.equal(out.drawioSvg?.match(/dashPattern=6 4/g)?.length, 1);
    assert.ok(out.drawioSvg !== undefined && out.drawioSvg.includes("content=\"&lt;mxfile"));
    assert.ok(out.html !== undefined && out.html.includes("Mermaid source · curated (amber / dark)"));
    assert.ok(out.png !== undefined && Buffer.from(out.png.subarray(0, 4)).equals(PNG_MAGIC));
  });

  it("explains the dash when the only transition going back is the focal one", async () => {
    const source = "stateDiagram-v2\n  %% @arc focal-edge: Review->Draft\n  Draft --> Review : submit\n  Review --> Draft : changes";
    const out = await Effect.runPromise(renderDiagram(source, { formats: ["svg"] }));
    assert.match(out.svg, /stroke-dasharray="6,4"[^>]*data-edge-index="1"/);
    assert.match(out.svg, /Goes back/);
  });

  it("draws the bands of a state diagram, and exports each to draw.io with its states in it", async () => {
    const source = readFileSync(join(rootDir, "examples", "ticket-states.mmd"), "utf8");
    const out = await Effect.runPromise(renderDiagram(source, { formats: ["svg", "drawio.svg"] }));
    assert.equal(out.engine, "curated-state");
    assert.deepEqual(out.warnings, []);
    assert.deepEqual([...out.svg.matchAll(/data-band-title.*?<text[^>]*>([^<]*)</gs)].map((m) => m[1]), ["WAITING ON OTHERS", "CLOSED"]);
    const cells = drawioCells(decodeXml(out.drawioSvg!.match(/content="([^"]*)"/)![1]!));
    assert.deepEqual(["NeedsInfo", "Escalated", "Closed", "Resolved"].map((id) => cells.get(`n-${id}`)!.parent), ["b-0", "b-0", "b-1", "1"]);
  });

  it("tells the side states of a band from its outcomes, unless a state has a look of its own", async () => {
    const source = `stateDiagram-v2
      direction LR
      %% @arc focal-node: Lost
      %% @arc node Held role=external
      %% @arc band above "Waiting": Retry, Held
      %% @arc band below "Closed": Failed, Archived, Lost
      [*] --> Sending
      Sending --> Sent
      Sending --> Retry : error
      Retry --> Sending : again
      Sending --> Held : pause
      Held --> Sending : resume
      Sending --> Failed : give up
      Failed --> Archived
      Archived --> [*]
      Sending --> Lost : no reply`;
    const out = await Effect.runPromise(renderDiagram(source, { formats: ["svg", "drawio.svg"] }));
    assert.equal(out.engine, "curated-state");
    assert.match(out.svg, /data-band/);
    const look = (id: string) => /arc-node-box-(\w+)/.exec(out.svg.slice(out.svg.indexOf(`data-node-id="${id}"`)))![1];
    assert.deepEqual(
      ["Sending", "Sent", "Retry", "Held", "Failed", "Archived", "Lost"].map((id) => [id, look(id)]),
      [["Sending", "backend"], ["Sent", "backend"], ["Retry", "side"], ["Held", "external"], ["Failed", "terminal"], ["Archived", "terminal"], ["Lost", "focal"]],
    );
    const legend = [...out.svg.matchAll(/class="arc-legend-label"[^>]*>([^<]+)</g)].map((m) => m[1]);
    assert.deepEqual(legend.filter((l) => l === "Side state" || l === "Outcome"), ["Side state", "Outcome"]);
    assert.match(out.drawioSvg!, /dashPattern=4 3/);
  });

  it("carries its fonts in SVG and HTML files, unless asked for the reader's own", async () => {
    const source = "flowchart LR\n  A[One<br/>first] --> B[Two]";
    const faces = (text: string) => [...text.matchAll(/@font-face \{ font-family: "([^"]+)"; font-weight: (\d+); src: url\(data:font\/woff2;base64,d09GMg/g)].map((m) => `${m[1]} ${m[2]}`);
    const own = await Effect.runPromise(renderDiagram(source));
    const diagram = ["Geist 400", "Geist 600", "Geist Mono 400"];
    assert.deepEqual(faces(own.svg), diagram);
    assert.deepEqual(faces(own.drawioSvg!), diagram);
    assert.deepEqual(faces(own.html!), [...diagram, "Newsreader 400"]);
    assert.match(own.svg, /^<svg[^>]*><title[^>]*>/);
    const fallback = await Effect.runPromise(renderDiagram("pie\n  \"A\" : 1", { formats: ["svg", "html"] }));
    assert.equal(fallback.engine, "mermaid-fallback");
    assert.ok(faces(fallback.svg).includes("Geist 400") && faces(fallback.html!).includes("Geist 400"));
    for (const fonts of ["system", "web"] as const) {
      const out = await Effect.runPromise(renderDiagram(source, { fonts, formats: ["svg", "html"] }));
      assert.doesNotMatch(out.svg + out.html!, /@font-face/);
    }
  });

  it("draws a circle or cross wholly outside the node, at both ends of a line", async () => {
    const out = await Effect.runPromise(renderDiagram("flowchart LR\n  A o--o B\n  B x--x C", { formats: ["svg"] }));
    const markerAt = (end: string) => [...out.svg.matchAll(new RegExp(`marker-${end}="url\\(#([^)]+)\\)"`, "g"))].map((m) => m[1]!);
    const refX = (id: string) => Number(new RegExp(`<marker[^>]*id="${id}"[^>]*refX="([\\d.]+)"|<marker[^>]*refX="([\\d.]+)"[^>]*id="${id}"`).exec(out.svg)!.slice(1).find((v) => v !== undefined));
    assert.equal(markerAt("start").length, 2);
    // The glyphs run from 1.4 to 8.6 in a marker 10 long, and the line's end sits at refX.
    for (const id of markerAt("start")) assert.ok(refX(id) <= 1.4, `${id} is behind the node`);
    for (const id of markerAt("end")) assert.ok(refX(id) >= 8.6, `${id} is behind the node`);
  });

  it("draws a state diagram without its bands when they leave a label no room, and says so", async () => {
    const source = `stateDiagram-v2
      direction LR
      %% @arc band above "Waiting": OnHold
      Active --> Scheduled
      Scheduled --> Done : reopen
      OnHold --> Done : reopen
      Scheduled --> Retry : ok
      Done --> Scheduled`;
    const out = await Effect.runPromise(renderDiagram(source, { formats: ["svg"] }));
    assert.equal(out.engine, "curated-state");
    assert.deepEqual(out.warnings, ["drew the diagram without its bands: the label of edge 1 has no room beside its line"]);
    assert.doesNotMatch(out.svg, /data-band/);
  });

  it("supports --mode auto on curated state diagrams", async () => {
    const source = `stateDiagram-v2
      [*] --> Idle
      Idle --> [*] : stop
    `;
    const out = await Effect.runPromise(renderDiagram(source, { theme: "cobalt", mode: "auto", formats: ["svg"] }));
    assert.equal(out.engine, "curated-state");
    assert.match(out.svg, /data-arc-mode="auto"/);
    assert.match(out.svg, /@media \(prefers-color-scheme: dark\)/);
  });

  it("sends a state diagram it can't draw to mermaid.js, with the reason", async () => {
    const source = `stateDiagram-v2
      state Busy {
        [*] --> Working
      }
      Working --> Busy : restart
    `;
    const out = await Effect.runPromise(renderDiagram(source, { theme: "ink", mode: "light", formats: ["svg"] }));
    assert.equal(out.engine, "mermaid-fallback");
    assert.match(out.fallbackReason ?? "", /joins composite state "Busy" to a state inside it/);
  });

  it("draws a class diagram itself, in every format", async () => {
    const source = `classDiagram
      class Shape {
        <<abstract>>
        +area()* float
      }
      class Circle {
        -float radius
      }
      Shape <|-- Circle
      Canvas "1" *-- "0..*" Shape : draws
    `;
    const out = await Effect.runPromise(renderDiagram(source, { theme: "cobalt", mode: "auto" }));
    assert.equal(out.engine, "curated-class");
    assert.deepEqual(out.warnings, []);
    assert.match(out.svg, /data-arc-diagram="class"/);
    assert.match(out.svg, /@media \(prefers-color-scheme: dark\)/);
    for (const text of ["Shape", "ABSTRACT", "area()", "radius", "float", "0..*", "DRAWS", "Inheritance", "Composition · owns"]) {
      assert.ok(out.svg.includes(`>${text}<`), `the SVG has no "${text}"`);
    }
    assert.match(out.drawioSvg ?? "", /content="&lt;mxfile/);
    assert.match(out.html ?? "", /<svg/);
    assert.ok((out.png?.byteLength ?? 0) > 1000);
  });

  it("sends a class diagram it can't draw to mermaid.js, with the reason", async () => {
    const source = `classDiagram
      class Shape
      note "Kept by the geometry team"
    `;
    const out = await Effect.runPromise(renderDiagram(source, { formats: ["svg"] }));
    assert.equal(out.engine, "mermaid-fallback");
    assert.match(out.fallbackReason ?? "", /note/);
  });

  it("sends a flowchart that sets its own styles to mermaid.js unless --engine curated forces it", async () => {
    const styled = `flowchart LR
      classDef hot fill:#f00
      A[Client]:::hot --> B[Server]
    `;
    const auto = await Effect.runPromise(
      renderDiagram(styled, { theme: "ink", mode: "light", formats: ["svg"] }),
    );
    assert.equal(auto.engine, "mermaid-fallback");
    assert.match(auto.fallbackReason ?? "", /sets its own styles \(classDef/);

    const forced = await Effect.runPromise(
      renderDiagram(styled, { engine: "curated", theme: "ink", mode: "light", formats: ["svg"] }),
    );
    assert.equal(forced.engine, "curated-flowchart");
    assert.ok(forced.warnings.some((w) => w.includes("dropped the source's own styles")));
  });

  it("supports forcing --engine mermaid on a sequence diagram", async () => {
    const source = `sequenceDiagram
      Alice->>Bob: Ping
      Bob-->>Alice: Pong
    `;
    const out = await Effect.runPromise(
      renderDiagram(source, { engine: "mermaid", theme: "ink", mode: "light" }),
    );
    assert.equal(out.engine, "mermaid-fallback");
    assert.equal(out.fallbackReason, "requested mermaid engine");
    assert.ok(out.png !== undefined && out.png.byteLength > 2_000);
  });

  it("supports --mode auto with static light fallback attributes and dark media query CSS", async () => {
    const source = readFileSync(join(rootDir, "examples", "oauth-refresh.mmd"), "utf8");
    const out = await Effect.runPromise(
      renderDiagram(source, { theme: "chalk", mode: "auto", dots: true }),
    );
    assert.equal(out.mode, "auto");
    assert.match(out.svg, /data-arc-mode="auto"/);
    // Concrete static light paper fallback remains on rect for resvg / draw.io
    assert.match(out.svg, /class="arc-bg"[^>]*fill="#f6f7f5"/);
    // Embedded dark-mode media query overrides paper & accent for browsers
    assert.match(out.svg, /@media \(prefers-color-scheme: dark\)/);
    assert.match(out.svg, /fill: #111714/);
    assert.match(out.svg, /stroke: #2dd4bf/);
    // HTML embeds adaptive light/dark color-scheme and SVG overrides
    assert.ok(out.html !== undefined);
    assert.match(out.html, /color-scheme: light dark/);
    assert.match(out.html, /@media \(prefers-color-scheme: dark\)/);
    // PNG still rasterizes cleanly from the static fallback attributes
    assert.ok(out.png !== undefined && Buffer.from(out.png.subarray(0, 4)).equals(PNG_MAGIC));
  });

  it("supports --mode auto on Mermaid fallback diagrams", async () => {
    const flowchart = `flowchart LR
      A[Client] -->|ok| B[Server]
    `;
    const out = await Effect.runPromise(
      renderDiagram(flowchart, { engine: "mermaid", theme: "cobalt", mode: "auto" }),
    );
    assert.equal(out.engine, "mermaid-fallback");
    assert.equal(out.mode, "auto");
    assert.match(out.svg, /class="arc-fallback-bg"/);
    assert.match(out.svg, /@media \(prefers-color-scheme: dark\)/);
    assert.ok(out.html !== undefined && out.html.includes("color-scheme: light dark"));
    assert.ok(out.png !== undefined && Buffer.from(out.png.subarray(0, 4)).equals(PNG_MAGIC));
  });

  it("resolves all Mermaid v13 CSS variables on stateDiagram-v2 and preserves negative viewBox on gitGraph", async () => {
    const stateSrc = `stateDiagram-v2
      [*] --> Queued
      Queued --> Building: trigger_ci
      Building --> Live: slo_healthy
      Live --> [*]
    `;
    const stateOut = await Effect.runPromise(
      renderDiagram(stateSrc, { engine: "mermaid", theme: "cobalt", mode: "dark", formats: ["svg"] }),
    );
    assert.equal(stateOut.engine, "mermaid-fallback");
    assert.doesNotMatch(stateOut.svg, /var\(--_/);

    const gitSrc = `gitGraph
      commit id: "init"
      branch feat/canvas
      checkout feat/canvas
      commit id: "drag"
      checkout main
      merge feat/canvas tag: "v1.1.0"
    `;
    const gitOut = await Effect.runPromise(
      renderDiagram(gitSrc, { theme: "arc", mode: "dark", formats: ["svg"] }),
    );
    assert.equal(gitOut.engine, "mermaid-fallback");
    assert.doesNotMatch(gitOut.svg, /var\(--_/);
    const vbMatch = /viewBox="([-\d.]+)\s+([-\d.]+)\s+([\d.]+)\s+([\d.]+)"/.exec(gitOut.svg);
    assert.ok(vbMatch !== null);
    assert.ok(Number(vbMatch[1]) < -16, "gitGraph negative minX origin should be preserved");
  });

  // An unmapped Mermaid colour becomes the muted line colour, which once made composites solid blocks.
  it("leaves no box in a fallback diagram filled with its own line colour", async () => {
    const sources = {
      state: `stateDiagram-v2
        [*] --> Placed
        state "In flight" as Ship {
          [*] --> Packing
        }
        Placed --> Ship
        note right of Placed : a note`,
      flowchart: "flowchart TD\n subgraph S[Sub]\n A -->|x| B{q}\n end",
      classes: 'classDiagram\n namespace N {\n class A\n }\n A <|-- B : is\n note for A "hi"',
      requirement: "requirementDiagram\n requirement r {\n id: 1\n text: t\n risk: high\n verifymethod: test\n }",
      gantt: "gantt\n title G\n section S\n A :a1, 2024-01-01, 3d\n B :crit, after a1, 2d",
      sequence: "sequenceDiagram\n A->>B: x\n Note over A: n\n loop l\n B-->>A: y\n end",
    };
    for (const [name, src] of Object.entries(sources)) {
      for (const mode of ["light", "dark"] as const) {
        const { svg, theme } = await Effect.runPromise(
          renderDiagram(src, { engine: "mermaid", mode, formats: ["svg"] }),
        );
        const blocks = [...svg.matchAll(/<rect\b[^>]*>/g)]
          .map(([rect]) => rect)
          .filter((rect) => rect.includes(`fill="${theme.tokens.muted}"`));
        assert.deepEqual(blocks, [], `${name}, ${mode}`);
      }
    }
  });

  it("applies valid %% @arc box bounds overrides while keeping horizontal sync with Mermaid box members", async () => {
    const src = `sequenceDiagram
      %% @arc box 0 y=40 h=260
      box Commerce Core
        participant Web as Web App
        participant Checkout as Checkout
      end
      participant Stripe as Stripe
      Web->>Checkout: POST /orders
      Checkout->>Stripe: Charge
    `;
    const out = await Effect.runPromise(
      renderDiagram(src, { theme: "cobalt", mode: "dark", formats: ["svg"] }),
    );
    assert.equal(out.engine, "curated-sequence");
    assert.match(out.svg, /height="260"/);
  });

  const legendOf = async (source: string): Promise<ReadonlyArray<string>> => {
    const out = await Effect.runPromise(renderDiagram(source, { formats: ["svg"] }));
    assert.equal(out.engine, "curated-flowchart");
    return [...out.svg.matchAll(/class="arc-legend-label"[^>]*>([^<]+)</g)].map((m) => m[1]!);
  };

  it("keeps sequence actor names readable in draw.io, for every role and theme", async () => {
    const roles = ["focal", "backend", "store", "external", "input", "optional", "security"];
    const source = [
      "sequenceDiagram",
      ...roles.map((r) => `  %% @arc actor ${r} role=${r}`),
      ...roles.map((r) => `  participant ${r}`),
      "  focal->>backend: go",
    ].join("\n");
    for (const theme of THEME_NAMES) {
      for (const mode of ["light", "dark"] as const) {
        const out = await Effect.runPromise(renderDiagram(source, { theme, mode, formats: ["drawio.svg"] }));
        const actors = [...out.drawioSvg!.matchAll(/id=&quot;a-\w+&quot;.*?fillColor=([^;]*);.*?fontColor=([^;]*);/g)];
        assert.equal(actors.length, roles.length);
        for (const [i, [, fill, text]] of actors.entries()) {
          assert.ok(contrastRatio(text!, fill!) >= 4.5, `${theme} ${mode}, ${roles[i]}: ${text} on ${fill}`);
        }
      }
    }
  });

  it("keeps text that looks like HTML in a sequence diagram's draw.io file, colors solid", async () => {
    const out = await Effect.runPromise(
      renderDiagram(
        `sequenceDiagram
          %% @arc actor A sub="Map<K, V>"
          participant A as Box<T>
          Note over A: List<Order> & a key
          alt stock < 1
            A->>A: get<b>
          else some <i>
            A->>A: ok
          end`,
        { formats: ["drawio.svg"] },
      ),
    );
    const cells = drawioCells(decodeXml(/ content="([^"]*)"/.exec(out.drawioSvg!)![1]!));
    // What draw.io shows: the HTML without its tags.
    const shown = [...cells.values()].map((c) => decodeXml(c.html.replaceAll(/<[^>]*>/g, "|")));
    for (const text of ["|Box<T>|||Map<K, V>|", "List<Order> & a key", "[stock < 1]", "[else · some <i>]", "GET<B>"]) {
      assert.ok(shown.includes(text), `${text} is not in ${JSON.stringify(shown)}`);
    }
    assert.doesNotMatch(out.drawioSvg!.split("<style>")[0]!.split("&lt;/mxfile&gt;")[0]!, /rgba?\(/);
  });

  it("decodes Mermaid entities once across sequence SVG and draw.io", async () => {
    const out = await Effect.runPromise(
      renderDiagram(
        `sequenceDiagram
          box Aqua R #amp; D
          participant A as Salt #amp; Pepper<br/>svc #lt;1#gt;
          participant B
          end
          A->>B: salt #amp; vinegar #9829; #59;
          Note over A: line 1<br/>a #lt;br/#gt; b #amp; c
          alt x #amp; y
            B-->>A: #amp;lt#59;stay#amp;gt#59;
          end`,
        { formats: ["svg", "drawio.svg"] },
      ),
    );
    assert.doesNotMatch(out.svg, /&amp;amp;/i);
    for (const expected of [
      ">R &amp; D<",
      ">Salt &amp; Pepper<",
      ">svc &lt;1&gt;<",
      ">SALT &amp; VINEGAR ♥ ;<",
      ">line 1<",
      ">a &lt;br/&gt; b &amp; c<",
      ">[x &amp; y]<",
      ">&amp;LT;STAY&amp;GT;<",
    ]) {
      assert.ok(out.svg.includes(expected), `${expected} missing from SVG`);
    }
    const cells = drawioCells(decodeXml(/ content="([^"]*)"/.exec(out.drawioSvg!)![1]!));
    const shown = [...cells.values()].map((c) => decodeXml(c.html.replaceAll(/<[^>]*>/g, "|")));
    for (const text of [
      "R & D",
      "|Salt & Pepper|||svc <1>|",
      "SALT & VINEGAR ♥ ;",
      "line 1|a <br/> b & c",
      "[x & y]",
      "&LT;STAY&GT;",
    ]) {
      assert.ok(shown.includes(text), `${text} is not in ${JSON.stringify(shown)}`);
    }
  });

  it("writes flowchart links, tooltips and special characters into draw.io, colors solid", async () => {
    const out = await Effect.runPromise(
      renderDiagram(
        `flowchart TD
          %% @arc focal-node: B
          A["Fish #amp; chips<br/>a #lt; b"] --> B[Two]
          click A "https://example.com/?a=1&b=2" "Open <it>"`,
        { formats: ["drawio.svg"] },
      ),
    );
    const xml = decodeXml(/ content="([^"]*)"/.exec(out.drawioSvg!)![1]!);
    const a = /<UserObject id="n-A" label="([^"]*)" link="([^"]*)" tooltip="([^"]*)">/.exec(xml);
    assert.ok(a !== null, xml);
    assert.match(decodeXml(a[1]!), /<b>Fish &amp; chips<\/b><br><font [^>]*>a &lt; b<\/font>/);
    assert.equal(decodeXml(a[2]!), "https://example.com/?a=1&b=2");
    assert.equal(decodeXml(a[3]!), "Open <it>");
    // A tint must not turn into its full-strength color: the focal fill stays a pale one.
    const [, fill, stroke] = /id="n-B"[^>]*fillColor=(#[0-9a-f]{6});strokeColor=(#[0-9a-f]{6});/.exec(xml)!;
    assert.notEqual(fill, stroke);
    assert.doesNotMatch(xml, /rgba?\(/);
  });

  it("names each kind of shape a flowchart uses in its legend, once", async () => {
    assert.deepEqual(
      await legendOf("flowchart TD\n  A([Go]) --> B[Work] --> C{Done?}\n  C --> D[(Log)]\n  C --> E((End))"),
      ["Start / end", "Step", "Decision", "Data store"],
    );
    // One kind of shape leaves nothing to tell apart.
    assert.deepEqual(await legendOf("flowchart TD\n  A[One] --> B[Two]"), []);
  });

  it("tints start and end shapes, unless they have a role of their own", async () => {
    const out = await Effect.runPromise(
      renderDiagram("flowchart TD\n  %% @arc focal-node: C\n  A([Go]) --> B[Work] --> C([Ship])", { formats: ["svg"] }),
    );
    const node = (id: string) => out.svg.slice(out.svg.indexOf(`data-node-id="${id}"`)).split("</g>")[0]!;
    assert.match(node("A"), /arc-node-box-terminal/);
    assert.match(node("B"), /arc-node-box-backend/);
    assert.match(node("C"), /arc-node-box-focal/);
  });

  it("draws weight-600 names heavier than regular text in the PNG", async () => {
    const png = (weight: number) =>
      Effect.runPromise(
        renderSvgToPng(
          `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="40"><text x="10" y="28" font-size="20" font-weight="${weight}" font-family="${resolveFonts("system").sans}">Write a skill</text></svg>`,
        ),
      );
    assert.notDeepEqual(Buffer.from(await png(600)), Buffer.from(await png(400)));
  });

  it("draws an entity relationship diagram curated in every format, with dark colors for --mode auto", async () => {
    const er = readFileSync(join(rootDir, "examples", "shop-tables.mmd"), "utf8");
    const out = await Effect.runPromise(renderDiagram(er, { theme: "chalk", mode: "auto" }));
    assert.equal(out.engine, "curated-er");
    assert.equal(out.title, "Shop orders");
    assert.match(out.svg, /data-entity-id="ORDER" data-entity-look="focal"/);
    assert.match(out.svg, /data-entity-id="ORDER_ITEM" data-entity-look="join"/);
    assert.match(out.svg, /data-field="customer_id"/);
    assert.match(out.svg, /data-cardinality="zeroOrMore"/);
    assert.match(out.svg, /prefers-color-scheme: dark/);
    assert.match(out.svg, /arc-diagram-mermaid-source/);
    assert.match(out.drawioSvg ?? "", /ERzeroToMany/);
    assert.match(out.html ?? "", /data-arc-diagram="er"/);
    assert.ok(out.png !== undefined && Buffer.from(out.png.subarray(0, 4)).equals(PNG_MAGIC));
    // Every class painted in the drawing has a dark color of its own.
    const css = /<style>(@media[^]*?)<\/style>/.exec(out.svg)?.[1] ?? "";
    const body = out.svg.replace(/<style>[^]*?<\/style>/g, "");
    const classes = new Set([...body.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1]!.split(" ")));
    assert.deepEqual([...classes].filter((c) => !css.includes(`.${c} `) && !css.includes(`.${c},`)), []);
  });

  it("draws what was placed by hand there in every format, and says which placements it can't use", async () => {
    const source = `flowchart LR
  %% @arc pos Queue 470 330
  %% @arc pos Gone 10 10
  %% @arc pad Core 0 40 60 0
  subgraph Core
    API[Orders API]
  end
  API --> Queue[[Payment queue]]
  API --> Bill[Billing]
`;
    const automatic = source.replace(/^ *%% @arc.*\n/gm, "");
    const formats = ["svg", "drawio.svg", "ascii"] as const;
    const [hand, auto] = await Promise.all([source, automatic].map((s) => Effect.runPromise(renderDiagram(s, { formats }))));
    const box = (svg: string, attr: string) => {
      const rect = new RegExp(`${attr}[^>]*>[^]*?<rect([^>]*)>`).exec(svg)![1]!;
      const [x, y, width, height] = ["x", "y", "width", "height"].map((k) => Number(new RegExp(`(?:^| )${k}="([^"]+)"`).exec(rect)![1]));
      return { x: x!, y: y!, width: width!, height: height! };
    };
    // The drawing closes up the space the queue left, so measure from a box that was not placed by hand.
    const queue = box(hand!.svg, 'data-node-id="Queue"');
    const [apiNow, apiBefore] = [hand!, auto!].map((d) => box(d.svg, 'data-node-id="API"'));
    assert.deepEqual(
      [queue.x + queue.width / 2 - apiNow!.x, queue.y + queue.height / 2 - apiNow!.y],
      [470 - apiBefore!.x, 330 - apiBefore!.y],
    );
    const cells = (svg: string) => drawioCells(decodeXml(/content="([^"]*)"/.exec(svg)![1]!));
    const inDrawio = [...cells(hand!.drawioSvg!).values()].find((c) => c.html.includes("Payment queue"))!;
    assert.deepEqual([inDrawio.x, inDrawio.y], [queue.x, queue.y]);
    const line = (text: string, what: string): number => text.split("\n").findIndex((l) => l.includes(what));
    assert.ok(line(hand!.ascii!, "Payment queue") > line(hand!.ascii!, "Billing") + 3);
    assert.deepEqual(hand!.warnings, ['ignored the pinned position of "Gone": nothing has that name']);
    assert.deepEqual(auto!.warnings, []);
  });

  it("draws an entity where it was placed by hand, and leaves class diagrams to the layout", async () => {
    const er = (at: string) => `erDiagram\n${at}  CUSTOMER ||--o{ ORDER : places\n`;
    const [hand, auto] = await Promise.all(["  %% @arc pos ORDER 600 400\n", ""].map((at) => Effect.runPromise(renderDiagram(er(at), { formats: ["svg"] }))));
    assert.ok(hand!.height > auto!.height + 200);
    const classes = (at: string) => `classDiagram\n${at}  Shape <|-- Circle\n`;
    const [pinned, plain] = await Promise.all(["  %% @arc pos Circle 600 400\n", ""].map((at) => Effect.runPromise(renderDiagram(classes(at), { formats: ["svg"] }))));
    assert.deepEqual([pinned!.width, pinned!.height], [plain!.width, plain!.height]);
  });

  it("draws a curated Gantt chart in every format, with full dark CSS for --mode auto", async () => {
    const source = readFileSync(join(rootDir, "examples", "launch-roadmap.mmd"), "utf8");
    const out = await Effect.runPromise(
      renderDiagram(source, {
        theme: "cobalt",
        mode: "auto",
        dots: true,
        formats: ["svg", "drawio.svg", "html", "png", "ascii", "ansi", "parts.json"],
      }),
    );
    assert.equal(out.diagramType, "gantt");
    assert.equal(out.engine, "curated-gantt");
    assert.equal(out.fallbackReason, undefined);
    assert.deepEqual(out.warnings, []);
    assert.equal(out.title, "Launch roadmap");
    assert.match(out.svg, /data-arc-diagram="gantt"/);
    assert.match(out.svg, /@media \(prefers-color-scheme: dark\)/);
    assert.match(out.svg, /arc-diagram-mermaid-source/);
    for (const text of ["DISCOVERY", "ENGINEERING", "LAUNCH", "Core API endpoints", "TODAY · Apr 15", "Code freeze"]) {
      assert.ok(out.svg.includes(text), `SVG missing "${text}"`);
    }
    // Every CSS class painted in the SVG has a matching dark-mode rule.
    const css = /<style>(@media[^]*?)<\/style>/.exec(out.svg)?.[1] ?? "";
    const body = out.svg.replace(/<style>[^]*?<\/style>/g, "");
    const classes = new Set([...body.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1]!.split(" ")));
    assert.deepEqual(
      [...classes].filter((c) => !css.includes(`.${c} `) && !css.includes(`.${c},`)),
      [],
    );
    assert.match(out.drawioSvg ?? "", /content="&lt;mxfile/);
    assert.match(out.html ?? "", /data-arc-diagram="gantt"/);
    assert.ok(out.png !== undefined && Buffer.from(out.png.subarray(0, 4)).equals(PNG_MAGIC));
    assert.ok(out.ascii !== undefined && out.ascii.includes("Core API endpoints"));
    assert.ok(out.ansi !== undefined && out.ansi.includes("\x1b["));
    assert.ok(out.parts !== undefined && out.parts.nodes.length > 0 && out.parts.edges.length > 0);
  });

  it("does not strike section names through in a compact Gantt chart", async () => {
    const source = "---\ndisplayMode: compact\n---\ngantt\n dateFormat YYYY-MM-DD\n section Build\n A :a, 2026-04-01, 4d\n B :b, 2026-04-02, 4d";
    const { svg } = await Effect.runPromise(renderDiagram(source, { formats: ["svg"] }));
    const name = Number(/<text[^>]* x="([\d.]+)"[^>]*>BUILD</.exec(svg)?.[1]);
    const rules = [...svg.matchAll(/<line class="arc-gantt-row-rule" x1="([\d.]+)"/g)].map((m) => Number(m[1]));
    assert.equal(rules.length, 1);
    assert.ok(rules[0]! > name + 40, `the rule starts at ${rules[0]}, the name at ${name}`);
  });

  it("falls back to Mermaid for custom Gantt todayMarker styles unless --engine curated forces it", async () => {
    const source = `gantt
      dateFormat YYYY-MM-DD
      todayMarker stroke-width:5px,stroke:#0f0
      Step A :a1, 2026-04-01, 4d
    `;
    const auto = await Effect.runPromise(renderDiagram(source, { formats: ["svg"] }));
    assert.equal(auto.engine, "mermaid-fallback");
    assert.match(auto.fallbackReason ?? "", /sets its own styles/);
    const forced = await Effect.runPromise(renderDiagram(source, { engine: "curated", formats: ["svg"] }));
    assert.equal(forced.engine, "curated-gantt");
    assert.ok(forced.warnings.some((w) => w.includes("dropped the source's own styles")));
  });

  for (const [type, body] of [
    ["gantt", "dateFormat YYYY-MM-DD\n  Bad :a, 2026-04-01, 3d\n  Good :b, after a, 2d"],
    ["flowchart LR", "a --> b"],
    ["classDiagram", "class a\n  class b {\n    +run()\n  }"],
    ["stateDiagram-v2", "a --> b"],
  ] as const) {
    it(`drops links that can run code from every ${type} export, with a warning`, async () => {
      const source = `${type}\n  ${body}\n  click a href "JavaScript:alert(1)"\n  click b href "docs/b.html"\n`;
      const out = await Effect.runPromise(renderDiagram(source, { fonts: "system", formats: ["svg", "drawio.svg", "html"] }));
      assert.match(out.engine, /^curated-/);
      assert.deepEqual(out.warnings, ['ignored unsafe link "JavaScript:alert(1)"']);
      // Each file also carries its Mermaid source, which keeps the link as text, so check the links themselves.
      for (const file of [out.svg, out.html!]) {
        assert.deepEqual([...file.matchAll(/<a\b[^>]*?href="([^"]*)"/g)].map((m) => m[1]), ["docs/b.html"]);
      }
      assert.deepEqual([...out.drawioSvg!.matchAll(/ link=&quot;(.*?)&quot;/g)].map((m) => m[1]), ["docs/b.html"]);
    });
  }

  it("draws a curated treeView in every format, with full dark CSS for --mode auto", async () => {
    const source = readFileSync(join(rootDir, "examples", "project-tree.mmd"), "utf8");
    const out = await Effect.runPromise(
      renderDiagram(source, {
        theme: "arc",
        mode: "auto",
        dots: true,
        formats: ["svg", "drawio.svg", "html", "png", "ascii", "ansi", "parts.json"],
      }),
    );
    assert.equal(out.diagramType, "treeView");
    assert.equal(out.engine, "curated-treeview");
    assert.equal(out.fallbackReason, undefined);
    assert.deepEqual(out.warnings, []);
    assert.equal(out.title, "Project layout");
    assert.match(out.svg, /data-arc-diagram="treeview"/);
    assert.match(out.svg, /@media \(prefers-color-scheme: dark\)/);
    assert.match(out.svg, /arc-diagram-mermaid-source/);
    for (const text of ["my-project", "App.tsx", "main component", "Entry point", "Dockerfile", "environment variables"]) {
      assert.ok(out.svg.includes(text), `SVG missing "${text}"`);
    }
    // Every CSS class painted in the SVG has a matching dark-mode rule.
    const css = /<style>(@media[^]*?)<\/style>/.exec(out.svg)?.[1] ?? "";
    const body = out.svg.replace(/<style>[^]*?<\/style>/g, "");
    const classes = new Set([...body.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1]!.split(" ")));
    assert.deepEqual(
      [...classes].filter((c) => !css.includes(`.${c} `) && !css.includes(`.${c},`)),
      [],
    );
    assert.match(out.drawioSvg ?? "", /content="&lt;mxfile/);
    assert.match(out.html ?? "", /data-arc-diagram="treeview"/);
    assert.ok(out.png !== undefined && Buffer.from(out.png.subarray(0, 4)).equals(PNG_MAGIC));
    assert.ok(out.ascii !== undefined && out.ascii.includes("App.tsx") && out.ascii.includes("main component"));
    assert.ok(out.ansi !== undefined && out.ansi.includes("\x1b["));
    assert.ok(out.parts !== undefined && out.parts.nodes.length === 11 && out.parts.edges.length === 10);
  });

  it("falls back to themed Mermaid for empty treeView or --engine mermaid", async () => {
    const empty = await Effect.runPromise(renderDiagram("treeView\n", { formats: ["svg"] }));
    assert.equal(empty.engine, "mermaid-fallback");
    assert.match(empty.fallbackReason ?? "", /no nodes/);

    const forcedMermaid = await Effect.runPromise(
      renderDiagram("treeView\n  src/\n    App.tsx :::highlight ## main", {
        engine: "mermaid",
        theme: "arc",
        mode: "dark",
        formats: ["svg"],
      }),
    );
    assert.equal(forcedMermaid.engine, "mermaid-fallback");
    assert.ok(!forcedMermaid.svg.includes("var(--_tv"), "treeView fallback CSS variables should resolve");
  });

  for (const [name, file, title, texts, nodes] of [
    ["json", "api-response", "JSON document", ["ord_1042", "Ada Lovelace", "items[0]", "29.99", "Focal path"], 4],
    ["yaml", "release-pipeline", "Release pipeline", ["Release pipeline", "pull_request", "pnpm build", "production"], 4],
  ] as const) {
    it(`draws a curated ${name} document in every format, with full dark CSS for --mode auto`, async () => {
      const source = readFileSync(join(rootDir, "examples", `${file}.mmd`), "utf8");
      const out = await Effect.runPromise(
        renderDiagram(source, { theme: "arc", mode: "auto", dots: true, formats: ["svg", "drawio.svg", "html", "png", "ascii", "ansi", "parts.json"] }),
      );
      assert.deepEqual([out.diagramType, out.engine, out.fallbackReason, out.warnings, out.title], [name, `curated-${name}`, undefined, [], title]);
      for (const text of texts) {
        assert.ok(out.svg.includes(`>${text}<`), `the SVG is missing "${text}"`);
        assert.ok(out.ascii!.includes(text) || text === "Focal path", `the text is missing "${text}"`);
      }
      const css = /<style>(@media[^]*?)<\/style>/.exec(out.svg)?.[1] ?? "";
      const body = out.svg.replace(/<style>[^]*?<\/style>/g, "");
      const classes = new Set([...body.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1]!.split(" ")));
      assert.deepEqual([...classes].filter((c) => !css.includes(`.${c} `) && !css.includes(`.${c},`)), []);
      assert.match(out.drawioSvg ?? "", /content="&lt;mxfile/);
      assert.match(out.html ?? "", new RegExp(`data-arc-diagram="${name}"`));
      assert.ok(Buffer.from(out.png!.subarray(0, 4)).equals(PNG_MAGIC));
      assert.ok(out.ansi!.includes("\x1b["));
      assert.deepEqual([out.parts!.nodes.length, out.parts!.edges.length], [nodes, nodes - 1]);
    });
  }

  it("writes text that reads on a document's own fill, the same in light and dark", async () => {
    const source = (fill: string) => `json\n%% @arc focal-node: a.b\nstyle a fill:${fill}\n{"a":{"b":1},"c":2}`;
    for (const [fill, ink] of [["#fef3c7", "#141416"], ["navy", "#ffffff"]] as const) {
      const { svg } = await Effect.runPromise(renderDiagram(source(fill), { mode: "auto", formats: ["svg"] }));
      const card = /<g data-node-id="a">[^]*?<\/g><\/g>|<g data-node-id="a">[^]*$/.exec(svg)![0];
      for (const text of ["a", "b", "1"]) assert.match(card, new RegExp(`<text(?![^>]*class=)[^>]*fill="${ink}"[^>]*>${text}</text>`), `${text} on ${fill}`);
    }
  });

  it("draws a document that only Mermaid can draw in the theme's colors", async () => {
    const out = await Effect.runPromise(renderDiagram('json\nstyle a font-size:30px\n{"a":{"b":1}}', { theme: "arc", mode: "dark", formats: ["svg"] }));
    assert.equal(out.engine, "mermaid-fallback");
    assert.match(out.fallbackReason ?? "", /font-size:30px/);
    const { backendFill, ink, muted } = THEMES.arc.dark;
    assert.match(out.svg, new RegExp(`class="json-box-outline"[^>]*fill="${backendFill}"[^>]*stroke="${muted}"`));
    assert.match(out.svg, new RegExp(`class="json-header"[^>]*fill="${ink}"`));
  });
});
