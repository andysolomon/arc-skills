import ElkBundle, { type ElkExtendedEdge, type ElkLabel, type ElkNode } from "elkjs/lib/elk.bundled.js";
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
  readonly kind: "shape" | "focal-node" | "store" | "link" | "dotted" | "thick" | "focal-edge";
  /** For a `shape` item, the shape its glyph is drawn as. */
  readonly shape?: FlowShape | undefined;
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
  const labelLines = node.label.split("\n").flatMap((line) => wrapWords(line, 28));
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

/** Whether `p` lies inside the shape the view draws for `n` (its outline counts as inside). */
export const insideShape = (n: PositionedFlowNode, p: Point): boolean => {
  const polygon = shapePolygon(n.node.shape, n);
  if (polygon !== undefined) {
    // Convex and listed clockwise: inside is on the same side of every edge.
    for (let i = 0; i < polygon.length; i += 1) {
      const a = polygon[i]!;
      const b = polygon[(i + 1) % polygon.length]!;
      if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) < -1e-9) return false;
    }
    return true;
  }
  const hw = n.width / 2;
  const hh = n.height / 2;
  const dx = Math.abs(p.x - n.cx);
  const dy = Math.abs(p.y - n.cy);
  if (dx > hw + 1e-9 || dy > hh + 1e-9) return false;
  if (n.node.shape === "cylinder") {
    // Elliptic caps top and bottom, straight sides between.
    const ry = cylinderCap(n.height);
    const u = Math.min(1, dx / hw);
    const bulge = ry * Math.sqrt(1 - u * u);
    return p.y >= n.y + ry - bulge - 1e-9 && p.y <= n.y + n.height - ry + bulge + 1e-9;
  }
  const r = Math.min(shapeCornerRadius(n.node.shape, n.width, n.height), hw, hh);
  const qx = dx - (hw - r);
  const qy = dy - (hh - r);
  return qx <= 0 || qy <= 0 || Math.hypot(qx, qy) <= r + 1e-9;
};

// ---------------------------------------------------------------- layout

/** The title sits this far below a subgraph's top edge... */
const TITLE_TOP = 8;

/** ...in a band this tall, which a subgraph's members stay below. */
const TITLE_BAND = TITLE_TOP + CLUSTER_TITLE.height + 12;

/** Space kept between a subgraph's edge and its members. */
const CLUSTER_PAD = 16;

const ELK_DIRECTION = { TB: "DOWN", BT: "UP", LR: "RIGHT", RL: "LEFT" } as const;

// The typings declare an ES default export, but the CommonJS bundle sets `module.exports` to the
// constructor itself, which is what Node hands an ES import as its default.
const ElkConstructor = ((ElkBundle as unknown as { readonly default?: unknown }).default ??
  ElkBundle) as unknown as typeof ElkBundle.default;

/** One ELK instance for every layout: it keeps no state between calls. */
const elk = new ElkConstructor();

const engineFailure = (reason: string) =>
  new CuratedRenderUnsupportedError({ diagramType: "flowchart-v2", reason });

/**
 * Lays out a curated flowchart with ELK's layered algorithm and orthogonal edge routing: every
 * edge is horizontal and vertical runs, edges on one side of a node get their own attach
 * points, and edge labels sit beside their line. Subgraphs are ELK compound nodes, so they hold
 * their members by construction, with the title reserved as the node's label. Edge ends are then
 * moved from ELK's bounding boxes onto the outlines the view draws, and the canvas is sized to
 * hold everything. Fails with `CuratedRenderUnsupportedError` if ELK fails or hands back a
 * subgraph that doesn't hold its members; the pipeline then falls back to Mermaid.
 */
