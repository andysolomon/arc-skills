/**
 * A flowchart whose `before` and `after` subgraphs are two states of one system. Both are laid out
 * as one chart that holds the parts of either, then drawn apart, so what stands for the same thing
 * is in the same place on both sides and the gaps are what came or went.
 */
import { Effect } from "effect";
import type { CuratedRenderUnsupportedError } from "../../errors.ts";
import type { ArcAnnotations } from "../../parser/annotations.ts";
import { snap4 } from "../shared/text.ts";
import {
  CLUSTER_PAD,
  CLUSTER_TITLE,
  MARGIN,
  TITLE_BAND,
  TITLE_INSET,
  TITLE_TOP,
  clipToOutlines,
  clusterTitleText,
  clusterTitleWidth,
  edgeLabelSize,
  edgeLabelText,
  layoutFlowchart,
  placeTitles,
  sizeNode,
  withLegend,
  type FlowchartLayout,
  type FlowchartLayoutOptions,
  type Point,
  type PositionedFlowCluster,
  type PositionedFlowEdge,
  type PositionedFlowNode,
  type Rect,
} from "./layout.ts";
import type { FlowChange, FlowCluster, FlowComparison, FlowEdge, FlowNode, FlowchartModel } from "./model.ts";

/** Between the two sides, around them (their frames set them off already), and down to the legend. */
const SIDE_GAP = 16;
const SIDE_MARGIN = 8;
const LEGEND_GAP = 36;
/** As wide as two sides may be beside each other: what a page shows without scrolling. Wider ones go one above the other. */
const PAGE_WIDTH = 696;

// ---------------------------------------------------------------- what changed

const nameKey = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();

const BADGES: Partial<Record<FlowChange, string>> = { added: "NEW", changed: "CHANGED", moved: "MOVED", removed: "REMOVED" };

/** The node with what became of it in its tag: a mark that doesn't depend on color. */
const marked = (n: FlowNode, change: FlowChange, replaced: boolean): FlowNode => {
  const tag = [replaced ? "REPLACED" : BADGES[change], n.tag].filter((t) => t !== undefined).join(" · ");
  return { ...n, change, ...(tag !== "" ? { tag } : {}) };
};

const listed = (what: string, names: ReadonlyArray<string>): string => (names.length > 0 ? ` ${what}: ${names.map((n) => n.replace(/\n/g, " ")).join(", ")}.` : "");

