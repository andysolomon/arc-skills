import { solidOver as solid } from "../../contrast.ts";
import { entityTreatment, type ResolvedTheme } from "../../themes.ts";
import { escapeXml, MONO, mxFile, mxPoint, num, SANS } from "../shared/drawio.ts";
import { CARD, HEADER, SWATCH, TAG, VALUE, type DocumentLayout, type PositionedCard } from "./layout.ts";
import type { DocumentModel } from "./model.ts";
import { bandOf, keepSpaces, linkTone, linkWidth, ownFill, ownText, rowText, valueColor } from "./view.ts";

/** What draw.io sets lines of this size apart by. The first one is level with the key. */
const LINE = VALUE.size * 1.2;

const dashed = (dash: string | undefined): string => (dash !== undefined ? `dashed=1;dashPattern=${dash.replaceAll(",", " ")};` : "");

/**
 * An editable draw.io `<mxfile>` of a laid-out document: a container for each card, a cell for each
 * key and value in it, and a connector from a row to each card it leads to, attached to both.
 */
export const buildDocumentMxFile = (model: DocumentModel, layout: DocumentLayout, theme: ResolvedTheme): string => {
  const t = theme.tokens;
  const cells: Array<string> = [];
  // By position, as a path may hold anything.
  const place = new Map(layout.cards.map((c, i) => [c.card.id, i]));
  const text = (id: string, parent: string, box: { x: number; y: number; width: number; height: number }, lines: ReadonlyArray<string>, style: string): void => {
    cells.push(
      `<mxCell id="${id}" value="${escapeXml(lines.map((l) => escapeXml(keepSpaces(l))).join("<br>"))}" style="text;html=1;verticalAlign=middle;spacing=0;fillColor=none;strokeColor=none;fontFamily=${MONO};fontSize=${VALUE.size};connectable=0;${style}" vertex="1" parent="${parent}">` +
        `<mxGeometry x="${num(box.x)}" y="${num(box.y)}" width="${num(box.width)}" height="${num(box.height)}" as="geometry"/></mxCell>`,
    );
  };

  const drawCard = (p: PositionedCard, i: number): void => {
    const { card } = p;
    const look = entityTreatment(theme, card.role);
    const own = ownFill(card.style, theme);
    const fill = own ?? solid(look.fill, t.paper);
    const header = own ?? solid(look.header, fill);
    const color = ownText(card.style, theme);
    const inner = p.width - 2 * CARD.pad;
    const id = `n-${i}`;
    const border = `strokeColor=${solid(card.style?.stroke ?? look.stroke, t.paper)};strokeWidth=${num(card.style?.strokeWidth ?? (card.role === "focal" ? 1.4 : 1))};${dashed(card.style?.dash ?? look.strokeDasharray)}`;
    const shape = `rounded=1;absoluteArcSize=1;arcSize=${2 * CARD.radius};html=1;container=1;collapsible=0;`;
    cells.push(
      `<mxCell id="${id}" value="${card.header !== undefined ? escapeXml(escapeXml(card.header)) : ""}" style="` +
        (card.header !== undefined
          ? `swimlane;${shape}startSize=${num(p.headerHeight)};horizontal=1;align=left;verticalAlign=middle;spacing=0;spacingLeft=${CARD.pad};fontStyle=1;fillColor=${header};swimlaneFillColor=${fill};fontColor=${solid(color ?? t.ink, header)};fontSize=${HEADER.size};fontFamily=${SANS};`
          : `${shape}fillColor=${fill};`) +
        `${border}" vertex="1" parent="1"><mxGeometry x="${num(p.x)}" y="${num(p.y)}" width="${num(p.width)}" height="${num(p.height)}" as="geometry"/></mxCell>`,
    );
    if (card.tag !== undefined) {
      text(`t-${i}`, id, { x: CARD.pad, y: 0, width: inner, height: p.headerHeight }, [card.tag], `align=right;fontSize=${TAG.size};fontColor=${solid(color ?? look.tag, header)};`);
    }
    p.rows.forEach((r, k) => {
      const { row } = r;
      const rowId = `f-${i}-${k}`;
      const band = bandOf(p, r);
      const bandFill = ownFill(row.style, theme) ?? (row.focal ? solid(t.accentTint, fill) : undefined);
      const stroke = row.style?.stroke ?? (row.focal ? t.accent : undefined);
      // The row itself, as wide as the card, is what a line is attached to.
      cells.push(
        `<mxCell id="${rowId}" value="" style="html=1;fillColor=none;strokeColor=none;container=1;collapsible=0;" vertex="1" parent="${id}"><mxGeometry y="${num(r.y - p.y)}" width="${num(p.width)}" height="${num(r.height)}" as="geometry"/></mxCell>`,
      );
      if (bandFill !== undefined || stroke !== undefined) {
        cells.push(
          `<mxCell id="${rowId}-b" value="" style="rounded=1;absoluteArcSize=1;arcSize=8;html=1;connectable=0;fillColor=${bandFill ?? "none"};strokeColor=${stroke !== undefined ? solid(stroke, fill) : "none"};strokeWidth=${num(row.style?.strokeWidth ?? 1)};${dashed(row.style?.dash)}" vertex="1" parent="${rowId}">` +
            `<mxGeometry x="${num(band.x - p.x)}" y="${num(band.y - r.y)}" width="${num(band.width)}" height="${num(band.height)}" as="geometry"/></mxCell>`,
        );
      }
      const under = bandFill ?? fill;
      const rowColor = rowText(row, card.style, theme);
      const muted = solid(rowColor ?? t.muted, under);
      const valueX = p.valueX - p.x + (row.swatch !== undefined ? SWATCH.size + SWATCH.gap : 0);
      if (row.key !== undefined) text(`${rowId}-k`, rowId, { x: CARD.pad, y: 0, width: p.valueX - p.x - CARD.pad, height: CARD.row }, [row.key], `align=left;fontColor=${muted};`);
      if (row.swatch !== undefined) {
        cells.push(
          `<mxCell id="${rowId}-s" value="" style="rounded=1;absoluteArcSize=1;arcSize=4;html=1;connectable=0;fillColor=${row.swatch};strokeColor=${solid(t.muted, under)};" vertex="1" parent="${rowId}">` +
            `<mxGeometry x="${num(p.valueX - p.x)}" y="${num((CARD.row - SWATCH.size) / 2)}" width="${SWATCH.size}" height="${SWATCH.size}" as="geometry"/></mxCell>`,
        );
      }
      text(`${rowId}-v`, rowId, { x: valueX, y: 0, width: p.width - CARD.pad - valueX, height: CARD.row + (row.lines.length - 1) * LINE }, row.lines, `align=left;${row.kind === "null" ? "fontStyle=2;" : ""}fontColor=${solid(rowColor ?? valueColor(row.kind, t), under)};`);
      if (row.note !== undefined) text(`${rowId}-n`, rowId, { x: CARD.pad, y: 0, width: inner, height: CARD.row }, [row.note], `align=right;fontColor=${muted};`);
    });
  };
  layout.cards.forEach(drawCard);

  for (const link of layout.links) {
    const [from, to] = [place.get(link.from)!, place.get(link.to)!];
    const [source, target] = [layout.cards[from]!, layout.cards[to]!];
    const row = source.rows[link.row]!;
    const [start, end] = [link.points[0]!, link.points[link.points.length - 1]!];
    const at = (kind: "exit" | "entry", x: number, y: number): string => `${kind}X=${num(x)};${kind}Y=${num(y)};${kind}Dx=0;${kind}Dy=0;${kind}Perimeter=0;`;
    cells.push(
      `<mxCell id="e-${link.index}" value="" style="edgeStyle=orthogonalEdgeStyle;rounded=1;arcSize=16;html=1;endArrow=none;startArrow=oval;startFill=0;startSize=6;` +
        at("exit", (start.x - source.x) / source.width, (start.y - row.y) / row.height) +
        at("entry", (end.x - target.x) / target.width, (end.y - target.y) / target.height) +
        `strokeColor=${solid(t[linkTone(link)], t.paper)};strokeWidth=${linkWidth(link)};" edge="1" parent="1" source="f-${from}-${link.row}" target="n-${to}">` +
        `<mxGeometry relative="1" as="geometry"><Array as="points">${link.points.slice(1, -1).map((p) => mxPoint(p)).join("")}</Array></mxGeometry></mxCell>`,
    );
  }
  return mxFile({ title: model.title, id: "arc-document-1", width: layout.width, height: layout.height, background: t.paper, cells });
};
