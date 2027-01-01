import type { Rect } from "../flowchart/layout.ts";
import { renameLegend, type LegendNames } from "../shared/legend.ts";
import { boldTextWidth, estimateTextWidth, isWideChar, snap4 } from "../shared/text.ts";
import type { TreeModel, TreeNode } from "./model.ts";

export const MARGIN = 36;
export const ROW_HEIGHT = 28;
export const ROW_BOX_H = 24;
export const ROW_BOX_INSET_Y = (ROW_HEIGHT - ROW_BOX_H) / 2;
export const ROW_RADIUS = 4;
export const ROW_PAD_X = 6;
export const INDENT_STEP = 24;
/** Horizontal offset from a parent's content start to its downward vertical trunk (with / without icon). */
export const STEM_INSET_ICON = 7;
export const STEM_INSET_PLAIN = 5;
export const ICON_SIZE = 14;
export const ICON_GAP = 6;
export const TAG_GAP = 8;
export const TAG_HEIGHT = 18;
export const TAG_PAD_X = 6;
export const DESC_GAP = 24;
export const HIGHLIGHT_OVERHANG = 8;
export const ELBOW_RADIUS = 4;

export const LABEL_FONT_SIZE = 13;
export const DESC_FONT_SIZE = 12;
export const TAG_FONT_SIZE = 10.5;
export const LEGEND_FONT_SIZE = 10.5;

export interface PositionedTreeRow {
  readonly index: number;
  readonly node: TreeNode;
  readonly centerY: number;
  /** X coordinate where the row's content (icon or label) begins. */
  readonly contentX: number;
  /** Outer bounding box of the row (used for highlight band and parts.json). */
  readonly box: Rect;
  readonly iconBox?: Rect | undefined;
  readonly labelBox: Rect;
  readonly tagBox?: Rect | undefined;
  readonly descriptionBox?: Rect | undefined;
}

export interface PositionedTreeEdge {
  readonly index: number;
  readonly parentRow: number;
  readonly childRow: number;
  readonly from: string;
  readonly to: string;
  readonly stemX: number;
  readonly startY: number;
  readonly endY: number;
  readonly branchEndX: number;
  readonly isLast: boolean;
  /** Bounding box enclosing the vertical stem and horizontal branch. */
  readonly box: Rect;
}

export type TreeLegendKind = "directory" | "file" | "highlight";

