/** The charts as a browser lays them out: real lengths, real keys, real accessibility tree. */
import { Config, Effect, Option } from "effect";
import { equals, includes, isTrue, match } from "effect/testing/Assert";
import { parseChart, renderPage, type QuadrantSpec, type RadarSpec, type XySpec } from "../src/index.ts";
import { findBrowser, openTab } from "./browser.ts";
import { it, pie, quadrant, radar, run, xy } from "./helpers.ts";

const chrome = await run(findBrowser);
if (chrome === "" && Option.isSome(await run(Config.option(Config.String("CI"))))) throw new Error("no Chromium or Chrome in CI");
const skip = chrome === "" ? "no Chromium or Chrome" : false;
const auto = { theme: "arc", mode: "auto" } as const;
const near = (actual: number, wanted: number, slack: number, what: string) => isTrue(Math.abs(actual - wanted) <= slack, `${what}: drawn ${actual}, wanted ${wanted}`);

const long = "Paramètres_de_confidentialité_et_de_sécurité_Benachrichtigungseinstellungen";
const builds = xy({ title: "Builds", horizontal: true, names: ["webpack", "Vite", "esbuild", "nothing"], plots: [{ kind: "bar", values: [9.8, 2.9, 1.2, 0] }], hints: ["unit: s", "focal: webpack"] });
const moves = xy({ title: long, names: [long, "نور الهدى عبد الرحمن", "zero", "gone"], plots: [{ kind: "bar", name: "before", values: [1_284_000, 1, 0, 900_000] }, { kind: "bar", name: "after", values: [12, 1_284_000, 500_000, 0] }], hints: ["unit: event|events", `focal: ${long}`, `note ${long}: ${long} ${long}`, `switch: ${long} ${long}`] });
const grouped = xy({ title: "Tickets", horizontal: true, names: [long, "b", "c"], plots: [{ kind: "bar", name: long, values: [41, 0, 33] }, { kind: "bar", name: "closed", values: [38, 12, 20] }, { kind: "bar", name: "late", values: [1, 2, 3] }] });
const weeks = ["W1", "W2", "W3", "W4", "W5", "W6", "W7", "W8"];
const latency = xy({ title: "Latency", names: weeks, plots: [{ kind: "line", values: [420, 390, 410, 350, 330, 300, 310, 280] }], hints: ["unit: ms"] });
const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const PLOTS: ReadonlyArray<string> = [
  latency,
  xy({ title: "Gaps", names: weeks.slice(0, 6), plots: [{ kind: "line", values: [40, 0, 90, 0, 60, 70] }], hints: ["gap: W2, W4"] }),
  xy({ title: "Two", names: [long, `${long} 2`], plots: [{ kind: "line", values: [-5, 1_284_000], words: [long, long] }] }),
  xy({ title: "Year", names: Array.from({ length: 120 }, (_, i) => `day ${i + 1}`), plots: [{ kind: "line", values: Array.from({ length: 120 }, (_, i) => (i === 60 ? 90_000 : (i * 37) % 100)) }], hints: ["unit: job|jobs"] }),
  xy({ title: "Months", names: months, plots: [{ kind: "bar", values: [5000, 6000, 7500, 8200, 9500, 10_500, 11_000, 10_200, 9200, 8500, 7000, 6000] }] }),
  xy({ title: "Change", names: months.slice(0, 6), plots: [{ kind: "bar", values: [4, -2.5, 6, 3, -8, 0] }], hints: ["unit: %", "focal: may"] }),
  xy({ title: "Mixed", y: `"${"Revenue ".repeat(12)}" 0 --> 50`, names: ["Q1", "Q2", "Q3"], plots: [{ kind: "bar", name: long, values: [20, 30, 25] }, { kind: "bar", name: "cost", values: [15, 25, 20] }, { kind: "line", name: "plan", values: [10, 20, 30], words: ["", "launch", ""] }, { kind: "line", name: "last year", values: [5, 15, 25] }] }),
];

