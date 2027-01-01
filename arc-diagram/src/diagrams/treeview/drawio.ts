import { solidOver as solid } from "../../contrast.ts";
import type { ResolvedTheme } from "../../themes.ts";
import { escapeXml, MONO, mxFile, mxPoint, num, SANS } from "../shared/drawio.ts";
import {
  DESC_FONT_SIZE,
  LABEL_FONT_SIZE,
  ROW_RADIUS,
  TAG_FONT_SIZE,
  type TreeLayout,
} from "./layout.ts";
import type { TreeModel } from "./model.ts";

/**
 * Builds an editable draw.io `<mxfile>` of a laid-out `treeView`: row nodes, highlight boxes,
 * optional tags and right-aligned descriptions, and parent-to-child orthogonal connectors.
 */
export const buildTreeViewMxFile = (
  model: TreeModel,
  layout: TreeLayout,
  theme: ResolvedTheme,
): string => {
  const t = theme.tokens;
  const cells: Array<string> = [];
  const rowCellId = new Map(layout.rows.map((r) => [r.node.id, `n-${r.index}`]));

  const solidInk = solid(t.ink, t.paper);
  const solidLink = solid(t.link, t.paper);
  const solidMuted = solid(t.muted, t.paper);
  const solidRule = solid(t.ruleSolid, t.paper);
  const solidAccent = solid(t.accent, t.paper);
  const solidAccentTint = solid(t.accentTint, t.paper);
  const solidPaper2 = solid(t.paper2, t.paper);

  for (const row of layout.rows) {
    const id = rowCellId.get(row.node.id)!;
    const { node } = row;
    const fill = node.highlighted ? solidAccentTint : "none";
    const stroke = node.highlighted ? solidAccent : "none";
    const fontColor = node.directory ? solidLink : solidInk;
    const fontStyle = node.directory ? "fontStyle=1;" : "";
    const leftPad = Math.max(4, Math.round(row.labelBox.x - row.box.x));
    const style =
      `rounded=1;absoluteArcSize=1;arcSize=${ROW_RADIUS * 2};html=1;align=left;verticalAlign=middle;spacingLeft=${leftPad};` +
      `fillColor=${fill};strokeColor=${stroke};strokeWidth=${node.highlighted ? "1.2" : "0"};` +
      `fontFamily=${SANS};fontSize=${LABEL_FONT_SIZE};${fontStyle}fontColor=${fontColor};`;

    cells.push(
      `<mxCell id="${id}" value="${escapeXml(escapeXml(node.label))}" style="${style}" vertex="1" parent="1">` +
        `<mxGeometry x="${num(row.box.x)}" y="${num(row.box.y)}" width="${num(row.box.width)}" height="${num(row.box.height)}" as="geometry"/></mxCell>`,
    );

    if (row.tagBox !== undefined && node.tag !== undefined) {
      const tagFill = node.highlighted ? solidAccentTint : solidPaper2;
      const tagStroke = node.highlighted ? solidAccent : solidRule;
      const tagText = node.highlighted ? solidInk : solidMuted;
      cells.push(
        `<mxCell id="tag-${row.index}" value="${escapeXml(escapeXml(node.tag))}" style="rounded=1;absoluteArcSize=1;arcSize=8;html=1;align=center;verticalAlign=middle;fillColor=${tagFill};strokeColor=${tagStroke};fontFamily=${MONO};fontSize=${TAG_FONT_SIZE};fontColor=${tagText};" vertex="1" parent="1">` +
          `<mxGeometry x="${num(row.tagBox.x)}" y="${num(row.tagBox.y)}" width="${num(row.tagBox.width)}" height="${num(row.tagBox.height)}" as="geometry"/></mxCell>`,
      );
    }

    if (row.descriptionBox !== undefined && node.description !== undefined) {
      cells.push(
        `<mxCell id="desc-${row.index}" value="${escapeXml(escapeXml(node.description))}" style="text;html=1;align=left;verticalAlign=middle;spacing=0;fillColor=none;strokeColor=none;fontFamily=${SANS};fontSize=${DESC_FONT_SIZE};fontStyle=2;fontColor=${solidMuted};" vertex="1" parent="1">` +
          `<mxGeometry x="${num(row.descriptionBox.x)}" y="${num(row.descriptionBox.y)}" width="${num(row.descriptionBox.width)}" height="${num(row.descriptionBox.height)}" as="geometry"/></mxCell>`,
      );
    }
  }

  for (const edge of layout.edges) {
    const src = rowCellId.get(edge.from);
    const dst = rowCellId.get(edge.to);
    if (src === undefined || dst === undefined) continue;
    const waypoints = [
      { x: edge.stemX, y: edge.startY },
      { x: edge.stemX, y: edge.endY },
      { x: edge.branchEndX, y: edge.endY },
    ];
    cells.push(
      `<mxCell id="e-${edge.index}" value="" style="edgeStyle=none;rounded=${edge.isLast ? "1" : "0"};arcSize=8;endArrow=none;strokeColor=${solidMuted};strokeWidth=1.2;" edge="1" parent="1" source="${src}" target="${dst}">` +
        `<mxGeometry relative="1" as="geometry"><Array as="points">${waypoints.map((p) => mxPoint(p)).join("")}</Array></mxGeometry></mxCell>`,
    );
  }

  return mxFile({
    title: model.title,
    id: "arc-treeview-1",
    width: layout.width,
    height: layout.height,
    background: t.paper,
    cells,
  });
};
