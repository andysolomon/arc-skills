import dagre from "@dagrejs/dagre";
import { estimateTextWidth, hasNonLatinScript, round4, snap4 } from "../shared/text.ts";
import type { FlowCluster, FlowEdge, FlowNode, FlowShape, FlowchartModel } from "./model.ts";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PositionedFlowNode extends Rect {
  readonly node: FlowNode;
  readonly cx: number;
  readonly cy: number;
  /** Where the tag, label and sublabel lines are drawn; always inside the shape. */
  readonly textBox: Rect;
  readonly labelLines: ReadonlyArray<string>;
  readonly sublabelLines: ReadonlyArray<string>;
  /** Width of the tag chip, when the node has a tag. */
  readonly tagWidth?: number | undefined;
}

export interface PositionedEdgeLabel extends Rect {
  readonly text: string;
  readonly uppercase: boolean;
}

export interface PositionedFlowEdge {
  readonly edge: FlowEdge;
  /** First point on the source's outline, last on the target's. Empty for invisible edges. */
  readonly points: ReadonlyArray<Point>;
  readonly label?: PositionedEdgeLabel | undefined;
}

export interface PositionedFlowCluster extends Rect {
  readonly cluster: FlowCluster;
  /** The title's box: a band at the top of the cluster that nothing else is drawn in. */
  readonly titleBox: Rect;
  readonly titleText: string;
}

export interface FlowLegendItem {
  readonly kind: "focal-node" | "store" | "link" | "dotted" | "thick" | "focal-edge";
  readonly label: string;
  readonly x: number;
  readonly y: number;
}

export interface FlowLegend {
  readonly separatorY: number;
  readonly eyebrowY: number;
  readonly items: ReadonlyArray<FlowLegendItem>;
}

export interface FlowchartLayout {
  readonly width: number;
  readonly height: number;
  readonly nodes: ReadonlyArray<PositionedFlowNode>;
  readonly edges: ReadonlyArray<PositionedFlowEdge>;
  /** Parents before children, so drawing in order puts inner clusters on top. */
  readonly clusters: ReadonlyArray<PositionedFlowCluster>;
  readonly legend?: FlowLegend | undefined;
}

export interface FlowchartLayoutOptions {
  readonly showLegend?: boolean | undefined;
}

// ---------------------------------------------------------------- text metrics

export const NODE_LABEL = { size: 12, advance: 0.62, lineHeight: 16 } as const;
export const NODE_SUB = { size: 9, advance: 0.62, lineHeight: 13 } as const;
export const NODE_TAG = { size: 7, advance: 0.65, spacing: 0.08, height: 12, gap: 6 } as const;
export const EDGE_LABEL = { size: 8.5, advance: 0.62, spacing: 0.08, height: 16 } as const;
export const CLUSTER_TITLE = { size: 8.5, advance: 0.62, spacing: 0.12, height: 16 } as const;

const MARGIN = 48;
const LEGEND_MIN_ROW = 560;

