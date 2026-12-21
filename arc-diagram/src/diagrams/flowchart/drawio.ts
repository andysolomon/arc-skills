import { solidOver as solid } from "../../contrast.ts";
import { rgba, type ResolvedTheme } from "../../themes.ts";
import {
  CLUSTER_TITLE,
  EDGE_LABEL,
  NODE_LABEL,
  NODE_SUB,
  NODE_TAG,
  cylinderCap,
  shapeCornerRadius,
  type FlowchartLayout,
  type Point,
  type PositionedFlowCluster,
  type PositionedFlowEdge,
  type PositionedFlowNode,
} from "./layout.ts";
import type { FlowHead, FlowchartModel } from "./model.ts";
import { escapeXml, midpoint, MONO, mxFile, mxPoint, num, SANS } from "../shared/drawio.ts";
import { CLUSTER_ALPHA, edgeTone, edgeWidth, lookOf, toneColor, treatmentFor } from "./view.ts";

/** The draw.io shape that matches the outline the view draws, with the same corner sizes. */
const shapeStyle = (n: PositionedFlowNode): string => {
  switch (n.node.shape) {
    case "rect":
    case "round":
    case "stadium":
      // With absoluteArcSize, arcSize is the corner's diameter.
      return `rounded=1;absoluteArcSize=1;arcSize=${num(2 * shapeCornerRadius(n.node.shape, n.width, n.height))};`;
    case "diamond":
      return "rhombus;";
    case "hexagon":
      return `shape=hexagon;perimeter=hexagonPerimeter2;fixedSize=1;size=${num(n.height / 4)};`;
    case "cylinder":
      return `shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=${num(cylinderCap(n.height))};`;
    case "subroutine":
      return `shape=process;backgroundOutline=1;size=${num(8 / n.width)};`;
    case "circle":
      return "ellipse;";
    case "doublecircle":
      return "ellipse;shape=doubleEllipse;margin=5;";
  }
};

/** A node's text as draw.io HTML: tag, name lines, then the mono sublabel. */
const nodeHtml = (n: PositionedFlowNode, theme: ResolvedTheme, tagColor: string): string => {
  const mono = (text: string, size: number, color: string) =>
    `<font face="${MONO}" color="${color}" style="font-size: ${size}px;">${escapeXml(text)}</font>`;
  return [
    ...(n.node.tag !== undefined ? [mono(n.node.tag, NODE_TAG.size, tagColor)] : []),
    ...n.labelLines.map((line) => `<b>${escapeXml(line)}</b>`),
    ...n.sublabelLines.map((line) => mono(line, NODE_SUB.size, solid(theme.tokens.muted, theme.tokens.paper))),
  ].join("<br>");
};

const ARROWS: Record<FlowHead, readonly [arrow: string, fill: 0 | 1]> = {
  arrow: ["block", 1],
  circle: ["oval", 0],
  cross: ["cross", 0],
  none: ["none", 0],
};

/**
 * Generates an editable draw.io `<mxfile>` of a laid-out flowchart: a shape per node, a
 * container per subgraph holding its members, and a connector per visible edge, attached to
 * its nodes where the drawing attaches it. Moving a node in draw.io takes its edges along.
 */