export interface TreeLegendItem {
  readonly kind: TreeLegendKind;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

export interface TreeLegend {
  readonly left: number;
  readonly separatorY: number;
  readonly eyebrowY: number;
  readonly items: ReadonlyArray<TreeLegendItem>;
}

export interface TreeLayout {
  readonly width: number;
  readonly height: number;
  readonly rows: ReadonlyArray<PositionedTreeRow>;
  readonly edges: ReadonlyArray<PositionedTreeEdge>;
  readonly descriptionColumnX?: number | undefined;
  readonly legend?: TreeLegend | undefined;
}

export interface TreeLayoutOptions {
  readonly showLegend?: boolean | undefined;
  readonly legendNames?: LegendNames | undefined;
  readonly warnings?: Array<string> | undefined;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

/**
 * Estimates rendered text width for tree filenames and descriptions, handling emoji graphemes
 * (which render ~1.25em wide, without double-counting variation selectors or ZWJ sequences),
 * CJK wide glyphs, and bold directory names.
 */
export const measureTreeText = (text: string, fontSize: number, bold = false): number => {
  if (text.length === 0) return 0;
  let hasEmoji = false;
  for (const ch of text) {
    if (PICTOGRAPHIC.test(ch)) {
      hasEmoji = true;
      break;
    }
  }
  if (!hasEmoji) {
    return bold ? boldTextWidth(text, fontSize) : estimateTextWidth(text, fontSize, 0.62);
  }
  let units = 0;
  for (const { segment } of segmenter.segment(text)) {
    if (PICTOGRAPHIC.test(segment)) {
      units += 1.25;
      continue;
    }
    const cp = segment.codePointAt(0) ?? 0;
    if (isWideChar(cp)) {
      units += 1.0;
    } else if (cp === 0x20) {
      units += 0.36;
    } else {
      units += bold ? 0.68 : 0.62;
    }
  }
  return snap4(Math.ceil(units * fontSize));
};

/**
 * Lays out a normalized `TreeModel` onto a 4px grid.
 * Guarantees every row, icon, label, tag, description, connector edge, and legend item stays
 * strictly inside `[0, width] x [0, height]` with zero row overlaps.
 */
export const layoutTreeView = (
  model: TreeModel,
  options: TreeLayoutOptions = {},
): TreeLayout => {
  // Pass 1: horizontal content metrics for each row (before column-aligned descriptions & highlights).
  const prelim = model.rows.map((node, index) => {
    const rowTop = MARGIN + index * ROW_HEIGHT;
    const centerY = rowTop + ROW_HEIGHT / 2;
    const contentX = MARGIN + ROW_PAD_X + node.depth * INDENT_STEP;
    const hasIcon = node.icon !== undefined;
    const iconBox: Rect | undefined = hasIcon
      ? {
          x: contentX,
          y: centerY - ICON_SIZE / 2,
          width: ICON_SIZE,
          height: ICON_SIZE,
        }
      : undefined;
    const labelOffset = hasIcon ? ICON_SIZE + ICON_GAP : node.synthetic && node.label === "/" ? 2 : 0;
    const labelX = contentX + labelOffset;
    const labelW = Math.max(8, measureTreeText(node.svgLabel, LABEL_FONT_SIZE, node.directory));
    const labelBox: Rect = {
      x: labelX,
      y: centerY - LABEL_FONT_SIZE / 2 - 1,
      width: labelW,
      height: LABEL_FONT_SIZE + 2,
    };

    let tagBox: Rect | undefined;
    if (node.tag !== undefined && node.tag !== "") {
      const tagTextW = estimateTextWidth(node.tag, TAG_FONT_SIZE, 0.62, 0.04);
      const tagW = snap4(tagTextW + TAG_PAD_X * 2);
      tagBox = {
        x: labelBox.x + labelBox.width + TAG_GAP,
        y: centerY - TAG_HEIGHT / 2,
        width: tagW,
        height: TAG_HEIGHT,
      };
    }

    const leftRight = tagBox !== undefined ? tagBox.x + tagBox.width : labelBox.x + labelBox.width;
    return { index, node, rowTop, centerY, contentX, iconBox, labelBox, tagBox, leftRight };
  });

  const maxLeftRight = prelim.reduce((m, r) => Math.max(m, r.leftRight), MARGIN + ROW_PAD_X + 24);
  const hasDescriptions = prelim.some((r) => r.node.description !== undefined);
  const descriptionColumnX = hasDescriptions ? snap4(maxLeftRight + DESC_GAP) : undefined;

  // Pass 2: place right-aligned descriptions and compute shared tree right edge.
  let contentRight = maxLeftRight + ROW_PAD_X;
  const withDescriptions = prelim.map((r) => {
    if (descriptionColumnX === undefined || r.node.description === undefined) {
      return { ...r, descriptionBox: undefined };
    }
    const descW = Math.max(8, measureTreeText(r.node.description, DESC_FONT_SIZE, false));
    const descriptionBox: Rect = {
      x: descriptionColumnX,
      y: r.centerY - DESC_FONT_SIZE / 2 - 1,
      width: descW,
      height: DESC_FONT_SIZE + 2,
    };
    contentRight = Math.max(contentRight, descriptionBox.x + descriptionBox.width + ROW_PAD_X);
    return { ...r, descriptionBox };
  });

  const hasHighlights = withDescriptions.some((r) => r.node.highlighted);
  const highlightRight = snap4(contentRight + (hasHighlights ? HIGHLIGHT_OVERHANG : 0));

  // Pass 3: finalize row boxes (highlighted rows extend cleanly across the shared right edge).
  const rows: ReadonlyArray<PositionedTreeRow> = withDescriptions.map((r) => {
    const boxX = r.contentX - ROW_PAD_X;
    const ownRight =
      r.descriptionBox !== undefined
        ? r.descriptionBox.x + r.descriptionBox.width + ROW_PAD_X
        : r.leftRight + ROW_PAD_X;
    const right = r.node.highlighted ? highlightRight : ownRight;
    const box: Rect = {
      x: boxX,
      y: r.rowTop + ROW_BOX_INSET_Y,
      width: Math.max(12, right - boxX),
      height: ROW_BOX_H,
    };
    return {
      index: r.index,
      node: r.node,
      centerY: r.centerY,
      contentX: r.contentX,
      box,
      ...(r.iconBox !== undefined ? { iconBox: r.iconBox } : {}),
      labelBox: r.labelBox,
      ...(r.tagBox !== undefined ? { tagBox: r.tagBox } : {}),
      ...(r.descriptionBox !== undefined ? { descriptionBox: r.descriptionBox } : {}),
    };
  });

  // Pass 4: build parent -> child orthogonal connector edges.
  // Each parent's children chain vertically down from parent.box bottom to the last child's
  // centerY, so the union forms a single seamless trunk with zero double-drawn overlaps and each
  // edge maps 1:1 to a `<path data-tree-edge-index="...">` for parts.json.
  const edges: Array<PositionedTreeEdge> = [];
  for (const parent of rows) {
    const children = parent.node.childIndices;
    if (children.length === 0) continue;
    const stemX = parent.contentX + (parent.iconBox !== undefined ? STEM_INSET_ICON : STEM_INSET_PLAIN);
    let prevY = parent.box.y + parent.box.height;
    children.forEach((childIndex, k) => {
      const child = rows[childIndex]!;
      const startY = prevY;
      const endY = child.centerY;
      const branchEndX = child.box.x;
      const isLast = k === children.length - 1;
      edges.push({
        index: edges.length,
        parentRow: parent.index,
        childRow: child.index,
        from: parent.node.id,
        to: child.node.id,
        stemX,
        startY,
        endY,
        branchEndX,
        isLast,
        box: {
          x: Math.min(stemX, branchEndX),
          y: Math.min(startY, endY),
          width: Math.abs(branchEndX - stemX),
          height: Math.abs(endY - startY),
        },
      });
      prevY = endY;
    });
  }

  const treeBottom = MARGIN + rows.length * ROW_HEIGHT;
  const maxRight = rows.reduce((m, r) => Math.max(m, r.box.x + r.box.width), MARGIN + 60);
  let width = snap4(maxRight + MARGIN);
  let height = snap4(treeBottom + MARGIN);

  // Pass 5: optional legend (shown by default only when rows are highlighted, or when explicitly
  // requested via `showLegend: true` or `%% @arc legend "..."="..."`).
  const hasExplicitLegendNames = Object.keys(options.legendNames ?? {}).length > 0;
  const candidateEntries: Array<{ readonly kind: TreeLegendKind; readonly label: string }> = [];
  if (hasHighlights) {
    candidateEntries.push({ kind: "highlight", label: "Highlighted" });
  } else if (options.showLegend === true || hasExplicitLegendNames) {
    if (rows.some((r) => r.node.directory && !r.node.synthetic)) {
      candidateEntries.push({ kind: "directory", label: "Directory" });
    }
    if (rows.some((r) => !r.node.directory)) {
      candidateEntries.push({ kind: "file", label: "File" });
    }
  }

  const named = renameLegend(candidateEntries, options);
  let legend: TreeLegend | undefined;
  if (options.showLegend !== false && named.length > 0) {
    const separatorY = snap4(treeBottom + 20);
    const eyebrowY = separatorY + 18;
    const minRowWidth = Math.max(width, 280);
    let x = MARGIN;
    let y = separatorY + 40;
    const items: Array<TreeLegendItem> = [];
    for (const entry of named) {
      const swatchW = 24;
      const labelW = estimateTextWidth(entry.label, LEGEND_FONT_SIZE, 0.62);
      const itemW = snap4(swatchW + 8 + labelW);
      if (x > MARGIN && x + itemW > minRowWidth - MARGIN) {
        x = MARGIN;
        y += 28;
      }
      items.push({ kind: entry.kind, label: entry.label, x, y, width: itemW });
      width = Math.max(width, snap4(x + itemW + MARGIN));
      x = snap4(x + itemW + 24);
    }
    height = snap4(y + 30);
    legend = { left: MARGIN, separatorY, eyebrowY, items };
  }

  return {
    width,
    height,
    rows,
    edges,
    ...(descriptionColumnX !== undefined ? { descriptionColumnX } : {}),
    ...(legend !== undefined ? { legend } : {}),
  };
};
