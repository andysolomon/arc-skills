/**
 * Byte-for-byte snapshots of the SVG, drawio.svg, HTML and text the pipeline writes. They pin the
 * output across refactors: a change that moves code without meaning to change a diagram must
 * leave every file here identical. PNG is left out because it is rasterized from the SVG, and
 * the colored text because it is the plain text with colors.
 *
 * After a change that is meant to alter output, look at the diff, then rewrite the files:
 * `UPDATE_SNAPSHOTS=1 node --test test/snapshots.test.ts`.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Effect } from "effect";
import { renderDiagram, type RenderDiagramOptions } from "../src/pipeline.ts";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const snapshotDir = join(rootDir, "test", "snapshots");
const update = process.env["UPDATE_SNAPSHOTS"] === "1";

const example = (name: string): string =>
  readFileSync(join(rootDir, "examples", `${name}.mmd`), "utf8");

const FLOWCHART = `flowchart LR
  subgraph ingest [Ingest stage]
    A[Ingest] --> B{Valid?}
  end
  B -- yes --> C[(Store)]
  B -. no .-> D([Reject])
  C ==> E((Done))`;

/** Every kind of state, regions, and notes on a state and a composite. */
const STATES = `stateDiagram-v2
  direction LR
  state split <<fork>>
  state merge <<join>>
  state pick <<choice>>
  [*] --> Placed
  Placed --> Placed : retry
  Placed --> split : pay
  Placed : Placed
  Placed : waiting for payment
  split --> Packing
  split --> Invoicing
  Packing --> merge
  Invoicing --> merge
  merge --> pick
  pick --> Live : in stock
  pick --> [*] : cancelled
  state "Live order" as Live {
    [*] --> Moving
    --
    [*] --> Tracked
  }
  Live --> [*]
  note right of Placed : Expires after 30 minutes
  note left of Live : Both parts run at once`;

/** Every cardinality, a self-reference, a join table, comments, and entities without fields. */
const TABLES = `erDiagram
  direction RL
  %% @arc node OFFICE role=external tag=hr sub="synced nightly"
  EMPLOYEE ||--o{ EMPLOYEE : manages
  DEPARTMENT ||--|{ EMPLOYEE : employs
  EMPLOYEE ||--o{ ASSIGNMENT : has
  PROJECT ||--o{ ASSIGNMENT : has
  OFFICE |o..o| DEPARTMENT : houses
  EMPLOYEE {
    int id PK
    int manager_id FK "The person this employee reports to"
    int department_id FK
    varchar(255) email UK
  }
  DEPARTMENT {
    int id PK
    text name
  }
  ASSIGNMENT {
    int employee_id PK, FK
    int project_id PK, FK
  }
  PROJECT {
    int id PK
  }`;

/** Every kind of relation, numbers, a fan, a namespace, a relation to itself, and a note. */
const CLASSES = `classDiagram
  %% @arc node Shape role=focal
  namespace Geometry {
    class Shape {
      <<abstract>>
      #Point origin
      +area()* float
      +count()$ int
    }
    class Circle {
      -float radius
    }
    class Polygon {
      +List~Point~ points
    }
  }
  class Drawable {
    <<interface>>
    +draw(Canvas c) void
  }
  class Canvas
  class Layer {
    +String name
  }
  class Point
  Shape <|-- Circle
  Shape <|-- Polygon
  Drawable <|.. Shape
  Canvas "1" *-- "1..*" Layer : stacks
  Layer "0..1" o-- "0..*" Shape
  Layer --> Layer : above
  Shape ..> Point
  Canvas -- Point
  note for Canvas "One per window"`;

/** Compact displayMode with dependencies and a milestone. */
const GANTT_COMPACT = `---
displayMode: compact
---
gantt
  title Sprint 14
  dateFormat YYYY-MM-DD
  axisFormat %b %d
  excludes weekends
  section Backend
  Auth service :done, b1, 2026-05-04, 3d
  Billing API :crit, active, b2, after b1, 4d
  Webhooks :b3, after b2, 2d
  section Frontend
  Design tokens :done, f1, 2026-05-04, 2d
  Settings UI :active, f2, after f1, 4d
  QA sign-off :milestone, m1, after b3 f2, 0d`;

