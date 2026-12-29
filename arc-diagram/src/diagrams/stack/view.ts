import type { Html } from "effect/ui/html";
import { solidOver } from "../../contrast.ts";
import { actorTreatment, rgba, type ActorRole, type ResolvedTheme } from "../../themes.ts";
import { num, type Point } from "../shared/drawio.ts";
import { renderDotOverlay, renderDotPatternDef, type CuratedView } from "../shared/svg.ts";
import { NAME, SUB, TAG, type PlacedLayer, type Solid, type StackLayout, type StackLegendItem, type TextRow } from "./layout.ts";
import type { StackModel } from "./model.ts";
import { piecesOf, type MotifName } from "./motifs.ts";

// ---------------------------------------------------------------- paint

/** What a solid is painted as: a plate by its role, a part by whether it or its plate is focal. */
export type SolidLook = ActorRole | "part" | "part-strong" | "part-tinted" | "part-focal";
const LOOKS: ReadonlyArray<SolidLook> = ["focal", "backend", "store", "external", "input", "optional", "security", "part", "part-strong", "part-tinted", "part-focal"];

export interface SolidPaint {
  readonly top: string;
  readonly left: string;
  readonly right: string;
  readonly stroke: string;
  /** The two near edges of the top, inside the outline. */
  readonly edge: string;
  readonly dash: string | undefined;
}

/**
 * Light comes from the upper left, so the right side is the darkest. Solids stand in front of each
 * other, so every color is what it looks like on the paper, with nothing showing through.
 */
export const solidPaint = (theme: ResolvedTheme, look: SolidLook): SolidPaint => {
  const t = theme.tokens;
  const dark = theme.mode === "dark";
  const [ink, accent] = [t.inkRgb, t.accentRgb].map((rgb) => (alpha: number) => solidOver(rgba(rgb, alpha), t.paper)) as [(a: number) => string, (a: number) => string];
  const of = (mix: (a: number) => string, [top, left, right, edge]: readonly [number, number, number, number]) => ({ top: mix(top), left: mix(left), right: mix(right), edge: mix(edge), dash: undefined });
  switch (look) {
    case "part":
      return { ...of(ink, dark ? [0.42, 0.24, 0.12, 0.6] : [0.1, 0.26, 0.42, 0.4]), stroke: ink(dark ? 0.7 : 0.6) };
    case "part-strong":
      return { ...of(ink, dark ? [0.92, 0.64, 0.44, 1] : [0.78, 0.88, 0.96, 0.5]), stroke: ink(1) };
    case "part-tinted":
      return { ...of(accent, dark ? [0.5, 0.32, 0.2, 0.7] : [0.24, 0.42, 0.58, 0.6]), stroke: t.accent };
    case "part-focal":
      return { ...of(accent, dark ? [1, 0.6, 0.4, 1] : [0.92, 0.72, 0.55, 0.8]), stroke: t.accent };
    case "focal":
      return { ...of(accent, dark ? [0.24, 0.14, 0.07, 0.6] : [0.1, 0.2, 0.32, 0.5]), stroke: t.accent };
    default: {
      const { stroke, strokeDasharray: dash } = actorTreatment(theme, look);
      const base = { stroke: solidOver(stroke, t.paper), dash };
      // The faint accent of a security box in a flowchart is too faint for a plate's only outline
      if (look === "security") return { ...of(accent, dark ? [0.12, 0.07, 0.04, 0.35] : [0.04, 0.09, 0.15, 0.3]), stroke: t.accent, dash };
      // What isn't quite part of the stack is an empty shell
      if (look === "optional" || look === "external") return { ...of(ink, dark ? [0.05, 0.03, 0, 0.25] : [0.01, 0.03, 0.05, 0.25]), ...base };
      return { ...of(ink, dark ? [0.15, 0.09, 0.03, 0.42] : [0, 0.06, 0.13, 0.36]), ...(dark ? {} : { top: solidOver(t.backendFill, t.paper) }), ...base };
    }
  }
};

export const partLook = (layer: PlacedLayer["layer"], focal: boolean): SolidLook => (focal ? "part-focal" : layer.role === "focal" ? "part-tinted" : "part");