/** The model with both sides matched up and what changed marked, or as it was, with a warning that says why. */
export const compareSides = (model: FlowchartModel, annotations: ArcAnnotations, warnings: Array<string>): FlowchartModel => {
  const { compare, matches } = annotations;
  if (compare === undefined) {
    if (matches.length > 0) warnings.push("ignored `match`: it needs `%% @arc compare: <before>-><after>`");
    return model;
  }
  const declined = (why: string): FlowchartModel => {
    warnings.push(`drew an ordinary flowchart, not a comparison: ${why}`);
    return model;
  };
  const { from: before, to: after } = compare;
  const top = (id: string): boolean => model.clusters.some((c) => c.id === id && c.parent === undefined);
  if (before === after || !top(before) || !top(after)) return declined(`"${before}" and "${after}" have to be two top-level subgraphs`);

  const clusterById = new Map(model.clusters.map((c) => [c.id, c]));
  const sideOf = (n: FlowNode): string | undefined => {
    const c = n.cluster !== undefined ? clusterById.get(n.cluster) : undefined;
    const side = c?.parent ?? c?.id;
    return side === before || side === after ? side : undefined;
  };
  const sides = new Map(model.nodes.map((n) => [n.id, sideOf(n)]));
  const outside = model.nodes.find((n) => sides.get(n.id) === undefined);
  if (outside !== undefined) return declined(`node "${outside.id}" is on neither side`);
  if (model.clusters.some((c) => c.id !== before && c.id !== after && c.parent !== before && c.parent !== after)) {
    return declined("a subgraph is on neither side");
  }
  const crossing = model.edges.find((e) => sides.get(e.from) !== sides.get(e.to));
  if (crossing !== undefined) return declined(`the line ${crossing.from} -> ${crossing.to} runs from one side to the other`);
  for (const side of [before, after]) {
    if (!model.nodes.some((n) => sides.get(n.id) === side)) return declined(`"${side}" has no nodes`);
  }

  // ---- pairs: those the source names, then those of the same name
  const pairUp = <T extends { readonly id: string }>(olds: ReadonlyArray<T>, news: ReadonlyArray<T>, name: (t: T) => string): Map<string, string> => {
    const pairs = new Map<string, string>();
    const taken = new Set<string>();
    for (const { from, to } of matches) {
      if (pairs.has(from) || taken.has(to) || !olds.some((o) => o.id === from) || !news.some((n) => n.id === to)) continue;
      pairs.set(from, to);
      taken.add(to);
    }
    for (const o of olds) {
      if (pairs.has(o.id)) continue;
      const twin = news.find((n) => !taken.has(n.id) && nameKey(name(n)) === nameKey(name(o)));
      if (twin === undefined) continue;
      pairs.set(o.id, twin.id);
      taken.add(twin.id);
    }
    return pairs;
  };
  const nodesOn = (side: string) => model.nodes.filter((n) => sides.get(n.id) === side);
  const groupsOn = (side: string) => model.clusters.filter((c) => c.parent === side);
  const nodePairs = pairUp(nodesOn(before), nodesOn(after), (n) => n.label);
  const groupPairs = pairUp(groupsOn(before), groupsOn(after), (c) => c.title);
  for (const { from, to } of matches) {
    if (nodePairs.get(from) !== to && groupPairs.get(from) !== to) {
      warnings.push(`ignored the match ${from}=${to}: it has to name a part of "${before}", then one of "${after}", each once`);
    }
  }

  const nodeById = new Map(model.nodes.map((n) => [n.id, n]));
  const groupOf = (n: FlowNode): string | undefined => (n.cluster === before || n.cluster === after ? undefined : n.cluster);
  const changes = new Map<string, FlowChange>();
  /** Old names of the parts that something of another name took the place of, to the new ones. */
  const replaced = new Map<string, string>();
  const aligned = new Map(groupPairs);
  for (const n of nodesOn(before)) {
    const twin = nodeById.get(nodePairs.get(n.id) ?? "");
    if (twin === undefined) {
      changes.set(n.id, "removed");
      continue;
    }
    const renamed = nameKey(n.label) !== nameKey(twin.label);
    if (renamed) replaced.set(n.id, `${n.label} by ${twin.label}`);
    changes.set(n.id, renamed ? "removed" : "same");
    const [was, is] = [groupOf(n), groupOf(twin)];
    // In a group on one side only, it can still be drawn in the same place on both.
    if (was !== undefined && is !== undefined && groupPairs.get(was) !== is) {
      changes.set(twin.id, "moved");
      continue;
    }
    aligned.set(n.id, twin.id);
    const alike = !renamed && nameKey(n.sublabel ?? "") === nameKey(twin.sublabel ?? "") && n.tag === twin.tag && n.shape === twin.shape;
    changes.set(twin.id, alike ? "same" : "changed");
  }
  for (const n of nodesOn(after)) if (!changes.has(n.id)) changes.set(n.id, "added");

  // ---- lines between the same two parts
  const alignedEdges = new Map<number, number>();
  const edgeChanges = new Map<number, FlowChange>();
  const drawnOn = (side: string) => model.edges.filter((e) => sides.get(e.from) === side && e.stroke !== "invisible");
  const looks = (e: FlowEdge): string => [nameKey(e.label ?? ""), e.stroke, e.headStart, e.headEnd].join("|");
  const open = drawnOn(after);
  const olds = drawnOn(before);
  const take = (alike: boolean): void => {
    for (const e of olds) {
      if (edgeChanges.has(e.index)) continue;
      const at = open.findIndex((o) => nodePairs.get(e.from) === o.from && nodePairs.get(e.to) === o.to && (!alike || looks(e) === looks(o)));
      if (at === -1) continue;
      const [twin] = open.splice(at, 1);
      edgeChanges.set(e.index, "same");
      edgeChanges.set(twin!.index, alike ? "same" : "changed");
      if (aligned.has(e.from) && aligned.has(e.to)) alignedEdges.set(e.index, twin!.index);
    }
  };
  take(true);
  take(false);
  for (const e of olds) if (!edgeChanges.has(e.index)) edgeChanges.set(e.index, "removed");
  for (const e of open) edgeChanges.set(e.index, "added");

  // The accent says what changed, so nothing else has it.
  if (model.nodes.some((n) => n.role === "focal") || model.edges.some((e) => e.focal)) {
    warnings.push("ignored the focal accents: in a comparison the accent marks what changed; use ==> for a main unchanged path");
  }
  const plain = (n: FlowNode): FlowNode => (n.role === "focal" || n.role === "security" ? { ...n, role: n.shape === "cylinder" ? "store" : "backend" } : n);
  const named = (change: FlowChange) => model.nodes.filter((n) => changes.get(n.id) === change && !replaced.has(n.id)).map((n) => n.label);
  const summary = [
    listed("Added", named("added")),
    listed("Changed", named("changed").filter((label) => ![...replaced.values()].some((r) => r.endsWith(` by ${label}`)))),
    listed("Replaced", [...replaced.values()]),
    listed("Moved", named("moved")),
    listed("Removed", named("removed")),
  ].join("");
  return {
    ...model,
    description: `${model.description}${summary}`,
    nodes: model.nodes.map((n) => marked(plain(n), changes.get(n.id)!, replaced.has(n.id))),
    edges: model.edges.map((e) => ({ ...e, focal: false, ...(edgeChanges.has(e.index) ? { change: edgeChanges.get(e.index)! } : {}) })),
    comparison: { before, after, aligned, alignedEdges },
  };
};

