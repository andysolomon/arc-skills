import type { Html } from "effect/ui/html";
import { rgba, type ResolvedTheme } from "../../themes.ts";
import { num } from "../shared/drawio.ts";
import { renderDotOverlay, renderDotPatternDef, type CuratedView } from "../shared/svg.ts";
import { getTreeIconGlyph, type IconPrimitive } from "./icons.ts";
import {
  DESC_FONT_SIZE,
  ELBOW_RADIUS,
  LABEL_FONT_SIZE,
  LEGEND_FONT_SIZE,
  measureTreeText,
  ROW_RADIUS,
  TAG_FONT_SIZE,
  type PositionedTreeEdge,
  type PositionedTreeRow,
  type TreeLayout,
  type TreeLegendItem,
} from "./layout.ts";
import type { TreeIconTone, TreeModel } from "./model.ts";

export interface TreeViewSvgProps {
  readonly model: TreeModel;
  readonly layout: TreeLayout;
  readonly theme: ResolvedTheme;
  readonly adaptiveDarkTheme?: ResolvedTheme | undefined;
  readonly dots: boolean;
}

const iconColorFor = (theme: ResolvedTheme, tone: TreeIconTone, highlighted: boolean): string => {
  const t = theme.tokens;
  if (highlighted && tone === "tech") return t.link;
  switch (tone) {
    case "folder":
      return t.link;
    case "tech":
      return t.link;
    case "file":
      return t.muted;
    case "unknown":
      return t.muted;
  }
};

const iconClassFor = (tone: TreeIconTone): string => `arc-tree-icon-${tone}`;

/** Orthogonal tree connector path: sharp T-junction for intermediate siblings, rounded elbow for last child. */
export const treeConnectorPath = (edge: PositionedTreeEdge): string => {
  const { stemX, startY, endY, branchEndX, isLast } = edge;
  if (!isLast) {
    return `M ${num(stemX)} ${num(startY)} L ${num(stemX)} ${num(endY)} L ${num(branchEndX)} ${num(endY)}`;
  }
  const r = Math.min(ELBOW_RADIUS, Math.max(0, endY - startY), Math.max(0, branchEndX - stemX));
  if (r <= 0.01) {
    return `M ${num(stemX)} ${num(startY)} L ${num(stemX)} ${num(endY)} L ${num(branchEndX)} ${num(endY)}`;
  }
  return `M ${num(stemX)} ${num(startY)} L ${num(stemX)} ${num(endY - r)} Q ${num(stemX)} ${num(endY)} ${num(stemX + r)} ${num(endY)} L ${num(branchEndX)} ${num(endY)}`;
};

/** CSS that repaints every semantic class in the dark palette, for `--mode auto`. */
export const buildTreeViewDarkCss = (darkTheme: ResolvedTheme): string => {
  const t = darkTheme.tokens;
  return `@media (prefers-color-scheme: dark) {
  .arc-bg { fill: ${t.paper}; }
  .arc-dot { fill: ${rgba(t.inkRgb, 0.1)}; }
  .arc-tree-connector { stroke: ${t.muted}; }
  .arc-tree-highlight { fill: ${t.accentTint}; stroke: ${t.accent}; }
  .arc-tree-dir { fill: ${t.link}; }
  .arc-tree-file { fill: ${t.ink}; }
  .arc-tree-desc { fill: ${t.muted}; }
  .arc-tree-tag-bg { fill: ${t.paper2}; stroke: ${t.ruleSolid}; }
  .arc-tree-tag-bg-focal { fill: ${t.accentTint}; stroke: ${rgba(t.accentRgb, 0.5)}; }
  .arc-tree-tag-text { fill: ${t.muted}; }
  .arc-tree-tag-text-focal { fill: ${t.ink}; }
  .arc-tree-icon-folder { color: ${t.link}; }
  .arc-tree-icon-tech { color: ${t.link}; }
  .arc-tree-icon-file { color: ${t.muted}; }
  .arc-tree-icon-unknown { color: ${t.muted}; }
  .arc-legend-sep { stroke: ${rgba(t.inkRgb, 0.1)}; }
  .arc-legend-eyebrow, .arc-legend-label { fill: ${t.muted}; }
}`;
};

