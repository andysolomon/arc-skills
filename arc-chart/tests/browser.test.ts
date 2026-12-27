/** The charts as a browser lays them out: real lengths, real keys, real accessibility tree. */
import { Config, Effect, Option } from "effect";
import { equals, includes, isTrue } from "effect/testing/Assert";
import { parseChart, renderPage } from "../src/index.ts";
import type { BarsSpec, LineSpec } from "../src/spec.ts";
import { findBrowser, openTab } from "./browser.ts";
import { it, run } from "./helpers.ts";

const chrome = await run(findBrowser);
if (chrome === "" && Option.isSome(await run(Config.option(Config.String("CI"))))) throw new Error("no Chromium or Chrome in CI");
const skip = chrome === "" ? "no Chromium or Chrome" : false;
const auto = { theme: "arc", mode: "auto" } as const;
const near = (actual: number, wanted: number, slack: number, what: string) => isTrue(Math.abs(actual - wanted) <= slack, `${what}: drawn ${actual}, wanted ${wanted}`);

const long = "Paramètres_de_confidentialité_et_de_sécurité_Benachrichtigungseinstellungen";
const BARS: ReadonlyArray<object> = [
  { kind: "bars", title: "Builds", unit: " s", key: "webpack", data: [["esbuild", 1.2], ["Vite", 2.9], ["webpack", 9.8], ["nothing", 0]] },
  { kind: "bars", title: long, unit: " event| events", key: long, notes: { [long]: `${long} ${long}` }, switch: `${long} ${long}`, data: [[long, 1_284_000, 12], ["نور الهدى عبد الرحمن", 1, 1_284_000], ["zero", 0, 500_000], ["gone", 900_000, 0]] },
];
const LINES: ReadonlyArray<object> = [
  { kind: "line", title: "Latency", unit: " ms", data: [["W1", 420], ["W2", 390], ["W3", 410], ["W4", 350], ["W5", 330], ["W6", 300], ["W7", 310], ["W8", 280]] },
  { kind: "line", title: "Gaps", data: [["W1", 40], ["W2", null], ["W3", 90], ["W4", null], ["W5", 60], ["W6", 70]] },
  { kind: "line", title: "Two", data: [[long, -5], [long, 1_284_000]] },
  { kind: "line", title: "Year", unit: " job| jobs", data: Array.from({ length: 120 }, (_, i) => [`day ${i + 1}`, i === 60 ? 90_000 : (i * 37) % 100]) },
];

const measureBars = `[...document.querySelectorAll(".ac-bar")].map((bar) => { const t = bar.querySelector(".ac-track").getBoundingClientRect(), f = bar.querySelector(".ac-fill").getBoundingClientRect(); return { label: bar.querySelector(".ac-label").firstChild.data, left: t.left, width: t.width, drawn: f.right - t.left, said: [...bar.querySelectorAll(".ac-value > *")].filter((v) => getComputedStyle(v).visibility === "visible").map((v) => v.textContent) } })`;
const fits = `document.documentElement.scrollWidth <= innerWidth`;
const reads = `[...document.querySelectorAll(".ac-point")].flatMap((point, i) => { const read = point.querySelector(".ac-read"); if (getComputedStyle(read).opacity !== "1") return []; const { left, right } = read.getBoundingClientRect(); return [{ i, text: read.textContent, inside: left >= 0 && right <= innerWidth }] })`;

it("bars are as long as their numbers on a phone and a desktop, before and after the switch", () =>
  Effect.gen(function* () {
    const tab = yield* openTab(chrome);
    for (const source of BARS) {
      const spec = (yield* parseChart(source)) as BarsSpec;
      const most = Math.max(...spec.data.flatMap(([, ...values]) => values as Array<number>));
      const page = yield* renderPage(source, auto);
      const check = Effect.fnUntraced(function* (column: 1 | 2, where: string) {
        const bars: ReadonlyArray<{ label: string; left: number; width: number; drawn: number; said: ReadonlyArray<string> }> = yield* tab.read(measureBars);
        equals(bars.length, spec.data.length);
        for (const bar of bars) {
          const value = spec.data.find(([label]) => label === bar.label)![column]!;
          near(bar.left, bars[0]!.left, 0.1, `${where}: tracks line up`);
          near(bar.width, bars[0]!.width, 0.1, `${where}: tracks are one length`);
          // An empty bar stands clear of its track: one that only touches it shows a sliver on some screens.
          if (value === 0) isTrue(bar.drawn <= -1, `${where}, ${bar.label}: a zero is drawn`);
          else near(bar.drawn, Math.max(3, (value / most) * bar.width), 0.5, `${where}, ${bar.label}`);
          equals(bar.said.length, 1);
          includes(bar.said[0]!.replace(/,/g, ""), String(value));
        }
        isTrue(bars[0]!.width > 60, `${where}: only ${bars[0]!.width}px left for the bars`);
        isTrue(yield* tab.read(fits), `${where}: scrolls sideways`);
      });
      for (const width of [320, 390, 728]) {
        yield* tab.show(page, width, "light");
        yield* check(1, `${width}px`);
        if (spec.data[0]!.length < 3) continue;
        yield* tab.press("Tab");
        yield* tab.press(" ");
        yield* check(2, `${width}px, switched`);
      }
    }
  }), skip);

