import type { Html } from "effect/ui/html";
import { solidOver } from "../../contrast.ts";
import { actorTreatment, rgba, type ActorRole, type ResolvedTheme } from "../../themes.ts";
import { num, type Point } from "../shared/drawio.ts";
import { renderDotOverlay, renderDotPatternDef, type CuratedView } from "../shared/svg.ts";
import { NAME, SUB, TAG, type PlacedLayer, type Solid, type StackLayout, type StackLegendItem, type TextRow } from "./layout.ts";
import type { StackModel } from "./model.ts";

// ---------------------------------------------------------------- paint

/** What a solid is painted as: a plate by its role, a part by whether it or its plate is focal. */
export type SolidLook = ActorRole | "part" | "part-tinted" | "part-focal";
const LOOKS: ReadonlyArray<SolidLook> = ["focal", "backend", "store", "external", "input", "optional", "security", "part", "part-tinted", "part-focal"];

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

/** The outline of a solid's top from its left corner on, with the points halfway round each corner. */
const outline = (s: Solid) => {
  const at = (u: number, v: number): Point => ({ x: s.center.x + (u - v) * s.half, y: s.center.y + ((u + v - 1) * s.half) / 2 });
  const r = s.corner;
  // Each corner is two curves that meet halfway round it, where the solid's sides meet
  const [near, mid] = [r / 2, r / 4];
  return {
    left: at(mid, 1 - mid),
    /** Along the two near sides, from the left corner to the front one, and on to the right one. */
    leftToFront: [["Q", at(near, 1), at(r, 1)], ["L", at(1 - r, 1)], ["Q", at(1 - near, 1), at(1 - mid, 1 - mid)]],
    frontToRight: [["Q", at(1, 1 - near), at(1, 1 - r)], ["L", at(1, r)], ["Q", at(1, near), at(1 - mid, mid)]],
    /** Back round the far corner. */
    rightToLeft: [["Q", at(1 - near, 0), at(1 - r, 0)], ["L", at(r, 0)], ["Q", at(near, 0), at(mid, mid)], ["Q", at(0, near), at(0, r)], ["L", at(0, 1 - r)], ["Q", at(0, 1 - near), at(mid, 1 - mid)]],
    front: at(1 - mid, 1 - mid),
    right: at(1 - mid, mid),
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
export const solidPaths = (s: Solid) => {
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

const renderSolid = <M>(h: Html.H<M>, s: Solid, look: SolidLook, theme: ResolvedTheme, width: number) => {
  const d = solidPaths(s);
  const p = solidPaint(theme, look);
  return [
    ...(["left", "right", "top"] as const).map((side) => h.path.attrs({ class: `arc-solid-${look}-${side}`, d: d[side], fill: p[side] })),
    h.path.attrs({ class: `arc-solid-${look}-edge`, d: d.edge, fill: "none", stroke: p.edge, "stroke-width": "0.8" }),
    h.path.attrs({
      class: `arc-solid-${look}-line`,
      d: d.around,
      fill: "none",
      stroke: p.stroke,
      "stroke-width": String(width),
      "stroke-linejoin": "round",
      ...(p.dash !== undefined ? { "stroke-dasharray": p.dash } : {}),
    }),
  ];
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
    return [...sides, `  .arc-solid-${look}-edge { stroke: ${p.edge}; }`, `  .arc-solid-${look}-line { stroke: ${p.stroke}; }`].join("\n");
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