// ---------------------------------------------------------------- layout

const longer = (a: string | undefined, b: string | undefined): string | undefined => {
  if (a === undefined || b === undefined) return a ?? b;
  return edgeLabelSize(edgeLabelText(a)).width > edgeLabelSize(edgeLabelText(b)).width ? a : b;
};

const ROUND: ReadonlySet<FlowNode["shape"]> = new Set(["circle", "doublecircle"]);

/** One chart with the parts of both sides, each pair in it once, under its `after` id. */
const mergedChart = (model: FlowchartModel, { before, after, aligned, alignedEdges }: FlowComparison) => {
  const idOf = (id: string): string => aligned.get(id) ?? id;
  const twinOf = new Map([...aligned].map(([b, a]) => [a, b]));
  const nodeById = new Map(model.nodes.map((n) => [n.id, n]));
  const inside = (cluster: string | undefined): string | undefined =>
    cluster === undefined || cluster === before || cluster === after ? undefined : idOf(cluster);

  const nodes = model.nodes
    .filter((n) => !aligned.has(n.id))
    .map((n): FlowNode => {
      const twin = nodeById.get(twinOf.get(n.id) ?? "");
      const cluster = inside(n.cluster) ?? inside(twin?.cluster);
      const bare = { ...n, cluster };
      if (twin === undefined) return bare;
      const sizes = [n, twin].map((t) => sizeNode(t, model, new Set()));
      const width = Math.max(...sizes.map((s) => s.width));
      const height = Math.max(...sizes.map((s) => s.height));
      const square = [n, twin].some((t) => ROUND.has(t.shape));
      const atLeast = square ? { width: Math.max(width, height), height: Math.max(width, height) } : { width, height };
      // Lines are routed to a plain box when the two shapes differ, then ended on each side's own outline.
      return { ...bare, atLeast, ...(n.shape !== twin.shape ? { shape: "rect" as const } : {}) };
    });
  const clusters = model.clusters
    .filter((c) => c.id !== before && c.id !== after && !aligned.has(c.id))
    .map((c): FlowCluster => ({ id: c.id, title: c.title, depth: 1 }));

  const edgeBefore = new Map([...alignedEdges].map(([b, a]) => [a, b]));
  const edgeByIndex = new Map(model.edges.map((e) => [e.index, e]));
  const indexOf = new Map<number, number>();
  const edges: Array<FlowEdge> = [];
  for (const e of model.edges) {
    if (alignedEdges.has(e.index)) continue;
    const twin = edgeByIndex.get(edgeBefore.get(e.index) ?? -1);
    indexOf.set(e.index, edges.length);
    if (twin !== undefined) indexOf.set(twin.index, edges.length);
    edges.push({ ...e, index: edges.length, from: idOf(e.from), to: idOf(e.to), label: longer(e.label, twin?.label), minlen: Math.max(e.minlen, twin?.minlen ?? 1) });
  }
  const { comparison: _, ...rest } = model;
  return { chart: { ...rest, nodes, edges, clusters }, idOf, indexOf };
};

