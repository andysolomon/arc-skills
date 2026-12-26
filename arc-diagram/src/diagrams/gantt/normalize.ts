import { Effect } from "effect";
import { CuratedRenderUnsupportedError } from "../../errors.ts";
import type { ArcAnnotations } from "../../parser/annotations.ts";
import type { ActorRole } from "../../themes.ts";
import { safeLink } from "../shared/link.ts";
import { decodeEntities } from "../shared/text.ts";
import {
  MAX_CURATED_TASKS,
  type GanttDependency,
  type GanttModel,
  type GanttSection,
  type GanttTask,
  type GanttTaskStatus,
  type GanttTodayMarker,
  type GanttVerticalMarker,
} from "./model.ts";
import {
  buildAxis,
  computeExcludedSpans,
  formatMoment,
  parseDate,
  scheduleTasks,
  type RawScheduleTask,
} from "./schedule.ts";

interface RawMermaidGanttSection {
  readonly text?: string;
}

interface RawMermaidGanttTask {
  readonly id?: string;
  readonly text?: string;
  readonly tags?: ReadonlyArray<string>;
  readonly fields?: ReadonlyArray<string>;
  readonly start?: string;
  readonly end?: string;
  readonly prevId?: string;
  readonly section?: number;
}

interface RawMermaidGanttClick {
  readonly ids?: ReadonlyArray<string>;
  readonly href?: string;
}

interface RawMermaidGanttModel {
  readonly title?: string;
  readonly accTitle?: string;
  readonly accDescr?: string;
  readonly dateFormat?: string;
  readonly axisFormat?: string;
  readonly tickInterval?: string;
  readonly weekday?: string;
  readonly todayMarker?: string;
  readonly includes?: ReadonlyArray<string>;
  readonly excludes?: ReadonlyArray<string>;
  readonly inclusiveEndDates?: boolean;
  readonly topAxis?: boolean;
  readonly weekend?: string;
  readonly sections?: ReadonlyArray<RawMermaidGanttSection>;
  readonly tasks?: ReadonlyArray<RawMermaidGanttTask>;
  readonly clicks?: ReadonlyArray<RawMermaidGanttClick>;
}

export interface NormalizeGanttOptions {
  readonly title?: string | undefined;
  readonly eyebrow?: string | undefined;
  readonly forced?: boolean | undefined;
  readonly config?: {
    readonly displayMode?: string | undefined;
    readonly axisFormat?: string | undefined;
    readonly tickInterval?: string | undefined;
    readonly weekday?: string | undefined;
    readonly topAxis?: boolean | undefined;
  } | undefined;
}

const unsupported = (reason: string) =>
  Effect.fail(new CuratedRenderUnsupportedError({ diagramType: "gantt", reason }));

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * Turns Mermaid's parsed `gantt` model and `%% @arc` annotations into a scheduled `GanttModel`.
 * Fails with `CuratedRenderUnsupportedError` when the chart is empty, unschedulable, sets custom
 * `todayMarker` CSS styles (unless forced), or exceeds `MAX_CURATED_TASKS`.
 */
