// A chart as a film uses it, from the SVG and the parts.json arc-diagram writes for it.
import { Schema } from "effect";

export const Box = Schema.Struct({ x: Schema.Number, y: Schema.Number, w: Schema.Number, h: Schema.Number, rx: Schema.optionalKey(Schema.Number) });
export type Box = typeof Box.Type;
export interface Size { readonly w: number; readonly h: number }

const Rect = Schema.Struct({ x: Schema.Number, y: Schema.Number, width: Schema.Number, height: Schema.Number });
const Palette = Schema.Struct({ paper: Schema.String, ink: Schema.String, muted: Schema.String, accent: Schema.String, rule: Schema.String, card: Schema.String });

/** What arc-diagram's parts.json says about the parts of a drawing. Only what a film reads is checked. */
export const Parts = Schema.Struct({
  layout: Schema.String,
  width: Schema.Number,
  height: Schema.Number,
  colors: Palette,
  nodes: Schema.Array(Schema.Struct({
    id: Schema.String,
    kind: Schema.String,
    box: Rect,
    radius: Schema.optionalKey(Schema.Number),
    parent: Schema.optionalKey(Schema.String),
    selector: Schema.String,
  })),
  edges: Schema.Array(Schema.Struct({
    index: Schema.Number,
    from: Schema.String,
    to: Schema.String,
    box: Rect,
    radius: Schema.optionalKey(Schema.Number),
    selector: Schema.String,
  })),
});
export type Parts = typeof Parts.Type;

/** A chart as `.work/charts.json` keeps it. */
export const Chart = Schema.Struct({
  layout: Schema.String,
  w: Schema.Number,
  h: Schema.Number,
  colors: Palette,
  svg: Schema.String,
  nodes: Schema.Record(Schema.String, Box),
  arrows: Schema.Record(Schema.String, Box),
  edges: Schema.Array(Schema.Struct({ i: Schema.Number, from: Schema.String, to: Schema.String })),
  groups: Schema.Record(Schema.String, Schema.String),
  marks: Schema.Array(Schema.Struct({ id: Schema.String, shape: Schema.String })),
  parts: Schema.Array(Schema.Tuple([Schema.Literals(["n", "e"]), Schema.Union([Schema.String, Schema.Number]), Schema.String])),
});
export type Chart = typeof Chart.Type;
export const Charts = Schema.Record(Schema.String, Chart);

/**
 * Boxes of the nodes and lines, which group each node is in, the start, end and note marks, and
 * the selector of each part. Nothing here knows a diagram type: arc-diagram says what the parts are.
 */
export function readChart(svg: string, p: Parts): Chart {
  const box = (part: { readonly box: typeof Rect.Type; readonly radius?: number }): Box => ({ x: part.box.x, y: part.box.y, w: part.box.width, h: part.box.height, ...(part.radius === undefined ? {} : { rx: part.radius }) });
  return {
    layout: p.layout, w: p.width, h: p.height, colors: p.colors,
    // The paper is the page's own, and the source in the metadata isn't needed twice.
    svg: svg.replace(/<rect class="arc-bg"[^>]*><\/rect>/, "").replace(/<metadata[\s\S]*?<\/metadata>/, ""),
    nodes: Object.fromEntries(p.nodes.map((n) => [n.id, box(n)])),
    arrows: Object.fromEntries(p.edges.map((e) => [e.index, box(e)])),
    edges: p.edges.map((e) => ({ i: e.index, from: e.from, to: e.to })),
    groups: Object.fromEntries(p.nodes.filter((n) => n.parent).map((n) => [n.id, n.parent!])),
    marks: p.nodes.filter((n) => ["start", "end", "note"].includes(n.kind)).map((n) => ({ id: n.id, shape: n.kind })),
    parts: [...p.nodes.map((n) => ["n", n.id, n.selector] as const), ...p.edges.map((e) => ["e", e.index, e.selector] as const)],
  };
}
