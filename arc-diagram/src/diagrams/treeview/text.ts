import { solidOver } from "../../contrast.ts";
import { displayWidth, type Glyph } from "../../text/grid.ts";
import { TextScene } from "../../text/scene.ts";
import type { ResolvedTheme } from "../../themes.ts";
import type { TreeLayout } from "./layout.ts";
import type { TreeModel, TreeNode } from "./model.ts";

const HIGHLIGHT_MARK: Glyph = ["▶", ">"];
const DEPTH_STEP = 40;
const BRANCH_OFFSET = 20;
const ROW_STEP = 28;
const GUTTER_X = -20;

const formattedName = (node: TreeNode): string => {
  const base = node.directory && node.label !== "/" ? `${node.label}/` : node.label;
  return node.tag !== undefined && node.tag !== "" ? `${base} [${node.tag}]` : base;
};

/**
 * Turns a laid-out `treeView` into a character-cell `TextScene` for `--formats ascii,ansi`:
 * classic 4-column indented tree branches (`├──` / `╰──` in Unicode, `|--` / `'--` in ASCII),
 * aligned right-column descriptions, and a highlight marker gutter when any row is highlighted.
 */
export const treeViewTextScene = (
  _model: TreeModel,
  layout: TreeLayout,
  theme: ResolvedTheme,
): TextScene => {
  const t = theme.tokens;
  const on = (color: string): string => solidOver(color, t.paper);
  const ink = on(t.ink);
  const link = on(t.link);
  const muted = on(t.muted);
  const accent = on(t.accent);

  const scene = new TextScene({
    cellWidth: 10,
    cellHeight: ROW_STEP,
    rowsInOrder: true,
    maxGap: { columns: 1000, rows: 1 },
  });

  const hasHighlights = layout.rows.some((r) => r.node.highlighted);
  if (hasHighlights) {
    scene.needX(GUTTER_X, 0, 2);
  }

  let maxDepth = 0;
  let maxLeftCols = 0;
  const rowTexts = layout.rows.map((r) => {
    const text = formattedName(r.node);
    maxDepth = Math.max(maxDepth, r.node.depth);
    maxLeftCols = Math.max(maxLeftCols, r.node.depth * 4 + displayWidth(text));
    return text;
  });

  // Exact 4-column tree indentation per depth: 2 cols for branch arm (`├─` / `╰─`), 2 cols to label (`─ `).
  for (let d = 0; d < maxDepth; d += 1) {
    const base = d * DEPTH_STEP;
    scene.needX(base, base + BRANCH_OFFSET, 2);
    scene.needX(base + BRANCH_OFFSET, (d + 1) * DEPTH_STEP, 2);
  }

  const hasDescriptions = layout.rows.some((r) => r.node.description !== undefined);
  const descX = (maxDepth + 2) * DEPTH_STEP;
  if (hasDescriptions) {
    scene.needX(0, descX, maxLeftCols + 3);
  }

  // Register row labels first so parent text occupies `(depth * DEPTH_STEP, rowY)` before downward
  // stems touch that cell, keeping every character of every parent label intact.
  layout.rows.forEach((row, i) => {
    const y = i * ROW_STEP;
    const x = row.node.depth * DEPTH_STEP;
    const text = rowTexts[i]!;
    const paint = row.node.highlighted
      ? { fg: accent, bold: true }
      : row.node.directory
        ? { fg: link, bold: true }
        : { fg: ink };
    scene.textAt(x, y, text, paint);

    if (row.node.highlighted) {
      scene.mark({ x: GUTTER_X, y }, HIGHLIGHT_MARK, { fg: accent, bold: true });
    }
    if (row.node.description !== undefined) {
      scene.textAt(descX, y, row.node.description, { fg: muted });
    }
  });

  // Draw orthogonal tree stems and branches in parent-child order.
  for (const parent of layout.rows) {
    const children = parent.node.childIndices;
    if (children.length === 0) continue;
    const stemX = parent.node.depth * DEPTH_STEP;
    const branchEndX = stemX + BRANCH_OFFSET;
    let prevRow = parent.index;
    children.forEach((childIndex, k) => {
      const isLast = k === children.length - 1;
      scene.line(
        [
          { x: stemX, y: prevRow * ROW_STEP },
          { x: stemX, y: childIndex * ROW_STEP },
          { x: branchEndX, y: childIndex * ROW_STEP },
        ],
        {
          stroke: "light",
          paint: { fg: muted },
          round: isLast,
        },
      );
      prevRow = childIndex;
    });
  }

  return scene;
};
