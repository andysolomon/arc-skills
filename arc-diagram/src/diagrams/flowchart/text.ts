import { solidOver } from "../../contrast.ts";
import type { Glyph, Stroke } from "../../text/grid.ts";
import { TextScene, type BoxHandle, type BoxSpec } from "../../text/scene.ts";
import { rgba, type ResolvedTheme } from "../../themes.ts";
import type { FlowchartLayout, PositionedFlowNode } from "./layout.ts";
import type { FlowShape, FlowchartModel } from "./model.ts";
import { CLUSTER_ALPHA, edgeDash, edgeTone, lookOf, toneColor, treatmentFor } from "./view.ts";

const PARENS: readonly [Glyph, Glyph] = [["(", "("], [")", ")"]];
const DIAMOND: readonly [Glyph, Glyph, Glyph, Glyph] = [["◇", "/"], ["◇", "\\"], ["◇", "/"], ["◇", "\\"]];
const HEXAGON: readonly [Glyph, Glyph, Glyph, Glyph] = [["╱", "/"], ["╲", "\\"], ["╱", "/"], ["╲", "\\"]];
const DOUBLE: readonly [Glyph, Glyph, Glyph, Glyph] = [["◎", "@"], ["◎", "@"], ["◎", "@"], ["◎", "@"]];

/** What tells a shape apart once it is a box of characters: its corners, its sides, a rim or bars. */
const SHAPE: Readonly<Partial<Record<FlowShape, BoxSpec>>> = {
  round: { corners: "round" },
  stadium: { corners: "round", sides: PARENS },
  circle: { corners: "round", sides: PARENS },
  doublecircle: { corners: DOUBLE, sides: PARENS },
  diamond: { corners: DIAMOND },
  hexagon: { corners: HEXAGON },
  cylinder: { corners: "round", cap: true },
  subroutine: { bars: true },
};

/** The single character a shape with no text is drawn as. */
const MARK: Readonly<Partial<Record<FlowShape, Glyph>>> = {
  start: ["●", "*"],
  end: ["◉", "@"],
  diamond: ["◇", "+"],
  circle: ["○", "o"],
  doublecircle: ["◎", "@"],
};

/** Empty space between two things is at most this, however far apart the layout has them. */
const MAX_GAP = { columns: 6, rows: 3 };

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The character a node is drawn as, if it is one with no text: a state diagram's markers and choices. */
export const markOf = (n: PositionedFlowNode): Glyph | undefined =>
  n.labelLines.length + n.sublabelLines.length > 0 || n.node.tag !== undefined ? undefined : MARK[n.node.shape];

/**
 * A laid-out flowchart or state diagram as a text scene. Each node is a box around its text, with
 * its shape in the corners; a state diagram's markers and choices are one character each. Edges
 * follow the layout's routes, and labels keep the case they were written in.
 */
