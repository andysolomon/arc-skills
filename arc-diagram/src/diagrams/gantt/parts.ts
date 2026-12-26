import { boxOf, selectorOf, type DiagramParts } from "../shared/parts.ts";
import { BAR_RADIUS, type GanttLayout } from "./layout.ts";

/**
 * Every section, task bar/milestone, and dependency arrow of a laid-out Gantt chart, with its
 * bounding box and CSS selector in the SVG.
 */
export const ganttParts = (layout: GanttLayout): DiagramParts => {
  const sectionByIdx = new Map(layout.sections.map((s) => [s.section.index, s.section.id]));
  return {
    layout: "graph",
    nodes: [
      ...layout.sections.map((s) => ({
        id: s.section.id,
        label: s.section.title,
        kind: "group" as const,
        box: boxOf(s.box),
        radius: 0,
        selector: selectorOf(s.section.id, "data-gantt-section-id"),
      })),
      ...layout.tasks.map((pt) => {
        const parent =
          pt.task.section !== undefined ? sectionByIdx.get(pt.task.section) : undefined;
        return {
          id: pt.task.id,
          label: pt.task.label,
          kind: "node" as const,
          ...(parent !== undefined ? { parent } : {}),
          box: boxOf(pt.barBox),
          radius: pt.task.milestone ? 0 : BAR_RADIUS,
          selector: selectorOf(pt.task.id, "data-gantt-task-id"),
        };
      }),
    ],
    edges: layout.dependencies.map((d) => ({
      index: d.dependency.index,
      from: d.dependency.from,
      to: d.dependency.to,
      box: boxOf(d.box),
      selector: selectorOf(d.dependency.index, "data-gantt-dep-index"),
    })),
  };
};
