import dagre from "@dagrejs/dagre";
import { Effect } from "effect";
import { CuratedRenderUnsupportedError } from "../../errors.ts";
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
/** Latin edge labels are uppercase mono; others keep their case in a larger sans. */
export const EDGE_LABEL = { size: 8.5, sizeNonLatin: 10, advance: 0.62, spacing: 0.08, height: 16 } as const;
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

const edgeLabelSize = (lbl: { readonly text: string; readonly uppercase: boolean }) => ({
  width: snap4(
    (lbl.uppercase
      ? estimateTextWidth(lbl.text, EDGE_LABEL.size, EDGE_LABEL.advance, EDGE_LABEL.spacing)
      : estimateTextWidth(lbl.text, EDGE_LABEL.sizeNonLatin, EDGE_LABEL.advance)) + 16,
  ),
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

/** Room opened at the top of each subgraph for its title. */
const TITLE_BAND = 24;

/** Space kept between a subgraph's edge and the members it is grown to hold. */
const CLUSTER_PAD = 16;

/**
 * Lays out a curated flowchart with dagre, then snaps it to the 4px grid, gives each subgraph a
 * title band, clips edges to the drawn outlines and sizes the canvas to hold everything.
 * Fails with `CuratedRenderUnsupportedError` in the rare case dagre's subgraphs can't be made
 * to hold their own members without taking in someone else's; the pipeline then falls back.
 */
export const layoutFlowchart = (
  model: FlowchartModel,
  options: FlowchartLayoutOptions = {},
): Effect.Effect<FlowchartLayout, CuratedRenderUnsupportedError> => {
  const sized = new Map(model.nodes.map((n) => [n.id, sizeNode(n)]));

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

  const titleTexts = new Map(model.clusters.map((c) => [c.id, clusterTitleText(c.title)]));
  for (const c of model.clusters) {
    g.setNode(c.id, {});
    if (c.parent !== undefined) g.setParent(c.id, c.parent);
  }
  for (const n of model.nodes) {
    if (n.cluster !== undefined) g.setParent(n.id, n.cluster);
  }
  // dagre gives a subgraph with no members no position at all (NaN), so an empty one holds an
  // invisible placeholder as wide as its title; it is never drawn.
  for (const c of model.clusters) {
    const empty =
      !model.nodes.some((n) => n.cluster === c.id) && !model.clusters.some((k) => k.parent === c.id);
    if (empty) {
      const id = `\u0000empty:${c.id}`;
      g.setNode(id, { width: clusterTitleWidth(titleTexts.get(c.id)!) + 24, height: 24 });
      g.setParent(id, c.id);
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
        ...(lbl !== undefined ? { ...edgeLabelSize(lbl), labelpos: "c" } : {}),
      },
      `e${e.index}`,
    );
  }

  dagre.layout(g);

  // ---- dagre's geometry, kept as centers (nodes, labels), edges (clusters) and points, so
  // space can be inserted into it before anything is placed for good
  const centers = new Map<string, { x: number; y: number }>();
  for (const id of sized.keys()) {
    const d = g.node(id);
    centers.set(id, { x: d.x, y: d.y });
  }
  const spans = new Map<string, { x0: number; y0: number; x1: number; y1: number }>();
  for (const c of model.clusters) {
    const d = g.node(c.id);
    spans.set(c.id, { x0: d.x - d.width / 2, y0: d.y - d.height / 2, x1: d.x + d.width / 2, y1: d.y + d.height / 2 });
  }
  const routes = model.edges.map((e) => {
    const d = g.edge({ v: e.from, w: e.to, name: `e${e.index}` });
    return {
      points: (d.points ?? []).map((p: Point) => ({ x: p.x, y: p.y })),
      labelCenter: typeof d.x === "number" && typeof d.y === "number" ? { x: d.x, y: d.y } : undefined,
    };
  });

  /**
   * Opens `size` of empty space just past each cut: every coordinate beyond a cut moves on by
   * its size. Nodes and labels move by their centers, so none is split; subgraphs move each
   * edge, so a subgraph that a cut crosses grows. The shift never brings two things closer,
   * so nothing that was apart can overlap and nothing inside a subgraph can leave it.
   */
  const insertSpace = (axis: "x" | "y", cuts: ReadonlyArray<{ readonly at: number; readonly size: number }>) => {
    const bySpot = new Map<number, number>();
    for (const c of cuts) bySpot.set(c.at, Math.max(bySpot.get(c.at) ?? 0, c.size));
    const f = (v: number): number => {
      let out = v;
      for (const [at, size] of bySpot) if (v > at) out += size;
      return out;
    };
    for (const c of centers.values()) c[axis] = f(c[axis]);
    for (const s of spans.values()) {
      if (axis === "x") {
        s.x0 = f(s.x0);
        s.x1 = f(s.x1);
      } else {
        s.y0 = f(s.y0);
        s.y1 = f(s.y1);
      }
    }
    for (const r of routes) {
      for (const p of r.points) p[axis] = f(p[axis]);
      if (r.labelCenter !== undefined) r.labelCenter[axis] = f(r.labelCenter[axis]);
    }
  };

  // dagre can leave a node outside its subgraph when edges cross between subgraphs. Grow each
  // subgraph, innermost first, until it holds its members; then make sure the growth did not
  // take in a node or subgraph that is not its own.
  const boxOf = (id: string): Rect => {
    const c = centers.get(id)!;
    const s = sized.get(id)!;
    return { x: c.x - s.width / 2, y: c.y - s.height / 2, width: s.width, height: s.height };
  };
  const grow = (span: { x0: number; y0: number; x1: number; y1: number }, r: Rect, pad: number) => {
    span.x0 = Math.min(span.x0, r.x - pad);
    span.y0 = Math.min(span.y0, r.y - pad);
    span.x1 = Math.max(span.x1, r.x + r.width + pad);
    span.y1 = Math.max(span.y1, r.y + r.height + pad);
  };
  const spanRect = (id: string): Rect => {
    const s = spans.get(id)!;
    return { x: s.x0, y: s.y0, width: s.x1 - s.x0, height: s.y1 - s.y0 };
  };
  for (const c of [...model.clusters].sort((a, b) => b.depth - a.depth)) {
    const span = spans.get(c.id)!;
    for (const n of model.nodes) if (n.cluster === c.id) grow(span, boxOf(n.id), CLUSTER_PAD);
    for (const k of model.clusters) if (k.parent === c.id) grow(span, spanRect(k.id), CLUSTER_PAD);
  }
  const lineage = (clusterId: string | undefined): ReadonlyArray<string> => {
    const out: Array<string> = [];
    for (let c = clusterId; c !== undefined; c = model.clusters.find((k) => k.id === c)?.parent) out.push(c);
    return out;
  };
  const meets = (a: Rect, b: Rect): boolean =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (const c of model.clusters) {
    const r = spanRect(c.id);
    for (const n of model.nodes) {
      if (!lineage(n.cluster).includes(c.id) && meets(r, boxOf(n.id))) {
        return Effect.fail(
          new CuratedRenderUnsupportedError({
            diagramType: "flowchart-v2",
            reason: `the layout could not keep node "${n.id}" out of subgraph "${c.id}"`,
          }),
        );
      }
    }
    for (const k of model.clusters) {
      const related = lineage(c.id).includes(k.id) || lineage(k.id).includes(c.id);
      if (k !== c && !related && meets(r, spanRect(k.id))) {
        return Effect.fail(
          new CuratedRenderUnsupportedError({
            diagramType: "flowchart-v2",
            reason: `the layout could not keep subgraphs "${c.id}" and "${k.id}" apart`,
          }),
        );
      }
    }
  }

  // A title band at the top of every subgraph, then room for any title wider than its subgraph.
  insertSpace("y", model.clusters.map((c) => ({ at: spans.get(c.id)!.y0, size: TITLE_BAND })));
  insertSpace(
    "x",
    model.clusters.flatMap((c) => {
      const s = spans.get(c.id)!;
      const need = clusterTitleWidth(titleTexts.get(c.id)!) + 24 - (s.x1 - s.x0);
      return need > 0 ? [{ at: s.x1 - 0.01, size: snap4(need) }] : [];
    }),
  );

  // ---- place everything, snapped to the grid
  const nodes: Array<PositionedFlowNode> = [];
  for (const s of sized.values()) {
    const center = centers.get(s.node.id)!;
    const cx = round4(center.x);
    const cy = round4(center.y);
    nodes.push({
      node: s.node,
      x: cx - s.width / 2,
      y: cy - s.height / 2,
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
    const s = spans.get(c.id)!;
    const text = titleTexts.get(c.id)!;
    const titleBox: Rect = {
      x: s.x0 + 12,
      y: s.y0 + TITLE_BAND - CLUSTER_TITLE.height,
      width: clusterTitleWidth(text),
      height: CLUSTER_TITLE.height,
    };
    return { cluster: c, x: s.x0, y: s.y0, width: s.x1 - s.x0, height: s.y1 - s.y0, titleBox, titleText: text };
  });

  const edges: Array<PositionedFlowEdge> = model.edges.map((e, i) => {
    if (e.stroke === "invisible") return { edge: e, points: [] };
    const route = routes[i]!;
    const points = clipToOutlines(route.points, nodeById.get(e.from)!, nodeById.get(e.to)!);
    const lbl = labels.get(e.index);
    const c = route.labelCenter;
    const label =
      lbl !== undefined && c !== undefined
        ? {
            ...edgeLabelSize(lbl),
            x: c.x - edgeLabelSize(lbl).width / 2,
            y: c.y - EDGE_LABEL.height / 2,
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

  return Effect.succeed({ width, height, nodes: finalNodes, edges: finalEdges, clusters: finalClusters, legend });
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
