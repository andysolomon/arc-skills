import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import { layoutTreeView } from "../src/diagrams/treeview/layout.ts";
import { MAX_CURATED_TREE_NODES } from "../src/diagrams/treeview/model.ts";
import {
  normalizeTreeViewModel,
  parseMarkdownRuns,
  type MermaidTreeViewConfig,
  type NormalizeTreeViewOptions,
} from "../src/diagrams/treeview/normalize.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";

const normalize = async (source: string, options: NormalizeTreeViewOptions = {}) => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  assert.equal(prepared.diagramType, "treeView");
  const config = (prepared.prepared.config as { readonly treeView?: MermaidTreeViewConfig }).treeView;
  return Effect.runPromise(
    normalizeTreeViewModel(prepared.model, prepared.annotations, { config, ...options }),
  );
};

const fallbackReason = async (source: string): Promise<string> => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  const config = (prepared.prepared.config as { readonly treeView?: MermaidTreeViewConfig }).treeView;
  const err = await Effect.runPromise(
    Effect.flip(normalizeTreeViewModel(prepared.model, prepared.annotations, { config })),
  );
  assert.equal(err._tag, "CuratedRenderUnsupportedError");
  return err.reason;
};

describe("treeView normalization", () => {
  it("normalizes indented directories, files, and synthetic root /", async () => {
    const model = await normalize(`treeView
    "my-project/"
        "src/"
            "App.tsx"
            "index.js"
        "package.json"
`);
    assert.equal(model.rows.length, 6);
    assert.equal(model.rows[0]!.label, "/");
    assert.equal(model.rows[0]!.synthetic, true);
    assert.equal(model.rows[0]!.directory, true);
    assert.deepEqual(model.rows[0]!.childIndices, [1]);
    assert.equal(model.rows[1]!.label, "my-project");
    assert.equal(model.rows[1]!.directory, true);
    assert.equal(model.rows[1]!.depth, 1);
    assert.equal(model.rows[3]!.label, "App.tsx");
    assert.equal(model.rows[3]!.directory, false);
    assert.equal(model.rows[3]!.depth, 3);
    assert.equal(model.rows[3]!.path, "my-project/src/App.tsx");
    assert.deepEqual(model.warnings, []);
  });

  it("supports treeView-beta, box-drawing prefixes, highlights, and descriptions", async () => {
    const model = await normalize(`treeView-beta
├── src/
│   ├── App.tsx :::highlight ## main component
│   └── index.js ## entry point
└── README.md
`);
    assert.equal(model.rows.length, 5);
    const app = model.rows.find((r) => r.label === "App.tsx")!;
    assert.equal(app.highlighted, true);
    assert.equal(app.description, "main component");
    const idx = model.rows.find((r) => r.label === "index.js")!;
    assert.equal(idx.highlighted, false);
    assert.equal(idx.description, "entry point");
    const readme = model.rows.find((r) => r.label === "README.md")!;
    assert.equal(readme.depth, 1);
  });

  it("resolves frontmatter icon config maps, per-node icons, and icon() suppression", async () => {
    const model = await normalize(`---
config:
  treeView:
    showIcons: true
    extensionIcons:
      .tsx: logos:react
      .ts: logos:typescript-icon
    filenameIcons:
      Dockerfile: logos:docker-icon
---
treeView
  "my-project/"
    "src/"
      "App.tsx"
      "utils.ts"
    "Dockerfile"
    "notes.txt" icon()
    "mystery.dat" icon(custom:thing)
    "README.md"
`);
    assert.equal(model.showIcons, true);
    const byName = new Map(model.rows.map((r) => [r.label, r]));
    assert.equal(byName.get("/")?.icon?.glyph, "folder");
    assert.equal(byName.get("my-project")?.icon?.glyph, "folder");
    assert.equal(byName.get("App.tsx")?.icon?.glyph, "react");
    assert.equal(byName.get("utils.ts")?.icon?.glyph, "typescript");
    assert.equal(byName.get("Dockerfile")?.icon?.glyph, "docker");
    assert.equal(byName.get("notes.txt")?.icon, undefined);
    assert.equal(byName.get("README.md")?.icon?.glyph, "file");
    assert.equal(byName.get("mystery.dat")?.icon?.glyph, "unknown");
    assert.equal(model.warnings.length, 1);
    assert.match(model.warnings[0]!, /custom:thing/);
  });

  it("lifts recognized leading Unicode emoji icons into vector glyphs while preserving plain labels", async () => {
    const model = await normalize(`treeView
  "🚀 rocket-app/"
    "📦 packages/"
      "🎨 ui/"
      "🔧 utils/"
    "🧪 tests/"
    "📝 README.md"
    "⚙️ config.yaml"
`);
    const rocket = model.rows[1]!;
    assert.equal(rocket.label, "🚀 rocket-app");
    assert.equal(rocket.svgLabel, "rocket-app");
    assert.equal(rocket.icon?.glyph, "rocket");
    const cfg = model.rows.find((r) => r.svgLabel === "config.yaml")!;
    assert.equal(cfg.label, "⚙️ config.yaml");
    assert.equal(cfg.icon?.glyph, "config");
  });

  it("parses inline markdown runs and decodes HTML entities", async () => {
    const runs = parseMarkdownRuns("`build **core** and *ui* in \`ts\``");
    assert.deepEqual(runs, [
      { text: "build " },
      { text: "core", bold: true },
      { text: " and " },
      { text: "ui", italic: true },
      { text: " in " },
      { text: "ts", code: true },
    ]);

    const model = await normalize(`treeView
  title My &amp; Tree
  "\`bold **ui**\`/"
  "notes &amp; specs.md" ## A &lt; B
`);
    assert.equal(model.title, "My & Tree");
    assert.equal(model.rows[1]!.label, "bold ui");
    assert.ok(model.rows[1]!.runs !== undefined);
    assert.equal(model.rows[2]!.label, "notes & specs.md");
    assert.equal(model.rows[2]!.description, "A < B");
  });

  it("hoists an explicit single / root without adding a blank row", async () => {
    const model = await normalize(`treeView
  "/"
    "src/"
      "app.ts"
`);
    assert.equal(model.rows.length, 3);
    assert.equal(model.rows[0]!.label, "/");
    assert.equal(model.rows[0]!.synthetic, false);
    assert.equal(model.rows[1]!.label, "src");
    assert.equal(model.rows[2]!.label, "app.ts");
  });

  it("applies %% @arc focal-node and node tag/sub/role annotations", async () => {
    const model = await normalize(`treeView
  %% @arc focal-node: src/App.tsx
  %% @arc node src/index.ts tag=BOOT sub="boots router"
  src/
    App.tsx
    index.ts
`);
    const app = model.rows.find((r) => r.label === "App.tsx")!;
    assert.equal(app.highlighted, true);
    const idx = model.rows.find((r) => r.label === "index.ts")!;
    assert.equal(idx.tag, "BOOT");
    assert.equal(idx.description, "boots router");

    const layout = layoutTreeView(model);
    const idxRow = layout.rows.find((r) => r.node.label === "index.ts")!;
    assert.ok(idxRow.tagBox !== undefined);
    assert.ok(idxRow.descriptionBox !== undefined);
    assert.ok(idxRow.descriptionBox!.x > idxRow.tagBox!.x + idxRow.tagBox!.width);
  });

  it("falls back to Mermaid when empty or exceeding MAX_CURATED_TREE_NODES", async () => {
    assert.match(await fallbackReason("treeView\n"), /no nodes/);
    const many = [
      "treeView",
      ...Array.from({ length: MAX_CURATED_TREE_NODES + 1 }, (_, i) => `  file-${i}.ts`),
    ].join("\n");
    assert.match(await fallbackReason(many), /at most/);
  });
});
