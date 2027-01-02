import type { Html } from "effect/ui/html";
import { solidOver } from "../../contrast.ts";
import { ACTOR_ROLES, entityTreatment, rgba, type PaletteTokens, type ResolvedTheme } from "../../themes.ts";
import { roundedPath } from "../flowchart/view.ts";
import { num } from "../shared/drawio.ts";
import { renderDotOverlay, renderDotPatternDef, type CuratedView } from "../shared/svg.ts";
import { emojiChunks } from "../shared/text.ts";
import {
  CARD,
  HEADER,
  headerWidth,
  SWATCH,
  TAG,
  VALUE,
  type DocumentLayout,
  type DocumentLegend,
  type PositionedCard,
  type PositionedLink,
  type PositionedRow,
} from "./layout.ts";
import { monoWidth } from "./measure.ts";
import type { DocumentModel, DocumentRow, OwnStyle, ValueKind } from "./model.ts";
import { readableOn } from "./style.ts";

export interface DocumentViewProps {
  /** The registered type: `json` or `yaml`. */
  readonly name: string;
  readonly model: DocumentModel;
  readonly layout: DocumentLayout;
  readonly theme: ResolvedTheme;
  readonly adaptiveDarkTheme?: ResolvedTheme | undefined;
  readonly dots: boolean;
}

/** The token each kind of value is written in, so a string stands apart from a number, and data from structure. */
const VALUE_TOKEN: Readonly<Record<ValueKind, "ink" | "link" | "muted">> = {
  string: "ink",
  number: "link",
  boolean: "link",
  null: "muted",
  summary: "muted",
  empty: "muted",
  alias: "link",
};

/** What a source's own fill looks like over the card. It is the same in light and dark, as its text is picked for it. */
export const ownFill = (style: OwnStyle | undefined, theme: ResolvedTheme): string | undefined =>
  style?.fill !== undefined ? solidOver(style.fill, solidOver(theme.tokens.backendFill, theme.tokens.paper)) : undefined;

/** The color the source gives all of a value's text, or the one its fill needs. */
export const ownText = (style: OwnStyle | undefined, theme: ResolvedTheme): string | undefined => {
  const fill = ownFill(style, theme);
  return style?.color ?? (fill !== undefined ? readableOn(fill) : undefined);
};

/** The color of a row's text when the source sets its own look for the row, or else for its card. */
export const rowText = (row: DocumentRow, card: OwnStyle | undefined, theme: ResolvedTheme): string | undefined =>
  ownText(row.style, theme) ?? ownText(card, theme);

export const valueColor = (kind: ValueKind, t: PaletteTokens): string => t[VALUE_TOKEN[kind]];
export const linkTone = (link: PositionedLink): "accent" | "muted" => (link.focal ? "accent" : "muted");
export const linkWidth = (link: PositionedLink): number => (link.focal ? 1.6 : 1.2);

/** The band behind a row that is focal or has a look of its own, inside the card's border. */
export const bandOf = (card: PositionedCard, row: PositionedRow) => ({ x: card.x + 5, y: row.y + 1, width: card.width - 10, height: row.height - 2 });

/** Keeps spaces that SVG and HTML would run together, as in an indented block. */
export const keepSpaces = (text: string): string => text.replace(/^ +| {2,}/g, (spaces) => "\u00a0".repeat(spaces.length));

