/** Every mark is read back from the drawn markup and compared with the source. No browser, no network. */
import { Effect, FileSystem, Path } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { equals, includes, isTrue, match, notMatch } from "effect/testing/Assert";
import { embedCharts } from "../src/embed.ts";
import { chartCss, ChartSourceError, parseChart, renderFragment, renderPage, renderSvg } from "../src/index.ts";
import { cell, label, percent, tickLabels } from "../src/numbers.ts";
import { all, barsSpec, holds, it, lineSpec, plain, shareSpec } from "./helpers.ts";

const near = (actual: number, wanted: number, slack: number, what: string) => isTrue(Math.abs(actual - wanted) <= slack, `${what}: drawn ${actual}, wanted ${wanted}`);
const svg = (source: unknown) => renderSvg(source, { theme: "arc", mode: "light" });
const numberIn = (tag: string, name: string) => Number(new RegExp(`\\b${name}="([^"]*)"`).exec(tag)![1]);
const rowsOf = (html: string) => all(/<tr>(.*?)<\/tr>/gs, html).slice(1).map(([, row]) => all(/<t[hd][^>]*>(.*?)<\/t[hd]>/gs, row!).map(([, text]) => plain(text!)));

it("every bar is as long as its number, on one scale, with its own label", () =>
  holds(barsSpec, (spec) =>
    Effect.gen(function* () {
      const html = yield* renderFragment(spec);
      const most = Math.max(...spec.data.flatMap(([, ...values]) => values as Array<number>)) || 1;
      const drawn = all(/<div class="ac-bar[^"]*" style="--i:\d+;--v:([\d.]+)(?:;--w:([\d.]+))?">(.*?)<\/span><\/div><\/div>/gs, html);
      equals(drawn.length, spec.data.length);
      const order = drawn.map(([, before, after, inside]) => {
        const name = plain(/<div class="ac-label"[^>]*>(.*?)<\/div>/s.exec(inside!)![1]!);
        const [, value, then] = spec.data.find(([label]) => label === name)!;
        near(Number(before), (value / most) * 100, 0.0006, name);
        includes(plain(inside!), label(value, spec));
        if (then !== undefined) {
          near(Number(after), (then / most) * 100, 0.0006, `${name} after`);
          includes(plain(inside!), label(then, spec));
        }
        return value;
      });
      if (spec.sort !== "none") equals(order, order.toSorted((a, b) => (spec.sort === "asc" ? a - b : b - a)));
      equals(rowsOf(html).toSorted(), spec.data.map(([name, ...values]) => [name, ...values.map((n) => cell(n!, spec))]).toSorted());
    }),
  ));

it("every bar of the still is as long as its number", () =>
  holds(barsSpec, (spec) =>
    Effect.gen(function* () {
      const picture = yield* svg(spec);
      const track = numberIn(/<rect class="acs-track"[^>]*>/.exec(picture)![0], "width");
      const bars = all(/<rect class="acs-track"[^>]*>(?:<\/rect>)?<rect class="acs-(?:bar|was|key)"[^>]*>/g, picture).map(([pair]) => numberIn(pair.slice(pair.lastIndexOf("<rect")), "width"));
      const values = spec.sort === "none" ? spec.data : spec.data.toSorted((a, b) => (spec.sort === "asc" ? a[1] - b[1] : b[1] - a[1]));
      const numbers = values.flatMap(([, ...rest]) => rest as Array<number>);
      const most = Math.max(...numbers) || 1;
      equals(bars.length, numbers.length);
      bars.forEach((width, i) => near(width, numbers[i] === 0 ? 0 : Math.max(2, (numbers[i]! / most) * track), 0.02, `bar ${i}`));
    }),
  ));