export const layoutFlowchart = (
  model: FlowchartModel,
  options: FlowchartLayoutOptions = {},
): Effect.Effect<FlowchartLayout, CuratedRenderUnsupportedError> => {
  const sized = new Map(model.nodes.map((n) => [n.id, sizeNode(n)]));
  const titleTexts = new Map(model.clusters.map((c) => [c.id, clusterTitleText(c.title)]));
  const direction = ELK_DIRECTION[model.direction];
  const labels = new Map<number, ReturnType<typeof edgeLabelText>>();
  for (const e of model.edges) {
    if (e.stroke !== "invisible" && e.label !== undefined) labels.set(e.index, edgeLabelText(e.label));
  }

  // Self-loops are drawn here, not by ELK (whose loops are a few pixels across, with the label
  // off to one side). ELK only keeps their room free, as a margin on the node's loop sides.
  const loops = planSelfLoops(model, sized, labels);
  for (const [id, plan] of loops) {
    if (plan.overflow) {
      return Effect.fail(engineFailure(`node "${id}" loops back to itself more times than fit beside it`));
    }
  }

  const main = mainExits(model);
  const sidePorts = decisionPorts(model, main, direction, loops);

  const attempt = (
    ports: ReturnType<typeof decisionPorts>,
  ): Effect.Effect<FlowchartLayout, CuratedRenderUnsupportedError> => {
    // A side exit to a dead end puts that node beside the decision, on its row, and the layout
    // places it there itself: ELK puts every edge's target in a later layer, so it only keeps
    // the room free, as it does for self-loops.
    const beside = besideNodes(model, main, ports, labels);
    const besideEdges = new Set([...beside.values()].map((b) => b.edge));

    // Subgraph titles are not ELK labels: a top-left label takes a whole left column as well as
    // the top band, and a centered one doesn't widen its subgraph. The band is top padding, and a
    // subgraph narrower than its title gets the shortfall as right padding on a second pass.
    const childrenOf = (parent: string | undefined, extra: ReadonlyMap<string, number>): Array<ElkNode> => [
      ...model.clusters
        .filter((c) => c.parent === parent)
        .map(
          (c): ElkNode => ({
            id: c.id,
            // ELK sizes a subgraph from its members; an empty one is sized here.
            ...(model.nodes.some((n) => n.cluster === c.id) || model.clusters.some((k) => k.parent === c.id)
              ? {}
              : { width: clusterTitleWidth(titleTexts.get(c.id)!) + 24, height: TITLE_BAND + CLUSTER_PAD }),
            layoutOptions: {
              "elk.direction": direction,
              "elk.padding": `[top=${TITLE_BAND},left=${CLUSTER_PAD},bottom=${CLUSTER_PAD},right=${CLUSTER_PAD + (extra.get(c.id) ?? 0)}]`,
            },
            children: childrenOf(c.id, extra),
          }),
        ),
      ...model.nodes
        .filter((n) => n.cluster === parent && !beside.has(n.id))
        .map((n): ElkNode => {
          const s = sized.get(n.id)!;
          const m = loops.get(n.id)?.margins;
          // ELK computes node margins itself, from labels, so the room for a loop or a node
          // beside this one is reserved as a label outside the node on that side; nothing else
          // is routed through it.
          const room: Array<ElkLabel> = [];
          const reserve = (size: number, placement: string, w: number, h: number) => {
            if (size > 0) room.push({ text: "room", width: w, height: h, layoutOptions: { "elk.nodeLabels.placement": placement } });
          };
          if (m !== undefined) {
            reserve(m.east.depth, "[H_RIGHT, V_CENTER, OUTSIDE]", m.east.depth, m.east.breadth);
            reserve(m.west.depth, "[H_LEFT, V_CENTER, OUTSIDE]", m.west.depth, m.west.breadth);
            reserve(m.south.depth, "[H_CENTER, V_BOTTOM, OUTSIDE]", m.south.breadth, m.south.depth);
            reserve(m.north.depth, "[H_CENTER, V_TOP, OUTSIDE]", m.north.breadth, m.north.depth);
          }
          for (const [id, b] of beside) {
            if (b.decision !== n.id) continue;
            const leaf = sized.get(id)!;
            if (b.side === "EAST") reserve(1, "[H_RIGHT, V_CENTER, OUTSIDE]", b.gap + leaf.width, leaf.height);
            if (b.side === "WEST") reserve(1, "[H_LEFT, V_CENTER, OUTSIDE]", b.gap + leaf.width, leaf.height);
            if (b.side === "SOUTH") reserve(1, "[H_CENTER, V_BOTTOM, OUTSIDE]", leaf.width, b.gap + leaf.height);
            if (b.side === "NORTH") reserve(1, "[H_CENTER, V_TOP, OUTSIDE]", leaf.width, b.gap + leaf.height);
          }
          const own = ports.get(n.id)?.filter((pt) => !besideEdges.has(pt.edge));
          return {
            id: n.id,
            width: s.width,
            height: s.height,
            ...(room.length > 0 ? { labels: room } : {}),
            ...(own !== undefined
              ? {
                  ports: own.map((pt) => ({ id: pt.id, width: 0, height: 0, layoutOptions: { "elk.port.side": pt.side } })),
                }
              : {}),
            layoutOptions: {
              ...(room.length > 0 ? { "elk.spacing.labelNode": "0" } : {}),
              ...(own !== undefined ? { "elk.portConstraints": "FIXED_SIDE", "elk.portAlignment.default": "CENTER" } : {}),
            },
          };
        }),
    ];

    const graphFor = (extra: ReadonlyMap<string, number>): ElkNode => ({
      id: "\u0000root",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": direction,
        "elk.edgeRouting": "ORTHOGONAL",
        "elk.hierarchyHandling": "INCLUDE_CHILDREN",
        "elk.spacing.nodeNode": "40",
        "elk.layered.spacing.nodeNodeBetweenLayers": "56",
        "elk.spacing.edgeNode": "20",
        "elk.layered.spacing.edgeNodeBetweenLayers": "20",
        "elk.spacing.edgeEdge": "12",
        "elk.layered.spacing.edgeEdgeBetweenLayers": "12",
        "elk.spacing.portPort": "12",
        "elk.spacing.edgeLabel": "6",
        "elk.edgeLabels.inline": "false",
        "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
        "elk.layered.nodePlacement.favorStraightEdges": "true",
        "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      },
      children: childrenOf(undefined, extra),
      edges: model.edges.filter((e) => e.from !== e.to && !besideEdges.has(e.index)).map(
        (e): ElkExtendedEdge => {
          const lbl = labels.get(e.index);
          const port = ports.get(e.from)?.find((pt) => pt.edge === e.index);
          return {
            id: `e${e.index}`,
            sources: [port?.id ?? e.from],
            targets: [e.to],
            ...(lbl !== undefined ? { labels: [{ text: lbl.text, ...edgeLabelSize(lbl) }] } : {}),
            // The main path is kept in one straight line wherever ELK can manage it.
            ...(main.has(e.index) ? { layoutOptions: { "elk.layered.priority.straightness": "10" } } : {}),
          };
        },
      ),
    });

    interface Laid {
      readonly laid: ElkNode;
      /** Right padding each subgraph was given beyond its own. */
      readonly extra: ReadonlyMap<string, number>;
    }
    const run = (extra: ReadonlyMap<string, number>, pass: number): Effect.Effect<Laid, CuratedRenderUnsupportedError> =>
      Effect.tryPromise({
        try: () => elk.layout(graphFor(extra)),
        catch: (cause) => engineFailure(`the layout engine failed: ${String(cause)}`),
      }).pipe(
        Effect.flatMap((laid) => {
          const widths = new Map<string, number>();
          const collect = (n: ElkNode): void => {
            for (const c of n.children ?? []) {
              widths.set(c.id, c.width ?? 0);
              collect(c);
            }
          };
          collect(laid);
          const next = new Map(extra);
          let short = false;
          for (const c of model.clusters) {
            const need = clusterTitleWidth(titleTexts.get(c.id)!) + 24 - widths.get(c.id)!;
            if (need > 0.01) {
              next.set(c.id, (next.get(c.id) ?? 0) + snap4(need));
              short = true;
            }
          }
          if (!short) return Effect.succeed({ laid, extra });
          if (pass >= 3) return Effect.fail(engineFailure("the layout could not make every subgraph as wide as its title"));
          return run(next, pass + 1);
        }),
      );

    // A title that an edge passes behind everywhere gets room beside that edge on another pass.
    // Room is worth trying for, not failing over: the layout in hand is kept if it can't be made.
    const settle = (extra: ReadonlyMap<string, number>, pass: number): Effect.Effect<FlowchartLayout, CuratedRenderUnsupportedError> =>
      run(extra, 1).pipe(
        Effect.flatMap((r) =>
          placeLayout(model, sized, titleTexts, labels, loops, beside, r.laid, options).pipe(
            Effect.flatMap(({ layout, crowded }) => {
              if (crowded.size === 0 || pass >= 4) return Effect.succeed(layout);
              const next = new Map(r.extra);
              for (const [id, need] of crowded) next.set(id, (next.get(id) ?? 0) + snap4(need));
              return settle(next, pass + 1).pipe(Effect.catch(() => Effect.succeed(layout)));
            }),
          ),
        ),
      );
    return settle(new Map(), 1);
  };

  // A diamond's side exits are a nicety: when the layout they lead to can't be used (a label
  // with no room beside its line, say), the chart is laid out again with every exit free.
  return sidePorts.size === 0
    ? attempt(sidePorts)
    : attempt(sidePorts).pipe(Effect.catch(() => attempt(new Map())));
};