/** CSS that repaints every class the view uses in the dark palette, for `--mode auto`. */
export const buildDocumentDarkCss = (darkTheme: ResolvedTheme): string => {
  const t = darkTheme.tokens;
  const roles = ACTOR_ROLES.map((role) => {
    const tr = entityTreatment(darkTheme, role);
    return [
      `  .arc-doc-card-${role} { fill: ${tr.fill}; }`,
      `  .arc-doc-header-${role} { fill: ${tr.header}; }`,
      `  .arc-doc-line-${role} { stroke: ${tr.stroke}; }`,
      `  .arc-doc-tag-${role} { fill: ${tr.tag}; }`,
    ].join("\n");
  }).join("\n");
  return `@media (prefers-color-scheme: dark) {
  .arc-bg, .arc-doc-port { fill: ${t.paper}; }
  .arc-dot { fill: ${rgba(t.inkRgb, 0.1)}; }
  .arc-doc-ink { fill: ${t.ink}; }
  .arc-doc-link { fill: ${t.link}; }
  .arc-doc-muted, .arc-legend-eyebrow, .arc-legend-label { fill: ${t.muted}; }
  .arc-doc-rule { stroke: ${t.rule}; }
  .arc-doc-swatch { stroke: ${t.muted}; }
  .arc-doc-band { fill: ${t.accentTint}; stroke: ${t.accent}; }
  .arc-edge-muted { stroke: ${t.muted}; }
  .arc-edge-accent { stroke: ${t.accent}; }
  .arc-legend-sep { stroke: ${rgba(t.inkRgb, 0.1)}; }
${roles}
}`;
};

/** A themed fill, with the class dark mode repaints it by, or the source's own, which stays. */
const paint = (own: string | undefined, name: string, color: string) => (own !== undefined ? { fill: own } : { class: name, fill: color });

const ownStroke = (style: OwnStyle | undefined) => ({
  ...(style?.strokeWidth !== undefined ? { "stroke-width": num(style.strokeWidth) } : {}),
  ...(style?.dash !== undefined ? { "stroke-dasharray": style.dash } : {}),
});

/** Text from `x` on, in a `<text>` for each stretch with or without emoji. */
const renderText = <M>(h: Html.H<M>, text: string, x: number, attrs: Readonly<Record<string, string>>, widthOf: (text: string) => number) => {
  let at = x;
  return emojiChunks(keepSpaces(text)).map((chunk) => {
    const drawn = h.svgText.attrs({ ...attrs, x: num(at) }).children(chunk);
    at += widthOf(chunk);
    return drawn;
  });
};
const valueWidth = (text: string): number => monoWidth(text, VALUE.size);

const renderRow = <M>(h: Html.H<M>, p: PositionedCard, r: PositionedRow, theme: ResolvedTheme) => {
  const t = theme.tokens;
  const { row } = r;
  const own = rowText(row, p.card.style, theme);
  const fill = ownFill(row.style, theme);
  const band = bandOf(p, r);
  const box = { x: num(band.x), y: num(band.y), width: num(band.width), height: num(band.height), rx: "4" };
  const text = { "font-size": String(VALUE.size), "font-family": theme.fonts.mono };
  const valueX = p.valueX + (row.swatch !== undefined ? SWATCH.size + SWATCH.gap : 0);
  return h.g.attrs({ "data-row": row.id }).children(
    ...(row.focal ? [h.rect.attrs({ class: "arc-doc-band", ...box, fill: t.accentTint, stroke: t.accent, "stroke-width": "1" })] : []),
    ...(fill !== undefined || row.style?.stroke !== undefined
      ? [h.rect.attrs({ ...box, fill: fill ?? "none", stroke: row.style?.stroke ?? "none", ...ownStroke(row.style) })]
      : []),
    ...(row.key !== undefined
      ? renderText(h, row.key, p.x + CARD.pad, { ...paint(own, "arc-doc-muted", t.muted), y: num(r.cy + 3.5), ...text }, valueWidth)
      : []),
    ...(row.swatch !== undefined
      ? [
          h.rect.attrs({
            class: "arc-doc-swatch",
            x: num(p.valueX),
            y: num(r.cy - SWATCH.size / 2),
            width: String(SWATCH.size),
            height: String(SWATCH.size),
            rx: "2",
            fill: row.swatch,
            stroke: t.muted,
            "stroke-width": "1",
          }),
        ]
      : []),
    ...row.lines.flatMap((line, i) =>
      renderText(
        h,
        line,
        valueX,
        {
          ...paint(own, `arc-doc-${VALUE_TOKEN[row.kind]}`, valueColor(row.kind, t)),
          y: num(r.cy + 3.5 + i * CARD.line),
          ...text,
          ...(row.kind === "null" ? { "font-style": "italic" } : {}),
        },
        valueWidth,
      ),
    ),
    ...(row.note !== undefined
      ? [h.svgText.attrs({ ...paint(own, "arc-doc-muted", t.muted), x: num(p.x + p.width - CARD.pad), y: num(r.cy + 3.5), ...text, "text-anchor": "end" }).children(row.note)]
      : []),
  );
};

