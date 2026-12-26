import { solidOver as solid } from "../../contrast.ts";
import { GANTT_SECTION_TINT, rgba, type ResolvedTheme } from "../../themes.ts";
import { escapeXml, MONO, mxFile, mxPoint, num, SANS } from "../shared/drawio.ts";
import {
  BAR_META_STYLE,
  BAR_RADIUS,
  SECTION_TITLE_STYLE,
  TASK_LABEL_STYLE,
  TICK_STYLE,
  barKindOf,
  type GanttLayout,
} from "./layout.ts";
import type { GanttModel } from "./model.ts";
import { barPaintFor } from "./view.ts";

/**
 * Builds an editable draw.io `<mxfile>` of a laid-out Gantt chart: timeline header & ticks,
 * section bands, left-rail task labels, task bars / milestone diamonds, and dependency connectors.
 */
export const buildGanttMxFile = (
  model: GanttModel,
  layout: GanttLayout,
  theme: ResolvedTheme,
): string => {
  const t = theme.tokens;
  const cells: Array<string> = [];
  const taskCellId = new Map(layout.tasks.map((pt, i) => [pt.task.id, `t-${i}`]));
  const solidInk = solid(t.ink, t.paper);
  const solidMuted = solid(t.muted, t.paper);
  const solidRule = solid(t.ruleSolid, t.paper);

  const labelCell = (
    id: string,
    value: string | ReadonlyArray<string>,
    x: number,
    y: number,
    width: number,
    height: number,
    style: string,
  ): string =>
    `<mxCell id="${id}" value="${escapeXml((typeof value === "string" ? [value] : value).map(escapeXml).join("<br>"))}" style="text;html=1;verticalAlign=middle;spacing=0;fillColor=none;strokeColor=none;${style}" vertex="1" parent="1">` +
    `<mxGeometry x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}" as="geometry"/></mxCell>`;

  // Outer chart frame
  cells.push(
    `<mxCell id="frame" value="" style="rounded=1;absoluteArcSize=1;arcSize=12;fillColor=${t.paper};strokeColor=${solidRule};strokeWidth=1;" vertex="1" parent="1">` +
      `<mxGeometry x="${num(layout.railX)}" y="${num(layout.headerTop)}" width="${num(layout.railWidth + layout.plotWidth)}" height="${num(layout.bodyBottom - layout.headerTop)}" as="geometry"/></mxCell>`,
  );

  // Axis ticks
  layout.ticks.forEach((tick, i) => {
    cells.push(
      labelCell(
        `tick-${i}`,
        tick.label,
        tick.labelBox.x,
        tick.labelBox.y,
        tick.labelBox.width,
        tick.labelBox.height,
        `align=center;fontFamily=${MONO};fontSize=${TICK_STYLE.size};fontColor=${solidMuted};`,
      ),
    );
  });

  // Section header bands
  const secFill = solid(rgba(t.inkRgb, GANTT_SECTION_TINT), t.paper);
  layout.sections.forEach((s, i) => {
    cells.push(
      `<mxCell id="s-${i}" value="${escapeXml(escapeXml(s.headerText))}" style="rounded=0;html=1;align=left;verticalAlign=middle;spacingLeft=12;fillColor=${secFill};strokeColor=${solidRule};fontFamily=${MONO};fontSize=${SECTION_TITLE_STYLE.size};fontStyle=1;fontColor=${solidMuted};" vertex="1" parent="1">` +
        `<mxGeometry x="${num(s.headerBox.x)}" y="${num(s.headerBox.y)}" width="${num(s.headerBox.width)}" height="${num(s.headerBox.height)}" as="geometry"/></mxCell>`,
    );
  });

  // Vertical & today markers
  layout.markers.forEach((m, i) => {
    const crit = m.critical || m.kind === "today";
    const fill = solid(crit ? t.accentTint : t.paper2, t.paper);
    const stroke = solid(crit ? t.accent : t.ruleSolid, t.paper);
    cells.push(
      `<mxCell id="m-${i}" value="${escapeXml(escapeXml(m.label))}" style="rounded=1;absoluteArcSize=1;arcSize=8;html=1;align=center;verticalAlign=middle;fillColor=${fill};strokeColor=${stroke};fontFamily=${MONO};fontSize=9.5;fontColor=${solid(t.ink, fill)};" vertex="1" parent="1">` +
        `<mxGeometry x="${num(m.pillBox.x)}" y="${num(m.pillBox.y)}" width="${num(m.pillBox.width)}" height="${num(m.pillBox.height)}" as="geometry"/></mxCell>`,
    );
  });

  // Task bars, milestones, and left-rail labels
  layout.tasks.forEach((pt, i) => {
    const task = pt.task;
    const cellId = taskCellId.get(task.id)!;

    if (pt.railLabel !== undefined) {
      cells.push(
        labelCell(
          `rl-${i}`,
          pt.railLabel.lines,
          pt.railLabel.x,
          pt.railLabel.y,
          pt.railLabel.width,
          pt.railLabel.height,
          `align=left;fontFamily=${SANS};fontSize=${TASK_LABEL_STYLE.size};${task.focal ? "fontStyle=1;" : ""}fontColor=${task.status === "done" && !task.focal ? solidMuted : solidInk};`,
        ),
      );
    }

    const barLabel = pt.barText?.inside ? pt.barText.text : "";
    const barXml = (() => {
      if (task.milestone) {
        const fill = task.focal ? solid(t.accent, t.paper) : task.status === "done" ? solid(t.paper2, t.paper) : t.paper;
        const stroke = task.focal ? solid(t.accent, t.paper) : task.status === "active" ? solid(t.link, t.paper) : solidInk;
        const style = `rhombus;html=1;fillColor=${fill};strokeColor=${stroke};strokeWidth=1.5;`;
        return { style, value: "" };
      }
      const paint = barPaintFor(theme, barKindOf(task));
      const fill = solid(paint.fill, t.paper);
      const stroke = solid(paint.stroke, t.paper);
      const fg = solid(paint.textFill, fill);
      const style =
        `rounded=1;absoluteArcSize=1;arcSize=${BAR_RADIUS * 2};html=1;align=right;spacingRight=8;verticalAlign=middle;` +
        `fillColor=${fill};strokeColor=${stroke};strokeWidth=${paint.strokeWidth};` +
        (paint.dash !== undefined ? `dashed=1;dashPattern=${paint.dash.replaceAll(",", " ")};` : "") +
        `fontFamily=${model.compact ? SANS : MONO};fontSize=${model.compact ? 11 : BAR_META_STYLE.size};fontColor=${fg};`;
      return { style, value: barLabel };
    })();

    if (task.href !== undefined) {
      cells.push(
        `<UserObject id="${cellId}" label="${escapeXml(escapeXml(barXml.value))}" link="${escapeXml(task.href)}">` +
          `<mxCell style="${barXml.style}" vertex="1" parent="1">` +
          `<mxGeometry x="${num(pt.barBox.x)}" y="${num(pt.barBox.y)}" width="${num(pt.barBox.width)}" height="${num(pt.barBox.height)}" as="geometry"/>` +
          `</mxCell></UserObject>`,
      );
    } else {
      cells.push(
        `<mxCell id="${cellId}" value="${escapeXml(escapeXml(barXml.value))}" style="${barXml.style}" vertex="1" parent="1">` +
          `<mxGeometry x="${num(pt.barBox.x)}" y="${num(pt.barBox.y)}" width="${num(pt.barBox.width)}" height="${num(pt.barBox.height)}" as="geometry"/></mxCell>`,
      );
    }

    if (pt.barText !== undefined && !pt.barText.inside) {
      cells.push(
        labelCell(
          `bt-${i}`,
          pt.barText.text,
          pt.barText.box.x,
          pt.barText.box.y,
          pt.barText.box.width,
          pt.barText.box.height,
          `align=left;fontFamily=${model.compact ? SANS : MONO};fontSize=${model.compact ? 11 : BAR_META_STYLE.size};fontColor=${model.compact ? solidInk : solidMuted};`,
        ),
      );
    }
  });

  // Dependency connectors
  layout.dependencies.forEach((d, i) => {
    const src = taskCellId.get(d.dependency.from);
    const dst = taskCellId.get(d.dependency.to);
    if (src === undefined || dst === undefined) return;
    const stroke = solid(d.dependency.focal ? t.accent : t.muted, t.paper);
    const bends = d.points.slice(1, -1);
    cells.push(
      `<mxCell id="dep-${i}" value="" style="edgeStyle=none;rounded=1;arcSize=10;endArrow=block;endFill=1;endSize=6;strokeColor=${stroke};strokeWidth=${d.dependency.focal ? 1.4 : 1.1};" edge="1" parent="1" source="${src}" target="${dst}">` +
        `<mxGeometry relative="1" as="geometry">${bends.length > 0 ? `<Array as="points">${bends.map((p) => mxPoint(p)).join("")}</Array>` : ""}</mxGeometry></mxCell>`,
    );
  });

  return mxFile({
    title: model.title,
    id: "arc-gantt-1",
    width: layout.width,
    height: layout.height,
    background: t.paper,
    cells,
  });
};