// ---------------------------------------------------------------- shape

/**
 * A solid whose top needn't be square. `a` is how far the side that runs to the right corner
 * reaches across the page, and `b` the side that runs to the left one.
 */
interface Block {
  readonly center: Point;
  readonly a: number;
  readonly b: number;
  readonly height: number;
  readonly corner: number;
}
const blockOf = (s: Solid): Block => ({ center: s.center, a: s.half, b: s.half, height: s.height, corner: s.corner });

/** The outline of a block's top from its left corner on, with the points halfway round each corner. */
const outline = (s: Block) => {
  const at = (u: number, v: number): Point => ({ x: s.center.x + (u - 0.5) * s.a - (v - 0.5) * s.b, y: s.center.y + ((u - 0.5) * s.a + (v - 0.5) * s.b) / 2 });
  // A corner is as round along one side as along the other, so it takes a larger share of the shorter side
  const round = s.corner * Math.min(s.a, s.b);
  const [r, q] = [round / s.a, round / s.b];
  // Each corner is two curves that meet halfway round it, where the block's sides meet
  const [near, mid, nearQ, midQ] = [r / 2, r / 4, q / 2, q / 4];
  return {
    left: at(mid, 1 - midQ),
    /** Along the two near sides, from the left corner to the front one, and on to the right one. */
    leftToFront: [["Q", at(near, 1), at(r, 1)], ["L", at(1 - r, 1)], ["Q", at(1 - near, 1), at(1 - mid, 1 - midQ)]],
    frontToRight: [["Q", at(1, 1 - nearQ), at(1, 1 - q)], ["L", at(1, q)], ["Q", at(1, nearQ), at(1 - mid, midQ)]],
    /** Back round the far corner. */
    rightToLeft: [["Q", at(1 - near, 0), at(1 - r, 0)], ["L", at(r, 0)], ["Q", at(near, 0), at(mid, midQ)], ["Q", at(0, nearQ), at(0, q)], ["L", at(0, 1 - q)], ["Q", at(0, 1 - nearQ), at(mid, 1 - midQ)]],
    front: at(1 - mid, 1 - midQ),
    right: at(1 - mid, midQ),
  } as const;
};
type Step = readonly ["Q", Point, Point] | readonly ["L", Point];

const move = (p: Point, dy = 0): string => `${num(p.x)} ${num(p.y + dy)}`;
const run = (steps: ReadonlyArray<Step>, dy = 0): string => steps.map(([kind, ...ps]) => `${kind} ${ps.map((p) => move(p, dy)).join(" ")}`).join(" ");
/** The same run from its end to its start, which is where it began. */
const back = (start: Point, steps: ReadonlyArray<Step>, dy: number): string => {
  const stops = [start, ...steps.map((s) => s.at(-1) as Point)];
  return steps
    .map((s, i) => (s[0] === "Q" ? `Q ${move(s[1], dy)} ${move(stops[i]!, dy)}` : `L ${move(stops[i]!, dy)}`))
    .reverse()
    .join(" ");
};

/** The paths that draw a solid: its three sides, the near edge of its top, and the line around it. */
export const solidPaths = (s: Solid) => blockPaths(blockOf(s));

const blockPaths = (s: Block) => {
  const o = outline(s);
  const h = s.height;
  return {
    top: `M ${move(o.left)} ${run(o.leftToFront)} ${run(o.frontToRight)} ${run(o.rightToLeft)} Z`,
    left: `M ${move(o.left)} ${run(o.leftToFront)} L ${move(o.front, h)} ${back(o.left, o.leftToFront, h)} Z`,
    right: `M ${move(o.front)} ${run(o.frontToRight)} L ${move(o.right, h)} ${back(o.front, o.frontToRight, h)} Z`,
    edge: `M ${move(o.left)} ${run(o.leftToFront)} ${run(o.frontToRight)}`,
    around: `M ${move(o.left)} L ${move(o.left, h)} ${run(o.leftToFront, h)} ${run(o.frontToRight, h)} L ${move(o.right)} ${run(o.rightToLeft)} Z`,
  };
};