const renderCard = <M>(h: Html.H<M>, p: PositionedCard, theme: ResolvedTheme) => {
  const t = theme.tokens;
  const { card } = p;
  const look = entityTreatment(theme, card.role);
  const fill = ownFill(card.style, theme);
  const text = ownText(card.style, theme);
  const r = CARD.radius;
  const right = p.x + p.width;
  const under = p.y + p.headerHeight;
  const box = { x: num(p.x), y: num(p.y), width: num(p.width), height: num(p.height), rx: String(r) };
  const headerPaint = paint(fill !== undefined ? solidOver(rgba(readableOn(fill) === "#ffffff" ? [255, 255, 255] : [20, 20, 22], 0.08), fill) : undefined, `arc-doc-header-${card.role}`, look.header);
  return h.g.attrs({ "data-node-id": card.id }).children(
    h.rect.attrs({ ...box, ...paint(fill, `arc-doc-card-${card.role}`, look.fill) }),
    ...(card.header !== undefined
      ? [
          // Only the top corners are round when there are rows under the header.
          p.rows.length === 0
            ? h.rect.attrs({ ...box, ...headerPaint })
            : h.path.attrs({
                ...headerPaint,
                d: `M ${num(p.x)} ${num(under)} L ${num(p.x)} ${num(p.y + r)} A ${r} ${r} 0 0 1 ${num(p.x + r)} ${num(p.y)} L ${num(right - r)} ${num(p.y)} A ${r} ${r} 0 0 1 ${num(right)} ${num(p.y + r)} L ${num(right)} ${num(under)} Z`,
              }),
          ...(p.rows.length > 0 && fill === undefined
            ? [h.line.attrs({ class: "arc-doc-rule", x1: num(p.x), y1: num(under), x2: num(right), y2: num(under), stroke: t.rule, "stroke-width": "1" })]
            : []),
          ...renderText(
            h,
            card.header,
            p.x + CARD.pad,
            { ...paint(text, "arc-doc-ink", t.ink), y: num(p.y + p.headerHeight / 2 + 4.5), "font-size": String(HEADER.size), "font-weight": "600", "font-family": theme.fonts.sans },
            headerWidth,
          ),
        ]
      : []),
    ...(card.tag !== undefined
      ? [
          h.svgText
            .attrs({ ...paint(text, `arc-doc-tag-${card.role}`, look.tag), x: num(right - CARD.pad), y: num(p.y + p.headerHeight / 2 + 3.5), "font-size": String(TAG.size), "font-family": theme.fonts.mono, "text-anchor": "end" })
            .children(card.tag),
        ]
      : []),
    ...p.rows.map((row) => renderRow(h, p, row, theme)),
    h.rect.attrs({
      ...box,
      fill: "none",
      ...(card.style?.stroke !== undefined ? { stroke: card.style.stroke } : { class: `arc-doc-line-${card.role}`, stroke: look.stroke }),
      "stroke-width": card.role === "focal" ? "1.4" : "1",
      ...(look.strokeDasharray !== undefined ? { "stroke-dasharray": look.strokeDasharray } : {}),
      ...ownStroke(card.style),
    }),
  );
};

