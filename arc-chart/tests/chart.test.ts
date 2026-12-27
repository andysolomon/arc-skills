/** Every mark is read back from the drawn markup and compared with the Mermaid source. No browser, no network. */
import { Effect, FileSystem, Path } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { equals, includes, isTrue, match, notMatch } from "effect/testing/Assert";
import { embedCharts } from "../src/embed.ts";
import { FRAME, layoutPlot, layoutQuadrant, layoutRadar, niceTicks, SQUARE, type Tag } from "../src/geometry.ts";
import { chartCss, ChartSourceError, parseChart, renderFragment, renderPage, renderSvg, type QuadrantSpec, type RadarSpec, type XySpec } from "../src/index.ts";
import { cell, label, percent, tickLabels, widthOf } from "../src/numbers.ts";
import { all, counts, holds, it, pie, plain, plotChart, quadrant, quadrantChart, radar, radarChart, rowsChart, slices, xy } from "./helpers.ts";

const near = (actual: number, wanted: number, slack: number, what: string) => isTrue(Math.abs(actual - wanted) <= slack, `${what}: drawn ${actual}, wanted ${wanted}`);
const svg = (source: string) => renderSvg(source, { theme: "arc", mode: "light" });
const both = (source: string) => Effect.all([Effect.map(renderFragment(source), (html) => [html, "ac"] as const), Effect.map(svg(source), (still) => [still, "acs"] as const)]);
const numberIn = (tag: string, name: string) => Number(new RegExp(`\\b${name}="([^"]*)"`).exec(tag)![1]);
const tableOf = (html: string) => all(/<tr>(.*?)<\/tr>/gs, html).map(([, row]) => all(/<t[hd][^>]*>(.*?)<\/t[hd]>/gs, row!).map(([, text]) => plain(text!)));
const reads = (html: string) => all(/<span class="ac-read">(.*?)<\/span><\/label>/gs, html).map(([, text]) => plain(text!));

it("every bar is as long as its number, on one scale, beside its own name", () =>
  holds(rowsChart, ({ look: { hints, style }, ...chart }) =>
    Effect.gen(function* () {
      const [[html], [still]] = yield* both(xy({ ...chart, hints }));
      const { names, plots } = chart;
      const numbers = names.flatMap((_, i) => plots.map(({ values }) => values[i]!));
      const most = Math.max(...numbers) || 1;
      const drawn = all(/<div class="ac-bar[ "][^>]*--v:([\d.]+)">(.*?)<\/div><\/div>(?=<div class="ac-bar|<\/div>)/gs, html);
      equals(drawn.length, numbers.length);
      drawn.forEach(([, length, inside], i) => {
        near(Number(length), (numbers[i]! / most) * 100, 0.0006, `bar ${i}`);
        equals(plain(inside!), `${i % plots.length === 0 ? names[i / plots.length] : ""}${label(numbers[i]!, style)}`);
      });
      equals(tableOf(html).slice(1), names.map((name, i) => [name, ...plots.map(({ values }) => cell(values[i]!, style))]));
      const pairs = all(/<rect class="acs-track"([^>]*)>(?:<\/rect>)?<rect class="acs-bar ([^>]*)>/g, still);
      equals(pairs.length, numbers.length);
      pairs.forEach(([, track, bar], i) => near(numberIn(bar!, "width"), numbers[i] === 0 ? 0 : Math.max(2, (numbers[i]! / most) * numberIn(track!, "width")), 0.02, `still ${i}`));
    }),
  ));

it("every column and every point stands at its number, under the axis that measures it", () =>
  holds(plotChart, ({ look: { hints, style }, ...chart }) =>
    Effect.gen(function* () {
      const { names, plots } = chart;
      const pictures = yield* both(xy({ ...chart, hints }));
      const read = (text: string) => Number(text.replace(/,/g, "").replace(/[kMB]$/, "")) * ({ k: 1e3, M: 1e6, B: 1e9 }[text.at(-1)!] ?? 1);
      for (const [picture, p] of pictures) {
        const ticks = all(new RegExp(`y1="([\\d.]+)"[^>]*>(?:</line>)?<text class="${p}-axis"[^>]*>([^<]*)<`, "g"), picture).map(([, y, text]) => ({ y: Number(y), value: read(text!) }));
        const [first, last] = [ticks[0]!, ticks.at(-1)!];
        const valueAt = (y: number) => first.value + ((first.y - y) / (first.y - last.y)) * (last.value - first.value);
        const slack = ((last.value - first.value) / (first.y - last.y)) * 0.03;
        const bars = plots.filter(({ kind }) => kind === "bar");
        const lines = plots.filter(({ kind }) => kind === "line");

        const columns = all(new RegExp(`<path class="${p}-col ${p}-t-(\\w+)[^"]*" d="M([\\d.]+) ([\\d.]+)V[\\d.]+Q[\\d.]+ ([\\d.]+) .*?V`, "g"), picture).map(([, tone, x, base, end]) => ({ tone, x: Number(x), base: Number(base), end: Number(end) }));
        const wanted = bars.flatMap(({ values }) => values.flatMap((value, i) => (value === 0 ? [] : [{ value, i }])));
        equals(columns.length, wanted.length);
        const pixel = ((last.value - first.value) / (first.y - last.y)) * 1.5;
        columns.forEach(({ base, end }, n) => {
          near(valueAt(base), 0, slack, "a column's foot");
          near(valueAt(end), wanted[n]!.value, Math.abs(wanted[n]!.value) < pixel ? pixel + slack : slack, `column ${n}`);
        });
        equals(new Set(columns.map(({ tone }) => tone)).size, Math.min(bars.length, new Set(wanted.map(({ i }, n) => `${n}${i}`)).size && new Set(bars.filter(({ values }) => values.some((v) => v !== 0))).size));

        const points = all(/ points="([^"]*)"/g, picture).map(([, text]) => text!.split(" ").map((pair) => pair.split(",").map(Number) as [number, number]));
        equals(points.map((line) => line.length), lines.map(({ values }) => values.length));
        lines.forEach(({ values }, n) => values.forEach((value, i) => near(valueAt(points[n]![i]![1]), value, slack, `line ${n}, point ${i}`)));
        for (const line of points) line.forEach(([x], i) => i > 1 && near(x - line[i - 1]![0], line[1]![0] - line[0]![0], 0.03, "even steps"));
        // The bars of one name stand around the same place as its points.
        if (bars.length > 0 && bars.every(({ values }) => values.every((v) => v !== 0))) {
          const perBar = names.length;
          points[0]!.forEach(([x], i) => isTrue(columns[i]!.x <= x + 0.02 && columns[(bars.length - 1) * perBar + i]!.x >= x - 30, `name ${i}`));
        }
      }
      const html = pictures[0][0];
      const only = plots.length === 1;
      equals(reads(html), names.map((name, i) => (only ? `${name} · ${label(plots[0]!.values[i]!, style)}` : `${name}${plots.map((plot) => ` ${plot.name} ${label(plot.values[i]!, style)}`).join("")}`)));
      equals(tableOf(html), [["name", ...plots.map(({ name }) => name!)], ...names.map((name, i) => [name, ...plots.map(({ values }) => cell(values[i]!, style))])]);
    }),
  ));