const placeLayout = (
  model: FlowchartModel,
  sized: ReadonlyMap<string, SizedNode>,
  titleTexts: ReadonlyMap<string, string>,
  labels: ReadonlyMap<number, ReturnType<typeof edgeLabelText>>,
  loops: ReadonlyMap<string, SelfLoopPlan>,
  beside: ReadonlyMap<string, BesideNode>,
  laid: ElkNode,
  options: FlowchartLayoutOptions,
): Effect.Effect<
  { readonly layout: FlowchartLayout; readonly crowded: ReadonlyMap<string, number> },
  CuratedRenderUnsupportedError
> => {
  // ---- absolute positions: ELK places each child relative to its parent's corner
  const origin = new Map<string, Point>([[laid.id, { x: 0, y: 0 }]]);
  const boxes = new Map<string, Rect>();
  const titleBoxes = new Map<string, Rect>();
  const walk = (n: ElkNode, ox: number, oy: number): void => {
    for (const c of n.children ?? []) {
      const x = ox + (c.x ?? 0);
      const y = oy + (c.y ?? 0);
      origin.set(c.id, { x, y });
      boxes.set(c.id, { x, y, width: c.width ?? 0, height: c.height ?? 0 });
      const title = titleTexts.get(c.id);
      if (title !== undefined) {
        titleBoxes.set(c.id, { x: x + 12, y: y + TITLE_TOP, width: clusterTitleWidth(title), height: CLUSTER_TITLE.height });
      }
      walk(c, x, y);
    }
  };
  walk(laid, 0, 0);

  // ---- nodes beside a decision sit on its row (or column), `gap` past the vertex
  const besideRoutes = new Map<number, Array<Point>>();
  for (const [id, b] of beside) {
    const d = boxes.get(b.decision)!;
    const leaf = sized.get(id)!;
    const cx = d.x + d.width / 2;
    const cy = d.y + d.height / 2;
    const box =
      b.side === "EAST" ? { x: d.x + d.width + b.gap, y: cy - leaf.height / 2 }
      : b.side === "WEST" ? { x: d.x - b.gap - leaf.width, y: cy - leaf.height / 2 }
      : b.side === "SOUTH" ? { x: cx - leaf.width / 2, y: d.y + d.height + b.gap }
      : { x: cx - leaf.width / 2, y: d.y - b.gap - leaf.height };
    boxes.set(id, { ...box, width: leaf.width, height: leaf.height });
    besideRoutes.set(
      b.edge,
      b.side === "EAST" ? [{ x: d.x + d.width, y: cy }, { x: box.x, y: cy }]
      : b.side === "WEST" ? [{ x: d.x, y: cy }, { x: box.x + leaf.width, y: cy }]
      : b.side === "SOUTH" ? [{ x: cx, y: d.y + d.height }, { x: cx, y: box.y }]
      : [{ x: cx, y: d.y }, { x: cx, y: box.y + leaf.height }],
    );
  }

  // ---- every node must sit inside each subgraph that holds it, or the layout is not used
  for (const n of model.nodes) {
    const box = boxes.get(n.id);
    if (box === undefined) return Effect.fail(engineFailure(`the layout engine did not place node "${n.id}"`));
    for (let c = n.cluster; c !== undefined; c = model.clusters.find((k) => k.id === c)?.parent) {
      const outer = boxes.get(c)!;
      const holds =
        box.x >= outer.x - 0.01 && box.y >= outer.y - 0.01 &&
        box.x + box.width <= outer.x + outer.width + 0.01 && box.y + box.height <= outer.y + outer.height + 0.01;
      if (!holds) return Effect.fail(engineFailure(`the layout could not keep node "${n.id}" inside subgraph "${c}"`));
    }
  }

  const nodes: Array<PositionedFlowNode> = [];
  for (const s of sized.values()) {
    const b = boxes.get(s.node.id)!;
    const cx = b.x + s.width / 2;
    const cy = b.y + s.height / 2;
    nodes.push({
      node: s.node,
      x: b.x,
      y: b.y,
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

  const untitled: Array<PositionedFlowCluster> = [...model.clusters]
    .sort((a, b) => a.depth - b.depth)
    .map((c) => ({ cluster: c, ...boxes.get(c.id)!, titleBox: titleBoxes.get(c.id)!, titleText: titleTexts.get(c.id)! }));

  const loopRoutes = new Map<number, { readonly points: ReadonlyArray<Point>; readonly label?: Rect | undefined }>();
  for (const [id, plan] of loops) {
    for (const route of drawSelfLoops(nodeById.get(id)!, plan)) loopRoutes.set(route.index, route);
  }

  // ELK's routes, in absolute coordinates, with small jogs next to a node taken out.
  const elkEdges = new Map((laid.edges ?? []).map((e) => [e.id, e]));
  const rawRoutes = new Map<number, Array<Point>>();
  for (const e of model.edges) {
    if (e.stroke === "invisible" || e.from === e.to) continue;
    const straight = besideRoutes.get(e.index);
    if (straight !== undefined) {
      rawRoutes.set(e.index, straight);
      continue;
    }
    const laidEdge = elkEdges.get(`e${e.index}`);
    const o = origin.get(laidEdge?.container ?? laid.id) ?? { x: 0, y: 0 };
    const raw: Array<Point> = [];
    for (const section of laidEdge?.sections ?? []) {
      for (const p of [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]) {
        const q = { x: p.x + o.x, y: p.y + o.y };
        const last = raw[raw.length - 1];
        if (last === undefined || Math.abs(last.x - q.x) > 1e-6 || Math.abs(last.y - q.y) > 1e-6) raw.push(q);
      }
    }
    rawRoutes.set(e.index, raw);
  }
  // Edge labels are placed after straightening, so only self-loop labels are in the way here.
  const loopLabels = [...loopRoutes.values()].flatMap((r) => (r.label !== undefined ? [r.label] : []));
  straightenEndJogs(model, rawRoutes, nodeById, loopLabels);

  const routed: Array<PositionedFlowEdge> = model.edges.map((e) => {
    if (e.stroke === "invisible") return { edge: e, points: [] };
    const loop = loopRoutes.get(e.index);
    if (loop !== undefined) {
      const lbl = labels.get(e.index);
      const label =
        lbl !== undefined && loop.label !== undefined
          ? { ...loop.label, text: lbl.text, uppercase: lbl.uppercase }
          : undefined;
      return { edge: e, points: loop.points, ...(label !== undefined ? { label } : {}) };
    }
    const laidEdge = elkEdges.get(`e${e.index}`);
    const o = origin.get(laidEdge?.container ?? laid.id) ?? { x: 0, y: 0 };
    const points = clipToOutlines(rawRoutes.get(e.index) ?? [], nodeById.get(e.from)!, nodeById.get(e.to)!);
    const lbl = labels.get(e.index);
    // placeEdgeLabels moves every label beside its own line; this is only where it starts.
    const label =
      lbl !== undefined
        ? { ...edgeLabelSize(lbl), x: o.x, y: o.y, text: lbl.text, uppercase: lbl.uppercase }
        : undefined;
    return { edge: e, points, ...(label !== undefined ? { label } : {}) };
  });
  const { clusters, crowded } = placeTitles(untitled, routed);
  const placed = placeEdgeLabels(routed, nodes, clusters);
  if (placed.unplaced !== undefined) {
    return Effect.fail(engineFailure(`the label of edge ${placed.unplaced} has no room beside its line`));
  }
  const edges = placed.edges;

  // ---- shift everything so the drawing starts at the margin, then size the canvas
  const rects: Array<Rect> = [
    ...nodes,
    ...clusters,
    ...edges.flatMap((e) => (e.label !== undefined ? [e.label] : [])),
  ];
  const points = edges.flatMap((e) => e.points);
  const minX = Math.min(...rects.map((b) => b.x), ...points.map((p) => p.x));
  const minY = Math.min(...rects.map((b) => b.y), ...points.map((p) => p.y));
  const maxX = Math.max(...rects.map((b) => b.x + b.width), ...points.map((p) => p.x));
  const maxY = Math.max(...rects.map((b) => b.y + b.height), ...points.map((p) => p.y));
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

  const layout = { width, height, nodes: finalNodes, edges: finalEdges, clusters: finalClusters, legend };
  return Effect.succeed({ layout, crowded });
};

// ---------------------------------------------------------------- main path

/**
 * Each node's main exit: the one edge out of it that the chart's main line follows. That is
 * a focal edge, else an edge on the way to a focal node or edge, else the edge that starts the
 * longest chain downstream, else the first in the source.
 */
const compareScores = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): number => {
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
};

const mainExits = (model: FlowchartModel): ReadonlySet<number> => {
  const forward = model.edges.filter((e) => e.stroke !== "invisible" && e.from !== e.to);
  const out = new Map<string, Array<FlowEdge>>();
  for (const e of forward) out.set(e.from, [...(out.get(e.from) ?? []), e]);
  const focalNodes = new Set(model.nodes.filter((n) => n.role === "focal").map((n) => n.id));

  const reaches = new Map<string, boolean>();
  const reachesFocal = (id: string, seen: Set<string>): boolean => {
    const known = reaches.get(id);
    if (known !== undefined) return known;
    if (focalNodes.has(id)) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    const result = (out.get(id) ?? []).some((e) => e.focal || reachesFocal(e.to, seen));
    seen.delete(id);
    reaches.set(id, result);
    return result;
  };
  const depths = new Map<string, number>();
  const depth = (id: string, seen: Set<string>): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    if (seen.has(id)) return 0;
    seen.add(id);
    const result = Math.max(0, ...(out.get(id) ?? []).map((e) => 1 + depth(e.to, seen)));
    seen.delete(id);
    depths.set(id, result);
    return result;
  };

  const main = new Set<number>();
  for (const [, edges] of out) {
    let best: FlowEdge | undefined;
    let bestScore: ReadonlyArray<number> = [];
    for (const e of edges) {
      const score = [e.focal ? 1 : 0, focalNodes.has(e.to) || reachesFocal(e.to, new Set()) ? 1 : 0, depth(e.to, new Set())];
      // Highest score wins; a tie keeps the edge written first.
      if (best === undefined || compareScores(score, bestScore) > 0) {
        best = e;
        bestScore = score;
      }
    }
    if (best !== undefined) main.add(best.index);
  }
  return main;
};

interface DecisionPort {
  readonly id: string;
  readonly edge: number;
  readonly side: "NORTH" | "SOUTH" | "EAST" | "WEST";
}

/**
 * A decision (diamond) with more than one exit sends its main exit out of the vertex that
 * faces along the flow and the others out of the side vertices, right (or below) first.
 */
const decisionPorts = (
  model: FlowchartModel,
  main: ReadonlySet<number>,
  direction: (typeof ELK_DIRECTION)[keyof typeof ELK_DIRECTION],
  loops: ReadonlyMap<string, SelfLoopPlan>,
): ReadonlyMap<string, ReadonlyArray<DecisionPort>> => {
  const ahead = ({ DOWN: "SOUTH", UP: "NORTH", RIGHT: "EAST", LEFT: "WEST" } as const)[direction];
  const sides =
    direction === "DOWN" || direction === "UP" ? (["EAST", "WEST"] as const) : (["SOUTH", "NORTH"] as const);
  const result = new Map<string, ReadonlyArray<DecisionPort>>();
  for (const n of model.nodes) {
    if (n.shape !== "diamond") continue;
    const exits = model.edges.filter((e) => e.from === n.id && e.to !== n.id && e.stroke !== "invisible");
    if (exits.length < 2) continue;
    // A side that holds the node's self-loops is theirs; with both taken, ELK picks the ports.
    const taken = new Set((loops.get(n.id)?.loops ?? []).map((l) => l.side.toUpperCase()));
    const free = sides.filter((side) => !taken.has(side));
    if (free.length === 0) continue;
    let k = 0;
    result.set(
      n.id,
      exits.map((e) => ({
        id: `${n.id}\u0000port${e.index}`,
        edge: e.index,
        side: main.has(e.index) ? ahead : free[k++ % free.length]!,
      })),
    );
  }
  return result;
};

interface BesideNode {
  readonly decision: string;
  readonly edge: number;
  readonly side: DecisionPort["side"];
  /** Length of the straight edge from the decision's vertex to the node. */
  readonly gap: number;
}

/**
 * Nodes drawn beside a decision, on its row: each one is reached only by a side exit of that
 * decision, leads nowhere and sits in the same subgraph, and no other exit leaves that side.
 * Others stay where ELK puts them. The gap leaves room for the exit's label.
 */
const besideNodes = (
  model: FlowchartModel,
  main: ReadonlySet<number>,
  ports: ReadonlyMap<string, ReadonlyArray<DecisionPort>>,
  labels: ReadonlyMap<number, ReturnType<typeof edgeLabelText>>,
): ReadonlyMap<string, BesideNode> => {
  const result = new Map<string, BesideNode>();
  for (const [decision, own] of ports) {
    const from = model.nodes.find((n) => n.id === decision)!;
    for (const pt of own) {
      if (main.has(pt.edge) || own.some((other) => other !== pt && other.side === pt.side)) continue;
      const e = model.edges.find((k) => k.index === pt.edge)!;
      const across = pt.side === "EAST" || pt.side === "WEST";
      const to = model.nodes.find((n) => n.id === e.to)!;
      const deadEnd =
        e.stroke !== "invisible" &&
        to.shape !== "diamond" &&
        to.cluster === from.cluster &&
        !model.clusters.some((c) => c.id === to.id) &&
        model.edges.every((k) => k.index === e.index || (k.from !== to.id && k.to !== to.id));
      if (!deadEnd || result.has(to.id)) continue;
      const lbl = labels.get(e.index);
      const room = lbl === undefined ? 0 : across ? edgeLabelSize(lbl).width : EDGE_LABEL.height;
      result.set(to.id, { decision, edge: e.index, side: pt.side, gap: Math.max(BESIDE_GAP, snap4(room + 32)) });
    }
  }
  return result;
};

/** The shortest straight edge from a decision to a node beside it. */
const BESIDE_GAP = 64;

// ---------------------------------------------------------------- subgraph titles

/** Space between a subgraph's title and a line passing it: the view's 4px backing and a gap. */
const TITLE_CLEAR = 6;

/**
 * Moves each subgraph title along its band to where no edge passes behind it: the left corner,
 * else the right one, else the middle of the clear stretch nearest the left. With none, it stays left, its
 * backing covers the line, and `crowded` says how much wider the subgraph must be for the title
 * to fit to the right of every line.
 */
const placeTitles = (
  clusters: ReadonlyArray<PositionedFlowCluster>,
  edges: ReadonlyArray<PositionedFlowEdge>,
): { readonly clusters: ReadonlyArray<PositionedFlowCluster>; readonly crowded: ReadonlyMap<string, number> } => {
  const crowded = new Map<string, number>();
  const segments = edges.flatMap((e) => e.points.slice(1).map((b, i) => ({ a: e.points[i]!, b })));
  const loopLabels = edges.flatMap((e) => (e.edge.from === e.edge.to && e.label !== undefined ? [e.label] : []));
  const titled = clusters.map((c) => {
    const t = c.titleBox;
    const clearAt = (x: number): boolean => {
      const r = { x: x - TITLE_CLEAR, y: t.y, width: t.width + 2 * TITLE_CLEAR, height: t.height };
      return !segments.some((sg) => crossesRect(sg.a, sg.b, r)) && !loopLabels.some((l) => rectsMeet(r, l));
    };
    const left = t.x;
    const right = c.x + c.width - 12 - t.width;
    if (clearAt(left)) return c;
    if (right > left && clearAt(right)) return { ...c, titleBox: { ...t, x: right } };
    // The first clear stretch, with the title in its middle.
    let from: number | undefined;
    let to = left;
    for (let x = left + 4; x < right; x += 4) {
      if (clearAt(x)) {
        from ??= x;
        to = x;
      } else if (from !== undefined) break;
    }
    if (from !== undefined) return { ...c, titleBox: { ...t, x: (from + to) / 2 } };
    const band = { x: c.x, y: t.y, width: c.width, height: t.height };
    const lines = segments.filter((sg) => crossesRect(sg.a, sg.b, band)).map((sg) => Math.max(sg.a.x, sg.b.x));
    const lastLine = Math.min(c.x + c.width, Math.max(...lines, ...loopLabels.filter((l) => rectsMeet(l, band)).map((l) => l.x + l.width)));
    crowded.set(c.cluster.id, Math.max(4, lastLine + TITLE_CLEAR + t.width + 12 - (c.x + c.width)));
    return c;
  });
  return { clusters: titled, crowded };
};

// ---------------------------------------------------------------- edge labels

/**
 * Space between an edge label's backing and the line it labels. The backing pads the text by
 * 8px, so the text sits 10px from the line: the 6–10px the house style asks for, with the
 * backing clear of the widest stroke.
 */
const LABEL_GAP = 2;

/** Space kept between an edge label's backing and a subgraph's border. */
const BORDER_CLEAR = 2;

const holds = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x && inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

const rectsMeet = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Places each edge label beside its own line, LABEL_GAP away, never on it: next to its
 * longest segment first, as near that segment's middle as it fits (its own middle stays on the
 * segment), to the right of a vertical
 * run or above a horizontal one before the other side. A spot must keep off every node,
 * subgraph title, label already placed and line, and off every subgraph's border unless no
 * such spot is left. Names the first edge whose label has no spot at all, if any.
 */
