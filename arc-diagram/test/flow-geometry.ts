/** Geometry the flowchart and state diagram layout properties check with. */
import {
  headSize,
  shapeCornerRadius,
  shapePolygon,
  type FlowchartLayout,
  type Point,
  type PositionedFlowEdge,
  type PositionedFlowNode,
  type Rect,
} from "../src/diagrams/flowchart/layout.ts";
import { roundedPath } from "../src/diagrams/flowchart/view.ts";
import { estimateTextWidth } from "../src/diagrams/shared/text.ts";

export const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export const contains = (outer: Rect, inner: Rect, slack = 0.01): boolean =>
  inner.x >= outer.x - slack &&
  inner.y >= outer.y - slack &&
  inner.x + inner.width <= outer.x + outer.width + slack &&
  inner.y + inner.height <= outer.y + outer.height + slack;

export const describeRect = (r: Rect): string => `x ${r.x}..${r.x + r.width}, y ${r.y}..${r.y + r.height}`;

/** Every rectangle and point the view draws from the layout. */
export const drawn = (l: FlowchartLayout): ReadonlyArray<{ readonly what: string; readonly r: Rect }> => [
  ...l.nodes.map((n) => ({ what: `node ${n.node.id}`, r: n })),
  ...l.clusters.map((c) => ({ what: `subgraph ${c.cluster.id}`, r: c })),
  ...l.clusters.map((c) => ({ what: `title of ${c.cluster.id}`, r: c.titleBox })),
  ...(l.bands ?? []).flatMap((b, i) => [{ what: `band ${i}`, r: b }, { what: `title of band ${i}`, r: b.titleBox }]),
  ...l.edges.flatMap((e) => (e.label !== undefined ? [{ what: `label of edge ${e.edge.index}`, r: e.label }] : [])),
  ...l.edges.flatMap((e) =>
    [e.startLabel, e.endLabel].flatMap((r) => (r !== undefined ? [{ what: `end label "${r.text}" of edge ${e.edge.index}`, r }] : [])),
  ),
  ...l.edges.flatMap((e) =>
    e.points.map((p, i) => ({ what: `point ${i} of edge ${e.edge.index}`, r: { x: p.x, y: p.y, width: 0, height: 0 } })),
  ),
  ...(l.legend?.items ?? []).map((item) => ({
    what: `legend "${item.label}"`,
    r: { x: item.x, y: item.y - 8, width: 44 + estimateTextWidth(item.label, 9, 0.62), height: 16 },
  })),
];

/** What has a border and a title: composites, subgraphs and bands. */
export const framesOf = (l: FlowchartLayout): ReadonlyArray<{ readonly name: string; readonly r: Rect; readonly titleBox: Rect }> => [
  ...l.clusters.map((c) => ({ name: c.cluster.id, r: c, titleBox: c.titleBox })),
  ...(l.bands ?? []).map((b, i) => ({ name: `band ${i}`, r: b, titleBox: b.titleBox })),
];

export const ancestors = (l: FlowchartLayout, clusterId: string | undefined): ReadonlyArray<string> => {
  const out: Array<string> = [];
  let c = clusterId;
  while (c !== undefined) {
    out.push(c);
    c = l.clusters.find((k) => k.cluster.id === c)?.cluster.parent;
  }
  return out;
};

/** How far `p` is from the outline `n` is drawn with; 0 on the line. */
export const outlineDistance = (n: PositionedFlowNode, p: Point): number => {
  const polygon = shapePolygon(n.node.shape, n);
  if (polygon !== undefined) {
    let best = Infinity;
    for (let i = 0; i < polygon.length; i += 1) {
      const a = polygon[i]!;
      const b = polygon[(i + 1) % polygon.length]!;
      const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2));
      best = Math.min(best, Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y))));
    }
    return best;
  }
  if (n.node.shape === "cylinder") {
    // Half-ellipse caps on top and bottom joined by straight sides, as the view draws it:
    // measured against a finely sampled copy of that outline.
    const ry = Math.min(8, n.height / 6);
    const rx = n.width / 2;
    const outline: Array<Point> = [];
    for (let i = 0; i <= 256; i += 1) {
      const t = Math.PI + (Math.PI * i) / 256;
      outline.push({ x: n.cx + rx * Math.cos(t), y: n.y + ry + ry * Math.sin(t) });
    }
    for (let i = 0; i <= 256; i += 1) {
      const t = (Math.PI * i) / 256;
      outline.push({ x: n.cx + rx * Math.cos(t), y: n.y + n.height - ry + ry * Math.sin(t) });
    }
    let best = Infinity;
    for (let i = 0; i < outline.length; i += 1) {
      const a = outline[i]!;
      const b = outline[(i + 1) % outline.length]!;
      const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1e-12;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2));
      best = Math.min(best, Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y))));
    }
    return best;
  }
  // A rounded box: distance to the rectangle shrunk by the radius, minus the radius.
  const r = Math.min(shapeCornerRadius(n.node.shape, n.width, n.height), n.width / 2, n.height / 2);
  const qx = Math.abs(p.x - n.cx) - (n.width / 2 - r);
  const qy = Math.abs(p.y - n.cy) - (n.height / 2 - r);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return Math.abs(outside + inside - r);
};

