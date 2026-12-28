/** Every mark is read back from the drawn markup and compared with the JSON source. No browser, no network. */
import { Effect, FileSystem, Path } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { equals, includes, isTrue, match } from "effect/testing/Assert";
import fc from "fast-check";
import { tint, valueAt } from "../src/clock.ts";
import { heat, HOLD, LEVELS, radiusOf } from "../src/ground.ts";
import { ChartSourceError, KINDS, parseChart, renderFigure, renderGallery, renderPage, renderSvg, SHAPES, SURFACE_NAMES, surfaceOf } from "../src/index.ts";
import { label, niceTicks, short } from "../src/numbers.ts";
import { isStory } from "../src/story.ts";
import { frameTimes } from "../src/video.ts";
import { all, groundIn, header, holds, inView, it, layout, named, near, numberIn, onGround, plain, share, SIZES, spotIn, spotOf, tableOf } from "./helpers.ts";

const svg = (chart: object, at?: number) => renderSvg(JSON.stringify(chart), { theme: "arc", mode: "light", ...(at === undefined ? {} : { at }) });
const drawnEvents = (still: string) => all(/<g class="sc-ev" transform="translate\(([-\d.]+) ([-\d.]+)\)">(.*?)<\/g>/g, still);
const problem = (chart: unknown) => Effect.flip(parseChart(typeof chart === "string" ? chart : JSON.stringify(chart)));
const RESULTS = ["scored", "saved", "wide", "blocked"] as const;

it("every event is drawn at its spot on the ground, whichever way the numbers run and the ground is turned", () =>
  holds(fc.tuple(layout, fc.array(fc.tuple(share, share, fc.option(fc.constantFrom(...RESULTS), { nil: undefined })), { minLength: 1, maxLength: 24 })), ([how, list]) =>
    Effect.gen(function* () {
      const events = list.map(([a, b, result]) => { const [x, y] = spotOf(how, a, b); return { x, y, ...(result === undefined ? {} : { result }) }; });
      const source = { chart: "events", ...header(how), events };
      const still = yield* svg(source);
      const g = groundIn(still);
      // The ground keeps its proportions: one unit is as many pixels along as across.
      const [long, wide] = [g.x1 - g.x0, g.y1 - g.y0];
      near(g.up ? g.width / wide : g.width / long, g.up ? g.height / long : g.height / wide, 0.001, "scale");
      const shown = events.map((e) => ({ ...e, at: onGround(how, e.x, e.y) })).filter((e) => inView(how, e.at));
      const drawn = drawnEvents(still);
      equals(drawn.length, shown.length);
      const { shapes, warnings } = (yield* parseChart(JSON.stringify(source))) as { shapes: ReadonlyArray<readonly [string, string]>; warnings: ReadonlyArray<string> };
      equals(warnings.length, shown.length === events.length ? 0 : 1);
      drawn.forEach(([, x, y, inside], i) => {
        const [wx, wy] = spotIn(g, shown[i]!.at);
        near(Number(x), wx, 0.06, `event ${i} x`);
        near(Number(y), wy, 0.06, `event ${i} y`);
        // What happened is the mark's shape: one shape for each result, and a dot for none.
        const shape = shown[i]!.result === undefined ? "dot" : shapes.find(([name]) => name === shown[i]!.result)![1];
        const tag = { dot: /^<circle class="sc-f /, ring: /^<circle class="sc-o sc-ring /, star: /^<polygon class="sc-f /, cross: /^<path class="sc-o /, diamond: /^<polygon class="sc-f /, square: /^<rect class="sc-f / }[shape]!;
        match(inside!, tag);
      });
      equals(new Set(shapes.map(([, shape]) => shape)).size, shapes.length);
    }),
  ));