export const flowchartTextScene = (model: FlowchartModel, layout: FlowchartLayout, theme: ResolvedTheme): TextScene => {
  const t = theme.tokens;
  const on = (color: string): string => solidOver(color, t.paper);
  const [ink, muted, soft] = [on(t.ink), on(t.muted), on(t.soft)];
  const faint = on(rgba(t.inkRgb, 0.42));
  const tint = on(rgba(t.inkRgb, CLUSTER_ALPHA(theme)));
  const scene = new TextScene({ cellWidth: 10, cellHeight: 22, maxGap: MAX_GAP });
  const handles = new Map<string, BoxHandle>();

  for (const band of layout.bands ?? []) {
    scene.box(band, {
      paint: { fg: faint },
      fill: tint,
      corners: "round",
      opaque: false,
      fitX: "span",
      fitY: "span",
      pad: 2,
      title: { text: oneLine(band.band.title), paint: { fg: soft } },
    });
  }
  for (const c of layout.clusters) {
    const state = model.kind === "state";
    handles.set(
      c.cluster.id,
      scene.box(c, {
        paint: { fg: state ? muted : faint },
        fill: tint,
        corners: "round",
        opaque: false,
        fitX: "span",
        fitY: "span",
        pad: 2,
        title: { text: oneLine(c.cluster.title), paint: state ? { fg: ink, bold: true } : { fg: soft } },
      }),
    );
  }
  for (const d of layout.dividers ?? []) scene.line([d.from, d.to], { stroke: "dashed", paint: { fg: muted } });

  const marks: Array<() => void> = [];
  /** Forks and joins: which way each runs, and from where to where. */
  const bars = new Map<string, { readonly across: boolean; readonly from: number; readonly to: number }>();
  const drawNode = (n: PositionedFlowNode): BoxHandle => {
    const { node } = n;
    const mark = markOf(n);
    if (mark !== undefined) {
      marks.push(() => scene.mark({ x: n.cx, y: n.cy }, mark, { fg: ink }));
      return scene.anchor({ x: n.cx, y: n.cy, width: 0, height: 0 });
    }
    if (node.shape === "bar") {
      // A fork or join: a heavy line the long way through the bar.
      const across = n.width >= n.height;
      const [from, to] = across ? [{ x: n.x, y: n.cy }, { x: n.x + n.width, y: n.cy }] : [{ x: n.cx, y: n.y }, { x: n.cx, y: n.y + n.height }];
      scene.line([from, to], { stroke: "heavy", paint: { fg: ink } });
      if (across) scene.lateX(from.x);
      else scene.lateY(from.y);
      bars.set(node.id, { across, from: across ? from.x : from.y, to: across ? to.x : to.y });
      return scene.anchor({ x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y });
    }
    if (node.shape === "note") {
      return scene.box(n, { paint: { fg: muted }, fill: on(t.paper2), lines: n.labelLines.map((l) => ({ text: l, paint: { fg: ink } })) });
    }
    const look = lookOf(node);
    const tr = treatmentFor(theme, look);
    const fill = on(tr.fill);
    const stroke: Stroke = node.role === "focal" ? "heavy" : tr.strokeDasharray !== undefined ? "dashed" : "light";
    return scene.box(n, {
      ...SHAPE[node.shape],
      stroke,
      paint: { fg: on(tr.stroke) },
      fill,
      ...(node.tag !== undefined ? { title: { text: oneLine(node.tag), paint: { fg: solidOver(tr.tagFill, fill) } } } : {}),
      lines: [
        ...n.labelLines.map((l) => ({ text: l, paint: { fg: ink, bold: true } })),
        ...n.sublabelLines.map((l) => ({ text: l, paint: { fg: muted } })),
      ],
    });
  };
  for (const n of layout.nodes) handles.set(n.node.id, drawNode(n));

  const visible = layout.edges.filter((e) => e.edge.stroke !== "invisible" && e.points.length >= 2);
  for (const e of visible) {
    const paint = { fg: on(toneColor(edgeTone(e.edge), theme)) };
    const from = handles.get(e.edge.from);
    const to = handles.get(e.edge.to);
    // A line that meets a bar part way along it does so in characters too.
    for (const [id, p] of [[e.edge.from, e.points[0]!], [e.edge.to, e.points[e.points.length - 1]!]] as const) {
      const bar = bars.get(id);
      if (bar === undefined) continue;
      const [at, need] = bar.across ? [p.x, scene.needX.bind(scene)] : [p.y, scene.needY.bind(scene)];
      need(bar.from, at, 1);
      need(at, bar.to, 1);
    }
    scene.line(e.points, {
      stroke: e.edge.stroke === "thick" || e.edge.focal ? "heavy" : edgeDash(e) !== undefined ? "dashed" : "light",
      paint,
      round: true,
      clearTitles: true,
      start: { head: e.edge.headStart, ...(from !== undefined ? { attach: from } : {}) },
      end: { head: e.edge.headEnd, ...(to !== undefined ? { attach: to } : {}) },
    });
  }
  for (const e of visible) {
    if (e.label !== undefined) scene.label(e.label, oneLine(e.edge.label ?? e.label.text), { fg: on(toneColor(edgeTone(e.edge), theme)) }, e.points);
  }
  for (const draw of marks) draw();

  return scene;
};