const renderIconPrimitive = <M>(h: Html.H<M>, primitive: IconPrimitive) => {
  switch (primitive.kind) {
    case "path":
      return h.path.attrs({
        d: primitive.d,
        fill: primitive.fill ?? "none",
        ...(primitive.stroke !== undefined ? { stroke: primitive.stroke } : {}),
        ...(primitive.strokeWidth !== undefined ? { "stroke-width": num(primitive.strokeWidth) } : {}),
        ...(primitive.stroke !== undefined && primitive.stroke !== "none"
          ? { "stroke-linecap": "round", "stroke-linejoin": "round" }
          : {}),
        ...(primitive.fillRule !== undefined ? { "fill-rule": primitive.fillRule, "clip-rule": primitive.fillRule } : {}),
      });
    case "circle":
      return h.circle.attrs({
        cx: num(primitive.cx),
        cy: num(primitive.cy),
        r: num(primitive.r),
        fill: primitive.fill ?? "none",
        ...(primitive.stroke !== undefined ? { stroke: primitive.stroke } : {}),
        ...(primitive.strokeWidth !== undefined ? { "stroke-width": num(primitive.strokeWidth) } : {}),
      });
    case "rect":
      return h.rect.attrs({
        x: num(primitive.x),
        y: num(primitive.y),
        width: num(primitive.width),
        height: num(primitive.height),
        ...(primitive.rx !== undefined ? { rx: num(primitive.rx) } : {}),
        fill: primitive.fill ?? "none",
        ...(primitive.stroke !== undefined ? { stroke: primitive.stroke } : {}),
        ...(primitive.strokeWidth !== undefined ? { "stroke-width": num(primitive.strokeWidth) } : {}),
      });
  }
};

const GRAPHEME_SEG = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const EMOJI_CHAR = /\p{Extended_Pictographic}/u;

/**
 * Splits a string containing unrecognized Unicode emoji into separate `<text>` chunks so resvg
 * never falls back an entire `<text>` node to a font lacking Latin glyphs when rendering PNGs.
 */
const splitEmojiChunks = (text: string): ReadonlyArray<{ readonly text: string; readonly emoji: boolean }> => {
  const chunks: Array<{ readonly text: string; readonly emoji: boolean }> = [];
  let buf = "";
  let inEmoji: boolean | undefined;
  for (const { segment } of GRAPHEME_SEG.segment(text)) {
    const isEmoji = EMOJI_CHAR.test(segment);
    if (inEmoji !== undefined && isEmoji !== inEmoji) {
      chunks.push({ text: buf, emoji: inEmoji });
      buf = segment;
    } else {
      buf += segment;
    }
    inEmoji = isEmoji;
  }
  if (buf.length > 0 && inEmoji !== undefined) chunks.push({ text: buf, emoji: inEmoji });
  return chunks;
};

const renderSafeText = <M>(
  h: Html.H<M>,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  bold: boolean,
  attrs: Record<string, string>,
) => {
  if (!EMOJI_CHAR.test(text)) {
    return [h.svgText.attrs({ ...attrs, x: num(x), y: num(y) }).children(text)];
  }
  let cursor = x;
  return splitEmojiChunks(text).map((chunk) => {
    const el = h.svgText.attrs({ ...attrs, x: num(cursor), y: num(y) }).children(chunk.text);
    cursor += measureTreeText(chunk.text, fontSize, bold);
    return el;
  });
};