it("the axis holds every number, at three to seven round steps", () =>
  Effect.sync(() => {
    for (const [low, high] of [[280, 420], [0, 1], [-50, 30], [0.001, 0.0042], [0.1, 0.3], [12_000, 98_000], [1_234_000, 1_234_900], [5, 5], [0, 0], [-1e-320, 0], [999_999_999_999_999, 1e15], [-7, -7]] as const) {
      const ticks = niceTicks(low, high);
      isTrue(ticks.length >= 3 && ticks.length <= 7, `${low} to ${high}: ${ticks.length} ticks`);
      isTrue(ticks[0]! <= low && ticks.at(-1)! >= high, `${low} to ${high} is inside`);
      equals(new Set(tickLabels(ticks)).size, ticks.length);
    }
  }));

it("a ring's slices follow each other, each as long as its share", () =>
  holds(slices, (parts) =>
    Effect.gen(function* () {
      const total = parts.reduce((sum, [, value]) => sum + value, 0);
      for (const [picture, p] of yield* both(pie(parts, { showData: true, hints: ["unit: files"] }))) {
        const arcs = all(new RegExp(`<circle class="${p}-part[^>]*stroke-dasharray="([\\d.]+) ([\\d.]+)" stroke-dashoffset="(-?[\\d.]+)"`, "g"), picture).map(([, on, off, from]) => [Number(on), Number(off), -Number(from)] as const);
        let sum = 0;
        const wanted = parts.map(([, value]) => { const from = sum; sum += value; return [(value / total) * 100, (from / total) * 100] as const; });
        // Of two slices, the second is the bare ring.
        const seen = (parts.length <= 2 ? wanted.slice(0, 1) : wanted).filter(([share]) => Math.round(share * 1000) > 0);
        equals(arcs.length, seen.length);
        arcs.forEach(([on, off, from], i) => {
          near(on, seen[i]![0], 0.0006, `slice ${i}`);
          near(from, seen[i]![1], 0.0006, `slice ${i} starts`);
          near(on + off, 100, 0.0011, "the circle");
        });
        const said = plain(picture).replace(/\s+/g, "");
        for (const [name, value] of parts) if (p === "ac") includes(said, `${name}${percent(value, total)}${label(value, { unit: " files" })}`.replace(/\s+/g, ""));
      }
      equals(tableOf(yield* renderFragment(pie(parts))).slice(1), parts.map(([name, value]) => [name, cell(value, {}), percent(value, total)]));
    }),
  ));

it("a unit grid has one cell for each thing, in order", () =>
  holds(counts, (parts) =>
    Effect.gen(function* () {
      const source = pie(parts, { hints: ["units", "tone: bad", `focal: ${JSON.stringify("x")}`].slice(0, 2) });
      for (const [picture, p] of yield* both(source)) {
        const tones = all(new RegExp(`class="${p}-unit ${p}-t-(\\w+)"`, "g"), picture).map(([, tone]) => tone);
        const wanted = parts.flatMap(([, value], i) => Array.from({ length: value }, () => (parts.length <= 2 ? ["bad", "rest"][i] : `s${i + 1}`)));
        equals(tones, wanted);
        for (const [name, value] of parts) includes(plain(picture).replace(/\s+/g, ""), `${name}:${value}`.replace(/\s+/g, ""));
      }
    }),
  ));

const pairsOf = (points: string) => points.split(" ").map((pair) => pair.split(",").map(Number) as [number, number]);