/** A line, and the ring it leaves its row by. */
const renderLink = <M>(h: Html.H<M>, link: PositionedLink, theme: ResolvedTheme) => {
  const tone = linkTone(link);
  const stroke = { stroke: theme.tokens[tone], "stroke-width": num(linkWidth(link)) };
  return h.path.attrs({ class: `arc-edge-${tone}`, "data-edge-index": String(link.index), d: roundedPath(link.points), fill: "none", ...stroke });
};

const renderPort = <M>(h: Html.H<M>, link: PositionedLink, theme: ResolvedTheme) => {
  const tone = linkTone(link);
  const at = link.points[0]!;
  return h.circle.attrs({ class: `arc-doc-port arc-edge-${tone}`, cx: num(at.x), cy: num(at.y), r: "3", fill: theme.tokens.paper, stroke: theme.tokens[tone], "stroke-width": "1.2" });
};

const renderLegend = <M>(h: Html.H<M>, legend: DocumentLegend, width: number, theme: ResolvedTheme) => {
  const t = theme.tokens;
  return h.g.attrs({ "data-legend": "true" }).children(
    h.line.attrs({ class: "arc-legend-sep", x1: "48", y1: num(legend.separatorY), x2: num(width - 48), y2: num(legend.separatorY), stroke: rgba(t.inkRgb, 0.1), "stroke-width": "1" }),
    h.svgText
      .attrs({ class: "arc-legend-eyebrow", x: "48", y: num(legend.eyebrowY), fill: t.muted, "font-size": "10.5", "font-family": theme.fonts.mono, "letter-spacing": "0.18em" })
      .children("LEGEND"),
    ...legend.items.flatMap((item) => [
      h.line.attrs({ class: "arc-edge-accent", x1: num(item.x), y1: num(item.y), x2: num(item.x + 32), y2: num(item.y), stroke: t.accent, "stroke-width": "1.6" }),
      h.svgText.attrs({ class: "arc-legend-label", x: num(item.x + 44), y: num(item.y + 3.5), fill: t.muted, "font-size": "10.5", "font-family": theme.fonts.sans }).children(item.label),
    ]),
  );
};

export const renderDocumentSvgView = <M>(h: Html.H<M>, props: DocumentViewProps) => {
  const { layout, model, theme, adaptiveDarkTheme, dots } = props;
  // Accented lines last, over the stretch they share with their neighbors'
  const links = [...layout.links].sort((a, b) => Number(a.focal) - Number(b.focal));
  return h.svg
    .attrs({
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: `0 0 ${layout.width} ${layout.height}`,
      width: String(layout.width),
      height: String(layout.height),
      role: "img",
      "aria-label": model.title,
      "data-arc-diagram": props.name,
      "data-arc-theme": theme.name,
      "data-arc-mode": adaptiveDarkTheme !== undefined ? "auto" : theme.mode,
    })
    .children(
      ...(dots ? [h.defs(renderDotPatternDef(h, theme))] : []),
      h.rect.attrs({ class: "arc-bg", width: String(layout.width), height: String(layout.height), fill: theme.tokens.paper }),
      ...(dots ? [renderDotOverlay(h, layout.width, layout.height)] : []),
      ...links.map((l) => renderLink(h, l, theme)),
      ...layout.cards.map((c) => renderCard(h, c, theme)),
      // One ring for a row, in the accent when any of its lines is
      ...[...new Map(links.map((l) => [`${l.row} ${l.from}`, l])).values()].map((l) => renderPort(h, l, theme)),
      ...(layout.legend !== undefined ? [renderLegend(h, layout.legend, layout.width, theme)] : []),
    );
};

/** The document as a `CuratedView`, for the SVG and HTML exporters. */
export const documentCuratedView = (props: DocumentViewProps): CuratedView => ({
  componentName: "ArcDocumentSvg",
  render: (h) => renderDocumentSvgView(h, props),
  darkCss: buildDocumentDarkCss,
});
