/**
 * Property tests for the curated Gantt chart layout. Each property runs on Mermaid source that
 * fast-check generates, through the real Mermaid parser, scheduler/normalizer and layout.
 *
 * These sample inputs; they prove nothing. A pass means no failure in the runs below.
 * The seed is fixed so a failure reproduces. Set FC_SEED to try other inputs and FC_RUNS
 * to run more: `FC_SEED=$RANDOM FC_RUNS=2000 npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import fc from "fast-check";
import { buildGanttMxFile } from "../src/diagrams/gantt/drawio.ts";
import { layoutGanttDiagram, type GanttLayout } from "../src/diagrams/gantt/layout.ts";
import type { GanttModel } from "../src/diagrams/gantt/model.ts";
import { normalizeGanttModel, type NormalizeGanttOptions } from "../src/diagrams/gantt/normalize.ts";
import { ganttTextScene } from "../src/diagrams/gantt/text.ts";
import type { Rect } from "../src/diagrams/flowchart/layout.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";
import { displayWidth } from "../src/text/grid.ts";
import { resolveTheme } from "../src/themes.ts";
// Mermaid's own scheduler. The package exports only its plugin, so this names the file.
import { schedule } from "../node_modules/@mermaid-js/diagram-gantt/dist/schedule/schedule.js";
import { drawioCells } from "./drawio-cells.ts";
import { textProblems } from "./text-checks.ts";

const EPS = 0.01;
const contains = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x - EPS &&
  inner.y >= outer.y - EPS &&
  inner.x + inner.width <= outer.x + outer.width + EPS &&
  inner.y + inner.height <= outer.y + outer.height + EPS;
const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width - EPS &&
  b.x < a.x + a.width - EPS &&
  a.y < b.y + b.height - EPS &&
  b.y < a.y + a.height - EPS;
const describeRect = (r: Rect): string => `[${r.x.toFixed(1)}, ${r.y.toFixed(1)}, ${r.width.toFixed(1)}x${r.height.toFixed(1)}]`;
const isHorizontal = (p: { readonly x: number; readonly y: number }, q: { readonly x: number; readonly y: number }): boolean =>
  Math.abs(p.y - q.y) <= EPS;
const isVertical = (p: { readonly x: number; readonly y: number }, q: { readonly x: number; readonly y: number }): boolean =>
  Math.abs(p.x - q.x) <= EPS;

const RUNS = Number(process.env["FC_RUNS"] ?? 1000);
const SEED = Number(process.env["FC_SEED"] ?? 20261225);
const params = { numRuns: RUNS, seed: SEED, includeErrorInReport: true };
const THEME = await Effect.runPromise(resolveTheme("arc", "light"));

// ---------------------------------------------------------------- generator

const labelWord = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom("API", "Schema", "Dashboard", "Audit", "Launch", "Design review", "Rollout", "Cache sync") },
  { weight: 1, arbitrary: fc.integer({ min: 14, max: 38 }).map((n) => "w".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 10 }).map((n) => "計画".repeat(n)) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 10 }).map((n) => "этап".repeat(n)) },
);
const labelText = fc.array(labelWord, { minLength: 1, maxLength: 3 }).map((ws) => ws.join(" "));

interface GenTask {
  readonly label: string;
  readonly section: number;
  readonly status: "" | "done" | "active";
  readonly crit: boolean;
  readonly milestone: boolean;
  readonly offsetDays: number;
  readonly durationDays: number;
  readonly endKind: "duration" | "date" | "until";
  readonly afterPrev: boolean;
  readonly afterExtra: number | null;
  readonly tag: string | null;
  readonly sub: string | null;
}

interface GenGantt {
  readonly compact: boolean;
  readonly axisFormat: string;
  readonly excludeWeekends: boolean;
  readonly weekendFriday: boolean;
  readonly inclusiveEndDates: boolean;
  readonly showLegend: boolean;
  readonly todayOffset: number | null;
  readonly sections: ReadonlyArray<string>;
  readonly tasks: ReadonlyArray<GenTask>;
  readonly verts: ReadonlyArray<{ readonly label: string; readonly offsetDays: number; readonly crit: boolean }>;
}

const genGantt: fc.Arbitrary<GenGantt> = fc
  .record({
    compact: fc.boolean(),
    axisFormat: fc.constantFrom("%b %d", "%Y-%m-%d", "%A %d %B %Y"),
    excludeWeekends: fc.boolean(),
    weekendFriday: fc.boolean(),
    inclusiveEndDates: fc.boolean(),
    showLegend: fc.boolean(),
    todayOffset: fc.option(fc.integer({ min: 0, max: 35 })),
    sections: fc.array(labelText, { minLength: 0, maxLength: 4 }),
    taskCount: fc.integer({ min: 1, max: 16 }),
    verts: fc.array(
      fc.record({
        label: labelWord,
        offsetDays: fc.integer({ min: 0, max: 35 }),
        crit: fc.boolean(),
      }),
      { minLength: 0, maxLength: 3 },
    ),
  })
  .chain(({ compact, axisFormat, excludeWeekends, weekendFriday, inclusiveEndDates, showLegend, todayOffset, sections, taskCount, verts }) =>
    fc
      .array(
        fc.record({
          label: labelText,
          section: fc.nat(Math.max(0, sections.length - 1)),
          status: fc.constantFrom("" as const, "done" as const, "active" as const),
          crit: fc.boolean(),
          milestone: fc.boolean(),
          offsetDays: fc.integer({ min: 0, max: 25 }),
          durationDays: fc.integer({ min: 1, max: 14 }),
          endKind: fc.constantFrom("duration" as const, "duration" as const, "duration" as const, "date" as const, "until" as const),
          afterPrev: fc.boolean(),
          afterExtra: fc.option(fc.nat(15)),
          tag: fc.option(fc.constantFrom("API", "WEB", "OPS", "SEC")),
          sub: fc.option(fc.constantFrom("2 devs", "core", "v2")),
        }),
        { minLength: taskCount, maxLength: taskCount },
      )
      .map((tasks) => ({ compact, axisFormat, excludeWeekends, weekendFriday, inclusiveEndDates, showLegend, todayOffset, sections, tasks, verts })),
  );

const isoDay = (offsetDays: number): string => {
  const d = new Date(Date.UTC(2026, 3, 1) + offsetDays * 86_400_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const toMermaid = (g: GenGantt): string => {
  const lines: Array<string> = [];
  if (g.compact) {
    lines.push("---", "displayMode: compact", "---");
  }
  lines.push("gantt");
  lines.push("  dateFormat YYYY-MM-DD");
  lines.push(`  axisFormat ${g.axisFormat}`);
  if (g.weekendFriday) lines.push("  weekend friday");
  if (g.excludeWeekends) lines.push("  excludes weekends");
  if (g.inclusiveEndDates) lines.push("  inclusiveEndDates");
  if (g.todayOffset !== null) lines.push(`  %% @arc today: ${isoDay(g.todayOffset)}`);
  g.tasks.forEach((t, i) => {
    const parts: Array<string> = [];
    if (t.tag !== null) parts.push(`tag=${t.tag}`);
    if (t.sub !== null) parts.push(`sub="${t.sub}"`);
    if (parts.length > 0) lines.push(`  %% @arc node t${i} ${parts.join(" ")}`);
  });

  // Group tasks by section so each section block appears cleanly once.
  const buckets: Array<{ readonly title?: string; readonly items: Array<{ readonly task: GenTask; readonly idx: number }> }> =
    g.sections.length === 0
      ? [{ items: g.tasks.map((task, idx) => ({ task, idx })) }]
      : g.sections.map((title, secIdx) => ({
          title,
          items: g.tasks
            .map((task, idx) => ({ task, idx }))
            .filter((item) => item.task.section === secIdx),
        }));

  const declared: Array<number> = [];
  for (const bucket of buckets) {
    if (bucket.items.length === 0) continue;
    if (bucket.title !== undefined) lines.push(`  section ${bucket.title}`);
    for (const { task, idx } of bucket.items) {
      const tags: Array<string> = [];
      if (task.crit) tags.push("crit");
      if (task.milestone) tags.push("milestone");
      else if (task.status !== "") tags.push(task.status);
      const prefix = tags.length > 0 ? `${tags.join(", ")}, ` : "";
      let startSpec: string;
      if (task.afterPrev && declared.length > 0) {
        const deps = new Set<number>([declared.at(-1)!]);
        if (task.afterExtra !== null && declared.length > 1) {
          deps.add(declared[task.afterExtra % declared.length]!);
        }
        startSpec = `after ${[...deps].map((d) => `t${d}`).join(" ")}`;
      } else {
        startSpec = isoDay(task.offsetDays);
      }
      const dur = task.milestone
        ? `${task.durationDays % 4}d`
        : task.endKind === "date" && !task.afterPrev
          ? isoDay(task.offsetDays + task.durationDays)
          : task.endKind === "until" && !task.afterPrev && declared.length > 0
            ? `until t${declared.at(-1)!}`
            : `${task.durationDays}d`;
      // Prefix task label with "Step" so random words never collide with Mermaid directives like `click`/`section`/`title`.
      lines.push(`  Step ${task.label} :${prefix}t${idx}, ${startSpec}, ${dur}`);
      declared.push(idx);
    }
  }
  g.verts.forEach((v, i) => {
    const tags = v.crit ? "crit, vert, " : "vert, ";
    lines.push(`  Mark ${v.label} :${tags}v${i}, ${isoDay(v.offsetDays)}, 0d`);
  });
  return lines.join("\n");
};

const build = async (source: string, showLegend = true): Promise<{ readonly model: GanttModel; readonly layout: GanttLayout }> => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  const ganttConfig = (prepared.prepared.config as { readonly gantt?: NormalizeGanttOptions["config"] }).gantt;
  const model = await Effect.runPromise(
    normalizeGanttModel(prepared.model, prepared.annotations, { config: ganttConfig }),
  );
  const layout = layoutGanttDiagram(model, { showLegend });
  return { model, layout };
};

/** All elements of a laid-out Gantt chart that must lie inside the canvas. */
const checkCanvas = (layout: GanttLayout, source: string): void => {
  const canvas: Rect = { x: 0, y: 0, width: layout.width, height: layout.height };
  const frame: Rect = {
    x: layout.railX,
    y: layout.headerTop,
    width: layout.railWidth + layout.plotWidth,
    height: layout.bodyBottom - layout.headerTop,
  };
  const mustHold = (what: string, rect: Rect) => {
    assert.ok(
      contains(canvas, rect),
      `${what} ${describeRect(rect)} is outside canvas ${layout.width}x${layout.height}\n${source}`,
    );
  };
  mustHold("chart frame", frame);

  for (const s of layout.sections) {
    mustHold(`section ${s.section.id}`, s.box);
    mustHold(`section header ${s.section.id}`, s.headerBox);
  }
  for (const tick of layout.ticks) {
    mustHold(`tick "${tick.label}"`, tick.labelBox);
    assert.ok(contains(frame, tick.labelBox), `tick "${tick.label}" ${describeRect(tick.labelBox)} spills outside chart frame ${describeRect(frame)}\n${source}`);
  }
  for (const gh of layout.groupHeaders) {
    if (gh.labelBox !== undefined) mustHold(`group header "${gh.label}"`, gh.labelBox);
  }
  for (const m of layout.markers) {
    mustHold(`marker pill "${m.label}"`, m.pillBox);
    assert.ok(
      m.x >= 0 && m.x <= layout.width && m.lineTopY >= 0 && m.lineBottomY <= layout.height,
      `marker line "${m.label}" off canvas\n${source}`,
    );
  }
  for (const ex of layout.excluded) {
    mustHold("excluded span", ex);
  }
  for (const pt of layout.tasks) {
    mustHold(`task bar ${pt.task.id}`, pt.barBox);
    mustHold(`task box ${pt.task.id}`, pt.box);
    if (pt.barText !== undefined) {
      mustHold(`task bar text ${pt.task.id}`, pt.barText.box);
      assert.ok(
        contains(frame, pt.barText.box),
        `task bar text ${pt.task.id} ${describeRect(pt.barText.box)} spills outside chart frame ${describeRect(frame)}\n${source}`,
      );
    }
    if (pt.railLabel !== undefined) {
      mustHold(`task rail label ${pt.task.id}`, {
        x: pt.railLabel.x,
        y: pt.railLabel.y,
        width: pt.railLabel.width,
        height: pt.railLabel.height,
      });
      if (pt.railLabel.tagBox !== undefined) mustHold(`task tag ${pt.task.id}`, pt.railLabel.tagBox);
    }
  }
  for (const dep of layout.dependencies) {
    mustHold(`dependency ${dep.dependency.from}->${dep.dependency.to}`, dep.box);
    for (const p of dep.points) {
      assert.ok(
        p.x >= 0 && p.x <= layout.width && p.y >= 0 && p.y <= layout.height,
        `dependency point (${p.x}, ${p.y}) off canvas\n${source}`,
      );
    }
  }
  if (layout.legend !== undefined) {
    assert.ok(layout.legend.separatorY >= 0 && layout.legend.separatorY <= layout.height);
    for (const item of layout.legend.items) {
      mustHold(`legend "${item.label}"`, { x: item.x, y: item.y - 8, width: item.width - 16, height: 18 });
    }
  }
};