it("every point stands at its number, and the axis reaches all of them", () =>
  holds(lineSpec, (spec) =>
    Effect.gen(function* () {
      const values = spec.data.flatMap(([, value]) => (value === null ? [] : [value]));
      const [low, high] = [Math.min(...values), Math.max(...values)];
      const runs = spec.data.map(([, value]) => (value === null ? "-" : "x")).join("").split(/-+/).map((run) => run.length);
      const html = yield* renderFragment(spec, "a");
      for (const [picture, prefix] of [[html, "ac"], [yield* svg(spec), "acs"]] as const) {
        const grid = all(new RegExp(`<line class="${prefix}-grid"[^>]*>`, "g"), picture).map(([tag]) => [numberIn(tag, "x1"), numberIn(tag, "y1"), numberIn(tag, "x2")] as const);
        const lines = all(/ points="([^"]*)"/g, picture).map(([, text]) => text!.split(" ").map((pair) => pair.split(",").map(Number) as [number, number]));
        equals(lines.map((line) => line.length), runs); // a gap breaks the line where it is
        const points = lines.flat();
        const [floor, ceiling] = [Math.max(...grid.map(([, y]) => y)), Math.min(...grid.map(([, y]) => y))];
        isTrue(grid.length >= 3 && grid.length <= 7, `${grid.length} ticks`);
        const [left, , right] = grid[0]!;
        const places = spec.data.flatMap(([, value], i) => (value === null ? [] : [i]));
        points.forEach(([x], n) => near(x, left + (places[n]! / (spec.data.length - 1)) * (right - left), 0.011, `point ${n} across`));
        // Two values and their heights give the scale; every other point has to agree with it.
        const [bottom, top] = [points[values.indexOf(low)]![1], points[values.indexOf(high)]![1]];
        isTrue(bottom <= floor && top >= ceiling, "a point is off the axis");
        if (high - low > Math.max(Math.abs(low), Math.abs(high)) * 1e-9 && high - low > 1e-300) points.forEach(([, y], n) => near(low + ((bottom - y) / (bottom - top)) * (high - low), values[n]!, ((high - low) / (bottom - top)) * 0.03, `point ${n}`));
      }
      const reads = all(/<span class="ac-read[^"]*">(.*?)<\/span>/gs, html).map(([, text]) => plain(text!));
      equals(reads, spec.data.map(([name, value]) => `${name} · ${label(value, spec)}`));
      equals(rowsOf(html), spec.data.map(([name, value]) => [name, cell(value, spec)]));
    }),
  ));

it("the axis labels name the heights they stand at", () =>
  Effect.gen(function* () {
    for (const [low, high] of [[280, 420], [0, 1], [-50, 30], [0.001, 0.0042], [0.1, 0.3], [12_000, 98_000], [1_234_000, 1_234_900], [5, 5], [0, 0], [-1e-320, 0], [999_999_999_999_999, 1e15]] as const) {
      const source = { kind: "line", title: "t", data: [["a", low], ["b", high], ["c", low]] };
      const read = (text: string) => Number(text.replace(/,/g, "").replace(/[kMB]$/, "")) * ({ k: 1e3, M: 1e6, B: 1e9 }[text.at(-1)!] ?? 1);
      for (const [picture, prefix] of [[yield* renderFragment(source), "ac"], [yield* svg(source), "acs"]] as const) {
        const ticks = all(new RegExp(`y1="([\\d.]+)"[^>]*>(?:</line>)?<text class="${prefix}-axis"[^>]*>([^<]*)<`, "g"), picture).map(([, y, text]) => ({ y: Number(y), value: read(text!) }));
        equals(new Set(ticks.map(({ value }) => value)).size, ticks.length);
        const [first, last] = [ticks[0]!, ticks.at(-1)!];
        const [, , , height] = /viewBox="([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)"/.exec(picture)!.slice(1).map(Number);
        isTrue(first.y <= height! - 30 && last.y >= 0, "the axis is inside the picture");
        isTrue(ticks.length >= 3 && first.y > last.y && first.value < last.value, "the axis runs up");
        const valueAt = (y: number) => first.value + ((first.y - y) / (first.y - last.y)) * (last.value - first.value);
        const slack = (last.value - first.value) * 0.001;
        for (const { y, value } of ticks) near(valueAt(y), value, slack, "tick");
        const points = /points="([^"]*)"/.exec(picture)![1]!.split(" ").map((pair) => Number(pair.split(",")[1]));
        [low, high, low].forEach((value, i) => near(valueAt(points[i]!), value, slack, `${low} to ${high}, point ${i}`));
      }
    }
  }));

