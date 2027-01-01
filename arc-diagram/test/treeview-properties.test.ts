/**
 * Property tests for the curated treeView layout. Each property runs on Mermaid source that
 * fast-check generates, through the real Mermaid parser, normalizer and layout.
 *
 * These sample inputs; they prove nothing. A pass means no failure in the runs below.
 * The seed is fixed so a failure reproduces. Set FC_SEED to try other inputs and FC_RUNS
 * to run more: `FC_SEED=$RANDOM FC_RUNS=2000 npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import fc from "fast-check";
import type { Rect } from "../src/diagrams/flowchart/layout.ts";
import { buildTreeViewMxFile } from "../src/diagrams/treeview/drawio.ts";
import { layoutTreeView, type TreeLayout } from "../src/diagrams/treeview/layout.ts";
import type { TreeModel } from "../src/diagrams/treeview/model.ts";
import {
  normalizeTreeViewModel,
  type MermaidTreeViewConfig,
} from "../src/diagrams/treeview/normalize.ts";
import { treeViewTextScene } from "../src/diagrams/treeview/text.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";
import { resolveTheme } from "../src/themes.ts";
import { drawioCells } from "./drawio-cells.ts";
import { textProblems } from "./text-checks.ts";

const EPS = 0.01;
const contains = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x - EPS &&
  inner.y >= outer.y - EPS &&
  inner.x + inner.width <= outer.x + outer.width + EPS &&
  inner.y + inner.height <= outer.y + outer.height + EPS;
const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width - EPS &&
  b.x < a.x + a.width - EPS &&
  a.y < b.y + b.height - EPS &&
  b.y < a.y + a.height - EPS;
const describeRect = (r: Rect): string =>
  `[${r.x.toFixed(1)}, ${r.y.toFixed(1)}, ${r.width.toFixed(1)}x${r.height.toFixed(1)}]`;

const RUNS = Number(process.env["FC_RUNS"] ?? 1000);
const SEED = Number(process.env["FC_SEED"] ?? 20261231);
const params = { numRuns: RUNS, seed: SEED, includeErrorInReport: true };
const THEME = await Effect.runPromise(resolveTheme("arc", "light"));

// ---------------------------------------------------------------- generator

const nameBase = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.constantFrom(
      "src",
      "components",
      "App.tsx",
      "index.ts",
      "utils.ts",
      "styles.css",
      "Dockerfile",
      "README.md",
      "package.json",
      "Team Drive",
      "Q1 Review.pdf",
      "style guide.md",
    ),
  },
  { weight: 1, arbitrary: fc.constantFrom("🚀 rocket-app", "📦 packages", "🎨 ui", "🔧 utils", "⚙️ config.yaml", "🧪 tests") },
  { weight: 1, arbitrary: fc.integer({ min: 14, max: 36 }).map((n) => "w".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 8 }).map((n) => "設定".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 8 }).map((n) => "модуль".repeat(n)) },
);

interface GenEntry {
  readonly name: string;
  readonly directory: boolean;
  readonly depth: number;
  readonly highlighted: boolean;
  readonly icon: "" | "none" | "logos:react" | "logos:typescript-icon" | "logos:docker-icon" | "file" | "folder";
  readonly description: string | null;
  readonly tag: string | null;
}

interface GenTree {
  readonly showIcons: boolean;
  readonly showLegend: boolean;
  readonly legendRename: string | null;
  readonly entries: ReadonlyArray<GenEntry>;
}

const genTree: fc.Arbitrary<GenTree> = fc
  .record({
    showIcons: fc.boolean(),
    showLegend: fc.boolean(),
    legendRename: fc.option(
      fc.constantFrom("Changed in PR", "Files modified in this pull request and awaiting review"),
      { freq: 5 },
    ),
    count: fc.integer({ min: 1, max: 20 }),
  })
  .chain(({ showIcons, showLegend, legendRename, count }) =>
    fc
      .array(
        fc.record({
          name: nameBase,
          directory: fc.boolean(),
          step: fc.constantFrom(-2, -1, 0, 1, 1),
          highlighted: fc.integer({ min: 0, max: 5 }).map((n) => n === 0),
          icon: fc.constantFrom(
            "" as const,
            "" as const,
            "" as const,
            "none" as const,
            "logos:react" as const,
            "logos:typescript-icon" as const,
            "logos:docker-icon" as const,
            "file" as const,
            "folder" as const,
          ),
          description: fc.option(
            fc.constantFrom(
              "main component",
              "entry point",
              "environment variables",
              "shared helpers and codecs",
              "計画メモ",
            ),
            { freq: 3 },
          ),
          tag: fc.option(fc.constantFrom("CORE", "API", "NEW", "GEN"), { freq: 5 }),
        }),
        { minLength: count, maxLength: count },
      )
      .map((raw) => {
        const entries: Array<GenEntry> = [];
        let depth = 0;
        for (const item of raw) {
          depth = entries.length === 0 ? 0 : Math.max(0, Math.min(depth + item.step, 5));
          entries.push({
            name: item.name,
            directory: item.directory,
            depth,
            highlighted: item.highlighted,
            icon: item.icon,
            description: item.description,
            tag: item.tag,
          });
        }
        return { showIcons, showLegend, legendRename, entries };
      }),
  );

const toMermaid = (tree: GenTree): string => {
  const lines: Array<string> = [];
  if (tree.showIcons) {
    lines.push(
      "---",
      "config:",
      "  treeView:",
      "    showIcons: true",
      "    extensionIcons:",
      "      .tsx: logos:react",
      "      .ts: logos:typescript-icon",
      "    filenameIcons:",
      "      Dockerfile: logos:docker-icon",
      "---",
    );
  }
  lines.push("treeView");
  if (tree.legendRename !== null && tree.entries.some((e) => e.highlighted)) {
    lines.push(`  %% @arc legend "Highlighted"="${tree.legendRename}"`);
  }
  // Emit tag annotations using unique names only when unambiguous to avoid colliding on repeated labels.
  const counts = new Map<string, number>();
  for (const e of tree.entries) counts.set(e.name, (counts.get(e.name) ?? 0) + 1);
  for (const e of tree.entries) {
    if (e.tag !== null && counts.get(e.name) === 1 && !/\s/.test(e.name)) {
      lines.push(`  %% @arc node ${e.name} tag=${e.tag}`);
    }
  }
  for (const e of tree.entries) {
    const indent = "  ".repeat(e.depth + 1);
    const written = `"${e.name}${e.directory ? "/" : ""}"`;
    const parts = [written];
    if (e.icon === "none") parts.push("icon()");
    else if (e.icon !== "") parts.push(`icon(${e.icon})`);
    if (e.highlighted) parts.push(":::highlight");
    if (e.description !== null) parts.push(`## ${e.description}`);
    lines.push(`${indent}${parts.join(" ")}`);
  }
  return lines.join("\n");
};

const build = async (
  source: string,
  showLegend?: boolean,
): Promise<{ readonly model: TreeModel; readonly layout: TreeLayout }> => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  const config = (prepared.prepared.config as { readonly treeView?: MermaidTreeViewConfig }).treeView;
  const model = await Effect.runPromise(
    normalizeTreeViewModel(prepared.model, prepared.annotations, { config }),
  );
  const layout = layoutTreeView(model, {
    showLegend,
    legendNames: prepared.annotations.legendNames,
  });
  return { model, layout };
};

/** All elements of a laid-out treeView that must lie inside the canvas. */
const checkCanvas = (layout: TreeLayout, source: string): void => {
  const canvas: Rect = { x: 0, y: 0, width: layout.width, height: layout.height };
  const mustHold = (what: string, rect: Rect) => {
    assert.ok(
      contains(canvas, rect),
      `${what} ${describeRect(rect)} is outside canvas ${layout.width}x${layout.height}\n${source}`,
    );
  };

  for (const row of layout.rows) {
    mustHold(`row box ${row.node.id}`, row.box);
    mustHold(`row label ${row.node.id}`, row.labelBox);
    assert.ok(
      contains(row.box, row.labelBox),
      `label ${row.node.id} ${describeRect(row.labelBox)} spills outside row box ${describeRect(row.box)}\n${source}`,
    );
    if (row.iconBox !== undefined) {
      mustHold(`row icon ${row.node.id}`, row.iconBox);
      assert.ok(
        contains(row.box, row.iconBox),
        `icon ${row.node.id} ${describeRect(row.iconBox)} spills outside row box ${describeRect(row.box)}\n${source}`,
      );
    }
    if (row.tagBox !== undefined) {
      mustHold(`row tag ${row.node.id}`, row.tagBox);
      assert.ok(
        contains(row.box, row.tagBox),
        `tag ${row.node.id} ${describeRect(row.tagBox)} spills outside row box ${describeRect(row.box)}\n${source}`,
      );
    }
    if (row.descriptionBox !== undefined) {
      mustHold(`row description ${row.node.id}`, row.descriptionBox);
      assert.ok(
        contains(row.box, row.descriptionBox),
        `description ${row.node.id} ${describeRect(row.descriptionBox)} spills outside row box ${describeRect(row.box)}\n${source}`,
      );
    }
  }

  for (const edge of layout.edges) {
    mustHold(`edge ${edge.from}->${edge.to}`, edge.box);
  }

  if (layout.legend !== undefined) {
    assert.ok(
      layout.legend.separatorY >= 0 && layout.legend.separatorY <= layout.height,
      `legend separator ${layout.legend.separatorY} off canvas ${layout.height}\n${source}`,
    );
    for (const item of layout.legend.items) {
      mustHold(`legend "${item.label}"`, {
        x: item.x,
        y: item.y - 8,
        width: item.width,
        height: 18,
      });
    }
  }
};