// ---------------------------------------------------------------- properties

describe("gantt chart layout properties (fast-check)", () => {
  it("draws nothing off the canvas", async () => {
    await fc.assert(
      fc.asyncProperty(genGantt, async (g) => {
        const source = toMermaid(g);
        const { layout } = await build(source, g.showLegend);
        checkCanvas(layout, source);
      }),
      params,
    );
  });

  // Regression example: milestone at domainEndMs with a wide date label must stay inside the chart frame and canvas.
  it("draws nothing off the canvas: milestone at the right end of the timeline", async () => {
    const source = `gantt
      %% @arc today: 2026-04-05
      dateFormat YYYY-MM-DD
      axisFormat %B %d, %Y
      section Release
      Final prep :a1, 2026-04-01, 4d
      General availability launch :crit, milestone, m1, after a1, 0d`;
    const { layout } = await build(source, true);
    checkCanvas(layout, source);
  });

  it("keeps bars, ticks, marker pills, and rail labels from overlapping", async () => {
    await fc.assert(
      fc.asyncProperty(genGantt, async (g) => {
        const source = toMermaid(g);
        const { layout } = await build(source, g.showLegend);

        // No two task bars/milestones overlap
        for (let i = 0; i < layout.tasks.length; i += 1) {
          for (let j = i + 1; j < layout.tasks.length; j += 1) {
            const a = layout.tasks[i]!;
            const b = layout.tasks[j]!;
            assert.ok(
              !overlaps(a.barBox, b.barBox),
              `bars ${a.task.id} and ${b.task.id} overlap\n${source}`,
            );
            // On the same row (compact mode), bar + barText footprints must not overlap either.
            if (a.row === b.row) {
              assert.ok(
                !overlaps(a.box, b.box),
                `same-row tasks ${a.task.id} and ${b.task.id} overlap\n${source}`,
              );
            }
          }
        }

        // No two tick labels overlap
        for (let i = 0; i < layout.ticks.length; i += 1) {
          for (let j = i + 1; j < layout.ticks.length; j += 1) {
            assert.ok(
              !overlaps(layout.ticks[i]!.labelBox, layout.ticks[j]!.labelBox),
              `ticks "${layout.ticks[i]!.label}" and "${layout.ticks[j]!.label}" overlap\n${source}`,
            );
          }
        }

        // No two marker pills overlap
        for (let i = 0; i < layout.markers.length; i += 1) {
          for (let j = i + 1; j < layout.markers.length; j += 1) {
            assert.ok(
              !overlaps(layout.markers[i]!.pillBox, layout.markers[j]!.pillBox),
              `markers "${layout.markers[i]!.label}" and "${layout.markers[j]!.label}" overlap\n${source}`,
            );
          }
        }
      }),
      { ...params, numRuns: Math.ceil(RUNS / 4) },
    );
  });

  it("routes every dependency orthogonally between its tasks and preserves time order", async () => {
    await fc.assert(
      fc.asyncProperty(genGantt, async (g) => {
        const source = toMermaid(g);
        const { layout } = await build(source, g.showLegend);
        const byId = new Map(layout.tasks.map((pt) => [pt.task.id, pt]));

        // Horizontal scale preserves start time order
        for (let i = 0; i < layout.tasks.length; i += 1) {
          for (let j = i + 1; j < layout.tasks.length; j += 1) {
            const a = layout.tasks[i]!;
            const b = layout.tasks[j]!;
            const ax = a.task.milestone ? a.center.x : a.barBox.x;
            const bx = b.task.milestone ? b.center.x : b.barBox.x;
            if (a.task.startMs < b.task.startMs) {
              assert.ok(ax <= bx + 0.01, `${a.task.id} starts before ${b.task.id} in time but not x`);
            }
          }
        }

        for (const dep of layout.dependencies) {
          const from = byId.get(dep.dependency.from)!;
          const to = byId.get(dep.dependency.to)!;
          assert.ok(dep.points.length >= 2);
          for (let i = 1; i < dep.points.length; i += 1) {
            const p = dep.points[i - 1]!;
            const q = dep.points[i]!;
            assert.ok(
              isHorizontal(p, q) || isVertical(p, q),
              `slanted segment on ${dep.dependency.from}->${dep.dependency.to}\n${source}`,
            );
          }
          const last = dep.points.at(-1)!;
          assert.ok(Math.abs(last.x - to.barBox.x) <= 0.5 && Math.abs(last.y - to.center.y) <= 0.5);
          const first = dep.points[0]!;
          assert.ok(
            first.x >= from.barBox.x - 0.5 &&
              first.x <= from.barBox.x + from.barBox.width + 0.5 &&
              first.y >= from.barBox.y - 0.5 &&
              first.y <= from.barBox.y + from.barBox.height + 0.5,
          );
        }
      }),
      { ...params, numRuns: Math.ceil(RUNS / 4) },
    );
  });

  it("runs no dependency through a label, or through a bar it does not join", async () => {
    await fc.assert(
      fc.asyncProperty(genGantt, async (g) => {
        const source = toMermaid(g);
        const { layout } = await build(source, g.showLegend);
        for (const { dependency: d, points } of layout.dependencies) {
          points.slice(1).forEach((q, i) => {
            const p = points[i]!;
            const run: Rect = { x: Math.min(p.x, q.x) - 1, y: Math.min(p.y, q.y) - 1, width: Math.abs(p.x - q.x) + 2, height: Math.abs(p.y - q.y) + 2 };
            for (const pt of layout.tasks) {
              const what = `${d.from}->${d.to} crosses`;
              if (pt.barText !== undefined && !pt.barText.inside) assert.ok(!overlaps(run, pt.barText.box), `${what} the label of ${pt.task.id}\n${source}`);
              // It may touch the edge of the two bars it joins, and no more.
              const joined = pt.task.id === d.from || pt.task.id === d.to;
              const r = pt.barBox;
              const box = joined ? { x: r.x + 1.5, y: r.y + 1.5, width: r.width - 3, height: r.height - 3 } : r;
              assert.ok(!overlaps(run, box), `${what} the bar of ${pt.task.id}\n${source}`);
            }
          });
        }
      }),
      params,
    );
  });

  it("schedules tasks when Mermaid does", async () => {
    // Mermaid works in the machine's time zone, and arc-diagram in UTC: the clock should read the same.
    const clock = (ms: number): number => {
      const d = new Date(ms);
      return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
    };
    const compared = { until: 0, other: 0 };
    await fc.assert(
      fc.asyncProperty(genGantt, async (g) => {
        const source = toMermaid(g);
        const prepared = await Effect.runPromise(prepareMermaid(source));
        const { model } = await build(source);
        const theirs = new Map(schedule(prepared.model as Parameters<typeof schedule>[0], { now: 0 }).tasks.map((t) => [t.task.id, t]));
        // Two documented differences: an `until` end is never pushed past excluded days, and a task that
        // ends before it starts has no length. Those tasks are skipped, and so are the ones that follow them.
        const differs = new Set<string>();
        for (let grown = -1; grown < differs.size; ) {
          grown = differs.size;
          for (const { task, start, end } of theirs.values()) {
            const until = /^until\s/i.test(task.end.trim());
            const refs = `${task.start ?? `after ${task.prevId}`} ${until ? task.end : ""}`.split(/\s+/);
            if ((until && g.excludeWeekends) || end! < start! || refs.some((id) => differs.has(id))) differs.add(task.id);
          }
        }
        for (const t of model.tasks) {
          const m = theirs.get(t.rawId)!;
          if (differs.has(t.rawId)) continue;
          compared[/^until\s/i.test(m.task.end.trim()) ? "until" : "other"] += 1;
          const [start, end, drawn] = [clock(m.start!), clock(m.end!), clock(m.renderEnd ?? m.end!)];
          const want = t.milestone ? [(start + end) / 2, (start + end) / 2, (start + end) / 2] : [start, end, drawn];
          assert.deepEqual([t.startMs, t.endMs, t.barEndMs], want, `${t.id}\n${source}`);
        }
      }),
      { ...params, numRuns: Math.ceil(RUNS / 4) },
    );
    assert.ok(compared.until > 0 && compared.other > compared.until, JSON.stringify(compared));
  });

  it("exports every task, section and dependency to draw.io with solid colors", async () => {
    await fc.assert(
      fc.asyncProperty(genGantt, async (g) => {
        const source = toMermaid(g);
        const { model, layout } = await build(source, g.showLegend);
        const xml = buildGanttMxFile(model, layout, THEME);
        assert.doesNotMatch(xml, /rgba?\(/);
        const cells = drawioCells(xml);
        const edges = [...cells.values()].filter((c) => c.kind === "edge");
        assert.equal(edges.length, layout.dependencies.length);
        for (const e of edges) {
          assert.ok(cells.has(e.source!) && cells.has(e.target!));
        }
      }),
      { ...params, numRuns: Math.ceil(RUNS / 10) },
    );
  });

  it("writes every section, task and tick cleanly in characters without collisions", async () => {
    await fc.assert(
      fc.asyncProperty(genGantt, async (g) => {
        const source = toMermaid(g);
        const { model, layout } = await build(source, g.showLegend);
        const expected = [
          ...layout.sections.map((s) => s.headerText),
          ...layout.tasks.flatMap((pt) => pt.railLabel?.lines ?? [pt.task.label]),
          ...layout.ticks.map((t) => t.label),
        ];
        const scene = ganttTextScene(model, layout, THEME);
        assert.deepEqual(textProblems(scene, expected), []);

        // Each date stands over the column that bars starting then start in.
        const dates = [...layout.ticks.map((t) => [t.label, t.x] as const), ...layout.markers.map((m) => [`[${m.label}]`, m.x] as const)];
        for (const [text, x] of dates) {
          const column = scene["xs"].at(x);
          const near = scene.written.filter((w) => w.text === text).map((w) => Math.abs(w.col + displayWidth(text) / 2 - column));
          assert.ok(Math.min(...near) <= 1, `"${text}" is ${Math.min(...near)} columns from its date\n${source}`);
        }
      }),
      { ...params, numRuns: Math.ceil(RUNS / 10) },
    );
  });

  it("gives the same layout for the same source", async () => {
    await fc.assert(
      fc.asyncProperty(genGantt, async (g) => {
        const source = toMermaid(g);
        const [a, b] = await Promise.all([build(source, g.showLegend), build(source, g.showLegend)]);
        assert.deepEqual(a.layout, b.layout);
      }),
      { ...params, numRuns: Math.ceil(RUNS / 10) },
    );
  });

  it("handles maximum-scale 60-task charts cleanly in standard and compact modes", async () => {
    const standard60 = [
      "gantt",
      "  dateFormat YYYY-MM-DD",
      "  excludes weekends",
      ...Array.from(
        { length: 60 },
        (_, i) =>
          `${i % 10 === 0 ? `  section Phase ${i / 10 + 1}\n` : ""}  Task ${i} :${i % 7 === 0 ? "crit, " : ""}${i % 5 === 0 ? "active, " : ""}t${i}, ${i === 0 ? "2026-04-01" : `after t${Math.max(0, i - ((i % 3) + 1))}`}, ${(i % 5) + 1}d`,
      ),
    ].join("\n");
    const compact60 = [
      "---",
      "displayMode: compact",
      "---",
      "gantt",
      "  dateFormat YYYY-MM-DD",
      ...Array.from(
        { length: 60 },
        (_, i) =>
          `${i % 12 === 0 ? `  section S${i / 12 + 1}\n` : ""}  T${i} :t${i}, 2026-04-${String((i % 20) + 1).padStart(2, "0")}, ${(i % 4) + 1}d`,
      ),
    ].join("\n");

    for (const source of [standard60, compact60]) {
      const { model, layout } = await build(source, true);
      assert.equal(layout.tasks.length, 60);
      checkCanvas(layout, source);
      for (let i = 0; i < layout.tasks.length; i += 1) {
        for (let j = i + 1; j < layout.tasks.length; j += 1) {
          assert.ok(!overlaps(layout.tasks[i]!.barBox, layout.tasks[j]!.barBox));
          if (layout.tasks[i]!.row === layout.tasks[j]!.row) {
            assert.ok(!overlaps(layout.tasks[i]!.box, layout.tasks[j]!.box));
          }
        }
      }
      for (const { dependency: d, points } of layout.dependencies) {
        points.slice(1).forEach((q, i) => {
          const p = points[i]!;
          const run: Rect = { x: Math.min(p.x, q.x) - 1, y: Math.min(p.y, q.y) - 1, width: Math.abs(p.x - q.x) + 2, height: Math.abs(p.y - q.y) + 2 };
          for (const pt of layout.tasks) {
            if (pt.barText !== undefined && !pt.barText.inside) assert.ok(!overlaps(run, pt.barText.box));
            const joined = pt.task.id === d.from || pt.task.id === d.to;
            const r = pt.barBox;
            const box = joined ? { x: r.x + 1.5, y: r.y + 1.5, width: r.width - 3, height: r.height - 3 } : r;
            assert.ok(!overlaps(run, box));
          }
        });
      }
      const expected = [
        ...layout.sections.map((s) => s.headerText),
        ...layout.tasks.flatMap((pt) => pt.railLabel?.lines ?? [pt.task.label]),
        ...layout.ticks.map((t) => t.label),
      ];
      assert.deepEqual(textProblems(ganttTextScene(model, layout, THEME), expected), []);
      const xml = buildGanttMxFile(model, layout, THEME);
      assert.doesNotMatch(xml, /rgba?\(/);
      const cells = drawioCells(xml);
      assert.equal([...cells.values()].filter((c) => c.kind === "edge").length, layout.dependencies.length);
    }
  });
});
