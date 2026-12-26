import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Effect } from "effect";
import { layoutGanttDiagram } from "../src/diagrams/gantt/layout.ts";
import { normalizeGanttModel, type NormalizeGanttOptions } from "../src/diagrams/gantt/normalize.ts";
import { prepareMermaid } from "../src/parser/mermaid.ts";

const normalize = async (source: string, options: NormalizeGanttOptions = {}) => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  assert.equal(prepared.diagramType, "gantt");
  const ganttConfig = (prepared.prepared.config as { readonly gantt?: NormalizeGanttOptions["config"] }).gantt;
  return Effect.runPromise(
    normalizeGanttModel(prepared.model, prepared.annotations, { config: ganttConfig, ...options }),
  );
};

const fallbackReason = async (source: string, options: NormalizeGanttOptions = {}): Promise<string> => {
  const prepared = await Effect.runPromise(prepareMermaid(source));
  const ganttConfig = (prepared.prepared.config as { readonly gantt?: NormalizeGanttOptions["config"] }).gantt;
  const err = await Effect.runPromise(
    Effect.flip(normalizeGanttModel(prepared.model, prepared.annotations, { config: ganttConfig, ...options })),
  );
  return err.reason;
};

describe("gantt diagram normalization", () => {
  it("schedules tasks, sections, tags, dependencies, milestones and vertical markers", async () => {
    const model = await normalize(`gantt
      title Launch roadmap
      dateFormat YYYY-MM-DD
      axisFormat %b %d
      section Discovery
      User interviews :done, d1, 2026-04-01, 3d
      Design sign-off :milestone, m1, after d1, 0d
      section Build
      API :crit, active, b1, after m1, 5d
      Freeze :vert, v1, 2026-04-08, 0d
      QA :b2, after b1, 2d
    `);

    assert.equal(model.title, "Launch roadmap");
    assert.deepEqual(model.sections.map((s) => s.title), ["Discovery", "Build"]);
    assert.equal(model.tasks.length, 4);
    assert.equal(model.verticalMarkers.length, 1);
    assert.equal(model.verticalMarkers[0]!.label, "Freeze");
    assert.equal(model.tasks[0]!.status, "done");
    assert.equal(model.tasks[1]!.milestone, true);
    assert.equal(model.tasks[2]!.critical, true);
    assert.equal(model.tasks[2]!.status, "active");
    assert.equal(model.tasks[2]!.focal, true);
    assert.deepEqual(
      model.dependencies.map((d) => `${d.from}->${d.to}`),
      ["d1->m1", "m1->b1", "b1->b2"],
    );
  });

  it("handles excludes weekends, includes override, and inclusiveEndDates", async () => {
    const model = await normalize(`gantt
      dateFormat YYYY-MM-DD
      excludes weekends 2026-04-06
      includes 2026-04-05
      inclusiveEndDates
      Start Fri :t1, 2026-04-03, 2d
      Fixed end :t2, 2026-04-01, 2026-04-03
    `);

    // 2026-04-03 (Fri) + 2d -> Apr 05. Apr 04 (Sat) is excluded; Apr 05 (Sun) is included; Apr 06 is excluded.
    // Checking days (Apr 04..end): Apr 04 excluded (+1d -> Apr 06), Apr 05 included, Apr 06 excluded (+1d -> Apr 07), Apr 07 ok.
    assert.equal(model.tasks[0]!.startMs, Date.UTC(2026, 3, 3));
    assert.equal(model.tasks[0]!.endMs, Date.UTC(2026, 3, 7));
    // inclusiveEndDates adds 1 day to explicit end dates (Apr 03 -> Apr 04)
    assert.equal(model.tasks[1]!.endMs, Date.UTC(2026, 3, 4));
    assert.ok(model.excludedSpans.length > 0);
  });

  it("resolves multi-target after, forward until references, and implicit previous-task chaining", async () => {
    const model = await normalize(`gantt
      dateFormat YYYY-MM-DD
      Task A :a, 2026-05-01, 3d
      Task B :b, 2026-05-01, 6d
      Prep   :p, 2026-05-02, until c
      Task C :c, after a b, 2d
      Follow :3d
    `);

    const byId = new Map(model.tasks.map((t) => [t.id, t]));
    assert.equal(byId.get("c")!.startMs, Date.UTC(2026, 4, 7));
    assert.equal(byId.get("p")!.endMs, Date.UTC(2026, 4, 7));
    const follow = model.tasks.at(-1)!;
    assert.equal(follow.startMs, byId.get("c")!.endMs);
    assert.equal(follow.endMs, Date.UTC(2026, 4, 12));
    assert.deepEqual(
      model.dependencies.map((d) => `${d.from}->${d.to} (${d.kind})`),
      ["p->c (until)", "a->c (after)", "b->c (after)"],
    );
  });

  it("supports time-of-day dateFormat, hour/minute durations, tickInterval, and compact mode", async () => {
    const model = await normalize(`---
displayMode: compact
---
gantt
      dateFormat YYYY-MM-DD HH:mm
      axisFormat %H:%M
      tickInterval 2hour
      Boot :s1, 2026-06-01 08:00, 90m
      Warm :s2, after s1, 2h
      Serve :s3, after s2, 3h
    `);

    assert.equal(model.compact, true);
    assert.equal(model.tasks[0]!.metaLabel, "90m");
    assert.equal(model.tasks[1]!.metaLabel, "2h");
    assert.ok(model.ticks.length >= 3);
    assert.equal(model.ticks[0]!.label, "08:00");
  });

  it("labels a task with the duration as written, and a fixed end with its working days", async () => {
    const model = await normalize(`gantt
      dateFormat YYYY-MM-DD
      excludes weekends
      Across a weekend :a, 2026-04-09, 4d
      Monday to Friday :b, 2026-04-06, 5d
      Next :c, after b, 1w
      Fixed end :d, 2026-04-06, 2026-04-14
      Until :e, 2026-04-06, until c
      Months :f, 2026-04-06, 2M
    `);
    assert.deepEqual(model.tasks.map((t) => t.metaLabel), ["4d", "5d", "1w", "6d", "5d", "2mo"]);
    const [, b, c] = model.tasks;
    // The bar stops on Friday night. What follows starts on Monday, as in Mermaid.
    assert.equal(b!.barEndMs, Date.UTC(2026, 3, 11));
    assert.equal(b!.endMs, Date.UTC(2026, 3, 13));
    assert.equal(c!.startMs, Date.UTC(2026, 3, 13));
  });

  it("puts a milestone in the middle of its duration, and what follows it at its end", async () => {
    const model = await normalize(`gantt
      dateFormat HH:mm
      axisFormat %H:%M
      Initial :milestone, m1, 17:49, 2m
      Task :a, after m1, 10m
    `);
    const at = (h: number, m: number) => model.domainStartMs - (model.domainStartMs % 86_400_000) + (h * 60 + m) * 60_000;
    assert.equal(model.tasks[0]!.startMs, at(17, 50));
    assert.equal(model.tasks[0]!.metaLabel, "17:50");
    assert.equal(model.tasks[1]!.startMs, at(17, 51));
  });

  it("dates milestones and today as closely as the chart needs", async () => {
    const labels = async (source: string) => {
      const model = await normalize(source);
      return [model.todayMarker?.label, ...model.tasks.filter((t) => t.milestone).map((t) => t.metaLabel)];
    };
    // A chart of one morning: the time, not the date a bare time was given.
    assert.deepEqual(await labels("gantt\n %% @arc today: 09:30\n dateFormat HH:mm\n A :a, 09:00, 2h\n M :milestone, m, after a, 0m"), ["TODAY · 09:30", "11:00"]);
    // A chart of a year, whose ticks name months only.
    assert.deepEqual(await labels("gantt\n %% @arc today: 2026-05-02\n dateFormat YYYY-MM-DD\n A :a, 2026-01-01, 300d\n M :milestone, m, 2026-06-17, 0d"), ["TODAY · May 02", "Jun 17"]);
    // One that runs into the next year, and one whose ticks name days only.
    assert.deepEqual(await labels("gantt\n dateFormat YYYY-MM-DD\n A :a, 2026-06-01, 300d\n M :milestone, m, 2027-01-05, 0d"), [undefined, "Jan 05 2027"]);
    assert.deepEqual(await labels("gantt\n dateFormat YYYY-MM-DD\n axisFormat %d\n A :a, 2026-04-25, 10d\n M :milestone, m, after a, 0d"), [undefined, "May 05"]);
    // An axis format that names the day is kept.
    assert.deepEqual(await labels("gantt\n dateFormat YYYY-MM-DD\n axisFormat %d/%m\n A :a, 2026-04-25, 10d\n M :milestone, m, after a, 0d"), [undefined, "05/05"]);
  });

  it("wraps a long task name in the rail, which stays narrow", async () => {
    const name = "Migrate every remaining customer from the legacy billing system onto the new platform including invoices refunds credits and tax reports for all regions";
    const { tasks, railWidth } = layoutGanttDiagram(await normalize(`gantt\n dateFormat YYYY-MM-DD\n ${name} :a, 2026-04-03, 2d`));
    assert.ok(railWidth <= 320, `rail is ${railWidth}px wide`);
    const { railLabel, rowBox } = tasks[0]!;
    assert.equal(railLabel!.lines.join(" "), name);
    assert.ok(railLabel!.y >= rowBox.y && railLabel!.y + railLabel!.height <= rowBox.y + rowBox.height);
  });

  it("tells a critical task that is under way from one that is not", async () => {
    const layout = layoutGanttDiagram(await normalize("gantt\n dateFormat YYYY-MM-DD\n A :crit, active, a, 2026-04-03, 2d\n B :crit, b, after a, 2d\n C :crit, done, c, after a, 2d"));
    assert.deepEqual(layout.legend!.items.slice(0, 3).map((i) => i.label), ["Critical / focal", "Critical, active", "Critical, done"]);
  });

  it("applies %% @arc annotations, click links, and decodes entities", async () => {
    const model = await normalize(`gantt
      %% @arc title: Custom Title
      %% @arc eyebrow: Roadmap · Q2
      %% @arc today: 2026-04-04
      %% @arc focal-node: t2
      %% @arc node t1 tag=CORE sub="2 devs"
      %% @arc focal-edge: t1->t2
      dateFormat YYYY-MM-DD
      A #amp; B :t1, 2026-04-01, 3d
      Deploy #lt;v2#gt; :t2, after t1, 4d
      click t1 href "https://example.com/t1"
    `);

    assert.equal(model.title, "Custom Title");
    assert.equal(model.eyebrow, "Roadmap · Q2");
    assert.ok(model.todayMarker !== undefined);
    assert.equal(model.todayMarker.atMs, Date.UTC(2026, 3, 4));
    assert.equal(model.tasks[0]!.label, "A & B");
    assert.equal(model.tasks[0]!.tag, "CORE");
    assert.equal(model.tasks[0]!.sublabel, "2 devs");
    assert.equal(model.tasks[0]!.href, "https://example.com/t1");
    assert.equal(model.tasks[1]!.label, "Deploy <v2>");
    assert.equal(model.tasks[1]!.focal, true);
    assert.equal(model.dependencies[0]!.focal, true);
  });

  it("falls back for empty charts, cycles, >60 tasks, and custom todayMarker styles unless forced", async () => {
    assert.match(await fallbackReason("gantt\n  title Empty"), /no tasks/);
    assert.match(
      await fallbackReason("gantt\n  dateFormat YYYY-MM-DD\n  A :a, after b, 2d\n  B :b, after a, 2d"),
      /circular or unresolved/,
    );
    const many = [
      "gantt",
      "  dateFormat YYYY-MM-DD",
      ...Array.from({ length: 61 }, (_, i) => `  Task ${i} :t${i}, 2026-01-01, 2d`),
    ].join("\n");
    assert.match(await fallbackReason(many), /61 tasks/);

    const styled = `gantt
      dateFormat YYYY-MM-DD
      todayMarker stroke-width:5px,stroke:#0f0
      A :a, 2026-04-01, 3d
    `;
    assert.match(await fallbackReason(styled), /sets its own styles/);
    const forced = await normalize(styled, { forced: true });
    assert.ok(forced.warnings.some((w) => w.includes("dropped the source's own styles")));
  });
});