/** The same for a round one: `center` is the middle of its top, and `rx` half its width on the page. */
const drumPaths = ({ x, y }: Point, rx: number, h: number) => {
  const ry = rx / 2;
  const arc = (toX: number, toY: number, sweep: 0 | 1) => `A ${num(rx)} ${num(ry)} 0 0 ${sweep} ${num(toX)} ${num(toY)}`;
  const [left, right] = [x - rx, x + rx];
  return {
    top: `M ${num(left)} ${num(y)} ${arc(right, y, 0)} ${arc(left, y, 0)} Z`,
    left: `M ${num(left)} ${num(y)} ${arc(x, y + ry, 0)} L ${num(x)} ${num(y + ry + h)} ${arc(left, y + h, 1)} Z`,
    right: `M ${num(x)} ${num(y + ry)} ${arc(right, y, 0)} L ${num(right)} ${num(y + h)} ${arc(x, y + ry + h, 1)} Z`,
    edge: `M ${num(left)} ${num(y)} ${arc(right, y, 0)}`,
    around: `M ${num(left)} ${num(y)} L ${num(left)} ${num(y + h)} ${arc(right, y + h, 0)} L ${num(right)} ${num(y)} ${arc(left, y, 0)} Z`,
  };
};

/** The attributes of one `<path>`, in the order they are written. */
export type PathAttrs = Readonly<Record<string, string>>;

const pathsOf = (d: ReturnType<typeof blockPaths>, look: SolidLook, theme: ResolvedTheme, width: number): ReadonlyArray<PathAttrs> => {
  const p = solidPaint(theme, look);
  return [
    ...(["left", "right", "top"] as const).map((side) => ({ class: `arc-solid-${look}-${side}`, d: d[side], fill: p[side] })),
    { class: `arc-solid-${look}-edge`, d: d.edge, fill: "none", stroke: p.edge, "stroke-width": "0.8" },
    {
      class: `arc-solid-${look}-line`,
      d: d.around,
      fill: "none",
      stroke: p.stroke,
      "stroke-width": String(width),
      "stroke-linejoin": "round",
      ...(p.dash !== undefined ? { "stroke-dasharray": p.dash } : {}),
    },
  ];
};

const renderSolid = <M>(h: Html.H<M>, s: Solid, look: SolidLook, theme: ResolvedTheme, width: number) => pathsOf(solidPaths(s), look, theme, width).map((a) => h.path.attrs(a));

/** How a piece of a picture is painted: as a part of its plate, and the one to look at first as a focal part. */
export const pieceLook = (tinted: boolean, strong: boolean): SolidLook => (tinted ? (strong ? "part-focal" : "part-tinted") : strong ? "part-strong" : "part");

/** The picture on a plate as paths, each piece in front of the ones before it. */
export const motifPaths = (motif: MotifName, plate: Solid, tinted: boolean, theme: ResolvedTheme): ReadonlyArray<PathAttrs> => {
  const unit = plate.half / 100;
  const at = ([u, v]: readonly [number, number], z = 0): Point => ({ x: plate.center.x + (u - v) * unit, y: plate.center.y + ((u + v - 100) * unit) / 2 - z });
  return piecesOf(motif).flatMap((p): ReadonlyArray<PathAttrs> => {
    const look = pieceLook(tinted, p.strong === true);
    if (p.is === "line") {
      const d = `M ${p.through.map((to) => move(at(to, p.z))).join(" L ")}${p.closed === true ? " Z" : ""}`;
      const stroke = solidPaint(theme, look).stroke;
      const filled = p.filled === true;
      return [{ class: `arc-mark-${look}${filled ? "-fill" : ""}`, d, fill: filled ? stroke : "none", stroke, "stroke-width": "1.1", "stroke-linecap": "round", "stroke-linejoin": "round", ...(p.dashed === true ? { "stroke-dasharray": "3,3" } : {}) }];
    }
    const top = (p.z ?? 0) + p.height;
    if (p.is === "drum") return pathsOf(drumPaths(at(p.at, top), Math.SQRT2 * p.radius * unit, p.height), look, theme, 1);
    const [[u0, v0], [u1, v1]] = [p.from, p.to];
    return pathsOf(blockPaths({ center: at([(u0 + u1) / 2, (v0 + v1) / 2], top), a: (u1 - u0) * unit, b: (v1 - v0) * unit, height: p.height, corner: p.corner ?? 0.14 }), look, theme, 1);
  });
};