const RADARS: ReadonlyArray<string> = [
  radar({ title: "Grades", axes: ["Math", "Science", "English", "History", "Geography", "Art"], curves: [{ name: "Alice", values: [85, 90, 80, 70, 75, 90] }, { name: "Bob", values: [70, 75, 85, 80, 90, 85] }], options: ["max 100"], hints: ["focal: Bob"] }),
  radar({ title: "Three", axes: [long, "Communication skills", "データベースの設定"], curves: [{ name: long, values: [1, 0, 1_284_000] }], options: ["graticule polygon"], hints: ["unit: ms"] }),
  radar({ title: "Twelve", axes: Array.from({ length: 12 }, (_, i) => (i % 3 === 0 ? "Confidentiality and safety settings" : `Service ${i}`)), curves: Array.from({ length: 6 }, (_, n) => ({ name: `team ${n}`, values: Array.from({ length: 12 }, (_, i) => 1000 + ((i * 37 + n * 911) % 9000)) })) }),
];
const QUADRANTS: ReadonlyArray<string> = [
  quadrant([["Saved searches", 0.22, 0.86], ["Bulk edit", 0.35, 0.68], ["Offline mode", 0.88, 0.78], ["Emoji", 0.3, 0.14]], { title: "Next", hints: ["focal: Saved searches"], more: ["x-axis Low effort --> High effort", "y-axis Low value --> High value", "quadrant-1 Plan it", "quadrant-2 Do it now", "quadrant-3 Maybe later", "quadrant-4 Leave it"] }),
  quadrant([[long, 1, 1], [`${long} 2`, 0, 0], ["edge", 0, 1], ["corner", 1, 0], ...Array.from({ length: 16 }, (_, i) => [`p${i}`, 0.4 + ((i * 37) % 19) / 95, 0.42 + ((i * 53) % 23) / 115] as const)], { title: "Crowd", more: [`x-axis "Confidentiality and safety settings" --> "${"many words ".repeat(9)}"`, `y-axis "Confidentiality and safety settings" --> "Notifications and safety"`, ...[1, 2, 3, 4].map((n) => `quadrant-${n} "Confidentiality and safety settings"`)] }),
];

const measureBars = `[...document.querySelectorAll(".ac-bar")].map((bar) => { const t = bar.querySelector(".ac-track").getBoundingClientRect(), f = bar.querySelector(".ac-fill").getBoundingClientRect(), value = bar.querySelector(".ac-value"); return { left: t.left, width: t.width, drawn: f.right - t.left, said: value.childElementCount === 0 ? [value.textContent] : [...value.children].filter((v) => getComputedStyle(v).visibility === "visible").map((v) => v.textContent) } })`;
/** Any two texts of the picture that lie on each other, and any that leave the page. */
const collisions = `(() => { const boxes = [...document.querySelectorAll(".ac-plot svg text")].map((t) => ({ text: t.textContent, box: t.getBoundingClientRect() })); return [...boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.box.left < b.box.right - 0.5 && b.box.left < a.box.right - 0.5 && a.box.top < b.box.bottom - 4 && b.box.top < a.box.bottom - 4).map((b) => a.text + " on " + b.text)), ...boxes.filter(({ box }) => box.left < 0 || box.right > innerWidth).map(({ text }) => text + " leaves the page")] })()`;
const fits = `document.documentElement.scrollWidth <= innerWidth`;
const reads = `[...document.querySelectorAll(".ac-point")].flatMap((point, i) => { const read = point.querySelector(".ac-read"); if (getComputedStyle(read).opacity !== "1") return []; const { left, right } = read.getBoundingClientRect(); return [{ i, text: read.textContent, inside: left >= 0 && right <= innerWidth }] })`;

it("bars are as long as their numbers on a phone and a desktop, before and after the switch", () =>
  Effect.gen(function* () {
    const tab = yield* openTab(chrome);
    for (const source of [builds, moves, grouped]) {
      const spec = (yield* parseChart(source)) as XySpec;
      const most = Math.max(...spec.series.flatMap(({ values }) => values as ReadonlyArray<number>));
      const page = yield* renderPage(source, auto);
      const check = Effect.fnUntraced(function* (numbers: ReadonlyArray<number>, where: string) {
        const bars: ReadonlyArray<{ left: number; width: number; drawn: number; said: ReadonlyArray<string> }> = yield* tab.read(measureBars);
        equals(bars.length, numbers.length);
        for (const [i, bar] of bars.entries()) {
          const value = numbers[i]!;
          near(bar.left, bars[0]!.left, 0.1, `${where}: tracks line up`);
          near(bar.width, bars[0]!.width, 0.1, `${where}: tracks are one length`);
          // An empty bar stands clear of its track: one that only touches it shows a sliver on some screens.
          if (value === 0) isTrue(bar.drawn <= -1, `${where}, bar ${i}: a zero is drawn`);
          else near(bar.drawn, Math.max(3, (value / most) * bar.width), 0.5, `${where}, bar ${i}`);
          equals(bar.said.length, 1);
          includes(bar.said[0]!.replace(/,/g, ""), String(value));
        }
        isTrue(bars[0]!.width > 60, `${where}: only ${bars[0]!.width}px left for the bars`);
        isTrue(yield* tab.read(fits), `${where}: scrolls sideways`);
      });
      const [before, after] = spec.series.map(({ values }) => values as ReadonlyArray<number>);
      for (const width of [320, 390, 728]) {
        yield* tab.show(page, width, "light");
        yield* check(spec.switch === undefined ? spec.names.flatMap((_, i) => spec.series.map(({ values }) => values[i]!)) : before!, `${spec.title}, ${width}px`);
        if (spec.switch === undefined) continue;
        yield* tab.press("Tab");
        yield* tab.press(" ");
        yield* check(after!, `${spec.title}, ${width}px, switched`);
      }
    }
  }), skip);

