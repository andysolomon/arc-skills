import type { Point, Rect } from "../flowchart/layout.ts";
import { renameLegend, type LegendNames } from "../shared/legend.ts";
import { boldTextWidth, estimateTextWidth, hasNonLatinScript, snap4, wrapWords } from "../shared/text.ts";
import type {
  GanttDependency,
  GanttModel,
  GanttSection,
  GanttTask,
} from "./model.ts";
import { dependencyRouter } from "./route.ts";

export const MARGIN = 48;
/** Wide enough for half a tick label, so the first and last ones stay centered on their ticks. */
export const PLOT_PAD_X = 28;
export const SECTION_HEADER_H = 32;
export const ROW_BASE_H = 36;
export const BAR_H = 22;
export const BAR_RADIUS = 4;
export const MILESTONE_R = 7;
export const GROUP_HEADER_H = 22;
export const AXIS_HEADER_H = 26;
export const MARKER_PILL_H = 20;
export const MARKER_PILL_GAP = 6;

export const SECTION_TITLE_STYLE = { size: 10.5, spacing: 0.14 } as const;
export const TASK_LABEL_STYLE = { size: 12, lineHeight: 16, maxChars: 34 } as const;
export const TASK_SUB_STYLE = { size: 10.5, lineHeight: 14 } as const;
export const TASK_TAG_STYLE = { size: 10.5, height: 18, padX: 6 } as const;
export const BAR_META_STYLE = { size: 10.5 } as const;
export const TICK_STYLE = { size: 10.5 } as const;
export const GROUP_STYLE = { size: 10.5, spacing: 0.14 } as const;
export const MARKER_STYLE = { size: 10.5, padX: 8 } as const;

export interface PositionedGanttSection {
  readonly section: GanttSection;
  readonly headerText: string;
  readonly headerBox: Rect;
  /** Full band covering header + all task rows in the section. */
  readonly box: Rect;
  readonly bandIndex: number;
}

export interface PositionedGanttTask {
  readonly task: GanttTask;
  readonly row: number;
  readonly rowBox: Rect;
  /** Left-rail label area (in standard mode), or `undefined` in compact mode. */
  readonly railLabel?: {
    readonly lines: ReadonlyArray<string>;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly sublabelY?: number | undefined;
    readonly tagBox?: Rect | undefined;
  } | undefined;
  /** Bar rectangle (or 14x14 diamond bounding box for milestones). */
  readonly barBox: Rect;
  /** Center point of the bar or milestone diamond. */
  readonly center: Point;
  /** Optional text drawn inside or immediately right of the bar/diamond. */
  readonly barText?: {
    readonly text: string;
    readonly inside: boolean;
    readonly box: Rect;
  } | undefined;
  /** Overall bounding box of the task's visual footprint in the SVG (for parts.json). */
  readonly box: Rect;
}

export interface PositionedGanttDependency {
  readonly dependency: GanttDependency;
  readonly points: ReadonlyArray<Point>;
  readonly box: Rect;
}

export interface PositionedGanttTick {
  readonly atMs: number;
  readonly x: number;
  readonly label: string;
  readonly labelBox: Rect;
}

export interface PositionedGanttGroupHeader {
  readonly x: number;
  readonly width: number;
  readonly label: string;
  readonly labelBox?: Rect | undefined;
}

export interface PositionedGanttMarker {
  readonly id: string;
  readonly kind: "vert" | "today";
  readonly label: string;
  readonly critical: boolean;
  readonly x: number;
  readonly lineTopY: number;
  readonly lineBottomY: number;
  readonly pillBox: Rect;
}