it("a larger value is a larger mark, by area, and an arrow ends where the source says", () =>
  Effect.gen(function* () {
    const still = yield* svg({ chart: "events", surface: "soccer", events: [{ x: 20, y: 20, value: 1 }, { x: 40, y: 20, value: 4, to: [60, 40] }, { x: 60, y: 20, value: 0 }] });
    const radii = drawnEvents(still).map(([, , , inside]) => numberIn(inside!, "r"));
    equals(radii.map((r) => Math.round(r * 10) / 10), [radiusOf(1, 4), radiusOf(4, 4), radiusOf(0, 4)].map((r) => Math.round(r * 10) / 10));
    near((radii[1]! - 3) ** 2 / (radii[0]! - 3) ** 2, 4, 0.2, "area by value");
    const [tipX, tipY] = /<polygon class="sc-head" points="([-\d.]+),([-\d.]+) /.exec(still)!.slice(1).map(Number);
    const [wx, wy] = spotIn(groundIn(still), [60, 40]);
    near(tipX!, wx, 0.06, "arrow x");
    near(tipY!, wy, 0.06, "arrow y");
  }));

it("each zone holds the count of the events inside it, and is filled by its share of the largest", () =>
  holds(fc.tuple(layout, fc.integer({ min: 1, max: 6 }), fc.integer({ min: 1, max: 5 }), fc.array(fc.tuple(share, share), { minLength: 1, maxLength: 40 })), ([how, cols, rows, list]) =>
    Effect.gen(function* () {
      const events = list.map(([a, b]) => { const [x, y] = spotOf(how, a, b); return { x, y }; });
      const figure = yield* renderFigure(JSON.stringify({ chart: "zones", ...header(how), grid: [cols, rows], events }));
      const g = groundIn(figure);
      const counts = Array.from({ length: rows }, () => Array.from({ length: cols }, () => 0));
      for (const e of events) {
        const at = onGround(how, e.x, e.y);
        if (!inView(how, at)) continue;
        counts[Math.min(rows - 1, Math.floor(((at[1] - g.y0) / (g.y1 - g.y0)) * rows))]![Math.min(cols - 1, Math.floor(((at[0] - g.x0) / (g.x1 - g.x0)) * cols))]! += 1;
      }
      const most = Math.max(...counts.flat()) || 1;
      equals(tableOf(figure).slice(1).map((row) => row.slice(1).map(Number)), counts);
      const cells = all(/<rect class="sc-h sc-gap[^>]*>/g, figure);
      equals(cells.length, cols * rows);
      for (const [tag] of cells) {
        const [col, row] = /data-zone="(\d+) (\d+)"/.exec(tag)!.slice(1).map(Number);
        equals(numberIn(tag, "fill-opacity"), heat(counts[row! - 1]![col! - 1]! / most));
        // The cell covers its zone of the ground.
        const [ax, ay] = spotIn(g, [g.x0 + ((col! - 1) * (g.x1 - g.x0)) / cols, g.y0 + ((row! - 1) * (g.y1 - g.y0)) / rows]);
        const [bx, by] = spotIn(g, [g.x0 + (col! * (g.x1 - g.x0)) / cols, g.y0 + (row! * (g.y1 - g.y0)) / rows]);
        near(numberIn(tag, "x"), Math.min(ax, bx), 0.06, "zone x");
        near(numberIn(tag, "y"), Math.min(ay, by), 0.06, "zone y");
        near(numberIn(tag, "width"), Math.abs(bx - ax), 0.11, "zone width");
      }
    }),
  ));

/** The area and the middle of the pieces of one band, read from its path. */
const bandIn = (still: string, level: number) => {
  const d = new RegExp(`data-level="${level}" d="([^"]*)"`).exec(still)![1]!;
  let [area, cx, cy] = [0, 0, 0];
  for (const piece of d.split("Z").filter((p) => p !== "")) {
    const points = piece.slice(1).split("L").map((p) => p.split(" ").map(Number) as [number, number]);
    for (const [i, [x, y]] of points.entries()) {
      const [nx, ny] = points[(i + 1) % points.length]!;
      const cross = x * ny - nx * y;
      area += cross / 2; cx += ((x + nx) * cross) / 6; cy += ((y + ny) * cross) / 6;
    }
  }
  const corners = d.split("Z").filter((p) => p !== "").flatMap((piece) => piece.slice(1).split("L").map((p) => p.split(" ").map(Number) as [number, number]));
  return { area: Math.abs(area), middle: [cx / area, cy / area] as const, corners };
};

it("the bands of a density chart close in on where the events lie thickest", () =>
  holds(fc.tuple(named, fc.constantFrom("across" as const, "up" as const), fc.double({ min: 0.25, max: 0.75, noNaN: true }), fc.double({ min: 0.25, max: 0.75, noNaN: true })), ([surface, orient, a, b]) =>
    Effect.gen(function* () {
      const [long, wide] = SIZES[surface];
      const centre = [a * long, b * wide] as const;
      // A tight knot of events around one spot, and a few strays.
      const events = [...Array.from({ length: 30 }, (_, i) => ({ x: centre[0] + Math.cos(i) * 0.002 * long, y: centre[1] + Math.sin(i) * 0.002 * long })), { x: 0.05 * long, y: 0.05 * wide }, { x: 0.95 * long, y: 0.95 * wide }];
      const still = yield* svg({ chart: "density", surface, orient, events, bandwidth: 0.05 * long });
      const g = groundIn(still);
      const bands = LEVELS.map((level) => bandIn(still, level));
      bands.forEach((band, i) => { if (i > 0) isTrue(band.area < bands[i - 1]!.area, `band ${i} is smaller than the one under it`); });
      const [wx, wy] = spotIn(g, centre);
      near(bands.at(-1)!.middle[0], wx, g.width / 60, "thickest x");
      near(bands.at(-1)!.middle[1], wy, g.width / 60, "thickest y");
      // The events are as good as one bell as wide as the bandwidth, so each band is a disc: it ends where the bell falls to its level.
      const unit = g.up ? g.height / (g.x1 - g.x0) : g.width / (g.x1 - g.x0);
      const radius = Math.sqrt(-2 * Math.log(LEVELS[0])) * 0.05 * long * unit;
      near(bands[0]!.area / (Math.PI * radius ** 2), 1, 0.04, "widest band's size");
      const reach = Math.max(...bands[0]!.corners.map(([x, y]) => Math.hypot(x - wx, y - wy)));
      near(reach / radius, 1, 0.03, "widest band's edge");
    }),
  ));

const track = fc.array(fc.tuple(fc.integer({ min: 0, max: 80 }), fc.double({ min: 0.05, max: 0.95, noNaN: true }), fc.double({ min: 0.05, max: 0.95, noNaN: true })), { minLength: 2, maxLength: 6 }).filter((points) => new Set(points.map(([t]) => t)).size === points.length);

it("at any second, everyone on a tracks chart is where their track says, and the bar under it shows the time", () =>
  holds(fc.tuple(named, fc.constantFrom("across" as const, "up" as const), fc.array(track, { minLength: 1, maxLength: 5 }), fc.double({ min: 0, max: 1, noNaN: true })), ([surface, orient, tracks, when]) =>
    Effect.gen(function* () {
      const [long, wide] = SIZES[surface];
      const source = { chart: "tracks", surface, orient, tracks: tracks.map((points) => ({ points: points.map(([t, a, b]) => ({ t: t / 10, x: a * long, y: b * wide })) })) };
      const duration = Math.max(...source.tracks.flatMap(({ points }) => points.map((p) => p.t)));
      if (duration === 0) return;
      const at = Math.round(when * duration * 100) / 100;
      const still = yield* svg(source, at);
      const g = groundIn(still);
      for (const [i, { points }] of source.tracks.entries()) {
        const sorted = [...points].sort((p, q) => p.t - q.t);
        const next = sorted.findIndex((p) => p.t > at);
        const [p, q] = next === 0 ? [sorted[0]!, sorted[0]!] : next < 0 ? [sorted.at(-1)!, sorted.at(-1)!] : [sorted[next - 1]!, sorted[next]!];
        const part = p === q ? 0 : (at - p.t) / (q.t - p.t);
        const [wx, wy] = spotIn(g, [p.x + (q.x - p.x) * part, p.y + (q.y - p.y) * part]);
        const [, x, y] = new RegExp(`<g class="sc-who sc-m${i}" transform="translate\\(([-\\d.]+) ([-\\d.]+)\\)"`).exec(still)!;
        near(Number(x), wx, 0.06, `track ${i} x`);
        near(Number(y), wy, 0.06, `track ${i} y`);
      }
      const done = /<rect class="sc-done"[^>]*>/.exec(still)![0];
      near(numberIn(done, "width") / g.width, at / duration, 0.001, "time bar");
      // The picture that plays reaches each point at that point's share of the run, and then holds the end.
      const moving = yield* svg(source);
      const first = [...source.tracks[0]!.points].sort((p, q) => p.t - q.t);
      const stops = all(/([\d.]+)%\{transform:translate/g, /@keyframes [\w-]+-m0\{(.*?)\}\}/.exec(moving)![1]! + "}").map(([, percent]) => Number(percent));
      equals(stops.length, first.length + 2);
      first.forEach((point, k) => near(stops[k + 1]!, (point.t / (duration + HOLD)) * 100, 0.001, `stop ${k}`));
      includes(moving, "@media (prefers-reduced-motion:no-preference)");
      equals(all(/@keyframes|animation:/g, still).length, 0);
    }),
  ));

const pathPoints = (d: string) => {
  const points: Array<[number, number]> = [];
  for (const [, command, a, b] of all(/([MLHV])([-\d.]+)(?: ([-\d.]+))?/g, d)) {
    if (command === "M" || command === "L") points.push([Number(a), Number(b)]);
    else if (command === "V") points.push([points.at(-1)![0], Number(a)]);
    else points.push([Number(a), points.at(-1)![1]]);
  }
  return points;
};
const timed = fc.tuple(fc.array(fc.integer({ min: 1, max: 30 }), { minLength: 1, maxLength: 5 }), fc.array(fc.array(fc.tuple(fc.double({ min: 0, max: 1, noNaN: true }), fc.integer({ min: -400, max: 900 })), { minLength: 2, maxLength: 9 }), { minLength: 1, maxLength: 3 }), fc.boolean());

it("every point of a timeline stands at its time and under the axis that measures it", () =>
  holds(timed, ([lengths, lines, step]) =>
    Effect.gen(function* () {
      const total = lengths.reduce((sum, n) => sum + n * 60, 0);
      const series = lines.map((points, i) => ({ name: `s${i}`, points: points.map(([when, value]) => ({ t: Math.round(when * total), value: value / 10 })).sort((p, q) => p.t - q.t).filter((p, k, list) => k === 0 || p.t !== list[k - 1]!.t) }));
      const source = { chart: "timeline", periods: lengths.map((n, i) => ({ name: `P${i + 1}`, length: n * 60 })), series, step, unit: "pts" };
      const still = yield* svg(source);
      const spec = (yield* parseChart(JSON.stringify(source))) as { min: number; max: number };
      const values = series.flatMap((s) => s.points.map((p) => p.value));
      isTrue(spec.min <= Math.min(0, ...values) && spec.max >= Math.max(...values), "the axis holds every value");
      const ticks = niceTicks(spec.min, spec.max);
      const grid = all(/<line class="sc-grid"[^>]*>/g, still).map(([tag]) => tag).filter((tag) => numberIn(tag, "y1") === numberIn(tag, "y2"));
      equals(grid.length, ticks.length);
      const [left, right] = [numberIn(grid[0]!, "x1"), numberIn(grid[0]!, "x2")];
      const [low, high] = [numberIn(grid[0]!, "y1"), numberIn(grid.at(-1)!, "y1")];
      const Y = (value: number) => low + ((value - ticks[0]!) / (ticks.at(-1)! - ticks[0]!)) * (high - low);
      grid.forEach((tag, i) => near(numberIn(tag, "y1"), Y(ticks[i]!), 0.11, `tick ${i}`));
      // The unit is on the top number only.
      equals(all(/<text class="sc-axis"[^>]*text-anchor="end">(.*?)<\/text>/g, still).map(([, text]) => plain(text!)), ticks.map((tick, i) => label(tick, { unit: i === ticks.length - 1 ? "pts" : "", percent: false })));
      for (const s of series) {
        const drawn = pathPoints(new RegExp(`<path[^>]* d="([^"]*)"[^>]*data-series="${s.name}"`).exec(still)![1]!);
        const corners = step ? drawn.filter((_, k) => k === 0 || k % 2 === 0) : drawn;
        equals(corners.length, s.points.length);
        corners.forEach(([x, y], k) => {
          // The axis' own ends are read from the drawing, where they are rounded too.
          near(x, left + (s.points[k]!.t / total) * (right - left), 0.11, `${s.name} point ${k} x`);
          near(y, Y(s.points[k]!.value), 0.11, `${s.name} point ${k} y`);
        });
      }
    }),
  ));

it("a chance to win is one side's over the baseline and the other's under it, and a moment sits on the line", () =>
  Effect.gen(function* () {
    const source = { chart: "timeline", percent: true, baseline: 0.5, sides: [{ id: "A", name: "Ayes" }, { id: "B", name: "Bees" }], periods: [{ name: "H1", length: 100 }, { name: "H2", length: 100 }], series: [{ side: "A", points: [{ t: 0, value: 0.5 }, { t: 100, value: 0.9 }, { t: 200, value: 0.1 }] }], moments: [{ t: 50, side: "A", result: "score", label: "1-0" }, { t: 150, side: "B", result: "score" }] };
    const figure = yield* renderFigure(JSON.stringify(source));
    const base = numberIn(/<line class="sc-base"[^>]*>/.exec(figure)![0], "y1");
    const [over, under] = ["over", "under"].map((name) => new RegExp(`-${name}"><rect([^>]*)>`).exec(figure)![1]!);
    near(numberIn(over!, "y") + numberIn(over!, "height"), base, 0.11, "the upper half ends at the baseline");
    near(numberIn(under!, "y"), base, 0.06, "the lower half starts at it");
    equals(all(/class="sc-o sc-series sc-t-(s\d)"[^>]*clip-path="url\(#[\w-]+-(over|under)\)"/g, figure).map(([, tone, half]) => `${tone} ${half}`), ["s1 over", "s2 under"]);
    const grid = all(/<line class="sc-grid"[^>]*>/g, figure).map(([tag]) => tag).filter((tag) => numberIn(tag, "y1") === numberIn(tag, "y2"));
    const Y = (value: number) => numberIn(grid[0]!, "y1") + value * (numberIn(grid.at(-1)!, "y1") - numberIn(grid[0]!, "y1"));
    const spec = (yield* parseChart(JSON.stringify(source))) as { series: ReadonlyArray<Parameters<typeof valueAt>[0]> };
    drawnEvents(figure).forEach(([, , y], i) => near(Number(y), Y(valueAt(spec.series[0]!, source.moments[i]!.t, false)), 0.06, `moment ${i}`));
    equals(tableOf(figure), [["Time", "Period", "Side", "Result", "Label", "Ayes"], ["0:50", "H1", "Ayes", "score", "1-0", "70%"], ["2:30", "H2", "Bees", "score", "", "50%"]]);
  }));

it("the score by period shows every score, adds them up, and tints each by its share of the highest", () =>
  holds(fc.tuple(fc.integer({ min: 1, max: 9 }), fc.integer({ min: 1, max: 4 })).chain(([periods, sides]) => fc.array(fc.array(fc.integer({ min: 0, max: 45 }), { minLength: periods, maxLength: periods }), { minLength: sides, maxLength: sides })), (scores) =>
    Effect.gen(function* () {
      const source = { chart: "periods", periods: scores[0]!.map((_, i) => `P${i + 1}`), scores: scores.map((values, i) => ({ side: `T${i}`, values })) };
      const figure = yield* renderFigure(JSON.stringify(source));
      const most = Math.max(1e-9, ...scores.flat());
      equals(tableOf(figure).slice(1), scores.map((values, i) => [`T${i}`, ...values.map(String), String(values.reduce((sum, v) => sum + v, 0))]));
      const cells = all(/<rect class="sc-h sc-t-s\d"[^>]*data-score="(\d+)"[^>]*>/g, figure);
      equals(cells.map(([, score]) => Number(score)), scores.flat());
      cells.forEach(([tag, score]) => equals(numberIn(tag, "fill-opacity"), tint(Number(score) / most)));
      equals(all(/<text class="sc-title sc-big"[^>]*>(.*?)<\/text>/g, figure).map(([, text]) => plain(text!)), scores.map((values) => short(values.reduce((sum, v) => sum + v, 0))));
    }),
  ));

it("each bar of a comparison is as long as its number against the larger of the two, and grows from the middle", () =>
  holds(fc.array(fc.tuple(fc.integer({ min: 0, max: 500 }), fc.integer({ min: 0, max: 500 })), { minLength: 1, maxLength: 8 }), (pairs) =>
    Effect.gen(function* () {
      const figure = yield* renderFigure(JSON.stringify({ chart: "compare", sides: [{ id: "a", name: "Left" }, { id: "b", name: "Right" }], stats: pairs.map((values, i) => ({ name: `stat ${i}`, values })) }));
      const rails = all(/<rect class="sc-rail-fill"[^>]*>/g, figure).map(([tag]) => tag);
      const bars = all(/<rect class="sc-h sc-bar sc-t-(s\d)"[^>]*>/g, figure);
      equals(bars.length, pairs.length * 2);
      pairs.forEach(([a, b], i) => {
        const most = Math.max(a, b) || 1;
        const [left, right] = [bars[i * 2]!, bars[i * 2 + 1]!];
        equals([left[1], right[1]], ["s1", "s2"]);
        const half = numberIn(rails[i * 2]!, "width");
        near(numberIn(left[0], "width"), (a / most) * half, 0.06, `left ${i}`);
        near(numberIn(right[0], "width"), (b / most) * half, 0.06, `right ${i}`);
        near(numberIn(left[0], "x") + numberIn(left[0], "width"), numberIn(rails[i * 2]!, "x") + half, 0.11, `left ${i} ends at the middle`);
        equals(numberIn(right[0], "x"), numberIn(rails[i * 2 + 1]!, "x"));
      });
      equals(tableOf(figure).slice(1), pairs.map(([a, b], i) => [`stat ${i}`, short(a), short(b)]));
    }),
  ));

it("every ground's lines lie inside it and are the same at both ends", () =>
  Effect.sync(() => {
    for (const name of SURFACE_NAMES.filter((n) => n !== "plane")) {
      const { length, width, prims } = surfaceOf(name as Exclude<(typeof SURFACE_NAMES)[number], "plane">);
      const key = (x: number, y: number) => `${Math.round(Math.min(x, length - x) * 100)} ${Math.round(y * 100)}`;
      const ends = new Map<string, number>();
      for (const p of prims) {
        const spots = p.t === "line" || p.t === "box" || p.t === "ticks" ? [p.a, p.b] : p.t === "word" ? [p.at] : p.t === "arc" ? [p.c] : [[p.c[0] - ("r" in p ? p.r : 0), p.c[1]] as const, [p.c[0] + ("r" in p ? p.r : 0), p.c[1]] as const];
        for (const [x, y] of spots) {
          isTrue(x >= -1e-9 && x <= length + 1e-9 && y >= -1e-9 && y <= width + 1e-9, `${name}: a ${p.t} at ${x}, ${y} is off the ground`);
          if (Math.abs(x - length / 2) > 1e-9) ends.set(`${p.t} ${key(x, y)}`, (ends.get(`${p.t} ${key(x, y)}`) ?? 0) + (x < length / 2 ? 1 : -1));
        }
      }
      for (const [what, balance] of ends) equals([name, what, balance], [name, what, 0]);
    }
  }));

it("a source that can't be drawn is refused in one line that says what to change", () =>
  Effect.gen(function* () {
    const cases: ReadonlyArray<readonly [unknown, RegExp]> = [
      ["{", /not JSON/],
      [{ chart: "pie" }, /chart/],
      [{ chart: "events", surface: "soccer", events: [], colour: "red" }, /colour/],
      [{ chart: "events", events: [] }, /needs "surface": one of football, soccer/],
      [{ chart: "events", surface: "plane", events: [] }, /"plane": \{"x": \[from, to\]/],
      [{ chart: "events", surface: "soccer", view: "half", span: [0, 50], events: [] }, /"view" or "span", not both/],
      [{ chart: "events", surface: "soccer", events: [{ x: 1, y: 1, value: -1 }] }, /event 1 has the value -1/],
      [{ chart: "events", surface: "soccer", sides: [{ id: "a", color: "red" }], events: [] }, /#rrggbb/],
      [{ chart: "events", surface: "soccer", events: Array.from({ length: 7 }, (_, i) => ({ x: 1, y: 1, side: `s${i}` })) }, /at most 6 sides/],
      [{ chart: "events", surface: "soccer", events: Array.from({ length: 7 }, (_, i) => ({ x: 1, y: 1, result: `r${i}` })) }, /more results than shapes/],
      [{ chart: "zones", surface: "hockey", grid: [0, 3], events: [] }, /whole numbers from 1 to 24/],
      [{ chart: "zones", surface: "hockey", grid: [2, 2], cells: [{ col: 3, row: 1, value: 1 }] }, /cols 1 to 2/],
      [{ chart: "zones", surface: "hockey", grid: [2, 2], max: 1, cells: [{ col: 1, row: 1, value: 5 }] }, /below the largest zone, 5/],
      [{ chart: "density", surface: "lacrosse", events: [{ x: 500, y: 1 }] }, /at least one event inside the view/],
      [{ chart: "tracks", surface: "football", tracks: [{ points: [{ t: 0, x: 1, y: 1 }] }] }, /never move/],
      [{ chart: "timeline", periods: ["Q1"], series: [] }, /period 1 needs a "length"/],
      [{ chart: "timeline", periods: [{ name: "Q1", length: 60 }], series: [{ points: [{ t: 61, value: 1 }] }] }, /outside the 60 seconds/],
      [{ chart: "timeline", periods: [{ name: "Q1", length: 60 }], range: [0, 1], series: [{ points: [{ t: 1, value: 2 }] }] }, /outside the range 0 to 1/],
      [{ chart: "periods", periods: ["1", "2"], scores: [{ side: "a", values: [1] }] }, /1 values for 2 periods/],
      [{ chart: "compare", sides: [{ id: "a" }], stats: [] }, /lists two; it lists 1/],
      [{ chart: "compare", sides: [{ id: "a" }, { id: "b" }], stats: [{ name: "x", values: [1, -2] }] }, /below 0/],
    ];
    for (const [source, wanted] of cases) {
      const error = yield* problem(source);
      isTrue(error instanceof ChartSourceError, "a ChartSourceError");
      match(error.message, wanted);
      isTrue(!error.message.includes("\n") && error.message.length < 320, `one short line: ${error.message}`);
    }
  }));

it("a result keeps the shape the source gives it, and the key lists results in the source's order", () =>
  Effect.gen(function* () {
    const still = yield* svg({ chart: "events", surface: "basketball", shapes: { made: "dot", missed: "ring" }, events: [{ x: 80, y: 20, result: "missed" }, { x: 82, y: 25, result: "made" }, { x: 70, y: 30, result: "blocked" }] });
    equals(all(/<g class="sc-sign"[^>]*>.*?<\/g><text[^>]*>(.*?)<\/text>/g, still).map(([, name]) => name), ["made", "missed", "blocked"]);
    const spec = yield* parseChart(JSON.stringify({ chart: "events", surface: "soccer", shapes: { a: "dot", b: "ring" }, events: [{ x: 1, y: 1, result: "c" }] }));
    equals(spec.kind === "events" ? spec.shapes : [], [["c", SHAPES[2]]]);
  }));

it("a side's own colour is on its marks, and a page follows the reader's system", () =>
  Effect.gen(function* () {
    const source = JSON.stringify({ chart: "events", title: "A & B <on> grass", surface: "soccer", sides: [{ id: "a", name: "Ayes", color: "#123456" }], events: [{ x: 10, y: 10, side: "a" }, { x: 20, y: 20, side: "b" }] });
    const page = yield* renderPage(source, { theme: "arc", mode: "auto" });
    equals(drawnEvents(page).map(([, , , inside]) => /fill="(#\w+)"/.exec(inside!)?.[1] ?? /sc-t-(s\d)/.exec(inside!)![1]), ["#123456", "s2"]);
    includes(page, "@media (prefers-color-scheme:dark)");
    match(page, /<title[^>]*>A &amp; B &lt;on&gt; grass<\/title>/);
    match(page, /role="img" aria-label="A &amp; B &lt;on&gt; grass: 2 events on a soccer ground"/);
    isTrue(!/<script/.test(page), "no script");
    const still = yield* renderSvg(source, { theme: "arc", mode: "dark" });
    isTrue(!still.includes("@media"), "a picture in one mode has no second set of colours");
    includes(still, `<metadata>${source.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</metadata>`);
  }));

it("a film shows every thirtieth of a second of the run, then holds its end", () =>
  Effect.sync(() => {
    const times = frameTimes(2);
    equals([times[0], times[30], times[60], times.at(-1)], [0, 1, 2, 2]);
    equals(times.length, Math.ceil((2 + HOLD) * 30) + 1);
  }));

it("the examples draw: every kind and every ground, as a page, a picture, a film and a gallery", () =>
  Effect.gen(function* () {
    const [fs, path, spawner] = [yield* FileSystem.FileSystem, yield* Path.Path, yield* ChildProcessSpawner.ChildProcessSpawner];
    const skill = path.dirname(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))));
    const out = yield* fs.makeTempDirectoryScoped({ prefix: "arc-sport-chart-" });
    const cli = (...args: ReadonlyArray<string>) => spawner.string(ChildProcess.make(process.execPath, [path.join(skill, "src/cli.ts"), ...args]), { includeStderr: true });
    // The story among the examples is not a chart of one kind: tests/story.test.ts draws it.
    const every = (yield* fs.readDirectory(path.join(skill, "examples"))).filter((file) => file.endsWith(".json")).sort();
    const files = yield* Effect.filter(every, (file) => Effect.map(fs.readFileString(path.join(skill, "examples", file)), (source) => !isStory(source)));
    equals(every.length - files.length, 1);
    const [kinds, grounds] = [new Set<string>(), new Set<string>()];
    yield* Effect.forEach(files, Effect.fnUntraced(function* (file) {
      const name = path.basename(file, ".json");
      const source = yield* fs.readFileString(path.join(skill, "examples", file));
      const spec = yield* parseChart(source);
      equals([name, spec.warnings], [name, []]);
      kinds.add(spec.kind);
      if ("ground" in spec) grounds.add(spec.ground.surface.name);
      yield* cli("render", path.join(skill, "examples", file), "-o", out, "--mode", "dark");
      const png = yield* fs.readFile(path.join(out, `${name}.png`));
      equals([...png.slice(1, 4)], [80, 78, 71]);
      equals(new DataView(png.buffer, png.byteOffset).getUint32(16), 1280);
      includes(yield* fs.readFileString(path.join(out, `${name}.html`)), `data-sport-chart="${spec.kind}"`);
      includes(yield* fs.readFileString(path.join(out, `${name}.svg`)), "<metadata>");
    }), { concurrency: 4 });
    equals([...kinds].sort(), [...KINDS].sort());
    equals([...grounds].sort(), [...SURFACE_NAMES].sort());

    includes(yield* cli("gallery", "-o", out), "index.html");
    const page = yield* fs.readFileString(path.join(out, "index.html"));
    equals(all(/<figure class="sc-figure">/g, page).length, files.length);
    equals(new Set(all(/<svg[^>]* id="([^"]*)"/g, page).map(([, id]) => id)).size, files.length);
    const made = yield* renderGallery([{ name: "one", source: '{"chart":"compare","sides":[{"id":"a"},{"id":"b"}],"stats":[{"name":"n","values":[1,2]}]}' }], { theme: "ink", mode: "light" }, "Mine");
    includes(made, "<h1>Mine</h1>");

    const guide = yield* cli("kinds");
    for (const word of [...KINDS, ...SURFACE_NAMES]) includes(guide, word);
    match(yield* cli("render", path.join(skill, "examples/line-score.json"), "-o", out, "--at", "1"), /arc-sport-chart: --at picks a second of tracks, a surface or a story; a periods chart holds still/);
    yield* fs.writeFileString(path.join(out, "bad.json"), '{"chart":"events","surface":"soccer","events":[{"x":1}]}');
    match(yield* cli("render", path.join(out, "bad.json"), "-o", out), /^arc-sport-chart: .*\by\b/);
    equals(yield* spawner.exitCode(ChildProcess.make(process.execPath, [path.join(skill, "src/cli.ts"), "render", path.join(out, "bad.json"), "-o", out])), 2);

    const hasFfmpeg = yield* spawner.exitCode(ChildProcess.make("ffmpeg", ["-version"])).pipe(Effect.map((code) => code === 0), Effect.catch(() => Effect.succeed(false)));
    if (!hasFfmpeg) return;
    yield* fs.writeFileString(path.join(out, "run.json"), '{"chart":"tracks","surface":"hockey","duration":0.4,"tracks":[{"points":[{"t":0,"x":20,"y":20},{"t":0.4,"x":120,"y":60}]}]}');
    yield* cli("render", path.join(out, "run.json"), "-o", out, "-f", "mp4", "--width", "320");
    const film = yield* fs.readFile(path.join(out, "run.mp4"));
    equals(new TextDecoder().decode(film.slice(4, 8)), "ftyp");
  }));