const renderRow = <M>(h: Html.H<M>, row: PositionedTreeRow, theme: ResolvedTheme) => {
  const t = theme.tokens;
  const { node } = row;
  const textBaselineY = row.centerY + 4.5;
  const labelClass = node.directory ? "arc-tree-dir" : "arc-tree-file";
  const labelFill = node.directory ? t.link : t.ink;

  const baseLabelAttrs: Record<string, string> = {
    class: labelClass,
    fill: labelFill,
    "font-size": String(LABEL_FONT_SIZE),
    "font-family": theme.fonts.sans,
    "font-weight": node.directory ? "600" : "400",
    ...(node.cssClass !== undefined ? { "data-tree-class": node.cssClass } : {}),
  };

  const labelElements =
    node.runs !== undefined
      ? [
          h.svgText
            .attrs({
              ...baseLabelAttrs,
              x: num(row.labelBox.x),
              y: num(textBaselineY),
            })
            .children(
              ...node.runs.map((run) =>
                h.tspan
                  .attrs({
                    ...(run.bold === true ? { "font-weight": "600" } : {}),
                    ...(run.italic === true ? { "font-style": "italic" } : {}),
                    ...(run.code === true ? { "font-family": theme.fonts.mono } : {}),
                  })
                  .children(run.text),
              ),
            ),
        ]
      : renderSafeText(h, node.svgLabel, row.labelBox.x, textBaselineY, LABEL_FONT_SIZE, node.directory, baseLabelAttrs);

  return h.g.attrs({ "data-tree-node-id": node.id }).children(
    // Every row has a backing rect matching `row.box`: highlighted rows paint accentTint + accent
    // stroke; plain rows stay transparent while anchoring interactive targets and parts.json bounds.
    h.rect.attrs({
      ...(node.highlighted
        ? {
            class: "arc-tree-highlight",
            fill: t.accentTint,
            stroke: t.accent,
            "stroke-width": "1.2",
          }
        : { fill: "none" }),
      x: num(row.box.x),
      y: num(row.box.y),
      width: num(row.box.width),
      height: num(row.box.height),
      rx: String(ROW_RADIUS),
    }),

    ...(node.icon !== undefined && row.iconBox !== undefined
      ? [
          h.g
            .attrs({
              class: iconClassFor(node.icon.tone),
              transform: `translate(${num(row.iconBox.x)}, ${num(row.iconBox.y)})`,
              color: iconColorFor(theme, node.icon.tone, node.highlighted),
            })
            .children(...getTreeIconGlyph(node.icon.glyph).primitives.map((p) => renderIconPrimitive(h, p))),
        ]
      : []),

    ...labelElements,

    ...(row.tagBox !== undefined && node.tag !== undefined
      ? [
          h.rect.attrs({
            class: node.highlighted ? "arc-tree-tag-bg-focal" : "arc-tree-tag-bg",
            x: num(row.tagBox.x),
            y: num(row.tagBox.y),
            width: num(row.tagBox.width),
            height: num(row.tagBox.height),
            rx: "4",
            fill: node.highlighted ? t.accentTint : t.paper2,
            stroke: node.highlighted ? rgba(t.accentRgb, 0.5) : t.ruleSolid,
            "stroke-width": "1",
          }),
          h.svgText
            .attrs({
              class: node.highlighted ? "arc-tree-tag-text-focal" : "arc-tree-tag-text",
              x: num(row.tagBox.x + row.tagBox.width / 2),
              y: num(row.centerY + 3.5),
              fill: node.highlighted ? t.ink : t.muted,
              "font-size": String(TAG_FONT_SIZE),
              "font-family": theme.fonts.mono,
              "letter-spacing": "0.04em",
              "text-anchor": "middle",
            })
            .children(node.tag),
        ]
      : []),

    ...(row.descriptionBox !== undefined && node.description !== undefined
      ? renderSafeText(h, node.description, row.descriptionBox.x, row.centerY + 4, DESC_FONT_SIZE, false, {
          class: "arc-tree-desc",
          fill: t.muted,
          "font-size": String(DESC_FONT_SIZE),
          "font-family": theme.fonts.sans,
          "font-style": "italic",
        })
      : []),
  );
};

