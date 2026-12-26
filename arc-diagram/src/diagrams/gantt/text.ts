import { solidOver } from "../../contrast.ts";
import { displayWidth, type Glyph, type Paint, type Stroke } from "../../text/grid.ts";
import { TextScene } from "../../text/scene.ts";
import type { ResolvedTheme } from "../../themes.ts";
import { barKindOf, TASK_LABEL_STYLE, type GanttLayout } from "./layout.ts";
import type { GanttModel } from "./model.ts";
import { barPaintFor } from "./view.ts";

const MILESTONE_GLYPH: Glyph = ["◆", "*"];
const CELL_W = 12;

/**
 * Turns a laid-out Gantt chart into a character-cell `TextScene` for `--formats ascii,ansi`.
 * Keeps time columns strictly monotonic and proportional across all rows, with zero overlapping
 * text in either Unicode or plain ASCII output.
 */
export const ganttTextScene = (
  model: GanttModel,
  layout: GanttLayout,
  theme: ResolvedTheme,
): TextScene => {
  const t = theme.tokens;
  const on = (color: string): string => solidOver(color, t.paper);
  const ink = on(t.ink);
  const muted = on(t.muted);
  const accent = on(t.accent);
  const link = on(t.link);

  const scene = new TextScene({
    cellWidth: CELL_W,
    cellHeight: 20,
    maxGap: { columns: 1000, rows: 1 },
    rowsInOrder: true,
  });

  const plotRight = layout.plotX + layout.plotWidth;

  // Enforce proportional monotonic spacing across all exact timeline x-stops so bar lengths stay faithful to time.
  const xStops = new Set<number>([layout.plotX, plotRight]);
  for (const tick of layout.ticks) xStops.add(tick.x);
  for (const m of layout.markers) xStops.add(m.x);
  for (const pt of layout.tasks) {
    xStops.add(pt.barBox.x);
    xStops.add(pt.barBox.x + pt.barBox.width);
    if (pt.task.milestone) xStops.add(pt.center.x);
  }
  const sortedX = [...xStops].sort((a, b) => a - b);
  for (let i = 1; i < sortedX.length; i += 1) {
    const a = sortedX[i - 1]!;
    const b = sortedX[i]!;
    const cols = Math.round((b - a) / CELL_W);
    if (cols > 0) scene.needX(a, b, cols);
  }

  // Reserve rail column width cleanly before the timeline starts.
  if (layout.railWidth > 0) {
    let maxRail = 8;
    for (const s of layout.sections) maxRail = Math.max(maxRail, displayWidth(s.headerText) + 2);
    for (const pt of layout.tasks) {
      if (pt.railLabel !== undefined) {
        maxRail = Math.max(maxRail, ...pt.railLabel.lines.map((l) => displayWidth(l) + 4));
      }
    }
    scene.needX(layout.railX, layout.plotX, maxRail);
  }

  // Names of dates stand centered on the column of their date, the one bars that start then start
  // in. They ask for room around that column, and never move off it.
  const named = (at: ReadonlyArray<{ readonly x: number; readonly y: number; readonly text: string; readonly paint: Paint }>): void => {
    const before = new Map<number, { readonly x: number; readonly half: number }>();
    for (const n of [...at].sort((a, b) => a.x - b.x)) {
      const half = Math.ceil(displayWidth(n.text) / 2);
      const last = before.get(n.y);
      if (last === undefined) scene.needX(layout.railX, n.x, half + 1);
      else scene.needX(last.x, n.x, last.half + half + 2);
      before.set(n.y, { x: n.x, half });
      scene.textAt(n.x, n.y, n.text, n.paint, { align: "center" });
    }
  };
  named(
    layout.markers.map((m) => ({
      x: m.x,
      y: m.pillBox.y + m.pillBox.height / 2,
      text: `[${m.label}]`,
      paint: { fg: m.critical || m.kind === "today" ? accent : muted, bold: m.kind === "today" },
    })),
  );
  named(layout.ticks.map((tick) => ({ x: tick.x, y: tick.labelBox.y + tick.labelBox.height / 2, text: tick.label, paint: { fg: muted } })));

  // Axis baseline rule spanning the entire timeline plot
  scene.line(
    [
      { x: layout.plotX, y: layout.axisY },
      { x: plotRight, y: layout.axisY },
    ],
    { stroke: "light", paint: { fg: muted } },
  );

  // Section headings
  for (const s of layout.sections) {
    scene.textAt(
      s.headerBox.x + 4,
      s.headerBox.y + s.headerBox.height / 2,
      s.headerText,
      { fg: muted, bold: true },
      { width: Math.max(40, layout.railWidth - 8) },
    );
  }

  // Task labels, bars, and milestones
  for (const pt of layout.tasks) {
    const task = pt.task;
    if (pt.railLabel !== undefined) {
      const { lines, x, width } = pt.railLabel;
      lines.forEach((line, i) =>
        scene.textAt(
          x,
          pt.center.y + (i - (lines.length - 1) / 2) * TASK_LABEL_STYLE.lineHeight,
          line,
          { fg: task.status === "done" && !task.focal ? muted : ink, bold: task.focal },
          { width },
        ),
      );
    }

    if (task.milestone) {
      const fg = task.focal ? accent : task.status === "active" ? link : task.status === "done" ? muted : ink;
      scene.mark(pt.center, MILESTONE_GLYPH, { fg });
      if (pt.barText !== undefined) {
        scene.label(pt.barText.box, pt.barText.text, { fg: model.compact ? ink : muted });
      }
      continue;
    }

    const kind = barKindOf(task);
    const paint = barPaintFor(theme, kind);
    const stroke: Stroke = task.focal ? "heavy" : task.status === "done" ? "dashed" : "light";
    const fill = on(paint.fill);
    const fg = on(paint.stroke);
    const innerText = pt.barText?.inside ? pt.barText.text : undefined;
    scene.box(pt.barBox, {
      stroke,
      paint: { fg },
      fill,
      corners: "round",
      fitX: "span",
      fitY: "wrap",
      ...(innerText !== undefined
        ? { lines: [{ text: innerText, paint: { fg: on(paint.textFill) }, align: "center" }] }
        : {}),
    });
    if (pt.barText !== undefined && !pt.barText.inside) {
      scene.label(pt.barText.box, pt.barText.text, { fg: model.compact ? ink : muted });
    }
  }

  return scene;
};