it("no text lies on another, on a phone or a desktop", () =>
  Effect.gen(function* () {
    const tab = yield* openTab(chrome);
    for (const source of [...PLOTS, ...RADARS, ...QUADRANTS]) {
      for (const width of [320, 390, 728]) {
        yield* tab.show(yield* renderPage(source, auto), width, "light");
        equals([width, yield* tab.read(collisions)], [width, []]);
      }
    }
  }), skip);

it("read-outs sit on their marks and answer to a mouse and to the keyboard", () =>
  Effect.gen(function* () {
    const tab = yield* openTab(chrome);
    for (const source of PLOTS) {
      const spec = (yield* parseChart(source)) as XySpec;
      for (const width of [320, 390, 728]) {
        const where = `${spec.title}, ${width}px`;
        yield* tab.show(yield* renderPage(source, auto), width, "dark");
        isTrue(yield* tab.read(fits), `${where}: scrolls sideways`);
        // Where each pin stands, against the points of the line it belongs to.
        const pins: ReadonlyArray<{ x: number; y: number }> = yield* tab.read(`[...document.querySelectorAll(".ac-pin")].map((pin) => { const b = pin.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })`);
        const points: ReadonlyArray<{ x: number; y: number }> = yield* tab.read(`[...document.querySelectorAll(".ac-series")].flatMap((line) => [...line.points].map((p) => p.matrixTransform(line.getScreenCTM())).map(({ x, y }) => ({ x, y })))`);
        equals(pins.length, points.length);
        for (const { x, y } of points) isTrue(pins.some((pin) => Math.hypot(pin.x - x, pin.y - y) < 0.7), `${where}: no pin at ${x}, ${y}`);
        equals(yield* tab.read(reads), []);
        const stops: ReadonlyArray<{ x: number; y: number }> = yield* tab.read(`[...document.querySelectorAll(".ac-point")].map((p) => { const b = p.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })`);
        equals(stops.length, spec.names.length);
        for (const i of [0, 1, stops.length - 1]) {
          yield* tab.point(stops[i]!.x, stops[i]!.y);
          const shown = yield* tab.read(reads);
          equals([where, shown.length, shown[0]?.i, shown[0]?.inside], [where, 1, i, true]);
          includes(shown[0].text, spec.names[i]!);
        }
        yield* tab.point(1, 1);
        yield* tab.press("Tab");
        yield* tab.press("ArrowRight");
        const shown = yield* tab.read(reads);
        equals([where, shown.length, shown[0]?.i, shown[0]?.inside], [where, 1, 1, true]);
        yield* tab.press("Tab"); // one stop for all the points, then the table
        equals(yield* tab.read(`document.activeElement.tagName`), "SUMMARY");
      }
    }
  }), skip);