it("a line's read-outs sit on its points and answer to a mouse and to the keyboard", () =>
  Effect.gen(function* () {
    const tab = yield* openTab(chrome);
    for (const source of LINES) {
      const spec = (yield* parseChart(source)) as LineSpec;
      for (const width of [320, 390, 728]) {
        const where = `${spec.title}, ${width}px`;
        yield* tab.show(yield* renderPage(source, auto), width, "dark");
        isTrue(yield* tab.read(fits), `${where}: scrolls sideways`);
        const marks: ReadonlyArray<{ x: number; y: number; dotX: number; dotY: number }> = yield* tab.read(
          `(() => { const lines = [...document.querySelectorAll(".ac-series")], m = lines[0].getScreenCTM(), at = lines.flatMap((line) => [...line.points]).map((p) => p.matrixTransform(m)); return [...document.querySelectorAll(".ac-point:not(.is-gap)")].map((point, i) => { const box = point.getBoundingClientRect(), dot = getComputedStyle(point, "::after"); return { x: at[i].x, y: at[i].y, dotX: box.left + parseFloat(dot.left), dotY: box.top + parseFloat(dot.top) } }) })()`,
        );
        const drawn = spec.data.flatMap(([, value], i) => (value === null ? [] : [i]));
        equals(marks.length, drawn.length);
        for (const { x, y, dotX, dotY } of marks) near(Math.hypot(x - dotX, y - dotY), 0, 0.6, `${where}: read-out off its point`);
        equals(yield* tab.read(reads), []);
        for (const n of [0, 1, marks.length - 1]) {
          const i = drawn[n]!;
          yield* tab.point(marks[n]!.x, marks[n]!.y);
          const shown = yield* tab.read(reads);
          equals([where, shown.length, shown[0]?.i, shown[0]?.inside], [where, 1, i, true]);
          includes(shown[0].text, spec.data[i]![0]);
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

it("a screen reader gets one named picture and every number", () =>
  Effect.gen(function* () {
    const tab = yield* openTab(chrome);
    const heard = Effect.fnUntraced(function* (source: object) {
      yield* tab.show((yield* renderPage(source, auto)).replaceAll("<details", "<details open"), 390, "light");
      return yield* tab.heard;
    });
    const named = (tree: ReadonlyArray<readonly [string, string]>, role: string) => tree.filter(([r]) => r === role).map(([, name]) => name);
    const bars = yield* heard(BARS[0]!);
    equals(named(bars, "image"), ["Builds: webpack 9.8 s, Vite 2.9 s, esbuild 1.2 s, nothing 0 s"]);
    equals(named(bars, "rowheader"), ["webpack", "Vite", "esbuild", "nothing"]);
    equals(named(bars, "cell"), ["9.8 s", "2.9 s", "1.2 s", "0 s"]);
    const line = yield* heard(LINES[0]!);
    equals(named(line, "image"), ["Latency: W1 420 ms to W8 280 ms; low 280 ms, high 420 ms"]);
    equals(named(line, "radiogroup"), ["Latency, point by point"]);
    equals(named(line, "radio").slice(0, 2), ["W1 · 420 ms", "W2 · 390 ms"]);
    equals(named(yield* heard({ kind: "donut", title: "Files", part: 18, whole: 25 }), "image"), ["Files: 72%, 18 of 25"]);
    const units = yield* heard({ kind: "units", title: "Runs", part: 5, whole: 60, hit: "failed", miss: "passed" });
    equals(named(units, "image"), ["Runs: 5 of 60 failed"]);
    isTrue(named(units, "StaticText").includes("passed: 55"));
    includes(named(yield* heard(BARS[1]!), "checkbox")[0]!, long);
  }), skip);