it("every corner of a radar stands on its own spoke, as far out as its number", () =>
  holds(radarChart, ({ look: { hints, style }, options, ...chart }) =>
    Effect.gen(function* () {
      const { axes, curves } = chart;
      const source = radar({ ...chart, hints, options });
      const made = (yield* parseChart(source)) as RadarSpec;
      for (const [picture, p] of yield* both(source)) {
        const spokes = all(new RegExp(`<line class="${p}-grid"([^>]*)>`, "g"), picture).map(([, tag]) => ["x1", "y1", "x2", "y2"].map((name) => numberIn(tag!, name)) as [number, number, number, number]);
        equals(spokes.length, axes.length);
        const [cx, cy] = spokes[0]!;
        const rings = options[0] === "graticule polygon"
          ? all(new RegExp(`class="${p}-web" points="([^"]*)"`, "g"), picture).map(([, points]) => cy - pairsOf(points!)[0]![1])
          : all(new RegExp(`<circle class="${p}-web"[^>]*r="([\\d.]+)"`, "g"), picture).map(([, r]) => Number(r));
        // What the rings are worth comes from the layout; that they are evenly far apart is read from the picture.
        const values = layoutRadar(made, SQUARE).rings.map(({ value }) => value);
        const [low, high, size] = [values[0]!, values.at(-1)!, rings.at(-1)!];
        rings.forEach((r, i) => near(r, (size * (values[i + 1]! - low)) / (high - low), 0.02, `ring ${i}`));
        isTrue(low <= Math.min(...curves.flatMap((curve) => curve.values)) && high >= Math.max(...curves.flatMap((curve) => curve.values)), "the rings hold every number");
        const loops = all(new RegExp(`<polygon class="${p}-loop ${p}-t-(\\w+)[^"]*"[^>]*points="([^"]*)"`, "g"), picture).map(([, tone, points]) => ({ tone, points: pairsOf(points!) }));
        equals(loops.map(({ tone }) => tone).toSorted(), curves.map((_, i) => `s${i + 1}`));
        curves.forEach(({ values: own }, n) => {
          const loop = loops.find(({ tone }) => tone === `s${n + 1}`)!.points;
          equals(loop.length, axes.length);
          loop.forEach(([x, y], i) => {
            const [, , ex, ey] = spokes[i]!;
            const turn = (2 * Math.PI * i) / axes.length - Math.PI / 2;
            near(ex - cx, size * Math.cos(turn), 0.02, `spoke ${i}`);
            near(ey - cy, size * Math.sin(turn), 0.02, `spoke ${i}`);
            const far = (own[i]! - low) / (high - low);
            near(x - cx, far * (ex - cx), 0.03, `curve ${n}, corner ${i}`);
            near(y - cy, far * (ey - cy), 0.03, `curve ${n}, corner ${i}`);
          });
        });
      }
      const html = yield* renderFragment(source);
      equals(reads(html), axes.map((axis, i) => `${axis}${curves.map(({ name, values }) => ` ${name} ${label(values[i]!, style)}`).join("")}`));
      equals(tableOf(html), [["name", ...curves.map(({ name }) => name)], ...axes.map((axis, i) => [axis, ...curves.map(({ values }) => cell(values[i]!, style))])]);
    }),
  ));