it("a donut's ring and a unit grid count what the source says", () =>
  holds(shareSpec, ({ part, whole }) =>
    Effect.gen(function* () {
      const donut = { kind: "donut", title: "Donut", part, whole, noun: "files" };
      for (const picture of [yield* renderFragment(donut), yield* svg(donut)]) {
        const [on, off] = /stroke-dasharray="([\d.]+) ([\d.]+)"/.exec(picture)!.slice(1).map(Number) as [number, number];
        near(on, (part / whole) * 100, 0.0006, "ring");
        near(on + off, 100, 0.0011, "circle");
        includes(picture, `${part} / ${whole} files`);
        includes(plain(picture), percent(part, whole));
      }
      const units = { kind: "units", title: "Units", part, whole, hit: "failed", miss: "passed" };
      const html = yield* renderFragment(units);
      const cells = html.slice(html.indexOf("ac-units"), html.indexOf('"ac-key"'));
      const still = yield* svg(units);
      equals(all(/class="ac-unit( is-hit)?"/g, cells).length, whole);
      equals(all(/class="ac-unit is-hit"/g, cells).length, part);
      equals(all(/<rect class="acs-(hit|unit)"/g, still).length, whole + 2); // and two in the key
      equals(all(/<rect class="acs-hit"/g, still).length, part + 1);
      for (const picture of [html, still]) for (const said of [`failed: ${part}`, `passed: ${whole - part}`]) includes(plain(picture), said);
    }),
  ));

it("numbers read as they are", () =>
  Effect.sync(() => {
    equals([0.00123, 0.1 + 0.2, 1234.567, -4, -0, 98_765].map((n) => label(n, {})), ["0.00123", "0.3", "1,234.57", "-4", "0", "98,765"]);
    equals([label(-3.5, { prefix: "$", decimals: 2 }), label(1, { unit: " run| runs" }), label(0, { unit: " run| runs" }), label(12, { unit: "%" })], ["-$3.50", "1 run", "0 runs", "12%"]);
    equals([cell(1234.5678, {}), cell(2, { prefix: "$", decimals: 2 })], ["1,234.5678", "$2.00"]);
    equals([[0, 7], [7, 7], [1, 3000], [3, 40], [18, 25], [199, 200], [9999, 10_000]].map(([a, b]) => percent(a!, b!)), ["0%", "100%", "<0.1%", "7.5%", "72%", "99.5%", ">99.9%"]);
    equals(tickLabels([0, 20_000, 40_000]), ["0", "20k", "40k"]);
    equals(tickLabels([1_234_000, 1_234_500]), ["1,234,000", "1,234,500"]);
  }));

it("a screen reader hears the title, the numbers and the notes", () =>
  Effect.gen(function* () {
    const said = (html: string) => plain(/aria-label="([^"]*)"/.exec(html)![1]!);
    const bars = { kind: "bars", title: "Builds", unit: " s", notes: { a: "slow" }, data: [["a", 10, 5], ["b", 4, 8]] };
    equals(said(yield* renderFragment(bars)), "Builds: a 10 s to 5 s (slow), b 4 s to 8 s");
    const line = { kind: "line", title: "Latency", description: "It fell.", unit: " ms", data: [["W1", 9], ["W2", 12], ["W3", 7]] };
    equals(said(yield* renderFragment(line)), "Latency: It fell. W1 9 ms to W3 7 ms; low 7 ms, high 12 ms");
    equals(said(yield* renderFragment({ kind: "line", title: "Signups", data: [["W1", 40], ["W2", null], ["W3", 90]] })), "Signups: W1 40 to W3 90; low 40, high 90; no data for W2");
    equals(said(yield* svg({ kind: "units", title: "Runs", part: 2, whole: 9, noun: "runs", hit: "failed" })), "Runs: 2 of 9 runs failed");
    equals(said(yield* svg({ kind: "donut", title: "Files", part: 1, whole: 4 })), "Files: 25%, 1 of 4");
  }));

