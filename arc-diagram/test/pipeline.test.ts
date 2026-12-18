import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Effect } from "effect";
import { renderDiagram } from "../src/pipeline.ts";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

describe("end-to-end rendering pipeline", () => {
  it("renders curated sequence diagram to SVG, drawio.svg, HTML, and PNG", async () => {
    const source = readFileSync(join(rootDir, "examples", "oauth-refresh.mmd"), "utf8");
    const out = await Effect.runPromise(
      renderDiagram(source, { theme: "editorial", mode: "dark", dots: true }),
    );

    assert.equal(out.diagramType, "sequence");
    assert.equal(out.engine, "curated-sequence");
    assert.equal(out.fallbackReason, undefined);
    assert.equal(out.theme.name, "editorial");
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
      renderDiagram(source, { theme: "arc-postplan", mode: "dark" }),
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

  it("automatically falls back to themed mermaid.js for non-sequence diagram types", async () => {
    const flowchart = `flowchart LR
      A[Client] --> B[Gateway]
      B --> C[(Database)]
    `;
    const out = await Effect.runPromise(
      renderDiagram(flowchart, { theme: "graphite", mode: "dark", title: "Ingest flow" }),
    );
    assert.equal(out.engine, "mermaid-fallback");
    assert.ok(out.fallbackReason?.includes("no curated renderer yet"));
    assert.match(out.svg, /<svg /);
    assert.match(out.svg, /arc-diagram-engine: mermaid-fallback/);
    assert.ok(out.drawioSvg !== undefined && out.drawioSvg.includes("content=\"&lt;mxfile"));
    assert.ok(out.html !== undefined && out.html.includes("mermaid fallback"));
    assert.ok(out.png !== undefined && Buffer.from(out.png.subarray(0, 4)).equals(PNG_MAGIC));
  });

  it("supports forcing --engine mermaid on a sequence diagram", async () => {
    const source = `sequenceDiagram
      Alice->>Bob: Ping
      Bob-->>Alice: Pong
    `;
    const out = await Effect.runPromise(
      renderDiagram(source, { engine: "mermaid", theme: "mono-print", mode: "light" }),
    );
    assert.equal(out.engine, "mermaid-fallback");
    assert.equal(out.fallbackReason, "requested mermaid engine");
    assert.ok(out.png !== undefined && out.png.byteLength > 2_000);
  });

  it("supports --mode auto with static light fallback attributes and dark media query CSS", async () => {
    const source = readFileSync(join(rootDir, "examples", "oauth-refresh.mmd"), "utf8");
    const out = await Effect.runPromise(
      renderDiagram(source, { theme: "editorial", mode: "auto", dots: true }),
    );
    assert.equal(out.mode, "auto");
    assert.match(out.svg, /data-arc-mode="auto"/);
    // Concrete static light paper fallback remains on rect for resvg / draw.io
    assert.match(out.svg, /class="arc-bg"[^>]*fill="#f5f5f5"/);
    // Embedded dark-mode media query overrides paper & accent for browsers
    assert.match(out.svg, /@media \(prefers-color-scheme: dark\)/);
    assert.match(out.svg, /fill: #2d3142/);
    assert.match(out.svg, /stroke: #f08a59/);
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
      renderDiagram(flowchart, { theme: "blueprint", mode: "auto" }),
    );
    assert.equal(out.engine, "mermaid-fallback");
    assert.equal(out.mode, "auto");
    assert.match(out.svg, /class="arc-fallback-bg"/);
    assert.match(out.svg, /@media \(prefers-color-scheme: dark\)/);
    assert.ok(out.html !== undefined && out.html.includes("color-scheme: light dark"));
    assert.ok(out.png !== undefined && Buffer.from(out.png.subarray(0, 4)).equals(PNG_MAGIC));
  });
});
