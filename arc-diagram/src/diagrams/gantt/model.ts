import type { ActorRole } from "../../themes.ts";

/** Largest task count drawn curated; larger charts fall back to Mermaid. */
export const MAX_CURATED_TASKS = 60;

export type GanttTaskStatus = "planned" | "active" | "done";

export interface GanttSection {
  readonly id: string;
  readonly index: number;
  readonly title: string;
}

export interface GanttTask {
  /** Stable id from the source (or Mermaid's generated `taskN` id), made unique if duplicated. */
  readonly id: string;
  /** Original Mermaid id for dependency lookup and click targeting. */
  readonly rawId: string;
  readonly label: string;
  /** Index into `GanttModel.sections`, or `undefined` when the chart has no section for this task. */
  readonly section: number | undefined;
  /** A milestone starts and ends at the middle of its span, where Mermaid draws it. */
  readonly startMs: number;
  /** When the task ends for the tasks that follow it. */
  readonly endMs: number;
  /** Where the bar ends: `endMs`, less any excluded days the task would end on. */
  readonly barEndMs: number;
  /** The duration as written, the working time up to a fixed end, or a milestone's date. */
  readonly metaLabel: string;
  readonly status: GanttTaskStatus;
  readonly critical: boolean;
  readonly milestone: boolean;
  /** Visual role from `%% @arc`, or `focal` when accented by `%% @arc focal-node` or `crit`. */
  readonly role: ActorRole;
  readonly focal: boolean;
  readonly tag?: string | undefined;
  readonly sublabel?: string | undefined;
  readonly href?: string | undefined;
}

export interface GanttDependency {
  readonly index: number;
  readonly from: string;
  readonly to: string;
  readonly kind: "after" | "until";
  readonly focal: boolean;
}

export interface GanttVerticalMarker {
  readonly id: string;
  readonly label: string;
  readonly atMs: number;
  readonly critical: boolean;
}

export interface GanttTodayMarker {
  readonly atMs: number;
  readonly label: string;
}

export interface GanttExcludedSpan {
  readonly startMs: number;
  readonly endMs: number;
}

export interface GanttTick {
  readonly atMs: number;
  readonly label: string;
}

export interface GanttGroupHeader {
  readonly startMs: number;
  readonly endMs: number;
  readonly label: string;
}

export interface GanttModel {
  readonly title: string;
  readonly eyebrow: string;
  readonly description: string;
  readonly dateFormat: string;
  readonly axisFormat: string;
  readonly compact: boolean;
  readonly topAxis: boolean;
  readonly domainStartMs: number;
  readonly domainEndMs: number;
  readonly sections: ReadonlyArray<GanttSection>;
  readonly tasks: ReadonlyArray<GanttTask>;
  readonly dependencies: ReadonlyArray<GanttDependency>;
  readonly verticalMarkers: ReadonlyArray<GanttVerticalMarker>;
  readonly todayMarker?: GanttTodayMarker | undefined;
  readonly excludedSpans: ReadonlyArray<GanttExcludedSpan>;
  readonly ticks: ReadonlyArray<GanttTick>;
  readonly groupHeaders: ReadonlyArray<GanttGroupHeader>;
  readonly warnings: ReadonlyArray<string>;
}