/** Quoted names and Unicode emoji icons in filenames. */
const TREEVIEW_UNICODE = `treeView
  "🚀 rocket-app/"
    "📦 packages/"
      "🎨 ui/"
      "🔧 utils/"
    "🧪 tests/"
    "📝 README.md"
    "⚙️ config.yaml"`;

/** Anchors and aliases, a folded part, block text, a color, strings that look like numbers, and hints. */
const YAML_COMPOSE = `yaml
%% @arc node services.web tag=PUBLIC
%% @arc node services.db role=store
%% @arc focal-node: services.web.env.LOG_LEVEL
services.worker@{ view: collapsed }
style port fill:#dcfce7
x-base: &base
  restart: always
port: &port 8080
services:
  web:
    <<: *base
    port: *port
    env:
      LOG_LEVEL: debug
      THEME: "#ff8800"
      VERSION: "1.10"
      EMPTY: ""
      NONE: ~
  db:
    image: postgres
  worker:
    image: app
script: |
  if test; then
      pnpm build
  fi
設定: 日本語 🚀 launch
none: []`;

const cases: ReadonlyArray<{
  readonly name: string;
  readonly source: string;
  readonly options: RenderDiagramOptions;
}> = [
  { name: "oauth-chalk-dark-dots", source: example("oauth-refresh"), options: { theme: "chalk", mode: "dark", dots: true } },
  { name: "oauth-arc-auto-framed", source: example("oauth-refresh"), options: { theme: "arc", mode: "auto", framed: true } },
  { name: "webhook-cobalt-light", source: example("webhook-delivery"), options: { theme: "cobalt", mode: "light" } },
  { name: "webhook-ink-dark-no-legend", source: example("webhook-delivery"), options: { theme: "ink", mode: "dark", legend: false } },
  { name: "flowchart-fallback-amber-dark", source: FLOWCHART, options: { engine: "mermaid", theme: "amber", mode: "dark" } },
  { name: "flowchart-fallback-arc-auto", source: FLOWCHART, options: { engine: "mermaid", theme: "arc", mode: "auto" } },
  { name: "flowchart-curated-amber-dark", source: FLOWCHART, options: { theme: "amber", mode: "dark" } },
  { name: "flowchart-curated-arc-auto", source: FLOWCHART, options: { theme: "arc", mode: "auto" } },
  { name: "ingest-cobalt-light-dots", source: example("ingest-pipeline"), options: { theme: "cobalt", mode: "light", dots: true } },
  { name: "order-states-amber-dark", source: example("order-states"), options: { theme: "amber", mode: "dark" } },
  { name: "ticket-states-cobalt-light", source: example("ticket-states"), options: { theme: "cobalt", mode: "light" } },
  { name: "shop-tables-arc-light", source: example("shop-tables"), options: { theme: "arc", mode: "light", dots: true } },
  { name: "tables-curated-cobalt-auto", source: TABLES, options: { theme: "cobalt", mode: "auto" } },
  { name: "states-curated-arc-auto", source: STATES, options: { theme: "arc", mode: "auto" } },
  { name: "payment-classes-arc-light", source: example("payment-classes"), options: { theme: "arc", mode: "light" } },
  { name: "classes-curated-ink-auto", source: CLASSES, options: { theme: "ink", mode: "auto" } },
  { name: "launch-roadmap-arc-dark", source: example("launch-roadmap"), options: { theme: "arc", mode: "dark" } },
  { name: "launch-roadmap-cobalt-auto", source: example("launch-roadmap"), options: { theme: "cobalt", mode: "auto", dots: true } },
  { name: "product-search-arc-auto", source: example("product-search"), options: { theme: "arc", mode: "auto" } },
  { name: "stacked-prs-arc-auto", source: example("stacked-prs"), options: { theme: "arc", mode: "auto", dots: true } },
  // With no kinds, a block for each file is on the plates and not a picture
  { name: "stacked-prs-files-chalk-light", source: example("stacked-prs").replace(/ kind=\S+/g, ""), options: { theme: "chalk", mode: "light" } },
  { name: "gantt-compact-chalk-light", source: GANTT_COMPACT, options: { theme: "chalk", mode: "light" } },
  { name: "project-tree-arc-dark", source: example("project-tree"), options: { theme: "arc", mode: "dark", dots: true } },
  { name: "project-tree-cobalt-auto", source: example("project-tree"), options: { theme: "cobalt", mode: "auto" } },
  { name: "treeview-unicode-chalk-light", source: TREEVIEW_UNICODE, options: { theme: "chalk", mode: "light" } },
  { name: "api-response-arc-dark", source: example("api-response"), options: { theme: "arc", mode: "dark", dots: true } },
  { name: "release-pipeline-amber-auto", source: example("release-pipeline"), options: { theme: "amber", mode: "auto" } },
  { name: "yaml-compose-chalk-light", source: YAML_COMPOSE, options: { theme: "chalk", mode: "light" } },
];