it("bad sources are refused with the reason", () =>
  Effect.gen(function* () {
    const bars = (more: object) => ({ kind: "bars", title: "t", data: [["a", 1], ["b", 2]], ...more });
    const line = (more: object) => ({ kind: "line", title: "t", data: [["a", 1], ["b", 2]], ...more });
    const cases: ReadonlyArray<readonly [unknown, string]> = [
      ["{", "not JSON"], [{ kind: "pie" }, "bars, line, donut, units"], [null, "kind is one of"],
      [bars({ data: [["a", "1"]] }), '["data"][0][1]'], [bars({ data: [["a", 1], ["b", 2, 3]] }), "third number"], [bars({ data: [["a", -1]] }), "negative"], [bars({ data: [] }), "empty"],
      [bars({ data: [["a", 1], ["a", 2]] }), "same label"], [bars({ key: "c" }), '"c" is not one of the labels'], [bars({ notes: { c: "x" } }), '"c" is not one of the labels'],
      [bars({ colour: "red" }), "colour"], [bars({ title: "" }), "title"], [bars({ columns: ["one"] }), "2 names"], [bars({ switch: "Show" }), "third number"],
      [line({ data: [["a", 1]] }), "2 points"], [line({ data: [["a", 1], ["b", null]] }), "first and the last"], [line({ min: 2 }), "cuts off 1"], [line({ max: 1 }), "cuts off 2"],
      [{ kind: "donut", title: "t", part: 30, whole: 25 }, "0 to whole"], [{ kind: "units", title: "t", part: 5, whole: 160, hit: "x" }, "1 to 100"], [{ kind: "units", title: "t", part: 5, whole: 60 }, "hit"],
      [{ kind: "units", title: "t", part: 5, whole: 60, hit: "x", tone: "pink" }, "tone"],
    ];
    for (const [source, reason] of cases) {
      const error = yield* Effect.flip(parseChart(source));
      isTrue(error instanceof ChartSourceError);
      includes(error.message, reason);
    }
  }));

it("text from the source can't become markup", () =>
  Effect.gen(function* () {
    const evil = '</metadata><script>alert(1)</script>"><img onerror=x>';
    const sources = [
      { kind: "bars", title: evil, unit: evil, key: evil, notes: { [evil]: evil }, switch: evil, columns: [evil, evil, evil], data: [[evil, 1, 2]] },
      { kind: "line", title: evil, unit: evil, data: [[evil, 1], [evil, 2]] },
      { kind: "donut", title: evil, part: 1, whole: 2, noun: evil },
      { kind: "units", title: evil, part: 1, whole: 2, hit: evil, miss: evil },
    ];
    for (const source of sources) for (const out of [yield* renderFragment(source, "a"), yield* svg(source), yield* renderPage(source, { theme: "ink", mode: "auto" })]) notMatch(out, /<script|<img/);
  }));

const page = `<!doctype html><html><head><title>t</title><style>body{color:red}</style></head><body><!-- chart:cost --><p>kept</p><!-- chart:trend --></body></html>`;
const cost = { kind: "bars", title: "Cost", prefix: "$", data: [["a", 1], ["b", 2]] };
const trend = { kind: "line", title: "Trend", data: [["a", 1], ["b", 2]] };