const renderLegendItem = <M>(h: Html.H<M>, item: TreeLegendItem, theme: ResolvedTheme) => {
  const t = theme.tokens;
  const swY = item.y - 7;
  const swatch = (() => {
    switch (item.kind) {
      case "highlight":
        return h.rect.attrs({
          class: "arc-tree-highlight",
          x: num(item.x),
          y: num(swY),
          width: "24",
          height: "14",
          rx: "3",
          fill: t.accentTint,
          stroke: t.accent,
          "stroke-width": "1.2",
        });
      case "directory":
        return h.g
          .attrs({
            class: "arc-tree-icon-folder",
            transform: `translate(${num(item.x + 5)}, ${num(swY)})`,
            color: t.link,
          })
          .children(...getTreeIconGlyph("folder").primitives.map((p) => renderIconPrimitive(h, p)));
      case "file":
        return h.g
          .attrs({
            class: "arc-tree-icon-file",
            transform: `translate(${num(item.x + 5)}, ${num(swY)})`,
            color: t.muted,
          })
          .children(...getTreeIconGlyph("file").primitives.map((p) => renderIconPrimitive(h, p)));
    }
  })();

  return h.g.children(
    swatch,
    h.svgText
      .attrs({
        class: "arc-legend-label",
        x: num(item.x + 32),
        y: num(item.y + 4),
        fill: t.muted,
        "font-size": String(LEGEND_FONT_SIZE),
        "font-family": theme.fonts.sans,
      })
      .children(item.label),
  );
};

export const renderTreeViewSvgView = <M>(h: Html.H<M>, props: TreeViewSvgProps) => {
  const { model, layout, theme, dots } = props;
  const t = theme.tokens;

  return h.svg
    .attrs({
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: `0 0 ${layout.width} ${layout.height}`,
      width: String(layout.width),
      height: String(layout.height),
      role: "img",
      "aria-label": model.title,
      "data-arc-diagram": "treeview",
      "data-arc-theme": theme.name,
      "data-arc-mode": theme.mode,
    })
    .children(
      ...(dots ? [h.defs.children(renderDotPatternDef(h, theme))] : []),

      // Background paper
      h.rect.attrs({
        class: "arc-bg",
        x: "0",
        y: "0",
        width: String(layout.width),
        height: String(layout.height),
        fill: t.paper,
      }),
      ...(dots ? [renderDotOverlay(h, layout.width, layout.height)] : []),

      // Tree connectors behind rows so rounded highlight borders stay crisp
      ...layout.edges.map((edge) =>
        h.path.attrs({
          class: "arc-tree-connector",
          "data-tree-edge-index": String(edge.index),
          d: treeConnectorPath(edge),
          fill: "none",
          stroke: t.muted,
          "stroke-width": "1.2",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
        }),
      ),

      // Tree rows
      ...layout.rows.map((row) => renderRow(h, row, theme)),

      // Optional legend
      ...(layout.legend !== undefined
        ? [
            h.g.attrs({ "data-legend": "true" }).children(
              h.line.attrs({
                class: "arc-legend-sep",
                x1: num(layout.legend.left),
                y1: num(layout.legend.separatorY),
                x2: num(layout.width - layout.legend.left),
                y2: num(layout.legend.separatorY),
                stroke: rgba(t.inkRgb, 0.1),
                "stroke-width": "1",
              }),
              h.svgText
                .attrs({
                  class: "arc-legend-eyebrow",
                  x: num(layout.legend.left),
                  y: num(layout.legend.eyebrowY),
                  fill: t.muted,
                  "font-size": "10.5",
                  "font-family": theme.fonts.mono,
                  "letter-spacing": "0.18em",
                })
                .children("LEGEND"),
              ...layout.legend.items.map((item) => renderLegendItem(h, item, theme)),
            ),
          ]
        : []),
    );
};

/** The treeView as a `CuratedView`, for the SVG and HTML exporters. */
export const treeViewCuratedView = (props: TreeViewSvgProps): CuratedView => ({
  componentName: "ArcTreeViewSvg",
  render: (h) => renderTreeViewSvgView(h, props),
  darkCss: buildTreeViewDarkCss,
});