export interface Segment {
  readonly a: Point;
  readonly b: Point;
}

export const segmentsOf = (e: PositionedFlowEdge): ReadonlyArray<Segment> =>
  e.points.slice(1).map((b, i) => ({ a: e.points[i]!, b }));

export const isVertical = (s: Segment): boolean => Math.abs(s.a.x - s.b.x) < 0.01;
export const isHorizontal = (s: Segment): boolean => Math.abs(s.a.y - s.b.y) < 0.01;

export const arrowheads = (e: PositionedFlowEdge): ReadonlyArray<Rect> => {
  const box = (tip: Point, before: Point, head: PositionedFlowEdge["edge"]["headEnd"]): Rect => {
    const { length, width } = headSize(head);
    const long = Math.hypot(before.x - tip.x, before.y - tip.y);
    const [ux, uy] = [(before.x - tip.x) / long, (before.y - tip.y) / long];
    const half = width / 2;
    const xs = [tip.x - half * uy, tip.x + half * uy, tip.x + length * ux];
    const ys = [tip.y - half * ux, tip.y + half * ux, tip.y + length * uy];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  };
  if (e.points.length < 2) return [];
  return [
    ...(e.edge.headEnd !== "none" ? [box(e.points.at(-1)!, e.points.at(-2)!, e.edge.headEnd)] : []),
    ...(e.edge.headStart !== "none" ? [box(e.points[0]!, e.points[1]!, e.edge.headStart)] : []),
  ];
};

/** Short steps along the rounded corners the view draws an edge with. */
const cornerSegments = (e: PositionedFlowEdge): ReadonlyArray<Segment> =>
  [...roundedPath(e.points).matchAll(/L (\S+) (\S+) Q (\S+) (\S+) (\S+) (\S+)/g)].flatMap((m) => {
    const [ax, ay, bx, by, cx, cy] = m.slice(1).map(Number) as [number, number, number, number, number, number];
    const along = (a: number, b: number, c: number, t: number): number => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t ** 2 * c;
    const at = (i: number): Point => ({ x: along(ax, bx, cx, i / 16), y: along(ay, by, cy, i / 16) });
    return Array.from({ length: 16 }, (_, i) => ({ a: at(i), b: at(i + 1) }));
  });

/** Whether the box around a segment passes through the inside of `r` shrunk by `inset`. */
export const segmentCrosses = (s: Segment, r: Rect, inset: number): boolean => {
  const x0 = Math.min(s.a.x, s.b.x);
  const x1 = Math.max(s.a.x, s.b.x);
  const y0 = Math.min(s.a.y, s.b.y);
  const y1 = Math.max(s.a.y, s.b.y);
  return x1 > r.x + inset && x0 < r.x + r.width - inset && y1 > r.y + inset && y0 < r.y + r.height - inset;
};

/** Edge labels whose backing hides part of a line, straight or at a bend. */
export const labelsHidingLines = (l: FlowchartLayout): ReadonlyArray<string> =>
  l.edges.flatMap(({ edge, label }) =>
    label === undefined
      ? []
      : l.edges
          .filter((e) => segmentsOf(e).some((s) => segmentCrosses(s, label, -0.5)) || cornerSegments(e).some((s) => segmentCrosses(s, label, 0.02)))
          .map((e) => `the label of ${edge.index} hides part of ${e.edge.index}`),
  );

/**
 * Labels less than 7.5px over another edge's line, or under it, and not right over their own, which
 * read as that edge's.
 */
export const labelsByOtherLines = (l: FlowchartLayout, side: "over" | "under"): ReadonlyArray<string> =>
  l.edges.flatMap((own) => {
    const { edge, label } = own;
    if (label === undefined || edge.from === edge.to) return [];
    const middle = label.x + label.width / 2;
    const isJust = (where: "over" | "under", e: PositionedFlowEdge): boolean =>
      segmentsOf(e).some((s) => {
        const gap = where === "over" ? s.a.y - label.y - label.height : label.y - s.a.y;
        return isHorizontal(s) && gap >= 0 && gap < 7.5 && Math.min(s.a.x, s.b.x) < middle && middle < Math.max(s.a.x, s.b.x);
      });
    if (isJust("over", own)) return [];
    return l.edges
      .filter((e) => e !== own && isJust(side, e))
      .map((e) => `the label of ${edge.index} is just ${side} the line of ${e.edge.index}`);
  });

/** Length two segments share when they lie on the same line (within 1px), else 0. */
export const sharedStretch = (s: Segment, t: Segment): number => {
  if (isVertical(s) && isVertical(t) && Math.abs(s.a.x - t.a.x) < 1) {
    return Math.min(Math.max(s.a.y, s.b.y), Math.max(t.a.y, t.b.y)) - Math.max(Math.min(s.a.y, s.b.y), Math.min(t.a.y, t.b.y));
  }
  if (isHorizontal(s) && isHorizontal(t) && Math.abs(s.a.y - t.a.y) < 1) {
    return Math.min(Math.max(s.a.x, s.b.x), Math.max(t.a.x, t.b.x)) - Math.max(Math.min(s.a.x, s.b.x), Math.min(t.a.x, t.b.x));
  }
  return 0;
};