const placeEdgeLabels = (
  edges: ReadonlyArray<PositionedFlowEdge>,
  nodes: ReadonlyArray<PositionedFlowNode>,
  clusters: ReadonlyArray<PositionedFlowCluster>,
): { readonly edges: ReadonlyArray<PositionedFlowEdge>; readonly unplaced?: number } => {
  const segments = edges.flatMap((e) => e.points.slice(1).map((b, i) => ({ a: e.points[i]!, b })));
  const blocked: Array<Rect> = [...nodes, ...clusters.map((c) => c.titleBox)];
  // Self-loop labels were placed with their loops.
  for (const e of edges) if (e.label !== undefined && e.edge.from === e.edge.to) blocked.push(e.label);

  const fits = (r: Rect): boolean =>
    !blocked.some((b) => rectsMeet(r, b)) && !segments.some((sg) => crossesRect(sg.a, sg.b, r));

  // A label's backing would blank out a border it sat on, or run right up to one.
  const offBorders = (r: Rect): boolean => {
    const clear = { x: r.x - BORDER_CLEAR, y: r.y - BORDER_CLEAR, width: r.width + 2 * BORDER_CLEAR, height: r.height + 2 * BORDER_CLEAR };
    return clusters.every((c) => !rectsMeet(clear, c) || holds(c, clear));
  };

  const spotFor = (e: PositionedFlowEdge, w: number, h: number, accept: (r: Rect) => boolean): Rect | undefined => {
    const own = e.points
      .slice(1)
      .map((b, i) => ({ a: e.points[i]!, b }))
      .sort((p, q) => Math.hypot(q.b.x - q.a.x, q.b.y - q.a.y) - Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y));
    for (const { a, b } of own) {
      const along = vertical(a, b);
      const lo = along ? Math.min(a.y, b.y) : Math.min(a.x, b.x);
      const hi = along ? Math.max(a.y, b.y) : Math.max(a.x, b.x);
      const mid = (lo + hi) / 2;
      // A label may slide until its middle reaches either end, so a short run can carry a long label.
      const reach = (hi - lo) / 2;
      for (let step = 0; step <= reach; step += 4) {
        for (const shift of step === 0 ? [0] : [step, -step]) {
          const c = mid + shift;
          const spots: ReadonlyArray<Rect> = along
            ? [
                { x: a.x + LABEL_GAP, y: c - h / 2, width: w, height: h },
                { x: a.x - LABEL_GAP - w, y: c - h / 2, width: w, height: h },
              ]
            : [
                { x: c - w / 2, y: a.y - LABEL_GAP - h, width: w, height: h },
                { x: c - w / 2, y: a.y + LABEL_GAP, width: w, height: h },
              ];
          for (const spot of spots) if (accept(spot) && fits(spot)) return spot;
        }
      }
    }
    return undefined;
  };

  const out: Array<PositionedFlowEdge> = [];
  for (const e of edges) {
    if (e.label === undefined || e.edge.from === e.edge.to) {
      out.push(e);
      continue;
    }
    const { width, height } = e.label;
    const spot = spotFor(e, width, height, offBorders) ?? spotFor(e, width, height, () => true);
    if (spot === undefined) return { edges, unplaced: e.edge.index };
    const label = { ...e.label, x: spot.x, y: spot.y };
    blocked.push(label);
    out.push({ ...e, label });
  }
  return { edges: out };
};