it("a radar keeps the source's own scale, and says when it can't", () =>
  Effect.gen(function* () {
    const three = (values: ReadonlyArray<number>, ...options: ReadonlyArray<string>) => Effect.map(parseChart(radar({ axes: ["a", "b", "c"], curves: [{ name: "x", values }], options })), (made) => ({ rings: layoutRadar(made as RadarSpec, SQUARE).rings, warnings: made.warnings }));
    const kept = yield* three([1, 3, 4], "max 5");
    equals([kept.rings.map(({ value }) => value), kept.rings.map(({ label: text }) => text), kept.warnings], [[0, 1, 2, 3, 4, 5], ["", "1", "2", "3", "4", "5"], []]);
    equals((yield* three([10, 30, 40], "max 50", "min 10", "ticks 2")).rings.map(({ value, label: text }) => [value, text]), [[10, "10"], [30, "30"], [50, "50"]]);
    // A scale that starts at 10 has 10 in the middle.
    const from = layoutRadar((yield* parseChart(radar({ axes: ["a", "b", "c"], curves: [{ name: "x", values: [10, 30, 50] }], options: ["max 50", "min 10", "ticks 2"] }))) as RadarSpec, SQUARE);
    equals(from.rings.map(({ radius }) => radius), [0, from.radius / 2, from.radius]);
    const far = from.curves[0]!.points.map(({ x, y }) => Math.hypot(x - from.middle.x, y - from.middle.y));
    [0, from.radius / 2, from.radius].forEach((wanted, i) => near(far[i]!, wanted, 0.02, `corner ${i}`));
    const past = yield* three([1, 3, 9], "max 5");
    isTrue(past.rings.at(-1)!.value >= 9);
    includes(past.warnings[0]!, "9 is past it");
    for (const options of [["min 6"], ["min 6", "max 9"]]) {
      const under = yield* three([1, 3, 9], ...options);
      isTrue(under.rings[0]!.value <= 1, `the middle is ${under.rings[0]!.value}`);
      includes(under.warnings[0]!, "1 is below it");
    }
    equals((yield* three([0, 0, 0])).rings[0]!.value, 0);
    const lit = yield* renderFragment(radar({ axes: ["a", "b", "c"], curves: ["x", "y", "z"].map((name, i) => ({ name, values: [i, i, i] })), hints: ["focal: y"] }));
    // The accent comes last, on top, and is the only one filled.
    equals(all(/<polygon class="ac-loop ac-t-(\w+)( ac-filled)?"/g, lit).map(([, tone, filled]) => [tone, filled !== undefined]), [["s2", false], ["s3", false], ["s1", true]]);
    match(lit, /ac-t-s1 is-line"><\/i><span>y</);
    notMatch(yield* renderFragment(radar({ axes: ["a", "b", "c"], curves: [{ name: "x", values: [1, 2, 3] }], options: ["showLegend false"] })), /class="ac-key"/);
  }));

/** The room a name takes, on the wide side. */
const boxOf = ({ x, y, lines, anchor }: Tag) => {
  const wide = Math.max(...lines.map((line) => widthOf(line, 1) / 0.62)) * 7.9;
  const left = anchor === "start" ? x : anchor === "end" ? x - wide : x - wide / 2;
  return { text: lines[0]!, left, right: left + wide, top: y - 11, bottom: y + 4 + 15 * (lines.length - 1) };
};
type Box = ReturnType<typeof boxOf>;
const noneOnAnother = (tags: ReadonlyArray<Box>) =>
  tags.forEach((a, i) => { for (const b of tags.slice(i + 1)) isTrue(a.left >= b.right - 0.1 || b.left >= a.right - 0.1 || a.top >= b.bottom - 0.1 || b.top >= a.bottom - 0.1, `${a.text} on ${b.text}`); });

it("the names around a radar stay apart, inside the picture and outside the rings", () =>
  holds(radarChart, (chart) =>
    Effect.gen(function* () {
      const made = (yield* parseChart(radar(chart))) as RadarSpec;
      for (const width of [SQUARE, 240]) {
        const { spokes, height, middle, radius } = layoutRadar(made, width);
        const tags = spokes.map(({ name }) => boxOf(name));
        noneOnAnother(tags);
        for (const { text, left, right, top, bottom } of tags) {
          isTrue(left >= -0.1 && right <= width + 0.1 && top >= -0.1 && bottom <= height + 0.1, `${text} is inside, ${width} wide`);
          const [x, y] = [Math.min(Math.max(middle.x, left), right), Math.min(Math.max(middle.y, top), bottom)];
          isTrue(Math.hypot(x - middle.x, y - middle.y) >= radius, `${text} is on the rings`);
        }
      }
    }),
  ));

it("every point of a quadrant chart stands where its numbers say, and no name lies on a name or a point", () =>
  holds(quadrantChart, (spots) =>
    Effect.gen(function* () {
      const named = ["quadrant-1 Expand", "quadrant-3 Look again", "x-axis Low --> High", "y-axis Few"];
      const source = quadrant(spots, { more: named });
      for (const [picture, p] of yield* both(source)) {
        const frame = new RegExp(`<rect class="${p}-frame"([^>]*)>`).exec(picture)![1]!;
        const [left, top, wide, tall] = ["x", "y", "width", "height"].map((name) => numberIn(frame, name)) as [number, number, number, number];
        const dots = all(new RegExp(`<circle class="${p}-spot[^"]*"([^>]*)>`, "g"), picture).map(([, tag]) => [numberIn(tag!, "cx"), numberIn(tag!, "cy")] as const);
        equals(dots.length, spots.length);
        dots.forEach(([x, y], i) => {
          near((x - left) / wide, spots[i]![1], 0.0002, `point ${i} across`);
          near(1 - (y - top) / tall, spots[i]![2], 0.0002, `point ${i} up`);
        });
      }
      const where = ([, x, y]: readonly [string, number, number]) => (y >= 0.5 ? (x >= 0.5 ? "Expand" : undefined) : x < 0.5 ? "Look again" : undefined);
      const html = yield* renderFragment(source);
      equals(tableOf(html), [["name", "Low to High", "Few", "quadrant"], ...spots.map((spot) => [spot[0], cell(spot[1], {}), cell(spot[2], {}), where(spot) ?? "no name"])]);
      equals(reads(html), spots.map((spot) => `${spot[0]}${cell(spot[1], {})} across, ${cell(spot[2], {})} up${where(spot) ?? ""}`));
      const made = (yield* parseChart(source)) as QuadrantSpec;
      for (const width of [SQUARE, 240]) {
        const plot = layoutQuadrant(made, width);
        const tags = [...plot.names.filter((name) => name !== undefined), ...plot.spots.flatMap(({ said }) => (said === undefined ? [] : [said]))].map(boxOf);
        noneOnAnother(tags);
        const titles = plot.names.filter((name) => name !== undefined).length;
        tags.forEach((a, i) => {
          isTrue(a.left >= plot.left && a.right <= plot.right && a.top >= plot.top && a.bottom <= plot.bottom + 1, `${a.text} is inside`);
          if (i >= titles) for (const { x, y } of plot.spots) isTrue(a.left >= x + 5 || a.right <= x - 5 || a.top >= y + 5 || a.bottom <= y - 5, `${a.text} on a point`);
        });
      }
      // A line to a name runs over no other name and no other point.
      const { spots: drawn } = layoutQuadrant(made, SQUARE);
      drawn.forEach(({ x, y, said: own }, i) => {
        if (own?.leader === undefined) return;
        const others = [...drawn.flatMap((spot, n) => (n === i || (spot.x === x && spot.y === y) ? [] : [{ text: "a point", left: spot.x - 5, right: spot.x + 5, top: spot.y - 5, bottom: spot.y + 5 }])), ...drawn.flatMap((spot, n) => (n === i || spot.said === undefined ? [] : [boxOf(spot.said)]))];
        for (const step of Array.from({ length: 21 }, (_, n) => n / 20)) {
          const px: number = x + (own.leader.x - x) * step;
          const py: number = y + (own.leader.y - y) * step;
          for (const box of others) isTrue(px <= box.left + 0.5 || px >= box.right - 0.5 || py <= box.top + 0.5 || py >= box.bottom - 0.5, `the line to ${own.lines[0]} runs over ${box.text}`);
        }
      });
      // A name that is not in the picture is in the warning.
      const lost = layoutQuadrant(made, SQUARE).spots.flatMap(({ said }, i) => (said === undefined ? [spots[i]![0]] : []));
      equals(made.warnings.length, lost.length === 0 ? 0 : 1);
      for (const name of lost) includes(made.warnings[0]!, name);
    }),
  ));

it("a quadrant chart keeps the words of its axes, its quadrants and its focal point", () =>
  Effect.gen(function* () {
    const more = ["x-axis Low effort --> High effort", "y-axis Low value -->", "quadrant-1 Plan", "quadrant-2 Do now", "quadrant-3 Later", "quadrant-4 Leave"];
    const html = yield* renderFragment(quadrant([["Search", 0.2, 0.9], ["Emoji", 0.3, 0.1]], { more, hints: ["focal: Search"], title: "Next" }));
    equals(said(html), "Next: across is Low effort to High effort, up is Low value. Search 0.2 across, 0.9 up, in Do now; Emoji 0.3 across, 0.1 up, in Later");
    equals(all(/<circle class="ac-spot ac-t-(\w+)"/g, html).map(([, tone]) => tone), ["s1", "dim"]);
    // The lit part is the one the focal point is in: top left.
    const [lit, frame] = ["lit", "frame"].map((name) => new RegExp(`class="ac-${name}"([^>]*)>`).exec(html)![1]!) as [string, string];
    equals([numberIn(lit, "x"), numberIn(lit, "y")], [numberIn(frame, "x"), numberIn(frame, "y")]);
    near(numberIn(lit, "width"), numberIn(frame, "width") / 2, 0.02, "half as wide");
    const styled = yield* parseChart(`${quadrant([["a", 0.5, 0.5]])}\n  b: [0.1, 0.1] radius: 12, color: #ff3300`);
    includes(styled.warnings[0]!, "sizes and colours are left out");
    const bare = yield* renderFragment(quadrant([], { more }));
    equals(said(bare), "Quadrants: across is Low effort to High effort, up is Low value. top right Plan; top left Do now; bottom left Later; bottom right Leave");
    notMatch(bare, /<table|type="radio"/);
  }));

it("numbers read as they are", () =>
  Effect.sync(() => {
    equals([0.00123, 0.1 + 0.2, 1234.567, -4, -0, 98_765].map((n) => label(n, {})), ["0.00123", "0.3", "1,234.57", "-4", "0", "98,765"]);
    equals([label(-3.5, { prefix: "$", decimals: 2 }), label(1, { unit: " run| runs" }), label(0, { unit: " run| runs" }), label(12, { unit: "%" })], ["-$3.50", "1 run", "0 runs", "12%"]);
    equals([cell(1234.5678, {}), cell(2, { prefix: "$", decimals: 2 })], ["1,234.5678", "$2.00"]);
    equals([[0, 7], [7, 7], [1, 3000], [3, 40], [18, 25], [199, 200], [9999, 10_000]].map(([a, b]) => percent(a!, b!)), ["0%", "100%", "<0.1%", "7.5%", "72%", "99.5%", ">99.9%"]);
    equals(tickLabels([0, 20_000, 40_000]), ["0", "20k", "40k"]);
    equals(tickLabels([1_234_000, 1_234_500]), ["1,234,000", "1,234,500"]);
  }));

const spec = (source: string) => Effect.map(parseChart(source), (made) => made as XySpec);
const said = (html: string) => plain(/aria-label="([^"]*)"/.exec(html)![1]!);