export interface PositionedGanttExcluded {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type GanttLegendKind =
  | "planned"
  | "active"
  | "done"
  | "critical"
  | "active-critical"
  | "done-critical"
  | "milestone"
  | "dependency"
  | "excluded";

export interface GanttLegendItem {
  readonly kind: GanttLegendKind;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

export interface GanttLegend {
  readonly separatorY: number;
  readonly eyebrowY: number;
  readonly items: ReadonlyArray<GanttLegendItem>;
}

export interface GanttLayout {
  readonly width: number;
  readonly height: number;
  readonly railX: number;
  readonly railWidth: number;
  readonly plotX: number;
  readonly plotWidth: number;
  readonly chartTop: number;
  readonly headerTop: number;
  readonly axisY: number;
  readonly bodyTop: number;
  readonly bodyBottom: number;
  readonly sections: ReadonlyArray<PositionedGanttSection>;
  readonly tasks: ReadonlyArray<PositionedGanttTask>;
  readonly dependencies: ReadonlyArray<PositionedGanttDependency>;
  readonly ticks: ReadonlyArray<PositionedGanttTick>;
  readonly groupHeaders: ReadonlyArray<PositionedGanttGroupHeader>;
  readonly markers: ReadonlyArray<PositionedGanttMarker>;
  readonly excluded: ReadonlyArray<PositionedGanttExcluded>;
  readonly legend: GanttLegend | undefined;
}

/** How a bar is drawn: its status, and whether it is critical or focal. */
export type GanttBarKind = "planned" | "active" | "done" | "critical" | "active-critical" | "done-critical";

export const barKindOf = (task: GanttTask): GanttBarKind =>
  !task.focal ? task.status : task.status === "planned" ? "critical" : `${task.status}-critical`;

export interface GanttLayoutOptions {
  readonly showLegend?: boolean | undefined;
  readonly legendNames?: LegendNames | undefined;
  readonly warnings?: Array<string> | undefined;
}

const sectionHeading = (title: string): string =>
  hasNonLatinScript(title) ? title : title.toUpperCase();

const clamp = (val: number, min: number, max: number): number => Math.max(min, Math.min(max, val));

const pointsBox = (pts: ReadonlyArray<Point>): Rect => {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};

const unionRects = (rects: ReadonlyArray<Rect>): Rect => {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const r = Math.max(...rects.map((b) => b.x + b.width));
  const b = Math.max(...rects.map((box) => box.y + box.height));
  return { x, y, width: r - x, height: b - y };
};

/**
 * Computes a deterministic 4px-grid layout for a normalized `GanttModel`.
 * Guarantees every box, label, tick, marker pill, dependency route, and legend item stays
 * strictly inside `[0, width] x [0, height]` with zero overlapping text.
 */
export const layoutGanttDiagram = (
  model: GanttModel,
  options: GanttLayoutOptions = {},
): GanttLayout => {
  const hasSections = model.sections.length > 0;
  const compact = model.compact;

  // ---- 1. Group tasks by section (preserving source order)
  interface Group {
    readonly section: GanttSection | undefined;
    readonly tasks: ReadonlyArray<GanttTask>;
  }
  const groups: Array<Group> = [];
  if (!hasSections) {
    groups.push({ section: undefined, tasks: model.tasks });
  } else {
    const unsectioned = model.tasks.filter((t) => t.section === undefined);
    if (unsectioned.length > 0) groups.push({ section: undefined, tasks: unsectioned });
    for (const sec of model.sections) {
      const members = model.tasks.filter((t) => t.section === sec.index);
      if (members.length > 0) groups.push({ section: sec, tasks: members });
    }
  }

  // ---- 2. Left rail width & per-task wrapped lines (standard mode)
  const taskLines = new Map<string, ReadonlyArray<string>>();
  const taskTagWidth = new Map<string, number>();
  let railWidth = 0;

  if (!compact) {
    let maxRowNeed = 180;
    for (const sec of model.sections) {
      const heading = sectionHeading(sec.title);
      const w = estimateTextWidth(heading, SECTION_TITLE_STYLE.size, 0.62, SECTION_TITLE_STYLE.spacing) + 28;
      maxRowNeed = Math.max(maxRowNeed, w);
    }
    for (const t of model.tasks) {
      // Wrapped at spaces to as many lines as it takes. The row grows, not the rail.
      const finalLines = wrapWords(t.label, TASK_LABEL_STYLE.maxChars);
      taskLines.set(t.id, finalLines);
      const labelW = Math.max(...finalLines.map((l) => boldTextWidth(l, TASK_LABEL_STYLE.size)));
      const subW = t.sublabel !== undefined ? estimateTextWidth(t.sublabel, TASK_SUB_STYLE.size, 0.62) : 0;
      const tagW = t.tag !== undefined ? snap4(estimateTextWidth(t.tag, TASK_TAG_STYLE.size, 0.62) + 2 * TASK_TAG_STYLE.padX) : 0;
      if (tagW > 0) taskTagWidth.set(t.id, tagW);
      const indent = t.section !== undefined ? 28 : 24;
      const rowW = indent + Math.max(labelW, subW) + (tagW > 0 ? 12 + tagW : 0) + 16;
      maxRowNeed = Math.max(maxRowNeed, rowW);
    }
    railWidth = snap4(maxRowNeed);
  } else if (hasSections) {
    let maxSec = 120;
    for (const sec of model.sections) {
      const heading = sectionHeading(sec.title);
      const w = estimateTextWidth(heading, SECTION_TITLE_STYLE.size, 0.62, SECTION_TITLE_STYLE.spacing) + 28;
      maxSec = Math.max(maxSec, w);
    }
    railWidth = snap4(maxSec);
  }

  const railX = MARGIN;
  const plotX = railX + railWidth;

  // ---- 3. Initial plot width (scaled cleanly to tick count and time domain)
  const basePlotWidth = snap4(clamp(Math.max(600, model.ticks.length * 76), 600, 1040));
  const spanMs = Math.max(1, model.domainEndMs - model.domainStartMs);

  const barTextOf = (t: GanttTask): string => (compact ? t.label : t.metaLabel);

  const measureBarText = (t: GanttTask): number => {
    const text = barTextOf(t);
    if (text === "") return 0;
    return compact
      ? boldTextWidth(text, 11)
      : estimateTextWidth(text, BAR_META_STYLE.size, 0.62);
  };

  // Tasks that have at least one outgoing dependency (so external right-side text stays clear of the elbow).
  const hasOutgoingDep = new Set(model.dependencies.map((d) => d.from));
  const textGapOf = (t: GanttTask): number => (!t.milestone && hasOutgoingDep.has(t.id) ? 14 : 8);

  // Reserve a right gutter inside the plot frame so right-side labels (e.g. milestone dates at domainEndMs)
  // never spill across or past the right border of the chart frame.
  let innerW = Math.max(80, basePlotWidth - 2 * PLOT_PAD_X);
  let rightPad = PLOT_PAD_X;
  const scaleStart = plotX + PLOT_PAD_X;
  const xOfRaw = (ms: number): number => scaleStart + ((ms - model.domainStartMs) / spanMs) * innerW;

  for (const t of model.tasks) {
    const x1 = xOfRaw(t.startMs);
    const x2 = xOfRaw(t.barEndMs);
    const barRight = t.milestone ? x1 + MILESTONE_R : Math.max(x2, x1 + 8);
    const barW = barRight - (t.milestone ? x1 - MILESTONE_R : x1);
    const textW = measureBarText(t);
    const inside = !t.milestone && textW > 0 && barW >= textW + 16;
    if (!inside && textW > 0) {
      const overhang = barRight + textGapOf(t) + textW + 16 - (scaleStart + innerW);
      if (overhang > rightPad) rightPad = snap4(overhang);
    }
  }

  let plotWidth = snap4(PLOT_PAD_X + innerW + rightPad);

  // Also ensure any single wide marker pill fits within plotWidth.
  const allRawMarkers: ReadonlyArray<{
    readonly id: string;
    readonly kind: "vert" | "today";
    readonly label: string;
    readonly critical: boolean;
    readonly atMs: number;
  }> = [
    ...model.verticalMarkers.map((v) => ({
      id: v.id,
      kind: "vert" as const,
      label: v.label,
      critical: v.critical,
      atMs: v.atMs,
    })),
    ...(model.todayMarker !== undefined
      ? [{
          id: "today",
          kind: "today" as const,
          label: model.todayMarker.label,
          critical: true,
          atMs: model.todayMarker.atMs,
        }]
      : []),
  ];

  for (const m of allRawMarkers) {
    const pillW = snap4(estimateTextWidth(m.label, MARKER_STYLE.size, 0.62) + 2 * MARKER_STYLE.padX);
    if (pillW + 16 > plotWidth) {
      plotWidth = snap4(pillW + 16);
      innerW = Math.max(80, plotWidth - PLOT_PAD_X - rightPad);
    }
  }

  const xOf = (ms: number): number => scaleStart + ((ms - model.domainStartMs) / spanMs) * innerW;
  const plotRight = plotX + plotWidth;

  // ---- 4. Top header stack: marker pills -> group headers -> axis ticks
  let cursorY = MARGIN;
  const chartTop = cursorY;

  // Pack vertical/today marker pills into non-overlapping rows above the axis.
  interface PlacedPill {
    readonly raw: (typeof allRawMarkers)[number];
    readonly x: number;
    readonly pillX: number;
    readonly pillW: number;
    readonly row: number;
  }
  const sortedMarkers = [...allRawMarkers].sort((a, b) => a.atMs - b.atMs);
  const pillRowEnds: Array<number> = [];
  const placedPills: Array<PlacedPill> = [];
  for (const m of sortedMarkers) {
    const x = xOf(m.atMs);
    const pillW = snap4(estimateTextWidth(m.label, MARKER_STYLE.size, 0.62) + 2 * MARKER_STYLE.padX);
    const pillX = clamp(Math.round(x - pillW / 2), plotX + 4, plotRight - pillW - 4);
    let row = pillRowEnds.findIndex((endX) => pillX >= endX + MARKER_PILL_GAP);
    if (row < 0) {
      row = pillRowEnds.length;
      pillRowEnds.push(pillX + pillW);
    } else {
      pillRowEnds[row] = pillX + pillW;
    }
    placedPills.push({ raw: m, x, pillX, pillW, row });
  }

  const markerRows = pillRowEnds.length;
  const markerStripH = markerRows > 0 ? markerRows * (MARKER_PILL_H + MARKER_PILL_GAP) + 4 : 0;
  const markerTopY = cursorY;
  cursorY += markerStripH;

  const headerTop = cursorY;

  // Group headers (month/year super-header)
  const hasGroupHeaders = model.groupHeaders.length > 0;
  const groupHeaderY = cursorY;
  const groupHeaders: Array<PositionedGanttGroupHeader> = [];
  if (hasGroupHeaders) {
    for (const gh of model.groupHeaders) {
      const gx1 = Math.max(plotX, xOf(gh.startMs));
      const gx2 = Math.min(plotRight, xOf(gh.endMs));
      const gw = gx2 - gx1;
      const lw = estimateTextWidth(gh.label, GROUP_STYLE.size, 0.62, GROUP_STYLE.spacing);
      const labelBox: Rect | undefined =
        gw >= lw + 12
          ? { x: gx1 + (gw - lw) / 2, y: groupHeaderY + 4, width: lw, height: 14 }
          : undefined;
      groupHeaders.push({ x: gx1, width: gw, label: gh.label, labelBox });
    }
    cursorY += GROUP_HEADER_H;
  }

  // Axis ticks (with greedy collision filtering so tick labels never overlap)
  const axisTopY = cursorY;
  const ticks: Array<PositionedGanttTick> = [];
  let lastTickLabelRight = -Infinity;
  for (const tick of model.ticks) {
    const tx = xOf(tick.atMs);
    const lw = estimateTextWidth(tick.label, TICK_STYLE.size, 0.62);
    const lx = clamp(tx - lw / 2, plotX + 6, plotRight - lw - 6);
    if (lx < lastTickLabelRight + 10) continue;
    lastTickLabelRight = lx + lw;
    ticks.push({
      atMs: tick.atMs,
      x: tx,
      label: tick.label,
      labelBox: { x: lx, y: axisTopY + 6, width: lw, height: 14 },
    });
  }
  cursorY += AXIS_HEADER_H;
  const axisY = cursorY;
  const bodyTop = cursorY;

  // ---- 5. Sections and task rows
  const positionedSections: Array<PositionedGanttSection> = [];
  const positionedTasks: Array<PositionedGanttTask> = [];
  let rowIndex = 0;

  groups.forEach((group, groupIdx) => {
    const secTop = cursorY;
    let headerBox: Rect | undefined;

    if (!compact && group.section !== undefined) {
      headerBox = { x: railX, y: cursorY, width: railWidth + plotWidth, height: SECTION_HEADER_H };
      cursorY += SECTION_HEADER_H;
    }

    if (!compact) {
      for (const task of group.tasks) {
        const lines = taskLines.get(task.id) ?? [task.label];
        const hasSub = task.sublabel !== undefined;
        const textBlockH = lines.length * TASK_LABEL_STYLE.lineHeight + (hasSub ? TASK_SUB_STYLE.lineHeight + 2 : 0);
        const rowH = snap4(Math.max(ROW_BASE_H, textBlockH + 14));
        const rowY = cursorY;
        const midY = rowY + rowH / 2;
        const rowBox: Rect = { x: railX, y: rowY, width: railWidth + plotWidth, height: rowH };

        // Left rail label placement
        const indent = task.section !== undefined ? 28 : 24;
        const labelX = railX + indent;
        const labelW = Math.max(...lines.map((l) => boldTextWidth(l, TASK_LABEL_STYLE.size)));
        const labelTop = midY - textBlockH / 2;
        const tagW = taskTagWidth.get(task.id);
        const tagBox: Rect | undefined =
          tagW !== undefined
            ? { x: plotX - 12 - tagW, y: midY - TASK_TAG_STYLE.height / 2, width: tagW, height: TASK_TAG_STYLE.height }
            : undefined;

        // Bar / milestone placement on the timeline
        const rawX1 = xOf(task.startMs);
        const rawX2 = xOf(task.barEndMs);
        const barBox: Rect = task.milestone
          ? { x: rawX1 - MILESTONE_R, y: midY - MILESTONE_R, width: MILESTONE_R * 2, height: MILESTONE_R * 2 }
          : { x: rawX1, y: midY - BAR_H / 2, width: Math.max(8, rawX2 - rawX1), height: BAR_H };
        const center: Point = { x: barBox.x + barBox.width / 2, y: midY };

        const bText = barTextOf(task);
        const bTextW = measureBarText(task);
        let barText: PositionedGanttTask["barText"];
        if (bText !== "" && bTextW > 0) {
          const inside = !task.milestone && barBox.width >= bTextW + 16;
          barText = {
            text: bText,
            inside,
            box: inside
              ? { x: barBox.x + barBox.width - bTextW - 8, y: midY - 7, width: bTextW, height: 14 }
              : { x: barBox.x + barBox.width + textGapOf(task), y: midY - 7, width: bTextW, height: 14 },
          };
        }

        const railRect: Rect = { x: labelX, y: labelTop, width: labelW, height: textBlockH };
        const partBoxes: Array<Rect> = [barBox, railRect];
        if (tagBox !== undefined) partBoxes.push(tagBox);
        if (barText !== undefined) partBoxes.push(barText.box);

        positionedTasks.push({
          task,
          row: rowIndex++,
          rowBox,
          railLabel: {
            lines,
            x: labelX,
            y: labelTop,
            width: labelW,
            height: textBlockH,
            sublabelY: hasSub ? labelTop + lines.length * TASK_LABEL_STYLE.lineHeight + 2 : undefined,
            tagBox,
          },
          barBox,
          center,
          barText,
          box: unionRects(partBoxes),
        });
        cursorY += rowH;
      }
    } else {
      // Compact mode: greedy interval packing into non-overlapping lanes within the section.
      const sorted = [...group.tasks].sort((a, b) => a.startMs - b.startMs || a.barEndMs - b.barEndMs);
      const laneEnds: Array<number> = [];
      const laneOf = new Map<string, number>();

      for (const task of sorted) {
        const rawX1 = xOf(task.startMs);
        const rawX2 = xOf(task.barEndMs);
        const left = task.milestone ? rawX1 - MILESTONE_R : rawX1;
        const barRight = task.milestone ? rawX1 + MILESTONE_R : Math.max(rawX2, rawX1 + 8);
        const barW = barRight - left;
        const textW = measureBarText(task);
        const inside = !task.milestone && textW > 0 && barW >= textW + 16;
        const totalRight = inside || textW === 0 ? barRight : barRight + textGapOf(task) + textW;

        let lane = laneEnds.findIndex((endX) => left >= endX + 16);
        if (lane < 0) {
          lane = laneEnds.length;
          laneEnds.push(totalRight);
        } else {
          laneEnds[lane] = totalRight;
        }
        laneOf.set(task.id, lane);
      }

      const laneCount = Math.max(1, laneEnds.length);
      for (const task of sorted) {
        const lane = laneOf.get(task.id)!;
        const rowY = secTop + lane * ROW_BASE_H;
        const midY = rowY + ROW_BASE_H / 2;
        const rowBox: Rect = { x: plotX, y: rowY, width: plotWidth, height: ROW_BASE_H };
        const rawX1 = xOf(task.startMs);
        const rawX2 = xOf(task.barEndMs);
        const barBox: Rect = task.milestone
          ? { x: rawX1 - MILESTONE_R, y: midY - MILESTONE_R, width: MILESTONE_R * 2, height: MILESTONE_R * 2 }
          : { x: rawX1, y: midY - BAR_H / 2, width: Math.max(8, rawX2 - rawX1), height: BAR_H };
        const center: Point = { x: barBox.x + barBox.width / 2, y: midY };

        const bText = barTextOf(task);
        const bTextW = measureBarText(task);
        let barText: PositionedGanttTask["barText"];
        if (bText !== "" && bTextW > 0) {
          const inside = !task.milestone && barBox.width >= bTextW + 16;
          barText = {
            text: bText,
            inside,
            box: inside
              ? { x: barBox.x + 8, y: midY - 7, width: bTextW, height: 14 }
              : { x: barBox.x + barBox.width + textGapOf(task), y: midY - 7, width: bTextW, height: 14 },
          };
        }

        positionedTasks.push({
          task,
          row: rowIndex + lane,
          rowBox,
          barBox,
          center,
          barText,
          box: barText !== undefined ? unionRects([barBox, barText.box]) : barBox,
        });
      }
      rowIndex += laneCount;
      cursorY = secTop + laneCount * ROW_BASE_H;
      if (group.section !== undefined) {
        headerBox = { x: railX, y: secTop, width: railWidth, height: cursorY - secTop };
      }
    }

    if (group.section !== undefined && headerBox !== undefined) {
      positionedSections.push({
        section: group.section,
        headerText: sectionHeading(group.section.title),
        headerBox,
        box: { x: railX, y: secTop, width: railWidth + plotWidth, height: cursorY - secTop },
        bandIndex: groupIdx,
      });
    }
  });

  const bodyBottom = cursorY;

  // ---- 6. Markers (dashed vertical lines across chart body, plus pill stem above header)
  const markers: Array<PositionedGanttMarker> = placedPills.map((p) => {
    const pillY = markerTopY + (markerRows - 1 - p.row) * (MARKER_PILL_H + MARKER_PILL_GAP);
    const pillBox: Rect = { x: p.pillX, y: pillY, width: p.pillW, height: MARKER_PILL_H };
    return {
      id: p.raw.id,
      kind: p.raw.kind,
      label: p.raw.label,
      critical: p.raw.critical,
      x: p.x,
      lineTopY: axisY,
      lineBottomY: bodyBottom,
      pillBox,
    };
  });

  // ---- 7. Excluded spans
  const excluded: Array<PositionedGanttExcluded> = model.excludedSpans
    .map((s) => {
      const x1 = Math.max(plotX, xOf(s.startMs));
      const x2 = Math.min(plotRight, xOf(s.endMs));
      return { x: x1, y: bodyTop, width: Math.max(0, x2 - x1), height: bodyBottom - bodyTop };
    })
    .filter((e) => e.width > 0.5);

  // ---- 8. Dependency connectors, around every bar, milestone and label in the plot
  const taskById = new Map(positionedTasks.map((pt) => [pt.task.id, pt]));
  const rowTops = [...new Set(positionedTasks.map((pt) => pt.rowBox.y))].sort((a, b) => a - b);
  const rowAt = new Map(rowTops.map((y, i) => [y, i]));
  const route = dependencyRouter(
    rowTops.map((y) => {
      const members = positionedTasks.filter((pt) => pt.rowBox.y === y);
      const { rowBox, center } = members[0]!;
      const slack = (rowBox.height - BAR_H) / 4;
      return {
        gutterAbove: center.y - BAR_H / 2 - slack,
        gutterBelow: center.y + BAR_H / 2 + slack,
        blocks: members.flatMap((pt) => [pt.barBox, ...(pt.barText !== undefined && !pt.barText.inside ? [pt.barText.box] : [])]),
      };
    }),
  );
  const routeEnd = (pt: PositionedGanttTask) => ({ row: rowAt.get(pt.rowBox.y)!, bar: pt.barBox, milestone: pt.task.milestone });
  const dependencies: Array<PositionedGanttDependency> = [];
  for (const dep of model.dependencies) {
    const from = taskById.get(dep.from);
    const to = taskById.get(dep.to);
    if (from === undefined || to === undefined) continue;
    const points = route(routeEnd(from), routeEnd(to));
    dependencies.push({ dependency: dep, points, box: pointsBox(points) });
  }

  // ---- 9. Canvas dimensions & legend
  let width = snap4(plotRight + MARGIN);
  let height = snap4(bodyBottom + MARGIN);

  // Collect legend entries for only the visual encodings actually used in this chart.
  const usedKinds = new Set(model.tasks.filter((t) => !t.milestone).map(barKindOf));
  const hasMilestone = model.tasks.some((t) => t.milestone);
  const candidateLegend: Array<readonly [GanttLegendKind, string]> = [];
  const barLegend: ReadonlyArray<readonly [GanttBarKind, string]> = [
    ["planned", "Planned"],
    ["active", "Active"],
    ["done", "Done"],
    ["critical", "Critical / focal"],
    ["active-critical", "Critical, active"],
    ["done-critical", "Critical, done"],
  ];
  candidateLegend.push(...barLegend.filter(([kind]) => usedKinds.has(kind)));
  if (hasMilestone) candidateLegend.push(["milestone", "Milestone"]);
  if (dependencies.length > 0) candidateLegend.push(["dependency", "Dependency"]);
  if (excluded.length > 0) candidateLegend.push(["excluded", "Excluded days"]);

  // With one kind there is nothing to tell apart, and no legend.
  const legendItems = candidateLegend.length > 1 ? renameLegend(candidateLegend.map(([kind, label]) => ({ kind, label })), options) : [];

  let legend: GanttLegend | undefined;
  if (options.showLegend !== false && legendItems.length > 0) {
    const separatorY = snap4(bodyBottom + 24);
    const eyebrowY = separatorY + 18;
    const minRowWidth = MARGIN * 2 + 320;
    width = Math.max(width, minRowWidth);
    const maxLineRight = width - MARGIN;
    let x = MARGIN;
    let y = separatorY + 42;
    const items: Array<GanttLegendItem> = [];
    for (const { kind, label } of legendItems) {
      const itemWidth = snap4(36 + boldTextWidth(label, 10.5) + 16);
      if (x > MARGIN && x + itemWidth - 16 > maxLineRight) {
        x = MARGIN;
        y += 32;
      }
      if (x + itemWidth - 16 > width - MARGIN) {
        width = snap4(x + itemWidth - 16 + MARGIN);
      }
      items.push({ kind, label, x, y, width: itemWidth });
      x += itemWidth;
    }
    height = snap4(y + 34);
    legend = { separatorY, eyebrowY, items };
  }

  return {
    width,
    height,
    railX,
    railWidth,
    plotX,
    plotWidth,
    chartTop,
    headerTop,
    axisY,
    bodyTop,
    bodyBottom,
    sections: positionedSections,
    tasks: positionedTasks,
    dependencies,
    ticks,
    groupHeaders,
    markers,
    excluded,
    legend,
  };
};
