import { solidOver } from "../../contrast.ts";
import { displayWidth, type Stroke } from "../../text/grid.ts";
import { TextScene, type BoxHandle } from "../../text/scene.ts";
import { entityTreatment, type ResolvedTheme } from "../../themes.ts";
import type { DocumentLayout } from "./layout.ts";
import { linkTone, ownFill, ownText, rowText, valueColor } from "./view.ts";

const widest = (texts: ReadonlyArray<string>): number => Math.max(0, ...texts.map(displayWidth));
const MARK = ">";

/**
 * A laid-out document as a text scene. Each card is a table of keys and values, and a line runs from
 * a row to the cards that hold its value. A focal row has a `>` before its key.
 */
export const documentTextScene = (layout: DocumentLayout, theme: ResolvedTheme): TextScene => {
  const t = theme.tokens;
  const scene = new TextScene({ cellWidth: 10, cellHeight: 20, maxGap: { columns: 6, rows: 2 } });
  const handles = new Map<string, BoxHandle>();

  for (const p of layout.cards) {
    const { card } = p;
    const look = entityTreatment(theme, card.role);
    const fill = ownFill(card.style, theme) ?? solidOver(look.fill, t.paper);
    const own = ownText(card.style, theme);
    const on = (color: string): string => solidOver(color, fill);
    const stroke: Stroke = card.role === "focal" ? "heavy" : look.strokeDasharray !== undefined || card.style?.dash !== undefined ? "dashed" : "light";
    const frame = { fg: on(card.style?.stroke ?? look.stroke) };
    const marked = p.rows.some((r) => r.row.focal);
    const keyAt = marked ? 4 : 2;
    const keys = widest(p.rows.map((r) => r.row.key ?? ""));
    const valueAt = keyAt + (keys > 0 ? keys + 2 : 0);
    const inner = Math.max(
      displayWidth(card.header ?? "") + (card.tag !== undefined ? displayWidth(card.tag) + 2 : 0) + 2,
      ...p.rows.map((r) => valueAt + widest(r.row.lines) + (r.row.note !== undefined ? displayWidth(r.row.note) + 2 : 0)),
    );
    const handle = scene.box(p, { stroke, paint: frame, fill, corners: "round", fitX: "span", fitY: "span", minInner: { width: inner } });
    handles.set(card.id, handle);

    const first = p.rows[0];
    if (card.header !== undefined) {
      const under = p.y + p.headerHeight;
      scene.needY(p.y, under, 2);
      scene.tightY(p.y, under);
      scene.boxText(handle, { row: 1 }, card.header, { fg: on(own ?? t.ink), bold: true });
      if (card.tag !== undefined) scene.boxText(handle, { row: 1 }, card.tag, { fg: on(own ?? look.tag) }, { align: "right" });
      if (first !== undefined) {
        scene.boxRule(handle, under, { stroke: stroke === "heavy" ? "heavy" : "light", paint: frame });
        scene.needY(under, first.cy, 1);
        scene.tightY(under, first.cy);
      }
    } else if (first !== undefined) {
      scene.needY(p.y, first.cy, 1);
      scene.tightY(p.y, first.cy);
    }
    p.rows.forEach(({ row, cy }, i) => {
      const next = p.rows[i + 1];
      scene.needY(cy, next !== undefined ? next.cy : p.y + p.height, row.lines.length);
      if (next !== undefined) scene.tightY(cy, next.cy);
      const color = rowText(row, card.style, theme);
      if (row.focal) scene.boxText(handle, { y: cy }, MARK, { fg: on(t.accent), bold: true });
      if (row.key !== undefined) scene.boxText(handle, { y: cy }, row.key, { fg: on(color ?? t.muted) }, { inset: keyAt });
      row.lines.forEach((line, k) => scene.boxText(handle, { y: cy, dy: k }, line, { fg: on(color ?? valueColor(row.kind, t)), bold: row.focal }, { inset: valueAt }));
      if (row.note !== undefined) scene.boxText(handle, { y: cy }, row.note, { fg: on(color ?? t.muted) }, { align: "right" });
    });
  }

  for (const link of [...layout.links].sort((a, b) => Number(a.focal) - Number(b.focal))) {
    const [from, to] = [handles.get(link.from)!, handles.get(link.to)!];
    scene.line(link.points, {
      stroke: link.focal ? "heavy" : "light",
      paint: { fg: solidOver(t[linkTone(link)], t.paper) },
      round: true,
      start: { attach: from, tee: true },
      end: { attach: to, tee: true },
    });
  }
  return scene;
};
