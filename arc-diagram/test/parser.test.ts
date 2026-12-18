import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import { extractArcAnnotations } from "../src/parser/annotations.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";

describe("mermaid parser & @arc annotations", () => {
  it("parses sequenceDiagram using mermaid.js prepare()", async () => {
    const source = `sequenceDiagram
      participant A as Client
      participant B as Server
      A->>+B: GET /health
      B-->>-A: 200 OK
    `;
    const prepared = await Effect.runPromise(prepareMermaid(source));
    assert.equal(prepared.diagramType, "sequence");
    assert.ok(prepared.model !== undefined && prepared.model !== null);
  });

  it("detects non-sequence Mermaid diagram types for fallback", async () => {
    const source = `flowchart LR
      A[Ingest] --> B[Validate]
      B --> C[(Store)]
    `;
    const prepared = await Effect.runPromise(prepareMermaid(source));
    assert.ok(prepared.diagramType.startsWith("flowchart"));
  });

  it("fails with MermaidParseError on empty input", async () => {
    const res = await Effect.runPromise(Effect.result(prepareMermaid("   ")));
    assert.equal(res._tag, "Failure");
    assert.equal(res.failure._tag, "MermaidParseError");
  });

  it("extracts %% @arc annotations while preserving standard Mermaid comments", () => {
    const source = `sequenceDiagram
      %% @arc title: Payment Flow
      %% @arc eyebrow: Sequence · Billing
      %% @arc theme: blueprint
      %% @arc mode: dark
      %% @arc dots: true
      %% @arc legend: false
      %% @arc actor API role=focal tag=API sub="Edge worker"
      %% @arc focal-message: 2, 4
      %% @arc link-message: 1
      participant API
    `;
    const ann = extractArcAnnotations(source);
    assert.equal(ann.title, "Payment Flow");
    assert.equal(ann.eyebrow, "Sequence · Billing");
    assert.equal(ann.theme, "blueprint");
    assert.equal(ann.mode, "dark");
    assert.equal(ann.dots, true);
    assert.equal(ann.legend, false);
    assert.deepEqual(ann.actors["API"], {
      id: "API",
      role: "focal",
      tag: "API",
      sublabel: "Edge worker",
    });
    assert.deepEqual([...ann.focalMessages], [2, 4]);
    assert.deepEqual([...ann.linkMessages], [1]);
  });
});