const compare = (file: string, actual: string): void => {
  const path = join(snapshotDir, file);
  if (update || !existsSync(path)) {
    mkdirSync(snapshotDir, { recursive: true });
    writeFileSync(path, actual);
    return;
  }
  assert.equal(actual, readFileSync(path, "utf8"), `${file} differs from its snapshot`);
};

describe("output snapshots", () => {
  for (const c of cases) {
    it(c.name, async () => {
      const out = await Effect.runPromise(
        // Without the bundled fonts, which would be most of every file.
        renderDiagram(c.source, { fonts: "system", ...c.options, formats: ["svg", "drawio.svg", "html"] }),
      );
      compare(`${c.name}.svg`, out.svg);
      assert.ok(out.drawioSvg !== undefined);
      compare(`${c.name}.drawio.svg`, out.drawioSvg);
      assert.ok(out.html !== undefined);
      compare(`${c.name}.html`, out.html);
    });
  }
});

// The theme and mode do not change what is drawn in characters, so each diagram has one file.
const textCases: ReadonlyArray<{ readonly name: string; readonly source: string; readonly charset?: "ascii" }> = [
  { name: "oauth", source: example("oauth-refresh") },
  { name: "oauth-ascii", source: example("oauth-refresh"), charset: "ascii" },
  { name: "webhook", source: example("webhook-delivery") },
  { name: "flowchart-curated", source: FLOWCHART },
  { name: "ingest", source: example("ingest-pipeline") },
  { name: "ingest-ascii", source: example("ingest-pipeline"), charset: "ascii" },
  { name: "order-states", source: example("order-states") },
  { name: "ticket-states", source: example("ticket-states") },
  { name: "shop-tables", source: example("shop-tables") },
  { name: "tables-curated", source: TABLES },
  { name: "tables-curated-ascii", source: TABLES, charset: "ascii" },
  { name: "states-curated", source: STATES },
  { name: "payment-classes", source: example("payment-classes") },
  { name: "classes-curated", source: CLASSES },
  { name: "classes-curated-ascii", source: CLASSES, charset: "ascii" },
  { name: "launch-roadmap", source: example("launch-roadmap") },
  { name: "launch-roadmap-ascii", source: example("launch-roadmap"), charset: "ascii" },
  { name: "product-search", source: example("product-search") },
  { name: "stacked-prs", source: example("stacked-prs") },
  { name: "stacked-prs-ascii", source: example("stacked-prs"), charset: "ascii" },
  { name: "stacked-prs-salesforce", source: example("stacked-prs-salesforce") },
  { name: "gantt-compact", source: GANTT_COMPACT },
  { name: "project-tree", source: example("project-tree") },
  { name: "project-tree-ascii", source: example("project-tree"), charset: "ascii" },
  { name: "treeview-unicode", source: TREEVIEW_UNICODE },
  { name: "api-response", source: example("api-response") },
  { name: "release-pipeline-ascii", source: example("release-pipeline"), charset: "ascii" },
  { name: "yaml-compose", source: YAML_COMPOSE },
];

describe("text snapshots", () => {
  for (const c of textCases) {
    it(c.name, async () => {
      const out = await Effect.runPromise(renderDiagram(c.source, { formats: ["ascii"], ...(c.charset !== undefined ? { charset: c.charset } : {}) }));
      assert.ok(out.ascii !== undefined);
      compare(`${c.name}.txt`, out.ascii);
    });
  }
});