/** A label in the room kept for the longer of two, on the side of it that its line is on. */
const labelIn = (room: Rect, text: string, points: ReadonlyArray<Point>) => {
  const lbl = edgeLabelText(text);
  const size = edgeLabelSize(lbl);
  const spare = room.width - size.width;
  const beside = points.slice(1).flatMap((b, i) => {
    const a = points[i]!;
    return Math.abs(a.x - b.x) < 0.01 && Math.min(a.y, b.y) < room.y + room.height && Math.max(a.y, b.y) > room.y ? [a.x] : [];
  });
  const onLeft = beside.filter((x) => x <= room.x).map((x) => room.x - x);
  const onRight = beside.filter((x) => x >= room.x + room.width).map((x) => x - room.x - room.width);
  const left = Math.min(Infinity, ...onLeft);
  const right = Math.min(Infinity, ...onRight);
  const dx = left === Infinity && right === Infinity ? spare / 2 : left <= right ? 0 : spare;
  return { x: room.x + dx, y: room.y, ...size, text: lbl.text, uppercase: lbl.uppercase, mono: lbl.mono };
};

interface SideParts {
  readonly nodes: ReadonlyArray<PositionedFlowNode>;
  readonly edges: ReadonlyArray<PositionedFlowEdge>;
  readonly clusters: ReadonlyArray<PositionedFlowCluster>;
}

const boundsOf = ({ nodes, edges, clusters }: SideParts): Rect => {
  const rects: ReadonlyArray<Rect> = [
    ...nodes,
    ...clusters,
    ...clusters.map((c) => c.titleBox),
    ...edges.flatMap((e) => (e.label !== undefined ? [e.label] : [])),
    ...edges.flatMap((e) => e.points.map((p) => ({ ...p, width: 0, height: 0 }))),
  ];
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return { x, y, width: Math.max(...rects.map((r) => r.x + r.width)) - x, height: Math.max(...rects.map((r) => r.y + r.height)) - y };
};

const movedParts = ({ nodes, edges, clusters }: SideParts, by: Point): SideParts => {
  const moved = <R extends Point>(r: R): R => ({ ...r, x: r.x + by.x, y: r.y + by.y });
  return {
    nodes: nodes.map((n) => ({ ...moved(n), cx: n.cx + by.x, cy: n.cy + by.y, textBox: moved(n.textBox) })),
    edges: edges.map((e) => ({ ...e, points: e.points.map(moved), ...(e.label !== undefined ? { label: moved(e.label) } : {}) })),
    clusters: clusters.map((c) => ({ ...moved(c), titleBox: moved(c.titleBox) })),
  };
};

const rectsMeet = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * A group without the room it keeps for what only the other side has, along the axis the sides
 * don't line up on.
 */