it("a radar and a quadrant chart read out where the pointer is, and by the keyboard", () =>
  Effect.gen(function* () {
    const tab = yield* openTab(chrome);
    const centres = (selector: string) => tab.read(`[...document.querySelectorAll("${selector}")].map((mark) => { const b = mark.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })`) as Effect.Effect<ReadonlyArray<{ x: number; y: number }>>;
    for (const source of [...RADARS, ...QUADRANTS]) {
      const spec = (yield* parseChart(source)) as RadarSpec | QuadrantSpec;
      const names = spec.kind === "radar" ? spec.axes : spec.spots.map(({ name }) => name);
      for (const width of [320, 390, 728]) {
        const where = `${spec.title}, ${width}px`;
        yield* tab.show(yield* renderPage(source, auto), width, "dark");
        isTrue(yield* tab.read(fits), `${where}: scrolls sideways`);
        const [pins, marks] = [yield* centres(".ac-pin"), yield* centres(".ac-corner,.ac-spot")];
        equals(pins.length, marks.length);
        for (const { x, y } of marks) isTrue(pins.some((pin) => Math.hypot(pin.x - x, pin.y - y) < 0.7), `${where}: no pin at ${x}, ${y}`);
        equals(yield* tab.read(reads), []);
        // Each spoke answers near its end, and each point on the point.
        const targets = spec.kind === "quadrant" ? marks : (yield* tab.read(`[...document.querySelectorAll(".ac-grid")].map((line) => { const m = line.getScreenCTM(), p = new DOMPoint(line.x1.baseVal.value * 0.1 + line.x2.baseVal.value * 0.9, line.y1.baseVal.value * 0.1 + line.y2.baseVal.value * 0.9).matrixTransform(m); return { x: p.x, y: p.y } })`)) as typeof marks;
        equals(targets.length, names.length);
        for (const [i, { x, y }] of targets.entries()) {
          yield* tab.point(x, y);
          const shown = yield* tab.read(reads);
          equals([where, shown.length, shown[0]?.i, shown[0]?.inside], [where, 1, i, true]);
          includes(shown[0].text, names[i]!);
        }
        yield* tab.point(1, 1);
        yield* tab.press("Tab");
        yield* tab.press("ArrowRight");
        const shown = yield* tab.read(reads);
        equals([where, shown.length, shown[0]?.i, shown[0]?.inside], [where, 1, 1, true]);
        yield* tab.press("Tab");
        equals(yield* tab.read(`document.activeElement.tagName`), "SUMMARY");
      }
    }
  }), skip);

it("a screen reader gets one named picture and every number", () =>
  Effect.gen(function* () {
    const tab = yield* openTab(chrome);
    const heard = Effect.fnUntraced(function* (source: string) {
      yield* tab.show((yield* renderPage(source, auto)).replaceAll("<details", "<details open"), 390, "light");
      return yield* tab.heard;
    });
    const named = (tree: ReadonlyArray<readonly [string, string]>, role: string) => tree.filter(([r]) => r === role).map(([, name]) => name);
    const bars = yield* heard(builds);
    equals(named(bars, "image"), ["Builds: webpack 9.8 s, Vite 2.9 s, esbuild 1.2 s, nothing 0 s"]);
    equals(named(bars, "rowheader"), ["webpack", "Vite", "esbuild", "nothing"]);
    equals(named(bars, "cell"), ["9.8 s", "2.9 s", "1.2 s", "0 s"]);
    const line = yield* heard(latency);
    equals(named(line, "image"), ["Latency: W1 420 ms to W8 280 ms; low 280 ms, high 420 ms"]);
    equals(named(line, "radiogroup"), ["Latency, point by point"]);
    equals(named(line, "radio").slice(0, 2), ["W1 · 420 ms", "W2 · 390 ms"]);
    const mixed = yield* heard(PLOTS.at(-1)!);
    equals(named(mixed, "image").length, 1);
    match(named(mixed, "radio")[1]!, /^Q2 .* 30 cost 25 plan 20 · launch last year 15$/);
    const ring = yield* heard(pie([["covered", 18], ["not", 7]], { title: "Files" }));
    equals(named(ring, "image"), ["Files: covered 72%, 18; not 28%, 7"]);
    equals(named(ring, "cell"), ["18", "72%", "7", "28%"]);
    const units = yield* heard(pie([["failed", 5], ["passed", 55]], { title: "Runs", hints: ["units"] }));
    equals(named(units, "image"), ["Runs: failed 5; passed 55"]);
    includes(named(yield* heard(moves), "checkbox")[0]!, long);
    const grades = yield* heard(RADARS[0]!);
    equals(named(grades, "image"), ["Grades: Alice: Math 85, Science 90, English 80, History 70, Geography 75, Art 90; Bob: Math 70, Science 75, English 85, History 80, Geography 90, Art 85"]);
    equals(named(grades, "radiogroup"), ["Grades, axis by axis"]);
    match(named(grades, "radio")[1]!, /^Science Alice 90 Bob 75$/);
    const next = yield* heard(QUADRANTS[0]!);
    equals(named(next, "image").length, 1);
    match(named(next, "radio")[0]!, /^Saved searches 0.22 across, 0.86 up Do it now$/);
    equals(named(next, "columnheader"), ["name", "Low effort to High effort", "Low value to High value", "quadrant"]);
  }), skip);