// ---------------------------------------------------------------- jog straightening

/** A bend next to a node shorter than this is straightened out, when there's room to. */
const JOG = 16;

const vertical = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < 1e-6;
const horizontal = (a: Point, b: Point): boolean => Math.abs(a.y - b.y) < 1e-6;

/** Whether an axis-aligned segment passes through the inside of `r`. */
const crossesRect = (a: Point, b: Point, r: Rect): boolean =>
  Math.max(a.x, b.x) > r.x + 0.5 &&
  Math.min(a.x, b.x) < r.x + r.width - 0.5 &&
  Math.max(a.y, b.y) > r.y + 0.5 &&
  Math.min(a.y, b.y) < r.y + r.height - 0.5;

/** Whether two axis-aligned segments run side by side closer than `gap` over a shared span. */
const runsAlongside = (a: Point, b: Point, c: Point, d: Point, gap: number): boolean => {
  if (vertical(a, b) && vertical(c, d) && Math.abs(a.x - c.x) < gap) {
    return Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)) > 0.5;
  }
  if (horizontal(a, b) && horizontal(c, d) && Math.abs(a.y - c.y) < gap) {
    return Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)) > 0.5;
  }
  return false;
};

/**
 * ELK sometimes leaves a route a short sideways step just after it leaves a node, or just
 * before it arrives, where two neighbouring attach points didn't line up. Each such step is
 * removed by sliding that end of the route along the node's side, when the new attach point
 * stays clear of the side's corners and of the node's other attach points, and the straightened
 * line stays clear of other nodes, edges and labels.
 */