export const normalizeGanttModel = (
  rawModel: unknown,
  annotations: ArcAnnotations,
  options: NormalizeGanttOptions = {},
): Effect.Effect<GanttModel, CuratedRenderUnsupportedError> =>
  Effect.gen(function* () {
    if (rawModel === null || typeof rawModel !== "object") {
      return yield* unsupported("Mermaid returned no gantt model");
    }
    const raw = rawModel as RawMermaidGanttModel;
    const rawTasks = raw.tasks ?? [];
    if (rawTasks.length === 0) {
      return yield* unsupported("it has no tasks");
    }

    const regularRawCount = rawTasks.filter((t) => !(t.tags ?? []).includes("vert")).length;
    if (regularRawCount === 0) {
      return yield* unsupported("it has no tasks");
    }
    if (rawTasks.length > MAX_CURATED_TASKS) {
      return yield* unsupported(`it has ${rawTasks.length} tasks (curated renders up to ${MAX_CURATED_TASKS})`);
    }

    const dateFormat = (raw.dateFormat ?? "").trim() || "YYYY-MM-DD";
    const warnings: Array<string> = [];

    // Custom CSS on todayMarker (e.g. `todayMarker stroke-width:5px,stroke:#0f0`) falls back unless forced.
    const rawToday = (raw.todayMarker ?? "").trim();
    const hasCustomTodayStyle =
      rawToday !== "" &&
      rawToday.toLowerCase() !== "off" &&
      parseDate(rawToday, dateFormat, true) === undefined &&
      rawToday.includes(":");
    if (hasCustomTodayStyle && options.forced !== true) {
      return yield* unsupported(`sets its own styles (todayMarker ${rawToday})`);
    }
    if (hasCustomTodayStyle && options.forced === true) {
      warnings.push(`dropped the source's own styles (todayMarker ${rawToday})`);
    }

    // Build schedule input, preserving exact Mermaid task indices.
    const scheduleInput: ReadonlyArray<RawScheduleTask> = rawTasks.map((t, index) => ({
      index,
      id: (t.id ?? `task${index + 1}`).trim(),
      text: decodeEntities((t.text ?? "").trim()),
      tags: t.tags ?? [],
      start: t.start,
      end: t.end ?? "0d",
      prevId: t.prevId,
    }));

    const weekend: "friday" | "saturday" = raw.weekend === "friday" ? "friday" : "saturday";
    const includes = raw.includes ?? [];
    const excludes = raw.excludes ?? [];
    const scheduled = scheduleTasks({
      tasks: scheduleInput,
      dateFormat,
      includes,
      excludes,
      weekend,
      inclusiveEndDates: raw.inclusiveEndDates === true,
    });
    if (!scheduled.ok) {
      return yield* unsupported(scheduled.reason);
    }
    warnings.push(...scheduled.value.warnings);

    // Click links by task id.
    const hrefById = new Map<string, string>();
    for (const click of raw.clicks ?? []) {
      const href = click.href !== undefined ? safeLink(click.href, warnings) : undefined;
      if (href !== undefined) {
        for (const id of click.ids ?? []) hrefById.set(id, href);
      }
    }

    // Sections used by non-vert tasks, in source order.
    const rawSections = raw.sections ?? [];
    const sections: Array<GanttSection> = rawSections.map((s, i) => ({
      id: `section:${i}`,
      index: i,
      title: decodeEntities((s.text ?? "").trim()),
    }));

    // Assign unique ids when the source repeats an id.
    const seenIds = new Map<string, number>();
    const uniqueIds = scheduleInput.map((t) => {
      const n = seenIds.get(t.id) ?? 0;
      seenIds.set(t.id, n + 1);
      return n === 0 ? t.id : `${t.id}#${n + 1}`;
    });

    const focalNodes = new Set(annotations.focalNodes);
    const knownRawIds = new Set(scheduleInput.map((t) => t.id));
    for (const id of focalNodes) {
      if (!knownRawIds.has(id)) warnings.push(`focal-node "${id}" matches no task`);
    }
    for (const id of Object.keys(annotations.nodes)) {
      if (!knownRawIds.has(id)) warnings.push(`node hint "${id}" matches no task`);
    }

    const tasks: Array<GanttTask> = [];
    const verticalMarkers: Array<GanttVerticalMarker> = [];
    const taskByRawIndex = new Map<number, GanttTask>();

    for (const result of scheduled.value.tasks) {
      const rawTask = rawTasks[result.index]!;
      const schedTask = scheduleInput[result.index]!;
      const tagSet = new Set(schedTask.tags.map((t) => t.toLowerCase()));
      const id = uniqueIds[result.index]!;
      const label = schedTask.text || schedTask.id;
      const critical = tagSet.has("crit");

      if (tagSet.has("vert")) {
        verticalMarkers.push({
          id,
          label,
          atMs: result.startMs,
          critical,
        });
        continue;
      }

      const milestone = tagSet.has("milestone");
      const status: GanttTaskStatus = tagSet.has("done")
        ? "done"
        : tagSet.has("active")
          ? "active"
          : "planned";
      const hint = annotations.nodes[schedTask.id];
      const focal = critical || focalNodes.has(schedTask.id) || hint?.role === "focal";
      const role: ActorRole = hint?.role ?? (focal ? "focal" : "backend");

      const sectionIdx =
        rawTask.section !== undefined && rawTask.section >= 0 && rawTask.section < sections.length
          ? rawTask.section
          : undefined;

      const middleMs = Math.round((result.startMs + result.endMs) / 2);
      const task: GanttTask = {
        id,
        rawId: schedTask.id,
        label,
        section: sectionIdx,
        startMs: milestone ? middleMs : result.startMs,
        endMs: milestone ? middleMs : result.endMs,
        barEndMs: milestone ? middleMs : result.barEndMs,
        metaLabel: milestone ? "" : result.durationLabel,
        status,
        critical,
        milestone,
        role,
        focal,
        tag: hint?.tag,
        sublabel: hint?.sublabel,
        href: hrefById.get(schedTask.id),
      };
      tasks.push(task);
      taskByRawIndex.set(result.index, task);
    }

    if (tasks.length === 0) {
      return yield* unsupported("it has no tasks");
    }

    // Dependencies between regular tasks/milestones.
    const focalEdgeKeys = new Set(annotations.focalEdges.map((e) => `${e.from}->${e.to}`));
    const dependencies: Array<GanttDependency> = [];
    const seenDeps = new Set<string>();
    for (const result of scheduled.value.tasks) {
      const self = taskByRawIndex.get(result.index);
      if (self === undefined) continue;
      for (const dep of result.dependencies) {
        const other = taskByRawIndex.get(dep.targetIndex);
        if (other === undefined || other.id === self.id) continue;
        const fromTask = dep.kind === "after" ? other : self;
        const toTask = dep.kind === "after" ? self : other;
        const key = `${fromTask.id}->${toTask.id}`;
        if (seenDeps.has(key)) continue;
        seenDeps.add(key);
        const focal =
          focalEdgeKeys.has(`${fromTask.rawId}->${toTask.rawId}`) ||
          (fromTask.critical && toTask.critical);
        dependencies.push({
          index: dependencies.length,
          from: fromTask.id,
          to: toTask.id,
          kind: dep.kind,
          focal,
        });
      }
    }

    // Time domain: encompass all tasks, milestones, vertical markers, and explicit today marker.
    let minMs = Math.min(...tasks.map((t) => t.startMs));
    let maxMs = Math.max(...tasks.map((t) => t.barEndMs));
    for (const v of verticalMarkers) {
      minMs = Math.min(minMs, v.atMs);
      maxMs = Math.max(maxMs, v.atMs);
    }

    // Deterministic today marker: `%% @arc today: <date>` or `todayMarker <date>`.
    let todayMs: number | undefined;
    const todayRaw = annotations.today?.trim() || (rawToday !== "" && rawToday.toLowerCase() !== "off" && !hasCustomTodayStyle ? rawToday : "");
    if (todayRaw !== "") {
      const parsedToday = parseDate(todayRaw, dateFormat, true);
      if (parsedToday !== undefined) {
        todayMs = parsedToday;
        if (parsedToday >= minMs && parsedToday <= maxMs) {
          // Already inside domain.
        } else {
          // Only include if reasonably close to the chart's span, otherwise warn.
          const span = Math.max(maxMs - minMs, 86_400_000);
          if (parsedToday >= minMs - span * 0.25 && parsedToday <= maxMs + span * 0.25) {
            minMs = Math.min(minMs, parsedToday);
            maxMs = Math.max(maxMs, parsedToday);
          } else {
            warnings.push(`today marker "${todayRaw}" is outside the chart's date range`);
            todayMs = undefined;
          }
        }
      } else if (annotations.today !== undefined) {
        warnings.push(`could not parse today marker "${todayRaw}"`);
      }
    }

    // Avoid zero-span domain (e.g. a single milestone or zero-duration task).
    if (maxMs <= minMs) {
      const timeOnly = !/[YDMxX]/.test(dateFormat);
      const pad = timeOnly ? 3_600_000 : 86_400_000;
      minMs -= pad;
      maxMs += pad;
    }

    const chart = { startMs: minMs, endMs: maxMs, dateFormat };
    const todayMarker: GanttTodayMarker | undefined =
      todayMs !== undefined ? { atMs: todayMs, label: `TODAY · ${formatMoment(todayMs, chart)}` } : undefined;

    // Filter out sections that have no tasks at all.
    const usedSectionIndices = new Set(tasks.map((t) => t.section).filter((s): s is number => s !== undefined));
    const activeSections = sections
      .filter((s) => usedSectionIndices.has(s.index))
      .map((s, newIdx) => ({ oldIdx: s.index, section: { id: `section:${newIdx}`, index: newIdx, title: s.title } }));
    const sectionRemap = new Map(activeSections.map((a) => [a.oldIdx, a.section.index]));
    const finalSections = activeSections.map((a) => a.section);

    // Build ticks & excluded-day shading.
    const axis = buildAxis({
      domainStartMs: minMs,
      domainEndMs: maxMs,
      axisFormat: raw.axisFormat || options.config?.axisFormat,
      tickInterval: raw.tickInterval || options.config?.tickInterval,
      weekday: raw.weekday || options.config?.weekday,
    });
    const finalTasks = tasks.map((t) => ({
      ...t,
      section: t.section !== undefined ? sectionRemap.get(t.section) : undefined,
      metaLabel: t.milestone ? formatMoment(t.startMs, chart, axis.axisFormat) : t.metaLabel,
    }));
    const excludedSpans = computeExcludedSpans({
      domainStartMs: minMs,
      domainEndMs: maxMs,
      dateFormat,
      includes,
      excludes,
      weekend,
    });

    const sourceTitle = decodeEntities((raw.title ?? "").trim()) || decodeEntities((raw.accTitle ?? "").trim());
    const title = options.title ?? annotations.title ?? (sourceTitle || "Gantt chart");
    const eyebrow = options.eyebrow ?? annotations.eyebrow ?? "Gantt chart · Arc Diagram";
    const description =
      decodeEntities((raw.accDescr ?? "").trim()) ||
      `Gantt chart of ${count(finalTasks.length, "task", "tasks")}${finalSections.length > 0 ? ` across ${count(finalSections.length, "section", "sections")}` : ""}.`;

    return {
      title,
      eyebrow,
      description,
      dateFormat,
      axisFormat: axis.axisFormat,
      compact: options.config?.displayMode === "compact",
      topAxis: raw.topAxis === true || options.config?.topAxis === true,
      domainStartMs: minMs,
      domainEndMs: maxMs,
      sections: finalSections,
      tasks: finalTasks,
      dependencies,
      verticalMarkers,
      todayMarker,
      excludedSpans,
      ticks: axis.ticks,
      groupHeaders: axis.groupHeaders,
      warnings,
    };
  });
