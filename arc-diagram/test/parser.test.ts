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
      %% @arc theme: cobalt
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
    assert.equal(ann.theme, "cobalt");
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

  it("reads %% @arc band comments, in either kind of quotes and in the order written", () => {
    const { bands, unreadBands } = extractArcAnnotations(`stateDiagram-v2
      %% @arc band above "Wait / recovery": Approval, Retry, Approval
      %% @arc BAND Below 'The "end"' : Failed
      Approval --> Failed`);
    assert.deepEqual(bands, [
      { side: "above", title: "Wait / recovery", states: ["Approval", "Retry"] },
      { side: "below", title: 'The "end"', states: ["Failed"] },
    ]);
    assert.deepEqual(unreadBands, []);
  });

  it("keeps the band comments it can't read, to warn about", () => {
    const wrong = [
      'band beside "Nowhere": Failed',
      'band above Waiting: Failed',
      'band above "No colon" Failed',
      'band above "No states":',
      'band above "No states": , ,',
      'band above " ": Failed',
      'band above "": Failed',
      'band above: Failed',
      'band: Failed',
      "band",
      'bands above "Plural": Failed',
      'band-above "Hyphen": Failed',
    ];
    const { bands, unreadBands } = extractArcAnnotations(["stateDiagram-v2", ...wrong.map((w) => `  %% @arc ${w}`), "  A --> Failed"].join("\n"));
    assert.deepEqual(bands, []);
    assert.deepEqual(unreadBands, wrong);
  });
});