/** Breaks text into lines of at most `maxChars`, only at spaces: a long word keeps its line. */
const wrapWords = (text: string, maxChars: number): ReadonlyArray<string> => {
  const lines: Array<string> = [];
  let current = "";
  for (const word of text.split(/\s+/).filter((w) => w.length > 0)) {
    if (current.length === 0) current = word;
    else if (current.length + 1 + word.length <= maxChars) current = `${current} ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current.length > 0) lines.push(current);
  return lines.length > 0 ? lines : [text];
};

const widest = (lines: ReadonlyArray<string>, size: number, advance: number): number =>
  Math.max(0, ...lines.map((l) => estimateTextWidth(l, size, advance)));

const tagWidthFor = (tag: string): number =>
  Math.max(28, snap4(estimateTextWidth(tag, NODE_TAG.size, NODE_TAG.advance, NODE_TAG.spacing) + 12));

interface SizedNode {
  readonly node: FlowNode;
  readonly width: number;
  readonly height: number;
  /** Content box size, and how far its center sits below the shape's center. */
  readonly contentWidth: number;
  readonly contentHeight: number;
  readonly contentDy: number;
  readonly labelLines: ReadonlyArray<string>;
  readonly sublabelLines: ReadonlyArray<string>;
  readonly tagWidth?: number | undefined;
}

/** Sizes a node so its text fits inside the shape's outline, not just its bounding box. */
const sizeNode = (node: FlowNode): SizedNode => {
  const labelLines = wrapWords(node.label, 28);
  const sublabelLines = (node.sublabel ?? "")
    .split("\n")
    .flatMap((line) => (line.trim().length > 0 ? wrapWords(line, 34) : []));
  const tagWidth = node.tag !== undefined ? tagWidthFor(node.tag) : undefined;

  const contentWidth = Math.max(
    widest(labelLines, NODE_LABEL.size, NODE_LABEL.advance),
    widest(sublabelLines, NODE_SUB.size, NODE_SUB.advance),
    tagWidth ?? 0,
  );
  const contentHeight =
    (tagWidth !== undefined ? NODE_TAG.height + NODE_TAG.gap : 0) +
    labelLines.length * NODE_LABEL.lineHeight +
    (sublabelLines.length > 0 ? 4 + sublabelLines.length * NODE_SUB.lineHeight : 0);

  const cw = contentWidth;
  const ch = contentHeight;
  let width: number;
  let height: number;
  let contentDy = 0;
  switch (node.shape) {
    case "rect":
    case "round":
      width = Math.max(96, cw + 32);
      height = Math.max(40, ch + 24);
      break;
    case "subroutine":
      width = Math.max(112, cw + 48);
      height = Math.max(40, ch + 24);
      break;
    case "stadium": {
      height = Math.max(40, ch + 24);
      width = Math.max(112, cw + height + 8);
      break;
    }
    case "cylinder":
      width = Math.max(96, cw + 32);
      height = Math.max(56, ch + 40);
      contentDy = 4;
      break;
    case "diamond":
      // A w×h box fits in a rhombus of 2w×2h: its corners touch the sides.
      width = Math.max(96, 2 * (cw + 12));
      height = Math.max(64, 2 * (ch + 8));
      break;
    case "hexagon": {
      height = Math.max(40, ch + 24);
      width = Math.max(112, cw + height / 2 + 24);
      break;
    }
    case "circle":
    case "doublecircle": {
      const d = Math.max(64, Math.hypot(cw + 16, ch + 12));
      width = node.shape === "doublecircle" ? d + 12 : d;
      height = width;
      break;
    }
  }
  return {
    node,
    width: snap4(width),
    height: snap4(height),
    contentWidth: cw,
    contentHeight: ch,
    contentDy,
    labelLines,
    sublabelLines,
    ...(tagWidth !== undefined ? { tagWidth } : {}),
  };
};

const edgeLabelText = (text: string) => {
  const nonLatin = hasNonLatinScript(text);
  return { text: nonLatin ? text : text.toUpperCase(), uppercase: !nonLatin };
};

const edgeLabelSize = (text: string) => ({
  width: snap4(estimateTextWidth(text, EDGE_LABEL.size, EDGE_LABEL.advance, EDGE_LABEL.spacing) + 16),
  height: EDGE_LABEL.height,
});

const clusterTitleText = (title: string): string =>
  hasNonLatinScript(title) ? title : title.toUpperCase();

const clusterTitleWidth = (text: string): number =>
  snap4(estimateTextWidth(text, CLUSTER_TITLE.size, CLUSTER_TITLE.advance, CLUSTER_TITLE.spacing));

// ---------------------------------------------------------------- outlines

/** Exit point of the ray from the node's center toward `toward`, on a rounded rectangle. */
const roundedRectExit = (c: Point, w: number, h: number, r: number, toward: Point): Point => {
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return { x: c.x, y: c.y - h / 2 };
  const hw = w / 2;
  const hh = h / 2;
  const t = Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy));
  const px = dx * t;
  const py = dy * t;
  const radius = Math.min(r, hw, hh);
  // In a corner zone the outline is the corner's arc, not the box edge.
  if (radius > 0 && Math.abs(px) > hw - radius && Math.abs(py) > hh - radius) {
    const ccx = Math.sign(px) * (hw - radius);
    const ccy = Math.sign(py) * (hh - radius);
    // |t·d − cc| = radius, the larger root is where the ray leaves the arc.
    const a = dx * dx + dy * dy;
    const b = -2 * (dx * ccx + dy * ccy);
    const k = ccx * ccx + ccy * ccy - radius * radius;
    const disc = Math.max(0, b * b - 4 * a * k);
    const s = (-b + Math.sqrt(disc)) / (2 * a);
    return { x: c.x + dx * s, y: c.y + dy * s };
  }
  return { x: c.x + px, y: c.y + py };
};

/** Exit point of the ray from `c` toward `toward` through a convex polygon around `c`. */
const polygonExit = (c: Point, polygon: ReadonlyArray<Point>, toward: Point): Point => {
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  let best = Infinity;
  for (let i = 0; i < polygon.length; i += 1) {
    const p = polygon[i]!;
    const q = polygon[(i + 1) % polygon.length]!;
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((p.x - c.x) * ey - (p.y - c.y) * ex) / den;
    const u = ((p.x - c.x) * dy - (p.y - c.y) * dx) / den;
    if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9) best = Math.min(best, t);
  }
  return Number.isFinite(best) ? { x: c.x + dx * best, y: c.y + dy * best } : toward;
};

/** The outline of a diamond or hexagon, as drawn by the view. */
export const shapePolygon = (shape: FlowShape, r: Rect): ReadonlyArray<Point> | undefined => {
  const { x, y, width: w, height: h } = r;
  if (shape === "diamond") {
    return [
      { x: x + w / 2, y },
      { x: x + w, y: y + h / 2 },
      { x: x + w / 2, y: y + h },
      { x, y: y + h / 2 },
    ];
  }
  if (shape === "hexagon") {
    const inset = h / 4;
    return [
      { x: x + inset, y },
      { x: x + w - inset, y },
      { x: x + w, y: y + h / 2 },
      { x: x + w - inset, y: y + h },
      { x: x + inset, y: y + h },
      { x, y: y + h / 2 },
    ];
  }
  return undefined;
};

/** Corner radius the view draws each box-like shape with. */
export const shapeCornerRadius = (shape: FlowShape, w: number, h: number): number => {
  switch (shape) {
    case "round":
      return 10;
    case "stadium":
      return h / 2;
    case "circle":
    case "doublecircle":
      return Math.min(w, h) / 2;
    default:
      return 4;
  }
};

/** Cap height of a cylinder's top and bottom ellipse. */
export const cylinderCap = (h: number): number => Math.min(8, h / 6);

/** Where an edge leaves (or meets) a node, toward `toward`, on the shape the view draws. */
export const outlinePoint = (n: PositionedFlowNode, toward: Point): Point => {
  const c = { x: n.cx, y: n.cy };
  const polygon = shapePolygon(n.node.shape, n);
  if (polygon !== undefined) return polygonExit(c, polygon, toward);
  const p = roundedRectExit(c, n.width, n.height, shapeCornerRadius(n.node.shape, n.width, n.height), toward);
  if (n.node.shape === "cylinder" && p.y < n.cy) {
    // The top is an ellipse: drop to its curve so the arrow touches the drawn line.
    const rx = n.width / 2;
    const ry = cylinderCap(n.height);
    const ux = Math.max(-1, Math.min(1, (p.x - n.cx) / rx));
    const top = n.y + ry - ry * Math.sqrt(1 - ux * ux);
    if (Math.abs(p.y - n.y) < 1e-6) return { x: p.x, y: top };
  }
  return p;
};

// ---------------------------------------------------------------- layout

const TITLE_PREFIX = "\u0000title:";

/**
 * Lays out a curated flowchart with dagre, then snaps it to the 4px grid, gives each subgraph a
 * title band, clips edges to the drawn outlines and sizes the canvas to hold everything.
 */
export const layoutFlowchart = (
  model: FlowchartModel,
  options: FlowchartLayoutOptions = {},
): FlowchartLayout => {
  const sized = new Map(model.nodes.map((n) => [n.id, sizeNode(n)]));
  const reversed = model.direction === "BT" || model.direction === "RL";

  const g = new dagre.graphlib.Graph({ compound: true, multigraph: true });
  g.setGraph({
    rankdir: model.direction,
    nodesep: 40,
    ranksep: 56,
    edgesep: 20,
    marginx: 0,
    marginy: 0,
  });
  g.setDefaultEdgeLabel(() => ({}));

  for (const s of sized.values()) {
    g.setNode(s.node.id, { width: s.width, height: s.height });
  }

  // Subgraphs, with an invisible title node per subgraph. Every node and title inside the
  // subgraph sits at least one rank past it, so its rank holds nothing else of the subgraph:
  // that empty band (a row in TB/BT, a column in LR/RL) is where the title is drawn.
  const titleTexts = new Map(model.clusters.map((c) => [c.id, clusterTitleText(c.title)]));
  for (const c of model.clusters) {
    g.setNode(c.id, {});
    if (c.parent !== undefined) g.setParent(c.id, c.parent);
    const titleId = `${TITLE_PREFIX}${c.id}`;
    g.setNode(titleId, { width: clusterTitleWidth(titleTexts.get(c.id)!) + 24, height: CLUSTER_TITLE.height });
    g.setParent(titleId, c.id);
  }
  for (const n of model.nodes) {
    if (n.cluster !== undefined) g.setParent(n.id, n.cluster);
  }
  const insideOf = (clusterId: string): ReadonlyArray<string> => {
    const out: Array<string> = [];
    for (const n of model.nodes) {
      let c = n.cluster;
      while (c !== undefined) {
        if (c === clusterId) {
          out.push(n.id);
          break;
        }
        c = model.clusters.find((k) => k.id === c)?.parent;
      }
    }
    for (const k of model.clusters) {
      if (k.parent === clusterId) out.push(`${TITLE_PREFIX}${k.id}`);
    }
    return out;
  };
  for (const c of model.clusters) {
    const titleId = `${TITLE_PREFIX}${c.id}`;
    for (const member of insideOf(c.id)) {
      // Pointing the edge back up in BT/RL keeps the title on the side that is drawn first.
      if (reversed) g.setEdge(member, titleId, { minlen: 1, weight: 1 }, `t:${c.id}:${member}`);
      else g.setEdge(titleId, member, { minlen: 1, weight: 1 }, `t:${c.id}:${member}`);
    }
  }

  const labels = new Map<number, ReturnType<typeof edgeLabelText>>();
  for (const e of model.edges) {
    const visibleLabel = e.stroke !== "invisible" && e.label !== undefined;
    const lbl = visibleLabel ? edgeLabelText(e.label!) : undefined;
    if (lbl !== undefined) labels.set(e.index, lbl);
    g.setEdge(
      e.from,
      e.to,
      {
        minlen: e.minlen,
        weight: e.stroke === "invisible" ? 1 : 2,
        ...(lbl !== undefined ? { ...edgeLabelSize(lbl.text), labelpos: "c" } : {}),
      },
      `e${e.index}`,
    );
  }

  dagre.layout(g);

  // ---- read positions back (dagre gives centers), snapped to the grid
  const nodes: Array<PositionedFlowNode> = [];
  for (const s of sized.values()) {
    const d = g.node(s.node.id);
    const cx = round4(d.x);
    const cy = round4(d.y);
    const x = cx - s.width / 2;
    const y = cy - s.height / 2;
    nodes.push({
      node: s.node,
      x,
      y,
      width: s.width,
      height: s.height,
      cx,
      cy,
      textBox: {
        x: cx - s.contentWidth / 2,
        y: cy + s.contentDy - s.contentHeight / 2,
        width: s.contentWidth,
        height: s.contentHeight,
      },
      labelLines: s.labelLines,
      sublabelLines: s.sublabelLines,
      ...(s.tagWidth !== undefined ? { tagWidth: s.tagWidth } : {}),
    });
  }
  const nodeById = new Map(nodes.map((n) => [n.node.id, n]));

  const clusters: Array<PositionedFlowCluster> = model.clusters.map((c) => {
    const d = g.node(c.id);
    const title = g.node(`${TITLE_PREFIX}${c.id}`);
    const text = titleTexts.get(c.id)!;
    const textW = clusterTitleWidth(text);
    const x = d.x - d.width / 2;
    const y = d.y - d.height / 2;
    // The title goes exactly where dagre put the title node. The cluster's box is the union of
    // its ranks, so other parts of the title's rank inside that box can hold edge labels or
    // nodes of other subgraphs; only the title node's own box is sure to be clear.
    const titleBox: Rect = {
      x: title.x - title.width / 2 + 12,
      y: title.y - CLUSTER_TITLE.height / 2,
      width: textW,
      height: CLUSTER_TITLE.height,
    };
    return { cluster: c, x, y, width: d.width, height: d.height, titleBox, titleText: text };
  });

  const edges: Array<PositionedFlowEdge> = model.edges.map((e) => {
    const d = g.edge({ v: e.from, w: e.to, name: `e${e.index}` });
    if (e.stroke === "invisible") return { edge: e, points: [] };
    const raw = (d.points ?? []).map((p: Point) => ({ x: p.x, y: p.y }));
    const from = nodeById.get(e.from)!;
    const to = nodeById.get(e.to)!;
    const points = clipToOutlines(raw, from, to);
    const lbl = labels.get(e.index);
    const label =
      lbl !== undefined && typeof d.x === "number" && typeof d.y === "number"
        ? {
            ...edgeLabelSize(lbl.text),
            x: d.x - edgeLabelSize(lbl.text).width / 2,
            y: d.y - EDGE_LABEL.height / 2,
            text: lbl.text,
            uppercase: lbl.uppercase,
          }
        : undefined;
    return { edge: e, points, ...(label !== undefined ? { label } : {}) };
  });

  // ---- shift everything so the drawing starts at the margin, then size the canvas
  const boxes: Array<Rect> = [
    ...nodes,
    ...clusters,
    ...edges.flatMap((e) => (e.label !== undefined ? [e.label] : [])),
  ];
  const points = edges.flatMap((e) => e.points);
  const minX = Math.min(...boxes.map((b) => b.x), ...points.map((p) => p.x));
  const minY = Math.min(...boxes.map((b) => b.y), ...points.map((p) => p.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width), ...points.map((p) => p.x));
  const maxY = Math.max(...boxes.map((b) => b.y + b.height), ...points.map((p) => p.y));
  const dx = round4(MARGIN - minX);
  const dy = round4(MARGIN - minY);
  const shiftRect = <R extends Rect>(r: R): R => ({ ...r, x: r.x + dx, y: r.y + dy });
  const shiftPoint = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });

  const finalNodes = nodes.map((n) => ({
    ...shiftRect(n),
    cx: n.cx + dx,
    cy: n.cy + dy,
    textBox: shiftRect(n.textBox),
  }));
  const finalClusters = clusters.map((c) => ({ ...shiftRect(c), titleBox: shiftRect(c.titleBox) }));
  const finalEdges = edges.map((e) => ({
    ...e,
    points: e.points.map(shiftPoint),
    ...(e.label !== undefined ? { label: shiftRect(e.label) } : {}),
  }));

  let width = snap4(maxX + dx + MARGIN);
  let height = snap4(maxY + dy + MARGIN);

  // ---- legend, wrapped to the canvas width
  const legendItems = legendItemsFor(model);
  let legend: FlowLegend | undefined;
  if (options.showLegend !== false && legendItems.length > 0) {
    const rowWidth = Math.max(width, LEGEND_MIN_ROW);
    const separatorY = height - 16;
    const eyebrowY = separatorY + 16;
    let x = MARGIN;
    let y = separatorY + 40;
    const items: Array<FlowLegendItem> = [];
    for (const item of legendItems) {
      const itemWidth = snap4(44 + estimateTextWidth(item.label, 9, 0.62) + 28);
      if (x > MARGIN && x + itemWidth > rowWidth - MARGIN + 28) {
        x = MARGIN;
        y += 28;
      }
      items.push({ ...item, x, y });
      x += itemWidth;
    }
    width = Math.max(width, snap4(Math.max(...items.map((i) => i.x + 44 + estimateTextWidth(i.label, 9, 0.62))) + MARGIN));
    height = snap4(y + 32);
    legend = { separatorY, eyebrowY, items };
  }

  return { width, height, nodes: finalNodes, edges: finalEdges, clusters: finalClusters, legend };
};

/** Replaces dagre's box-clipped ends with points on the outlines the view draws. */
const clipToOutlines = (
  raw: ReadonlyArray<Point>,
  from: PositionedFlowNode,
  to: PositionedFlowNode,
): ReadonlyArray<Point> => {
  if (raw.length < 2) {
    const a = outlinePoint(from, { x: to.cx, y: to.cy });
    const b = outlinePoint(to, { x: from.cx, y: from.cy });
    return [a, b];
  }
  const inner = raw.slice(1, -1);
  const afterStart = inner[0] ?? raw[raw.length - 1]!;
  const beforeEnd = inner[inner.length - 1] ?? raw[0]!;
  const start = outlinePoint(from, afterStart);
  const end = outlinePoint(to, beforeEnd);
  return [start, ...inner, end];
};

const legendItemsFor = (model: FlowchartModel): ReadonlyArray<Omit<FlowLegendItem, "x" | "y">> => {
  const visible = model.edges.filter((e) => e.stroke !== "invisible");
  const items: Array<Omit<FlowLegendItem, "x" | "y">> = [];
  if (model.nodes.some((n) => n.role === "focal")) items.push({ kind: "focal-node", label: "Focal step" });
  if (model.nodes.some((n) => n.role === "store")) items.push({ kind: "store", label: "Data store" });
  const special = visible.some((e) => e.stroke !== "normal" || e.focal);
  if (special && visible.some((e) => e.stroke === "normal" && !e.focal)) {
    items.push({ kind: "link", label: "Flow" });
  }
  if (visible.some((e) => e.stroke === "dotted" && !e.focal)) items.push({ kind: "dotted", label: "Dotted link" });
  if (visible.some((e) => e.stroke === "thick" && !e.focal)) items.push({ kind: "thick", label: "Thick link" });
  if (visible.some((e) => e.focal)) items.push({ kind: "focal-edge", label: "Focal path" });
  return items;
};