it("plain Mermaid needs nothing else", () =>
  Effect.gen(function* () {
    // The two smallest charts in Mermaid's documentation, and its front matter.
    equals((yield* spec("xychart\n    line [+1.3, .6, 2.4, -.34]")).names, ["1", "2", "3", "4"]);
    const ring = yield* parseChart('---\ntitle: From the top\nconfig:\n  pie:\n    highlightSlice: Cats\n---\npie\n "Dogs" : 386\n "Cats" : 85\n "Rats" : 15');
    equals([ring.title, ring.kind === "pie" && ring.focal?.name], ["From the top", "Cats"]);
    equals((yield* spec("xychart-beta\n x-axis Year 2010 --> 2020\n line [1, 2, 3]")).names, ["2010", "2015", "2020"]);
    const words = yield* spec('xychart\n x-axis ["a<br>b", "`**bold**`", "#quot;c#quot;"]\n line [1 "peak", 2, 3]');
    equals([words.names, words.series[0]!.words], [["a b", "bold", '"c"'], ["peak", "", ""]]);
    includes(yield* renderFragment('xychart\n line [1 "peak", 2, 3]'), "1 · peak");
  }));

it("bars run across when the source says so, or when their names need it", () =>
  Effect.gen(function* () {
    const shape = Effect.fnUntraced(function* (names: ReadonlyArray<string>, more: object = {}) { return (yield* spec(xy({ names, plots: [{ kind: "bar", values: names.map((_, i) => i + 1) }], ...more }))).shape; });
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    equals([yield* shape(["a", "b"]), yield* shape(["a", "b"], { horizontal: true }), yield* shape(months), yield* shape(["Billing and invoices", "Sign in", "Search results"]), yield* shape(["a", "b"], { hints: ["note a: why"] })], ["plot", "rows", "plot", "rows", "rows"]);
    equals((yield* spec('%%{init: {"xyChart": {"chartOrientation": "horizontal"}}}%%\nxychart\n bar [1, 2]')).shape, "rows");
  }));