export const buildFlowchartMxFile = (
  model: FlowchartModel,
  layout: FlowchartLayout,
  theme: ResolvedTheme,
): string => {
  const t = theme.tokens;
  const cells: Array<string> = [];
  const clusterById = new Map(layout.clusters.map((c) => [c.cluster.id, c]));
  const nodeById = new Map(layout.nodes.map((n) => [n.node.id, n]));
  // Prefixes keep Mermaid ids apart from each other and from draw.io's own cells 0 and 1.
  const nodeId = (id: string) => `n-${escapeXml(id)}`;
  const clusterId = (id: string) => `c-${escapeXml(id)}`;

  /** draw.io places a container's members relative to its corner. */
  const placed = (r: { x: number; y: number; width: number; height: number }, parent: string | undefined) => {
    const p: PositionedFlowCluster | undefined = parent !== undefined ? clusterById.get(parent) : undefined;
    return {
      parent: p !== undefined ? clusterId(p.cluster.id) : "1",
      geometry: `<mxGeometry x="${num(r.x - (p?.x ?? 0))}" y="${num(r.y - (p?.y ?? 0))}" width="${num(r.width)}" height="${num(r.height)}" as="geometry"/>`,
    };
  };

  // Outermost first, so a container always comes before what it holds.
  const tint = new Map<string, string>();
  for (const c of [...layout.clusters].sort((a, b) => a.cluster.depth - b.cluster.depth)) {
    const under = c.cluster.parent !== undefined ? (tint.get(c.cluster.parent) ?? t.paper) : t.paper;
    const fill = solid(rgba(t.inkRgb, CLUSTER_ALPHA(theme)), under);
    tint.set(c.cluster.id, fill);
    const style =
      `rounded=1;absoluteArcSize=1;arcSize=16;html=1;container=1;collapsible=0;recursiveResize=0;` +
      `align=left;verticalAlign=top;spacing=0;spacingLeft=${num(c.titleBox.x - c.x)};spacingTop=${num(c.titleBox.y - c.y)};` +
      `fillColor=${fill};strokeColor=${solid(rgba(t.inkRgb, 0.16), under)};fontColor=${solid(t.soft, fill)};` +
      `fontSize=${CLUSTER_TITLE.size};fontFamily=${MONO};`;
    const at = placed(c, c.cluster.parent);
    cells.push(
      `<mxCell id="${clusterId(c.cluster.id)}" value="${escapeXml(escapeXml(c.titleText))}" style="${style}" vertex="1" parent="${at.parent}">${at.geometry}</mxCell>`,
    );
  }

  for (const n of layout.nodes) {
    const look = treatmentFor(theme, lookOf(n.node));
    const style =
      shapeStyle(n) +
      `html=1;align=center;verticalAlign=middle;spacing=0;` +
      `fillColor=${solid(look.fill, t.paper)};strokeColor=${solid(look.stroke, t.paper)};` +
      `strokeWidth=${n.node.role === "focal" ? "1.4" : "1"};` +
      (look.strokeDasharray !== undefined ? `dashed=1;dashPattern=${look.strokeDasharray.replaceAll(",", " ")};` : "") +
      `fontColor=${solid(t.ink, t.paper)};fontSize=${NODE_LABEL.size};fontFamily=${SANS};`;
    const at = placed(n, n.node.cluster);
    const value = escapeXml(nodeHtml(n, theme, solid(look.tagFill, t.paper)));
    const id = nodeId(n.node.id);
    const { link, tooltip } = n.node;
    if (link === undefined && tooltip === undefined) {
      cells.push(`<mxCell id="${id}" value="${value}" style="${style}" vertex="1" parent="${at.parent}">${at.geometry}</mxCell>`);
      continue;
    }
    // draw.io keeps links and tooltips on an object around the cell, which takes over its id.
    const extras =
      (link !== undefined ? ` link="${escapeXml(link)}"` : "") +
      (tooltip !== undefined ? ` tooltip="${escapeXml(tooltip)}"` : "");
    cells.push(
      `<UserObject id="${id}" label="${value}"${extras}><mxCell style="${style}" vertex="1" parent="${at.parent}">${at.geometry}</mxCell></UserObject>`,
    );
  }

  const renderEdge = (e: PositionedFlowEdge): string => {
    const from = nodeById.get(e.edge.from)!;
    const to = nodeById.get(e.edge.to)!;
    const start = e.points[0]!;
    const end = e.points[e.points.length - 1]!;
    const color = solid(toneColor(edgeTone(e.edge), theme), t.paper);
    // Where on its node an end attaches, as a fraction of the node's box.
    const attach = (kind: "exit" | "entry", p: Point, n: PositionedFlowNode) =>
      `${kind}X=${num((p.x - n.x) / n.width)};${kind}Y=${num((p.y - n.y) / n.height)};${kind}Dx=0;${kind}Dy=0;${kind}Perimeter=0;`;
    const [endArrow, endFill] = ARROWS[e.edge.headEnd];
    const [startArrow, startFill] = ARROWS[e.edge.headStart];
    const style =
      `edgeStyle=orthogonalEdgeStyle;rounded=1;arcSize=16;html=1;` +
      attach("exit", start, from) +
      attach("entry", end, to) +
      `endArrow=${endArrow};endFill=${endFill};endSize=8;startArrow=${startArrow};startFill=${startFill};startSize=8;` +
      (e.edge.stroke === "dotted" ? "dashed=1;dashPattern=4 4;" : "") +
      `strokeColor=${color};strokeWidth=${edgeWidth(e.edge)};fontColor=${color};` +
      `fontSize=${e.label?.uppercase === false ? EDGE_LABEL.sizeNonLatin : EDGE_LABEL.size};` +
      `fontFamily=${e.label?.uppercase === false ? SANS : MONO};labelBackgroundColor=none;`;
    const bends = e.points.slice(1, -1);
    const mid = midpoint(e.points);
    const label = e.label;
    return (
      `<mxCell id="e-${e.edge.index}" value="${label !== undefined ? escapeXml(escapeXml(label.text)) : ""}" style="${style}" edge="1" parent="1" source="${nodeId(e.edge.from)}" target="${nodeId(e.edge.to)}">` +
      `<mxGeometry relative="1" as="geometry">` +
      (bends.length > 0 ? `<Array as="points">${bends.map((p) => mxPoint(p)).join("")}</Array>` : "") +
      (label !== undefined
        ? mxPoint({ x: label.x + label.width / 2 - mid.x, y: label.y + label.height / 2 - mid.y }, "offset")
        : "") +
      `</mxGeometry></mxCell>`
    );
  };
  for (const e of layout.edges) if (e.points.length > 1) cells.push(renderEdge(e));

  return mxFile({
    title: model.title,
    id: "arc-flowchart-1",
    width: layout.width,
    height: layout.height,
    background: t.paper,
    cells,
  });
};