const fitted = (c: PositionedFlowCluster, { nodes, edges }: Pick<SideParts, "nodes" | "edges">, axis: "x" | "y"): PositionedFlowCluster => {
  const members = nodes.filter((n) => n.node.cluster === c.cluster.id);
  const ids = new Set(members.map((n) => n.node.id));
  const own = boundsOf({ nodes: members, edges: edges.filter((e) => ids.has(e.edge.from) && ids.has(e.edge.to)), clusters: [] });
  if (axis === "y") return { ...c, height: Math.min(c.y + c.height, own.y + own.height + CLUSTER_PAD) - c.y };
  // Try trimming to this side's own members and placing the title on this side's own edges,
  // so one side doesn't inherit extra title room that only the other side's edges needed.
  const minW = c.titleBox.width + 2 * TITLE_INSET;
  const trimLeft = Math.max(c.x, own.x - CLUSTER_PAD);
  const trimRight = Math.min(c.x + c.width, Math.max(own.x + own.width + CLUSTER_PAD, trimLeft + minW));
  const trimmed: PositionedFlowCluster = {
    ...c,
    x: trimLeft,
    width: trimRight - trimLeft,
    titleBox: { ...c.titleBox, x: trimLeft + TITLE_INSET },
  };
  const placed = placeTitles([trimmed], edges);
  const candidate = placed.titled[0]!;
  if (
    placed.crowded.size === 0 &&
    candidate.titleBox.x + candidate.titleBox.width + TITLE_INSET <= candidate.x + candidate.width &&
    !edges.some((e) => e.label !== undefined && rectsMeet(candidate.titleBox, e.label))
  ) {
    return candidate;
  }
  const left = Math.max(c.x, Math.min(own.x - CLUSTER_PAD, c.titleBox.x - TITLE_INSET));
  const right = Math.min(c.x + c.width, Math.max(own.x + own.width + CLUSTER_PAD, c.titleBox.x + c.titleBox.width + TITLE_INSET));
  return { ...c, x: left, width: right - left };
};

/**
 * Both sides, lined up in rows beside each other. Where that is wider than a page, or the flow runs
 * across, they are lined up in columns, one above the other.
 */