it("the axis keeps its promise: bars start at zero and nothing is cut off", () =>
  Effect.gen(function* () {
    const chart = (y: string, kind: "bar" | "line", values: ReadonlyArray<number>, horizontal = false) => spec(xy({ names: ["a", "b"], y, horizontal, plots: [{ kind, values }] }));
    const ends = (made: XySpec) => { const { ticks } = layoutPlot(made, { width: 480, height: 200, axisChar: 9.8, nameChar: 8.5 }); return [ticks[0]!.value, ticks.at(-1)!.value]; };
    const high = yield* chart("Revenue 4000 --> 11000", "bar", [5000, 9000]);
    equals([ends(high)[0], high.yTitle, high.warnings.length], [0, "Revenue", 1]);
    includes(high.warnings[0]!, "start at 0");
    const line = yield* chart("4000 --> 11000", "line", [5000, 9000]);
    equals([ends(line), line.warnings], [[4000, 12000], []]);
    const over = yield* chart("0 --> 10", "line", [5, 14]);
    isTrue(ends(over)[1]! >= 14);
    includes(over.warnings[0]!, "14 is past it");
    includes(yield* renderFragment(xy({ names: ["a", "b"], y: "0 --> 100", horizontal: true, plots: [{ kind: "bar", values: [25, 50] }] })), "--v:50\"");
    const below = yield* chart("", "bar", [5, -4], true);
    equals([below.shape, below.warnings.length], ["plot", 1]);
  }));

it("a gap is a gap", () =>
  Effect.gen(function* () {
    const source = xy({ title: "Signups", names: ["W1", "W2", "W3", "W4"], plots: [{ kind: "line", values: [40, 55, 0, 90] }], hints: ["gap: W3"] });
    for (const [picture] of yield* both(source)) equals(all(/ points="([^"]*)"/g, picture).map(([, text]) => text!.split(" ").length), [2, 1]);
    const html = yield* renderFragment(source);
    equals(said(html), "Signups: W1 40 to W4 90; low 40, high 90; no data for W3");
    equals([reads(html)[2], tableOf(html)[3]], ["W3 · no data", ["W3", "no data"]]);
    const short = yield* spec(xy({ names: ["a", "b", "c"], plots: [{ kind: "line", values: [1, 2] }] }));
    equals([short.series[0]!.values, short.warnings.length], [[1, 2, null], 1]);
    for (const hints of [["gap: a"], ["gap: a, c"], ['gap: "a", "b"']]) yield* both(xy({ names: ["a", "b", "c"], plots: [{ kind: "line", values: [1, 2, 3] }], hints }));
  }));