const straightenEndJogs = (
  model: FlowchartModel,
  routes: Map<number, Array<Point>>,
  nodeById: ReadonlyMap<string, PositionedFlowNode>,
  labelRects: ReadonlyArray<Rect>,
): void => {
  const tryStart = (index: number, pts: ReadonlyArray<Point>, n: PositionedFlowNode, other: string): ReadonlyArray<Point> | undefined => {
    if (pts.length < 4) return undefined;
    const [p0, p1, p2, p3] = pts as [Point, Point, Point, Point];
    const alongX = vertical(p0, p1) && horizontal(p1, p2) && vertical(p2, p3);
    const alongY = horizontal(p0, p1) && vertical(p1, p2) && horizontal(p2, p3);
    if (!alongX && !alongY) return undefined;
    const step = alongX ? p2.x - p1.x : p2.y - p1.y;
    if (Math.abs(step) >= JOG || Math.abs(step) < 1e-6) return undefined;
    const moved = alongX ? { x: p0.x + step, y: p0.y } : { x: p0.x, y: p0.y + step };
    // The new attach point stays on the same side, clear of its corners.
    if (alongX ? moved.x < n.x + 6 || moved.x > n.x + n.width - 6 : moved.y < n.y + 6 || moved.y > n.y + n.height - 6) {
      return undefined;
    }
    // ...and 12px from every other edge's end on that side.
    for (const [k, r] of routes) {
      if (k === index || r.length === 0) continue;
      for (const q of [r[0]!, r[r.length - 1]!]) {
        const sameSide = alongX ? Math.abs(q.y - p0.y) < 0.5 : Math.abs(q.x - p0.x) < 0.5;
        if (sameSide && (alongX ? Math.abs(q.x - moved.x) : Math.abs(q.y - moved.y)) < 12) return undefined;
      }
    }
    // The straightened line keeps off other nodes, labels and edges.
    for (const m of nodeById.values()) {
      if (m.node.id !== n.node.id && m.node.id !== other && crossesRect(moved, p3, m)) return undefined;
    }
    if (labelRects.some((r) => crossesRect(moved, p3, r))) return undefined;
    for (const [k, r] of routes) {
      if (k === index) continue;
      for (let i = 1; i < r.length; i += 1) if (runsAlongside(moved, p3, r[i - 1]!, r[i]!, 6)) return undefined;
    }
    return [moved, ...pts.slice(3)];
  };

  for (const e of model.edges) {
    const pts = routes.get(e.index);
    if (pts === undefined) continue;
    const from = nodeById.get(e.from)!;
    const to = nodeById.get(e.to)!;
    const start = tryStart(e.index, pts, from, e.to);
    if (start !== undefined) routes.set(e.index, [...start]);
    const current = routes.get(e.index)!;
    const end = tryStart(e.index, [...current].reverse(), to, e.from);
    if (end !== undefined) routes.set(e.index, [...end].reverse());
  }
};