// ---------------------------------------------------------------- properties

describe("treeView layout properties (fast-check)", () => {
  it("draws nothing off the canvas", async () => {
    await fc.assert(
      fc.asyncProperty(genTree, async (tree) => {
        const source = toMermaid(tree);
        const { layout } = await build(source, tree.showLegend);
        checkCanvas(layout, source);
      }),
      params,
    );
  });

  it("draws nothing off the canvas on narrow highlighted tree with long legend", async () => {
    const source = `treeView
  %% @arc legend "Highlighted"="Files modified in this pull request and awaiting review"
  "a.ts" :::highlight
`;
    const prepared = await Effect.runPromise(prepareMermaid(source));
    const model = await Effect.runPromise(normalizeTreeViewModel(prepared.model, prepared.annotations));
    const layout = layoutTreeView(model, { legendNames: prepared.annotations.legendNames });
    checkCanvas(layout, source);
  });

  it("keeps rows strictly ordered vertically without overlapping boxes or colliding descriptions", async () => {
    await fc.assert(
      fc.asyncProperty(genTree, async (tree) => {
        const source = toMermaid(tree);
        const { layout } = await build(source, tree.showLegend);
        for (let i = 1; i < layout.rows.length; i += 1) {
          const prev = layout.rows[i - 1]!;
          const curr = layout.rows[i]!;
          assert.ok(
            curr.box.y > prev.box.y + prev.box.height,
            `row ${curr.index} collides vertically with row ${prev.index}\n${source}`,
          );
          assert.ok(!overlaps(prev.box, curr.box), `row boxes overlap\n${source}`);
        }
        if (layout.descriptionColumnX !== undefined) {
          for (const row of layout.rows) {
            const leftEnd = row.tagBox !== undefined
              ? row.tagBox.x + row.tagBox.width
              : row.labelBox.x + row.labelBox.width;
            assert.ok(
              layout.descriptionColumnX > leftEnd,
              `description column ${layout.descriptionColumnX} collides with row ${row.node.id} ending at ${leftEnd}\n${source}`,
            );
            if (row.descriptionBox !== undefined) {
              assert.equal(row.descriptionBox.x, layout.descriptionColumnX);
            }
          }
        }
      }),
      { ...params, numRuns: Math.min(RUNS, 200) },
    );
  });

  it("keeps connectors attached to parents and children with deeper child indentation", async () => {
    await fc.assert(
      fc.asyncProperty(genTree, async (tree) => {
        const source = toMermaid(tree);
        const { layout } = await build(source, tree.showLegend);
        for (const edge of layout.edges) {
          const parent = layout.rows[edge.parentRow]!;
          const child = layout.rows[edge.childRow]!;
          assert.equal(edge.from, parent.node.id);
          assert.equal(edge.to, child.node.id);
          assert.ok(child.contentX > parent.contentX, `child not indented past parent\n${source}`);
          assert.ok(edge.stemX >= parent.box.x && edge.stemX <= parent.box.x + parent.box.width);
          assert.equal(edge.branchEndX, child.box.x);
          assert.equal(edge.endY, child.centerY);
          assert.ok(edge.endY > edge.startY, `edge goes upward\n${source}`);
        }
      }),
      { ...params, numRuns: Math.min(RUNS, 200) },
    );
  });

  it("exports valid draw.io cells for every node and connector", async () => {
    await fc.assert(
      fc.asyncProperty(genTree, async (tree) => {
        const source = toMermaid(tree);
        const { model, layout } = await build(source, tree.showLegend);
        const xml = buildTreeViewMxFile(model, layout, THEME);
        const cells = drawioCells(xml);
        for (const row of layout.rows) {
          const cell = cells.get(`n-${row.index}`);
          assert.ok(cell !== undefined && cell.kind === "vertex", `missing vertex n-${row.index}\n${source}`);
        }
        for (const edge of layout.edges) {
          const cell = cells.get(`e-${edge.index}`);
          assert.ok(cell !== undefined && cell.kind === "edge", `missing edge e-${edge.index}\n${source}`);
          assert.ok(cells.has(cell.source ?? "") && cells.has(cell.target ?? ""));
        }
      }),
      { ...params, numRuns: Math.min(RUNS, 100) },
    );
  });

  it("draws every label and description cleanly in Unicode and ASCII text", async () => {
    await fc.assert(
      fc.asyncProperty(genTree, async (tree) => {
        const source = toMermaid(tree);
        const { model, layout } = await build(source, tree.showLegend);
        const scene = treeViewTextScene(model, layout, THEME);
        const expected = [
          ...model.rows.map((r) => r.label),
          ...model.rows.flatMap((r) => (r.description !== undefined ? [r.description] : [])),
        ];
        assert.deepEqual(textProblems(scene, expected), [], source);
      }),
      { ...params, numRuns: Math.min(RUNS, 150) },
    );
  });
});