it("hints put the accent, the notes, the order and the switch where they say", () =>
  Effect.gen(function* () {
    const names = ["a", "b, c", "d"];
    const html = yield* renderFragment(xy({ names, horizontal: true, plots: [{ kind: "bar", values: [2, 9, 4] }], hints: ['focal: "b, c"', 'note "b, c": the long pole', "sort: desc"] }));
    equals(all(/class="ac-label"[^>]*>(.*?)<\/div>/g, html).map(([, text]) => plain(text!)), ["b, cthe long pole", "d", "a"]);
    equals(all(/class="ac-bar is-key/g, html).length, 1);
    match(html, /class="ac-bar is-key[^>]*><div class="ac-label"[^>]*>b, c</);
    const moves = xy({ title: "Cold start", names, plots: [{ kind: "bar", name: "before", values: [10, 4, 0] }, { kind: "bar", name: "after", values: [5, 8, 1] }], hints: ["switch: Show the fix", "unit: s", "note a: slow"] });
    const switched = yield* renderFragment(moves);
    equals(all(/--v:([\d.]+);--w:([\d.]+)/g, switched).map(([, v, w]) => [Number(v), Number(w)]), [[100, 50], [40, 80], [0, 10]]);
    includes(switched, "<span>Show the fix</span>");
    equals(tableOf(switched)[0], ["name", "before", "after"]);
    equals(said(switched), "Cold start: a 10 s to 5 s (slow), b, c 4 s to 8 s, d 0 s to 1 s");
    const lines = yield* spec(xy({ names: ["x", "y"], plots: [{ kind: "line", name: "p50", values: [1, 2] }, { kind: "line", name: "p95", values: [3, 4] }], hints: ["focal: p95"] }));
    equals(lines.series.map(({ tone }) => tone), ["s2", "s1"]);
    const units = Effect.fnUntraced(function* (hint: string) { return (yield* spec(xy({ names: ["x"], plots: [{ kind: "bar", values: [1] }], hints: [`unit: ${hint}`] }))).unit; });
    equals([yield* units("ms"), yield* units("%"), yield* units("run|runs"), yield* units('"x"'), yield* units("°C")], [" ms", "%", " run| runs", "x", "°C"]);
  }));

it("a screen reader hears the title, the description and the numbers", () =>
  Effect.gen(function* () {
    equals(said(yield* renderFragment('xychart\n title Latency\n accDescr: It fell.\n %% @arc unit: ms\n x-axis [W1, W2, W3]\n line [9, 12, 7]')), "Latency. It fell: W1 9 ms to W3 7 ms; low 7 ms, high 12 ms");
    equals(said(yield* svg(xy({ title: "Runs", names: ["Q1", "Q2"], plots: [{ kind: "bar", name: "unit", values: [3, 4] }, { kind: "bar", name: "e2e", values: [1, 0] }] }))), "Runs: Q1 unit 3, e2e 1; Q2 unit 4, e2e 0");
    equals(said(yield* svg(pie([["failed", 2], ["passed", 7]], { title: "Runs", hints: ["units"] }))), "Runs: failed 2; passed 7");
    equals(said(yield* svg(pie([["covered", 1], ["not", 3]], { title: "Files" }))), "Files: covered 25%, 1; not 75%, 3");
  }));

it("a still picture names its fonts in full", () =>
  Effect.gen(function* () {
    // resvg falls back to the wrong family from the short form, when the first font is missing.
    for (const source of [radar({ axes: ["a", "b", "c"], curves: [{ name: "x", values: [1, 2, 3] }] }), quadrant([["a", 0.5, 0.5]])]) notMatch(yield* svg(source), /[{;]font:/);
  }));

it("bad sources are refused with the reason", () =>
  Effect.gen(function* () {
    const bars = (hints: ReadonlyArray<string>, plots = 1) => xy({ names: ["a", "b"], plots: Array.from({ length: plots }, () => ({ kind: "bar", values: [1, 2] }) as const), hints });
    const seven = Array.from({ length: 7 }, (_, i) => [`s${i}`, 1] as const);
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["", "Start it with xychart, pie, radar-beta or quadrantChart"], ["hello", "Start it with xychart, pie, radar-beta or quadrantChart"], ['{"kind":"bars"}', "Start it with xychart, pie, radar-beta or quadrantChart"], ["flowchart LR\n A-->B", "arc-diagram draws flowchart"], ["sankey-beta\n\na,b,1", "arc-diagram draws sankey"],
      ["xychart\n bar [1, null]", "Expected a number"], ["xychart\n title x", "No Plot to render"], ["pie", "no slice above zero"], ['pie\n "a": 0', "no slice above zero"], ['pie\n "a": -3', "Negative values"], [pie(seven), "7 slices"], [bars([], 7), "7 series"],
      ["xychart\n x-axis [a]\n bar [1, 2]", "2 values for 1 names"], [bars(["colour: red"]), "not a hint for xychart"], [pie([["a", 1]], { hints: ["sort: desc"] }), "not a hint for pie"],
      [bars(["focal: c"]), 'no "c" in the chart. It has "a", "b"'], [bars(["note c: x"]), 'no "c"'], [bars(["gap: c"]), 'no "c"'], [bars(["gap: a, b"]), "no value left"], [bars(["note: x"]), 'note "a name"'], [bars(["focal"]), "focal: ..."],
      [bars(["decimals: 9"]), "0 to 6"], [bars(["sort: up"]), "asc or desc"], [bars(["switch: Show"]), "two of them"], [pie([["a", 1.5]], { hints: ["units"] }), "whole numbers"], [pie([["a", 101]], { hints: ["units"] }), "100 in all"],
      [pie([["a", 1]], { hints: ["units", "tone: pink"] }), "bad or ok or warn"], [pie([["a", 1]], { hints: ["per-row: 5"] }), "goes with"],
      [xy({ names: ["a", "b"], plots: [{ kind: "bar", values: [1, -2] }], hints: ["note a: x"] }), "below zero"], [xy({ names: ["a", "b"], plots: [{ kind: "line", values: [1, 2] }], hints: ["note a: x"] }), "without a line"],
      [radar({ axes: ["a", "b"], curves: [{ name: "x", values: [1, 2] }] }), "3 to 12 axes, not 2"], [radar({ axes: ["a", "b", "c"], curves: [{ name: "x", values: [1, 2] }] }), "x has 2 values for 3 axes"], [radar({ axes: ["a", "b", "c"], curves: [] }), "no curve"],
      [radar({ axes: ["a", "b", "c"], curves: Array.from({ length: 7 }, (_, i) => ({ name: `c${i}`, values: [1, 2, 3] })) }), "7 curves"], [radar({ axes: ["a", "b", "c"], curves: [{ name: "x", values: [1, 2, 3] }], options: ["min 5", "max 5"] }), "above min"],
      [radar({ axes: ["a", "b", "c"], curves: [{ name: "x", values: [1, 2, 3] }], hints: ["focal: a"] }), 'no "a" in the chart. It has "x"'], [radar({ axes: ["a", "b", "c"], curves: [{ name: "x", values: [1, 2, 3] }], hints: ["sort: asc"] }), "not a hint for radar"],
      [quadrant([["a", 0.5, 0.5]], { hints: ["unit: ms"] }), "not a hint for quadrantChart"], [quadrant([["a", 0.5, 0.5]], { hints: ["focal: b"] }), 'no "b"'], ["quadrantChart\n a: [0x5, 0.1]", "from 0 to 1"], ["quadrantChart\n a: [0x0, 0.1]", "from 0 to 1"], ["quadrantChart\n a: [1.5, 0.1]", "0"],
    ];
    for (const [source, reason] of cases) {
      const error = yield* Effect.flip(parseChart(source));
      isTrue(error instanceof ChartSourceError);
      includes(error.message, reason);
    }
  }));

it("a y-axis that goes past the longest bar gives rows room", () =>
  Effect.gen(function* () {
    const html = yield* renderFragment(xy({ names: ["a", "b"], horizontal: true, y: "0 --> 200", plots: [{ kind: "bar", values: [50, 100] }] }));
    equals(all(/--v:([\d.]+)/g, html).map(([, v]) => Number(v)), [25, 50]);
  }));

it("words beside points that are close together don't sit on each other", () =>
  Effect.gen(function* () {
    const made = yield* spec(xy({ names: ["a", "b", "c"], y: "0 --> 100", plots: [50, 52, 55].map((at, i) => ({ kind: "line" as const, name: `s${i}`, values: [10, at, 90], words: ["", `word ${i}`, ""] })) }));
    const bases = layoutPlot(made, FRAME).said.filter(({ role }) => role === "word").map(({ y }) => y).toSorted((a, b) => a - b);
    isTrue(bases.length >= 2, `${bases.length} words`);
    bases.slice(1).forEach((base, i) => isTrue(base - bases[i]! > 15, `words at ${bases.join(", ")}`));
  }));

it("text from the source can't become markup", () =>
  Effect.gen(function* () {
    const evil = '</metadata><script>alert(1)</script>"><img onerror=x>';
    const unquoted = "</metadata><script>alert(1)</script><img onerror=x>";
    const sources = [
      xy({ title: evil, names: [evil, "b"], horizontal: true, plots: [{ kind: "bar", name: evil, values: [1, 2] }, { kind: "bar", name: "x", values: [2, 3] }], hints: [`unit: ${unquoted}`, `switch: ${unquoted}`, `prefix: ${unquoted}`, `note b: ${unquoted}`] }),
      xy({ title: evil, names: [evil, "b"], plots: [{ kind: "line", name: evil, values: [1, 2], words: [evil] }, { kind: "bar", values: [1, 2] }] }),
      pie([[evil, 1], ["b", 2]], { hints: [`unit: ${unquoted}`], showData: true }),
      pie([[evil, 1], ["b", 2]], { hints: ["units"] }),
    ];
    for (const source of sources) for (const out of [yield* renderFragment(source, "a"), yield* svg(source), yield* renderPage(source, { theme: "ink", mode: "auto" })]) notMatch(out, /<script|<img/);
  }));

it("the picture carries its Mermaid source", () =>
  Effect.gen(function* () {
    const source = 'xychart\n    %% @arc unit: ms\n    title "a <b> & \'c\'"\n    y-axis 0 --> 9\n    line [1, 2]';
    equals(plain(/ data-mermaid="([^"]*)"/.exec(yield* renderFragment(source))![1]!.replaceAll("<", "&lt;")), source);
    equals(plain(/<metadata>(.*)<\/metadata>/s.exec(yield* svg(source))![1]!), source);
  }));

const page = `<!doctype html><html><head><title>t</title><style>body{color:red}</style></head><body><!-- chart:cost --><p>kept</p><!-- chart:trend --></body></html>`;
const costs = (last: number) => xy({ title: "Cost", horizontal: true, hints: ["prefix: $"], names: ["a", "b"], plots: [{ kind: "bar", values: [1, last] }] });
const cost = costs(2);
const trend = xy({ title: "Trend", names: ["a", "b"], plots: [{ kind: "line", values: [1, 2] }] });

it("embed fills the slots, and does it again without a second copy", () =>
  Effect.gen(function* () {
    const once = yield* embedCharts(page, new Map([["cost", cost], ["trend", trend]]));
    equals(yield* embedCharts(once, new Map([["cost", cost], ["trend", trend]])), once);
    includes(once, "body{color:red}");
    includes(once, "<p>kept</p>");
    includes(once, "$2");
    equals(all(/<figure class="arc-chart"/g, once).length, 2);
    equals(all(/@keyframes ac-grow/g, once).length, 1);
    const changed = yield* embedCharts(once, new Map([["cost", costs(77)]]));
    includes(changed, "$77");
    includes(changed, "Trend");
    notMatch(changed, /\$2</);
    includes((yield* Effect.flip(embedCharts(page, new Map([["other", cost]])))).message, "<!-- chart:other -->");
    includes((yield* Effect.flip(embedCharts(page + page, new Map([["cost", cost]])))).message, "2 slots");
    includes(yield* embedCharts("<head></head><!-- chart:cost -->", new Map([["cost", cost]])), "<style>\n/* arc-chart */");
  }));

it("the command line writes each file, and says what is wrong and where", () =>
  Effect.gen(function* () {
    const [fs, path, spawner] = [yield* FileSystem.FileSystem, yield* Path.Path, yield* ChildProcessSpawner.ChildProcessSpawner];
    const skill = path.dirname(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))));
    const out = yield* fs.makeTempDirectoryScoped({ prefix: "arc-chart-" });
    const cli = (...args: ReadonlyArray<string>) => spawner.string(ChildProcess.make(process.execPath, [path.join(skill, "src/cli.ts"), ...args]), { includeStderr: true });
    yield* Effect.forEach(yield* fs.readDirectory(path.join(skill, "examples")), Effect.fnUntraced(function* (file) {
      const name = path.basename(file, ".mmd");
      yield* cli("render", path.join(skill, "examples", file), "-o", out, "-f", "html,svg,png,fragment", "--mode", "dark");
      const png = yield* fs.readFile(path.join(out, `${name}.png`));
      equals([...png.slice(1, 4)], [80, 78, 71]);
      equals(new DataView(png.buffer, png.byteOffset).getUint32(16), 1280);
      match(yield* fs.readFileString(path.join(out, `${name}.html`)), /^<!doctype html>/);
      match(yield* fs.readFileString(path.join(out, `${name}.svg`)), /^<svg [^>]*><style>.*<metadata>(xychart|pie|radar-beta|quadrantChart).*<\/metadata><\/svg>\n$/s);
      match(yield* fs.readFileString(path.join(out, `${name}.fragment.html`)), /^<style>.*<\/figure>\n$/s);
    }), { concurrency: 4 });
    yield* fs.writeFileString(path.join(out, "bad.mmd"), "xychart\n  bar [1, none]");
    match(yield* cli("render", path.join(out, "bad.mmd"), "-o", out), /^arc-chart: Error at line 2, column 11: Expected a number/);
    yield* fs.writeFileString(path.join(out, "cut.mmd"), "xychart\n  y-axis 5 --> 9\n  bar [6, 8]");
    match(yield* cli("render", path.join(out, "cut.mmd"), "-o", out, "-f", "svg"), /^arc-chart: note: the bars start at 0.*\n.*cut\.svg\n$/);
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
