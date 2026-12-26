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

  it("handles single-task, single-milestone (date and time-only), vert-only, duplicate ids, and empty/mixed sections", async () => {
    const one = await normalize("gantt\n  dateFormat YYYY-MM-DD\n  Only :a, 2026-04-01, 3d");
    assert.equal(one.tasks.length, 1);
    assert.equal(layoutGanttDiagram(one).legend, undefined);

    // Zero-span date milestone gets daily ticks (±1d), not 4h ticks.
    const msDate = await normalize("gantt\n  dateFormat YYYY-MM-DD\n  Launch :milestone, m1, 2026-04-01, 0d");
    assert.equal(msDate.domainEndMs - msDate.domainStartMs, 2 * 86_400_000);
    assert.deepEqual(msDate.ticks.map((t) => t.label), ["Mar 31", "Apr 01", "Apr 02"]);
    assert.ok(layoutGanttDiagram(msDate).width <= 900);

    // Zero-span time-only milestone gets a compact ±1h window around 09:00.
    const msTime = await normalize("gantt\n  dateFormat HH:mm\n  axisFormat %H:%M\n  Ping :milestone, m1, 09:00, 0m");
    assert.equal(msTime.domainEndMs - msTime.domainStartMs, 2 * 3_600_000);
    assert.equal(msTime.ticks[0]!.label, "08:00");
    assert.equal(msTime.ticks.at(-1)!.label, "10:00");

    // Vert-only chart has no tasks -> fallback.
    assert.match(await fallbackReason("gantt\n  dateFormat YYYY-MM-DD\n  Freeze :vert, v1, 2026-04-05, 0d"), /no tasks/);

    // Duplicate IDs stay unique in the model; `after t1` links to the latest definition.
    const dup = await normalize(`gantt
      dateFormat YYYY-MM-DD
      First :t1, 2026-04-01, 2d
      Second :t1, 2026-04-04, 3d
      Third :t2, after t1, 2d
    `);
    assert.deepEqual(dup.tasks.map((t) => t.id), ["t1", "t1#2", "t2"]);
    assert.deepEqual(dup.dependencies.map((d) => `${d.from}->${d.to}`), ["t1#2->t2"]);

    // Empty sections are dropped; unsectioned tasks stay unsectioned alongside sectioned ones.
    const mixed = await normalize(`gantt
      dateFormat YYYY-MM-DD
      Loose :u1, 2026-04-01, 2d
      section Empty
      section Active
      Work :w1, after u1, 3d
      section TrailingEmpty
    `);
    assert.deepEqual(mixed.sections.map((s) => s.title), ["Active"]);
    assert.equal(mixed.tasks[0]!.section, undefined);
    assert.equal(mixed.tasks[1]!.section, 0);
  });

  it("handles weekend friday, weekday excludes, leap-year/month-end rollovers, and diverse date/duration formats", async () => {
    // 2026-04-02 is Thursday. With weekend=friday, Fri Apr 03 and Sat Apr 04 are excluded; Sun Apr 05 works.
    const fri = await normalize("gantt\n  dateFormat YYYY-MM-DD\n  weekend friday\n  excludes weekends\n  Work :w1, 2026-04-02, 3d");
    assert.equal(fri.tasks[0]!.endMs, Date.UTC(2026, 3, 7));

    // Named weekdays excluded (Wed Apr 08, Fri Apr 10).
    const named = await normalize("gantt\n  dateFormat YYYY-MM-DD\n  excludes wednesday friday\n  Work :w1, 2026-04-06, 4d");
    assert.equal(named.tasks[0]!.endMs, Date.UTC(2026, 3, 12));

    // Month-end and leap-day rollovers clamp like Mermaid.
    const leap = await normalize("gantt\n  dateFormat YYYY-MM-DD\n  Jan31 :a, 2024-01-31, 1M\n  Feb29 :b, 2024-02-29, 1y");
    assert.equal(leap.tasks[0]!.endMs, Date.UTC(2024, 1, 29));
    assert.equal(leap.tasks[1]!.endMs, Date.UTC(2025, 1, 28));

    // 12-hour AM/PM clock (including midnight 12:00 AM and noon 12:30 PM).
    const clock12 = await normalize("gantt\n  dateFormat YYYY-MM-DD hh:mm A\n  Midnight :a, 2026-04-01 12:00 AM, 2h\n  Noon :b, 2026-04-01 12:30 PM, 1.5h");
    assert.equal(clock12.tasks[0]!.startMs, Date.UTC(2026, 3, 1, 0, 0));
    assert.equal(clock12.tasks[1]!.startMs, Date.UTC(2026, 3, 1, 12, 30));
    assert.equal(clock12.tasks[1]!.metaLabel, "1.5h");

    // DD/MM/YYYY, Unix X (seconds), Unix x (milliseconds), and sub-second durations.
    const eu = await normalize("gantt\n  dateFormat DD/MM/YYYY\n  A :a, 01/04/2026, 05/04/2026");
    assert.equal(eu.tasks[0]!.startMs, Date.UTC(2026, 3, 1));
    assert.equal(eu.tasks[0]!.endMs, Date.UTC(2026, 3, 5));

    const unixSec = await normalize("gantt\n  dateFormat X\n  A :a, 1775001600, 2d");
    assert.equal(unixSec.tasks[0]!.startMs, 1775001600 * 1000);
    const unixMs = await normalize("gantt\n  dateFormat x\n  A :a, 1775001600000, 2d");
    assert.equal(unixMs.tasks[0]!.startMs, 1775001600000);

    const sub = await normalize("gantt\n  dateFormat YYYY-MM-DD HH:mm:ss.SSS\n  Fast :a, 2026-04-01 00:00:00.000, 2026-04-01 00:00:00.500\n  Next :b, after a, 2.5s");
    assert.equal(sub.tasks[0]!.metaLabel, "500ms");
    assert.equal(sub.tasks[1]!.metaLabel, "2.5s");

    // Invalid calendar dates and invalid hours fall back cleanly.
    assert.match(await fallbackReason("gantt\n  dateFormat YYYY-MM-DD\n  Bad :a, 2026-02-30, 2d"), /could not parse start date/);
    assert.match(await fallbackReason("gantt\n  dateFormat YYYY-MM-DD HH:mm\n  Bad :a, 2026-04-01 24:30, 1h"), /could not parse start date/);
    assert.match(await fallbackReason("gantt\n  dateFormat YYYY-MM-DD hh:mm A\n  Bad :a, 2026-04-01 13:00 PM, 1h"), /could not parse start date/);
  });

  it("handles backward spans, bad durations, todayMarker edge cases, long spans, dense tickInterval, unknown refs, and unsafe links", async () => {
    const backward = await normalize(`gantt
      dateFormat YYYY-MM-DD
      Early :a, 2026-04-01, 2d
      BackUntil :b, 2026-04-10, until a
      BackDate :c, 2026-04-10, 2026-04-05
      BadDur :d, 2026-04-01, nope
    `);
    assert.equal(backward.tasks[1]!.endMs, backward.tasks[1]!.startMs);
    assert.equal(backward.tasks[2]!.endMs, backward.tasks[2]!.startMs);
    assert.equal(backward.tasks[3]!.endMs, backward.tasks[3]!.startMs);
    assert.ok(backward.warnings.filter((w) => w.includes("ends before it starts")).length === 2);
    assert.ok(backward.warnings.some((w) => w.includes('could not parse duration "nope"')));

    const outOfRange = await normalize("gantt\n  %% @arc today: 2020-01-01\n  dateFormat YYYY-MM-DD\n  A :a, 2026-04-01, 5d");
    assert.equal(outOfRange.todayMarker, undefined);
    assert.ok(outOfRange.warnings.some((w) => w.includes("outside the chart's date range")));

    const malformedToday = await normalize("gantt\n  %% @arc today: not-a-date\n  dateFormat YYYY-MM-DD\n  A :a, 2026-04-01, 5d");
    assert.equal(malformedToday.todayMarker, undefined);
    assert.ok(malformedToday.warnings.some((w) => w.includes("could not parse today marker")));

    const offToday = await normalize("gantt\n  dateFormat YYYY-MM-DD\n  todayMarker off\n  A :a, 2026-04-01, 5d");
    assert.equal(offToday.todayMarker, undefined);
    assert.deepEqual(offToday.warnings, []);

    // >180-day span suppresses per-day excluded shading; excessive tickInterval falls back to auto ticks (<= 80).
    const longSpan = await normalize("gantt\n  dateFormat YYYY-MM-DD\n  excludes weekends\n  tickInterval 1hour\n  Year :a, 2026-01-01, 1y");
    assert.deepEqual(longSpan.excludedSpans, []);
    assert.ok(longSpan.ticks.length >= 2 && longSpan.ticks.length <= 80);

    // Unknown annotation hints, partial unknown after-ref, and unsafe href sanitization.
    const warned = await normalize(`gantt
      %% @arc focal-node: ghost
      %% @arc node ghost2 tag=X
      dateFormat YYYY-MM-DD
      A :a, 2026-04-01, 3d
      B :b, after a missing, 2d
      click a href "javascript:alert(1)"
      click b href "https://example.com/b"
    `);
    assert.equal(warned.tasks[0]!.href, undefined);
    assert.equal(warned.tasks[1]!.href, "https://example.com/b");
    assert.ok(warned.warnings.some((w) => w.includes('unknown task "missing"')));
    assert.ok(warned.warnings.some((w) => w.includes('focal-node "ghost"')));
    assert.ok(warned.warnings.some((w) => w.includes('node hint "ghost2"')));
    assert.ok(warned.warnings.some((w) => w.includes('ignored unsafe link "javascript:alert(1)"')));

    // Only links that can run code are dropped; relative links and other schemes stay.
    const linked = async (url: string) =>
      (await normalize(`gantt\n  dateFormat YYYY-MM-DD\n  A :a, 2026-04-01, 3d\n  click a href "${url}"`)).tasks[0]!.href;
    for (const url of ["docs/a.html", "../a.html", "#top", "www.example.com", "a?b=c:d", "tel:+15550100", "mailto:a@example.com", "//cdn.example.com/x"]) {
      assert.equal(await linked(url), url);
    }
    for (const url of ["JaVa\tScript:alert(1)", " javascript:alert(1)", "vbscript:x", "data:text/html,x"]) {
      assert.equal(await linked(url), undefined, url);
    }

    // All-unknown after-ref falls back cleanly.
    assert.match(await fallbackReason("gantt\n  dateFormat YYYY-MM-DD\n  A :a, after nope, 2d"), /references no known task/);
  });
});