export const layoutComparison = (
  model: FlowchartModel,
  options: FlowchartLayoutOptions = {},
): Effect.Effect<FlowchartLayout, CuratedRenderUnsupportedError> => {
  const { comparison } = model;
  if (comparison === undefined) return layoutFlowchart(model, options);
  const { before, after } = comparison;
  const { chart, idOf, indexOf } = mergedChart(model, comparison);
  return layoutFlowchart(chart, { showLegend: false }).pipe(
    Effect.map((both): FlowchartLayout => {
      const nodeAt = new Map(both.nodes.map((n) => [n.node.id, n]));
      const clusterAt = new Map(both.clusters.map((c) => [c.cluster.id, c]));
      const edgeAt = new Map(both.edges.map((e) => [e.edge.index, e]));
      const parentOf = new Map(model.clusters.map((c) => [c.id, c.parent]));
      const sideOf = (cluster: string): string => parentOf.get(cluster) ?? cluster;
      const titled = (c: FlowCluster, box: Rect): PositionedFlowCluster => {
        const titleText = clusterTitleText(c.title, model);
        const titleBox = { x: box.x + TITLE_INSET, y: box.y + TITLE_TOP, width: clusterTitleWidth(titleText, model), height: CLUSTER_TITLE.height };
        return { cluster: c, ...box, titleBox, titleText };
      };

      /** What one side draws, where the shared chart has it. */
      const partsOf = (side: string) => {
        const nodes = model.nodes
          .filter((n) => sideOf(n.cluster!) === side)
          .map((n): PositionedFlowNode => {
            const { x, y, width, height, cx, cy } = nodeAt.get(idOf(n.id))!;
            const s = sizeNode(n, model, new Set());
            return {
              ...{ node: n, x, y, width, height, cx, cy },
              textBox: { x: cx - s.contentWidth / 2, y: cy + s.contentDy - s.contentHeight / 2, width: s.contentWidth, height: s.contentHeight },
              labelLines: s.labelLines,
              sublabelLines: s.sublabelLines,
              ...(s.tagWidth !== undefined ? { tagWidth: s.tagWidth } : {}),
            };
          });
        const nodeById = new Map(nodes.map((n) => [n.node.id, n]));
        const edges = model.edges
          .filter((e) => nodeById.has(e.from))
          .map((e): PositionedFlowEdge => {
            const at = edgeAt.get(indexOf.get(e.index)!)!;
            if (e.stroke === "invisible" || at.points.length < 2) return { edge: e, points: [] };
            const points = clipToOutlines(at.points, nodeById.get(e.from)!, nodeById.get(e.to)!);
            const label = e.label !== undefined && at.label !== undefined ? labelIn(at.label, e.label, points) : undefined;
            return { edge: e, points, ...(label !== undefined ? { label } : {}) };
          });
        const clusters = model.clusters
          .filter((c) => c.parent === side)
          .map((c) => {
            const { titleBox, ...at } = clusterAt.get(idOf(c.id))!;
            // Its title may have been moved along to clear a line.
            const own = titled(c, { x: at.x, y: at.y, width: at.width, height: at.height });
            return { ...own, titleBox: { ...own.titleBox, x: titleBox.x, y: titleBox.y } };
          });
        return { nodes, edges, clusters };
      };

      // Along the axis the sides are set out on, each is only as large as what it holds.
      const whole = { x: MARGIN, y: MARGIN, width: both.width - 2 * MARGIN, height: both.height - 2 * MARGIN };
      const arranged = (stacked: boolean) => {
        const corner = { x: SIDE_MARGIN, y: SIDE_MARGIN };
        return [before, after].map((id) => {
          const loose = partsOf(id);
          const parts = { ...loose, clusters: loose.clusters.map((c) => fitted(c, loose, stacked ? "y" : "x")) };
          const cluster = model.clusters.find((c) => c.id === id)!;
          const held = boundsOf(parts);
          const content = stacked ? { ...held, x: whole.x, width: whole.width } : { ...held, y: whole.y, height: whole.height };
          const titleWidth = clusterTitleWidth(clusterTitleText(cluster.title, model), model) + 2 * TITLE_INSET;
          const frame = {
            ...corner,
            width: Math.max(content.width + 2 * CLUSTER_PAD, titleWidth),
            height: TITLE_BAND + content.height + CLUSTER_PAD,
          };
          const by = { x: frame.x + CLUSTER_PAD - content.x, y: frame.y + TITLE_BAND - content.y };
          if (stacked) corner.y += frame.height + SIDE_GAP;
          else corner.x += frame.width + SIDE_GAP;
          return { frame, cluster: titled(cluster, frame), parts: movedParts(parts, by) };
        });
      };
      const rightOf = (sides: ReturnType<typeof arranged>): number => Math.max(...sides.map((d) => d.frame.x + d.frame.width));
      const beside = model.direction === "TB" || model.direction === "BT" ? arranged(false) : undefined;
      const drawn = beside !== undefined && rightOf(beside) + SIDE_MARGIN <= PAGE_WIDTH ? beside : arranged(true);

      const right = rightOf(drawn);
      const bottom = Math.max(...drawn.map((d) => d.frame.y + d.frame.height));
      const drawnWidth = snap4(right + SIDE_MARGIN);
      const { width, height, legend } = withLegend(model, model.edges.map((e) => drawn.flatMap((d) => d.parts.edges).find((p) => p.edge.index === e.index)!), drawnWidth, snap4(bottom + LEGEND_GAP), options, SIDE_MARGIN);
      const centerX = width > drawnWidth ? Math.floor((width - drawnWidth) / 8) * 4 : 0;
      const centered = centerX > 0
        ? drawn.map((d) => ({
            ...d,
            cluster: { ...d.cluster, x: d.cluster.x + centerX, titleBox: { ...d.cluster.titleBox, x: d.cluster.titleBox.x + centerX } },
            parts: movedParts(d.parts, { x: centerX, y: 0 }),
          }))
        : drawn;

      const nodes = new Map(centered.flatMap((d) => d.parts.nodes.map((n) => [n.node.id, n])));
      const edges = new Map(centered.flatMap((d) => d.parts.edges.map((e) => [e.edge.index, e])));
      const ordered = model.edges.map((e) => edges.get(e.index)!);
      return {
        width,
        height,
        legend,
        nodes: model.nodes.map((n) => nodes.get(n.id)!),
        edges: ordered,
        // Parents before children
        clusters: [...centered.map((d) => d.cluster), ...centered.flatMap((d) => d.parts.clusters)],
      };
    }),
  );
};