// ---------------------------------------------------------------- self-loops

type LoopSide = "east" | "west" | "south" | "north";

interface PlannedLoop {
  readonly index: number;
  readonly side: LoopSide;
  /** Nesting level on its side: 0 is the innermost loop. */
  readonly level: number;
  readonly label?: { readonly width: number; readonly height: number } | undefined;
}

interface SelfLoopPlan {
  readonly loops: ReadonlyArray<PlannedLoop>;
  /**
   * Room each side's loops and labels need: how far out from the node (depth), and how long a
   * stretch of the side, centered on the node (breadth).
   */
  readonly margins: Readonly<Record<LoopSide, { readonly depth: number; readonly breadth: number }>>;
  /** More loops than the node's side can hold apart. */
  readonly overflow: boolean;
}

/** Half the gap between a loop's two legs, and how far it reaches out from the node, by level. */
const loopSpread = (level: number): number => 8 + 8 * level;
const loopReach = (level: number): number => 24 + 12 * level;
const LOOP_LABEL_GAP = 6;
const LOOP_LABEL_STEP = EDGE_LABEL.height + 4;

/**
 * Where each node's self-loops go. Loops leave the sides that run along the flow (east, then
 * west, in a top-down chart; south, then north, across), alternating, and nest outward on each
 * side. Labels stack beside the outermost loop on their side.
 */
const planSelfLoops = (
  model: FlowchartModel,
  sized: ReadonlyMap<string, SizedNode>,
  labels: ReadonlyMap<number, ReturnType<typeof edgeLabelText>>,
): ReadonlyMap<string, SelfLoopPlan> => {
  const across = model.direction === "LR" || model.direction === "RL";
  const sides: readonly [LoopSide, LoopSide] = across ? ["south", "north"] : ["east", "west"];
  const plans = new Map<string, SelfLoopPlan>();
  for (const n of model.nodes) {
    const own = model.edges.filter((e) => e.from === n.id && e.to === n.id && e.stroke !== "invisible");
    if (own.length === 0) continue;
    const s = sized.get(n.id)!;
    const planned: Array<PlannedLoop> = own.map((e, i) => {
      const lbl = labels.get(e.index);
      return {
        index: e.index,
        side: sides[i % 2]!,
        level: Math.floor(i / 2),
        ...(lbl !== undefined ? { label: edgeLabelSize(lbl) } : {}),
      };
    });
    const room = (side: LoopSide): { readonly depth: number; readonly breadth: number } => {
      const alongFlow = side === "east" || side === "west";
      const sideLength = alongFlow ? s.height : s.width;
      const onSide = planned.filter((l) => l.side === side);
      if (onSide.length === 0) return { depth: 0, breadth: sideLength };
      const reach = loopReach(Math.max(...onSide.map((l) => l.level)));
      const withLabel = onSide.filter((l) => l.label !== undefined);
      if (withLabel.length === 0) return { depth: reach + 4, breadth: sideLength };
      const stack = withLabel.length * LOOP_LABEL_STEP;
      const widest = Math.max(...withLabel.map((l) => l.label!.width));
      return alongFlow
        ? { depth: reach + LOOP_LABEL_GAP + widest + 4, breadth: Math.max(sideLength, stack) }
        : { depth: reach + LOOP_LABEL_GAP + stack + 4, breadth: Math.max(sideLength, widest) };
    };
    const span = across ? s.width : s.height;
    const deepest = Math.max(...planned.map((l) => l.level));
    plans.set(n.id, {
      loops: planned,
      margins: { north: room("north"), west: room("west"), south: room("south"), east: room("east") },
      overflow: loopSpread(deepest) > span / 2 - 4,
    });
  }
  return plans;
};