// ---------------------------------------------------------------- pieces

export const isAccented = (role: ActorRole): boolean => role === "focal" || role === "security";

const renderText = <M>(h: Html.H<M>, row: TextRow, accented: boolean, theme: ResolvedTheme) => {
  const t = theme.tokens;
  const { x, y } = row.box;
  if (row.kind === "name") {
    return h.svgText.attrs({ class: "arc-layer-name", x: num(x), y: num(y + 15.5), fill: t.ink, "font-size": String(NAME.size), "font-weight": "600", "font-family": theme.fonts.sans }).children(row.text);
  }
  const tag = row.kind === "tag";
  const tone = tag && accented ? "accent" : tag || row.kind === "part" ? "soft" : "muted";
  return h.svgText
    .attrs({
      class: `arc-layer-${tone}`,
      x: num(x),
      y: num(y + 11.5),
      fill: t[tone],
      "font-size": String(tag ? TAG.size : SUB.size),
      "font-family": theme.fonts.mono,
      ...(tag ? { "letter-spacing": `${TAG.spacing}em` } : {}),
    })
    .children(row.text);
};

const renderLayer = <M>(h: Html.H<M>, { layer, solid, parts, leader, text }: PlacedLayer, theme: ResolvedTheme) => {
  const t = theme.tokens;
  const tone = isAccented(layer.role) ? "accent" : "muted";
  const group = h.g.attrs({ "data-node-id": layer.id, "data-node-role": layer.role, ...(layer.tooltip !== undefined ? { "aria-label": layer.tooltip } : {}) }).children(
    ...renderSolid(h, solid, layer.role, theme, 1.4),
    ...(layer.motif !== undefined ? [h.g.attrs({ "data-motif": layer.motif }).children(...motifPaths(layer.motif, solid, layer.role === "focal", theme).map((a) => h.path.attrs(a)))] : []),
    ...parts.map((p) => h.g.attrs({ "data-node-id": p.part.id }).children(...renderSolid(h, p.solid, partLook(layer, p.part.focal), theme, 1))),
    h.line.attrs({ class: `arc-leader-${tone}`, x1: num(leader.from.x + 8), y1: num(leader.from.y), x2: num(leader.to.x), y2: num(leader.to.y), stroke: t[tone], "stroke-width": "0.9", opacity: "0.7" }),
    h.circle.attrs({ class: `arc-layer-${tone}`, cx: num(leader.from.x), cy: num(leader.from.y), r: "2.4", fill: t[tone] }),
    ...text.map((row) => renderText(h, row, tone === "accent", theme)),
  );
  return layer.link !== undefined ? h.a.attrs({ href: layer.link }).children(group) : group;
};

const LEGEND_LOOK: Readonly<Record<StackLegendItem["kind"], SolidLook>> = { focal: "focal", part: "part", size: "backend", optional: "optional", external: "external" };

const renderLegendItem = <M>(h: Html.H<M>, item: StackLegendItem, theme: ResolvedTheme) => {
  const half = item.kind === "part" ? 10 : 15;
  const height = item.kind === "size" ? 7 : item.kind === "part" ? 4 : 2.5;
  const solid: Solid = { center: { x: item.x + 18, y: item.y - height / 2 }, half, height, corner: 0.1 };
  return h.g(
    ...renderSolid(h, solid, LEGEND_LOOK[item.kind], theme, 1),
    h.svgText.attrs({ class: "arc-layer-muted", x: num(item.x + 44), y: num(item.y + 3.5), fill: theme.tokens.muted, "font-size": "10.5", "font-family": theme.fonts.sans }).children(item.label),
  );
};