it("embed fills the slots, and does it again without a second copy", () =>
  Effect.gen(function* () {
    const once = yield* embedCharts(page, new Map<string, unknown>([["cost", cost], ["trend", trend]]));
    equals(yield* embedCharts(once, new Map<string, unknown>([["cost", cost], ["trend", trend]])), once);
    includes(once, "body{color:red}");
    includes(once, "<p>kept</p>");
    includes(once, "$2");
    equals(all(/<figure class="arc-chart"/g, once).length, 2);
    equals(all(/@keyframes ac-grow/g, once).length, 1);
    const changed = yield* embedCharts(once, new Map([["cost", { ...cost, data: [["a", 1], ["b", 77]] }]]));
    includes(changed, "$77");
    includes(changed, "Trend");
    notMatch(changed, /\$2</);
    includes((yield* Effect.flip(embedCharts(page, new Map([["other", cost]])))).message, "<!-- chart:other -->");
    includes((yield* Effect.flip(embedCharts(page + page, new Map([["cost", cost]])))).message, "2 slots");
    includes(yield* embedCharts("<head></head><!-- chart:cost -->", new Map([["cost", cost]])), "<style>\n/* arc-chart */");
  }));

it("the command line writes each file, and says what is wrong in one line", () =>
  Effect.gen(function* () {
    const [fs, path, spawner] = [yield* FileSystem.FileSystem, yield* Path.Path, yield* ChildProcessSpawner.ChildProcessSpawner];
    const skill = path.dirname(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))));
    const out = yield* fs.makeTempDirectoryScoped({ prefix: "arc-chart-" });
    const cli = (...args: ReadonlyArray<string>) => spawner.string(ChildProcess.make(process.execPath, [path.join(skill, "src/cli.ts"), ...args]), { includeStderr: true });
    yield* Effect.forEach(yield* fs.readDirectory(path.join(skill, "examples")), Effect.fnUntraced(function* (file) {
      const name = path.basename(file, ".json");
      yield* cli("render", path.join(skill, "examples", file), "-o", out, "-f", "html,svg,png,fragment", "--mode", "dark");
      const png = yield* fs.readFile(path.join(out, `${name}.png`));
      equals([...png.slice(1, 4)], [80, 78, 71]);
      equals(new DataView(png.buffer, png.byteOffset).getUint32(16), 1280);
      match(yield* fs.readFileString(path.join(out, `${name}.html`)), /^<!doctype html>/);
      match(yield* fs.readFileString(path.join(out, `${name}.svg`)), /^<svg [^>]*><style>.*<metadata>\{.*\}<\/metadata><\/svg>\n$/s);
      match(yield* fs.readFileString(path.join(out, `${name}.fragment.html`)), /^<style>.*<\/figure>\n$/s);
    }), { concurrency: 4 });
    yield* fs.writeFileString(path.join(out, "bad.json"), '{"kind":"bars","title":"t","data":[["a","1"]]}');
    equals(yield* cli("render", path.join(out, "bad.json"), "-o", out), 'arc-chart: bars: Expected number at ["data"][0][1]\n');
  }));

it("the library reaches for no file and no process", () =>
  Effect.gen(function* () {
    const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path];
    const src = path.join(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))), "../src");
    const seen = new Set<string>();
    const visit = (file: string): Effect.Effect<void, unknown> =>
      Effect.gen(function* () {
        if (seen.has(file)) return;
        seen.add(file);
        const code = yield* fs.readFileString(path.join(src, file));
        notMatch(code, /from "(node:|@effect\/platform|@resvg)|\bprocess\.(env|argv|platform|stdout)/);
        for (const [, next] of all(/from "\.\/([\w.]+)"/g, code)) yield* visit(next!);
      });
    yield* visit("index.ts");
    isTrue(seen.has("render.ts") && seen.has("css.ts"));
    includes(chartCss({ theme: "chalk", mode: "light" }), "--ac-accent:#0f766e");
  }));