/** The routes and label boxes of one node's self-loops, around the node as placed. */
const drawSelfLoops = (
  n: PositionedFlowNode,
  plan: SelfLoopPlan,
): ReadonlyArray<{ readonly index: number; readonly points: ReadonlyArray<Point>; readonly label?: Rect | undefined }> => {
  const out: Array<{ readonly index: number; readonly points: ReadonlyArray<Point>; readonly label?: Rect | undefined }> = [];
  const labelSlot = new Map<LoopSide, number>();
  for (const side of ["east", "west", "south", "north"] as const) {
    const onSide = plan.loops.filter((l) => l.side === side);
    if (onSide.length === 0) continue;
    const outer = loopReach(Math.max(...onSide.map((l) => l.level)));
    const labelled = onSide.filter((l) => l.label !== undefined);
    // Labels stack in a column (east, west) or a row of lines (south, north) past the outermost loop.
    let stackStart: number;
    if (side === "east" || side === "west") {
      stackStart = n.cy - (labelled.length * LOOP_LABEL_STEP - 4) / 2;
    } else {
      stackStart = 0;
    }
    labelSlot.set(side, 0);
    for (const l of onSide) {
      const a = loopSpread(l.level);
      const d = loopReach(l.level);
      let raw: Array<Point>;
      if (side === "east") {
        const x = n.x + n.width;
        raw = [{ x, y: n.cy - a }, { x: x + d, y: n.cy - a }, { x: x + d, y: n.cy + a }, { x, y: n.cy + a }];
      } else if (side === "west") {
        const x = n.x;
        raw = [{ x, y: n.cy + a }, { x: x - d, y: n.cy + a }, { x: x - d, y: n.cy - a }, { x, y: n.cy - a }];
      } else if (side === "south") {
        const y = n.y + n.height;
        raw = [{ x: n.cx + a, y }, { x: n.cx + a, y: y + d }, { x: n.cx - a, y: y + d }, { x: n.cx - a, y }];
      } else {
        const y = n.y;
        raw = [{ x: n.cx - a, y }, { x: n.cx - a, y: y - d }, { x: n.cx + a, y: y - d }, { x: n.cx + a, y }];
      }
      const points = clipToOutlines(raw, n, n);
      let label: Rect | undefined;
      if (l.label !== undefined) {
        const slot = labelSlot.get(side)!;
        labelSlot.set(side, slot + 1);
        const { width, height } = l.label;
        if (side === "east") {
          label = { x: n.x + n.width + outer + LOOP_LABEL_GAP, y: stackStart + slot * LOOP_LABEL_STEP, width, height };
        } else if (side === "west") {
          label = { x: n.x - outer - LOOP_LABEL_GAP - width, y: stackStart + slot * LOOP_LABEL_STEP, width, height };
        } else if (side === "south") {
          label = { x: n.cx - width / 2, y: n.y + n.height + outer + LOOP_LABEL_GAP + slot * LOOP_LABEL_STEP, width, height };
        } else {
          label = { x: n.cx - width / 2, y: n.y - outer - LOOP_LABEL_GAP - height - slot * LOOP_LABEL_STEP, width, height };
        }
      }
      out.push({ index: l.index, points, ...(label !== undefined ? { label } : {}) });
    }
  }
  return out;
};

/**
 * Moves an end of an orthogonal route from ELK's bounding box onto the drawn outline, along
 * the route's own first (or last) segment, so the segment stays horizontal or vertical. The
 * point where that line crosses the node's center line is always inside the shape, so a
 * bisection between it and the box edge finds the outline.
 */
const pushOntoOutline = (end: Point, next: Point, n: PositionedFlowNode): Point => {
  const vertical = Math.abs(end.x - next.x) < 1e-6;
  const inner = vertical
    ? { x: Math.min(n.x + n.width - 0.5, Math.max(n.x + 0.5, end.x)), y: n.cy }
    : { x: n.cx, y: Math.min(n.y + n.height - 0.5, Math.max(n.y + 0.5, end.y)) };
  const outer = vertical ? { x: inner.x, y: end.y } : { x: end.x, y: inner.y };
  if (insideShape(n, outer)) return outer;
  let lo = outer;
  let hi = inner;
  for (let i = 0; i < 40; i += 1) {
    const mid = { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2 };
    if (insideShape(n, mid)) hi = mid;
    else lo = mid;
  }
  return hi;
};

/** Puts both ends of a route on the outlines the view draws. */
const clipToOutlines = (
  raw: ReadonlyArray<Point>,
  from: PositionedFlowNode,
  to: PositionedFlowNode,
): ReadonlyArray<Point> => {
  if (raw.length < 2) {
    return [outlinePoint(from, { x: to.cx, y: to.cy }), outlinePoint(to, { x: from.cx, y: from.cy })];
  }
  const out = [...raw];
  out[0] = pushOntoOutline(out[0]!, out[1]!, from);
  out[out.length - 1] = pushOntoOutline(out[out.length - 1]!, out[out.length - 2]!, to);
  return out;
};

/**
 * The kinds of shape a flowchart's legend names, in legend order: the shape each is drawn as,
 * and the shapes that count as that kind.
 */
const SHAPE_KINDS: ReadonlyArray<{ readonly label: string; readonly glyph: FlowShape; readonly shapes: ReadonlyArray<FlowShape> }> = [
  { label: "Start / end", glyph: "stadium", shapes: ["stadium", "circle", "doublecircle"] },
  { label: "Step", glyph: "rect", shapes: ["rect", "round"] },
  { label: "Decision", glyph: "diamond", shapes: ["diamond"] },
  { label: "Data store", glyph: "cylinder", shapes: ["cylinder"] },
  { label: "Subroutine", glyph: "subroutine", shapes: ["subroutine"] },
  { label: "Preparation", glyph: "hexagon", shapes: ["hexagon"] },
];

const legendItemsFor = (model: FlowchartModel): ReadonlyArray<Omit<FlowLegendItem, "x" | "y">> => {
  const visible = model.edges.filter((e) => e.stroke !== "invisible");
  const items: Array<Omit<FlowLegendItem, "x" | "y">> = [];
  // The shape tells the reader what kind of step it is, so the legend names each kind used;
  // with only one kind there is nothing to tell apart.
  const kinds = SHAPE_KINDS.filter((k) => model.nodes.some((n) => k.shapes.includes(n.shape)));
  if (kinds.length > 1) for (const k of kinds) items.push({ kind: "shape", shape: k.glyph, label: k.label });
  const storesNamed = kinds.some((k) => k.glyph === "cylinder") && model.nodes.every((n) => n.role !== "store" || n.shape === "cylinder");
  if (model.nodes.some((n) => n.role === "focal")) items.push({ kind: "focal-node", label: "Focal step" });
  if (!storesNamed && model.nodes.some((n) => n.role === "store")) items.push({ kind: "store", label: "Data store" });
  const special = visible.some((e) => e.stroke !== "normal" || e.focal);
  if (special && visible.some((e) => e.stroke === "normal" && !e.focal)) {
    items.push({ kind: "link", label: "Flow" });
  }
  if (visible.some((e) => e.stroke === "dotted" && !e.focal)) items.push({ kind: "dotted", label: "Dotted link" });
  if (visible.some((e) => e.stroke === "thick" && !e.focal)) items.push({ kind: "thick", label: "Thick link" });
  if (visible.some((e) => e.focal)) items.push({ kind: "focal-edge", label: "Focal path" });
  return items;
};