const darkCss = (theme: ResolvedTheme): string => {
  const t = theme.tokens;
  const solids = LOOKS.map((look) => {
    const p = solidPaint(theme, look);
    const sides = (["top", "left", "right"] as const).map((side) => `  .arc-solid-${look}-${side} { fill: ${p[side]}; }`);
    return [...sides, `  .arc-solid-${look}-edge { stroke: ${p.edge}; }`, `  .arc-solid-${look}-line { stroke: ${p.stroke}; }`, `  .arc-mark-${look} { stroke: ${p.stroke}; }`, `  .arc-mark-${look}-fill { stroke: ${p.stroke}; fill: ${p.stroke}; }`].join("\n");
  });
  return `@media (prefers-color-scheme: dark) {
  .arc-bg { fill: ${t.paper}; }
  .arc-dot { fill: ${rgba(t.inkRgb, 0.1)}; }
  .arc-guide { stroke: ${t.muted}; }
  .arc-leader-muted { stroke: ${t.muted}; }
  .arc-leader-accent { stroke: ${t.accent}; }
  .arc-layer-name { fill: ${t.ink}; }
  .arc-layer-muted { fill: ${t.muted}; }
  .arc-layer-soft { fill: ${t.soft}; }
  .arc-layer-accent { fill: ${t.accent}; }
  .arc-legend-sep { stroke: ${rgba(t.inkRgb, 0.1)}; }
${solids.join("\n")}
}`;
};

/** Draws the guides, then the plates from the lowest up, each with its parts and its text. */
export const stackCuratedView = (props: {
  readonly model: StackModel;
  readonly layout: StackLayout;
  readonly theme: ResolvedTheme;
  readonly adaptiveDarkTheme?: ResolvedTheme | undefined;
  readonly dots: boolean;
}): CuratedView => ({
  componentName: "ArcStackSvg",
  darkCss,
  render: (h) => {
    const { model, layout, theme, adaptiveDarkTheme, dots } = props;
    const { legend } = layout;
    const t = theme.tokens;
    return h.svg
      .attrs({
        xmlns: "http://www.w3.org/2000/svg",
        viewBox: `0 0 ${layout.width} ${layout.height}`,
        width: String(layout.width),
        height: String(layout.height),
        role: "img",
        "aria-label": model.title,
        "data-arc-diagram": "stack",
        "data-arc-theme": theme.name,
        "data-arc-mode": adaptiveDarkTheme !== undefined ? "auto" : theme.mode,
      })
      .children(
        ...(dots ? [h.defs(renderDotPatternDef(h, theme))] : []),
        h.rect.attrs({ class: "arc-bg", width: String(layout.width), height: String(layout.height), fill: t.paper }),
        ...(dots ? [renderDotOverlay(h, layout.width, layout.height)] : []),
        ...layout.links.map((l) =>
          h.g.attrs({ "data-edge-index": String(l.index) }).children(
            ...l.guides.map(([a, b]) =>
              h.line.attrs({ class: "arc-guide", x1: num(a.x), y1: num(a.y), x2: num(b.x), y2: num(b.y), stroke: t.muted, "stroke-width": "0.9", "stroke-dasharray": "4,4", opacity: "0.6" }),
            ),
          ),
        ),
        ...[...layout.layers].reverse().map((l) => renderLayer(h, l, theme)),
        ...(legend === undefined
          ? []
          : [
              h.g.attrs({ "data-legend": "true" }).children(
                h.line.attrs({ class: "arc-legend-sep", x1: num(legend.left), y1: num(legend.separatorY), x2: num(layout.width - legend.left), y2: num(legend.separatorY), stroke: rgba(t.inkRgb, 0.1), "stroke-width": "1" }),
                h.svgText.attrs({ class: "arc-layer-muted", x: num(legend.left), y: num(legend.separatorY + 18), fill: t.muted, "font-size": "10.5", "font-family": theme.fonts.mono, "letter-spacing": "0.18em" }).children("LEGEND"),
                ...legend.items.map((item) => renderLegendItem(h, item, theme)),
              ),
            ]),
      );
  },
});
