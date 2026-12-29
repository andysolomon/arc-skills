/** A drives chart is read back from the drawn markup: where each drive's bar begins, where its result stands, and which lane it is in. */
import { Effect } from "effect";
import { equals, includes, isTrue, match } from "effect/testing/Assert";
import fc from "fast-check";
import { GAP, MARGIN, RUN, sizeOf } from "../src/drives.ts";
import { ChartSourceError, parseChart, parseStory, renderFigure, renderStorySvg, renderSvg } from "../src/index.ts";
import { MOST_DRIVES } from "../src/spec.ts";
import { posterOf, secondsFor, SETTLE } from "../src/story.ts";
import { ease } from "../src/surface.ts";
import { all, groundIn, header, holds, it, layout, near, numberIn, onGround, SIZES, spotIn, spotOf, tableOf, type Drawn } from "./helpers.ts";

const svg = (chart: object) => renderSvg(JSON.stringify(chart), { theme: "arc", mode: "light" });
const problem = (chart: unknown) => Effect.flip(parseChart(JSON.stringify(chart)));
/** Each drawn drive: its number in the list, its bar when it has one, and where its result stands. */
const drivesIn = (still: string) =>
  all(/<g class="sc-drive" data-drive="(\d+)">(.*?)<\/g><\/g>/g, still).map(([, number, inside]) => {
    const bar = /<rect class="sc-h sc-run[^>]*>/.exec(inside!)?.[0];
    const [, x, y, mark] = /<g class="sc-ev" transform="translate\(([-\d.]+) ([-\d.]+)\)">(.*)$/.exec(inside!)!;
    return { number: Number(number), end: [Number(x), Number(y)] as const, mark: mark!, ...(bar === undefined ? {} : { bar: { x: numberIn(bar, "x"), y: numberIn(bar, "y"), width: numberIn(bar, "width"), height: numberIn(bar, "height") } }) };
  });
const laneOf = (g: Drawn, count: number, index: number) => g.y0 + (g.y1 - g.y0) * (MARGIN + ((index + 0.5) * (1 - 2 * MARGIN)) / count);
const scaleOf = (g: Drawn) => (g.up ? g.height : g.width) / (g.x1 - g.x0);
const RESULTS = ["scored", "kicked", "lost"] as const;
/** A share of the way along the ground, spread evenly, so drives of every length come up. A few fall outside. */
const along = fc.integer({ min: -100, max: 1100 }).map((n) => n / 1000);

it("every drive runs from where it began to where it ended, in a lane of its own, whichever way the numbers run and the ground is turned", () =>
  holds(fc.tuple(layout, fc.array(fc.tuple(along, along, fc.option(fc.constantFrom(...RESULTS), { nil: undefined })), { minLength: 1, maxLength: 24 })), ([how, list]) =>
    Effect.gen(function* () {
      const drives = list.map(([a, b, result]) => ({ from: spotOf(how, a, 0)[0], to: spotOf(how, b, 0)[0], ...(result === undefined ? {} : { result }) }));
      const source = { chart: "drives", ...header(how), drives };
      const still = yield* svg(source);
      const g = groundIn(still);
      const inView = (x: number) => x >= (how.view === "half" ? SIZES[how.surface][0] / 2 : 0) - 1e-7 && x <= SIZES[how.surface][0] + 1e-7;
      // A drive is drawn whole or not at all.
      const shown = drives.map((d) => ({ ...d, from: onGround(how, d.from, 0)[0], to: onGround(how, d.to, 0)[0] })).filter((d) => inView(d.from) && inView(d.to));
      const drawn = drivesIn(still);
      equals(drawn.map((d) => d.number), shown.map((_, i) => i + 1));
      const { shapes, warnings } = (yield* parseChart(JSON.stringify(source))) as { shapes: ReadonlyArray<readonly [string, string]>; warnings: ReadonlyArray<string> };
      equals(warnings.length, shown.length === drives.length ? 0 : 1);
      const scale = scaleOf(g);
      const r = sizeOf(((g.y1 - g.y0) * (1 - 2 * MARGIN) * scale) / shown.length);
      drawn.forEach((d, i) => {
        const { from, to, result } = shown[i]!;
        const lane = laneOf(g, shown.length, i);
        const [start, end] = [spotIn(g, [from, lane]), spotIn(g, [to, lane])];
        near(d.end[0], end[0], 0.06, `drive ${i + 1}'s end, x`);
        near(d.end[1], end[1], 0.06, `drive ${i + 1}'s end, y`);
        // Along the length a bar begins where its drive did, and stops short of the result. Across, it keeps to the middle of its lane.
        const [along, across, long, thick] = g.up ? (["y", "x", "height", "width"] as const) : (["x", "y", "width", "height"] as const);
        const [a, b, mid] = g.up ? [start[1], end[1], start[0]] : [start[0], end[0], start[1]];
        const reach = Math.abs(b - a) - (r + GAP);
        if (Math.abs(reach - 1) > 1e-6) equals(d.bar !== undefined, reach >= 1);
        if (d.bar !== undefined) {
          near(d.bar[long], reach, 0.11, `drive ${i + 1}'s length`);
          near(b > a ? d.bar[along] : d.bar[along] + d.bar[long], a, 0.11, `drive ${i + 1}'s start`);
          near(d.bar[across] + d.bar[thick] / 2, mid, 0.11, `drive ${i + 1}'s lane`);
          isTrue(d.bar[thick] <= 6.6 && d.bar[thick] < 2 * r + 2, "a bar is thinner than its lane");
        }
        const shape = result === undefined ? "dot" : shapes.find(([name]) => name === result)![1];
        match(d.mark, { dot: /^<circle class="sc-f /, ring: /^<circle class="sc-o sc-ring /, star: /^<polygon class="sc-f /, cross: /^<path class="sc-o /, diamond: /^<polygon class="sc-f /, square: /^<rect class="sc-f / }[shape]!);
      });
      // The lanes come in the list's order: down the picture, or from its left when the ground is turned up.
      const places = drawn.map((d) => (g.up ? d.end[0] : d.end[1]));
      places.forEach((place, i) => { if (i > 0) isTrue(place > places[i - 1]! + 2.5, `lane ${i + 1} is past lane ${i}`); });
      const edge = g.up ? [g.left, g.left + g.width] : [g.top, g.top + g.height];
      isTrue(places.every((place) => place > edge[0]! + r && place < edge[1]! - r), "every lane is inside the ground");
    }),
  ));

const four = {
  chart: "drives", title: "Four drives", surface: "football", sides: [{ id: "BAY", name: "Bay City" }, { id: "LAK", name: "Lakeshore", color: "#2456a6" }],
  drives: [{ side: "BAY", from: 35, to: 110, result: "Touchdown", label: "9 plays" }, { side: "LAK", from: 30, to: 27.5, result: "Punt" }, { side: "BAY", from: 60, to: 60, result: "Turnover", label: "Fumble" }, { side: "LAK", from: 50, to: 51, result: "Punt" }],
};

it("the numbers under a drives chart are each drive's start, end and gain, and its key says how the lanes are ordered", () =>
  Effect.gen(function* () {
    const figure = yield* renderFigure(JSON.stringify(four));
    equals(tableOf(figure), [
      ["Drive", "Side", "From (yd)", "To", "Gained", "Result", "Label"],
      ["1", "Bay City", "35", "110", "75", "Touchdown", "9 plays"],
      ["2", "Lakeshore", "30", "27.5", "-2.5", "Punt", ""],
      ["3", "Bay City", "60", "60", "0", "Turnover", "Fumble"],
      ["4", "Lakeshore", "50", "51", "1", "Punt", ""],
    ]);
    match(figure, /aria-label="Four drives: 4 drives on a football ground, in order from the top"/);
    for (const word of ["Bay City", "Lakeshore", "Touchdown", "Punt", "Turnover", "In order from the top"]) includes(figure, `>${word}</text>`);
    // A side with a colour of its own carries it on its bar and its result; the other takes its tone.
    const drawn = all(/<g class="sc-drive" data-drive="\d+">(.*?)<\/g><\/g>/g, figure).map(([, inside]) => inside!);
    match(drawn[0]!, /^<rect class="sc-h sc-run sc-gap sc-t-s1"/);
    match(drawn[1]!, /^<rect class="sc-h sc-run sc-gap" fill="#2456a6".*<circle class="sc-o sc-ring" stroke="#2456a6"/);
    // A drive that went nowhere, or less far than its result is wide, is its result alone. A short one that clears its result has a short bar.
    equals(drawn.map((inside) => inside.includes("<rect class=\"sc-h sc-run")), [true, true, false, false]);
    const up = yield* svg({ ...four, orient: "up" });
    includes(up, ">In order from the left</text>");
    match(up, /in order from the left"/);
    // One drive has no order to tell, and no columns for what no drive has.
    const one = yield* renderFigure(JSON.stringify({ chart: "drives", surface: "plane", plane: { x: [0, 100], y: [0, 40] }, drives: [{ from: 20, to: 55 }] }));
    isTrue(!one.includes("In order from"), "no order for one drive");
    equals(tableOf(one), [["Drive", "From", "To", "Gained"], ["1", "20", "55", "35"]]);
    equals(tableOf(yield* renderFigure(JSON.stringify({ chart: "drives", surface: "soccer", drives: [] }))), [["Drive", "Side", "From (m)", "To", "Gained", "Result", "Label"]]);
  }));

it("a label is written past its drive's end, before its start when the ground ends first, and in the table alone when the lanes are close", () =>
  Effect.gen(function* () {
    const long = "A long label for a drive";
    const drives = [{ from: 20, to: 60, label: "Ahead" }, { from: 40, to: 103, label: long }, { from: 2, to: 103, label: long }, { from: 80, to: 40, label: "Back" }, { from: 60, to: 1, label: long }];
    const still = yield* svg({ chart: "drives", surface: "soccer", drives });
    const g = groundIn(still);
    const r = sizeOf(((g.y1 - g.y0) * (1 - 2 * MARGIN) * scaleOf(g)) / drives.length);
    const tags = all(/<text class="sc-tag" x="([-\d.]+)" y="([-\d.]+)" text-anchor="(\w+)">([^<]*)<\/text>/g, still).map(([, x, y, anchor, text]) => ({ x: Number(x), y: Number(y), anchor, text }));
    equals(tags.map((tag) => tag.text), drives.map((d) => d.label));
    const at = (i: number, x: number) => spotIn(g, [x, laneOf(g, drives.length, i)]);
    const wanted = [
      { x: at(0, 60)[0] + r + 5, y: at(0, 60)[1] + 4, anchor: "start" },
      { x: at(1, 40)[0] - 5, y: at(1, 40)[1] + 4, anchor: "end" },
      // With no room at either end, the label goes over the drive, and ends before the result.
      { x: at(2, 103)[0] - r - 5, y: at(2, 103)[1] - 4.4, anchor: "end" },
      { x: at(3, 40)[0] - r - 5, y: at(3, 40)[1] + 4, anchor: "end" },
      { x: at(4, 60)[0] + 5, y: at(4, 60)[1] + 4, anchor: "start" },
    ];
    tags.forEach((tag, i) => {
      near(tag.x, wanted[i]!.x, 0.11, `label ${i + 1}, x`);
      if (i === 2) isTrue(tag.y < wanted[i]!.y, "label 3 is over its drive");
      else near(tag.y, wanted[i]!.y, 0.11, `label ${i + 1}, y`);
      equals(tag.anchor, wanted[i]!.anchor);
    });
    // Thirty lanes on a football ground are under a line of text apart.
    const many = { chart: "drives", surface: "football", drives: Array.from({ length: 30 }, (_, i) => ({ from: 20 + i, to: 60 + i, label: `Drive ${i + 1}` })) };
    const crowded = yield* renderFigure(JSON.stringify(many));
    isTrue(!crowded.includes('<text class="sc-tag"'), "no labels on the picture");
    equals(tableOf(crowded).slice(1).map((row) => row.at(-1)), many.drives.map((d) => d.label));
    // Turned up, the lanes stand side by side, so a label needs the width of one.
    const tagsOf = (still: string) => all(/<text class="sc-tag"/g, still).length;
    equals(tagsOf(yield* svg({ chart: "drives", surface: "soccer", orient: "up", drives: drives.slice(0, 2) })), 2);
    equals(tagsOf(yield* svg({ chart: "drives", surface: "soccer", orient: "up", drives: Array.from({ length: 12 }, () => drives[0]) })), 0);
  }));

it("a drives chart that can't be drawn is refused in one line that says what to change", () =>
  Effect.gen(function* () {
    const drive = { from: 10, to: 50 };
    const cases: ReadonlyArray<readonly [unknown, RegExp]> = [
      [{ chart: "drives", surface: "soccer" }, /a drives chart needs "drives": a list of \{"from", "to"\} along the length/],
      [{ chart: "drives", drives: [drive] }, /a drives chart needs "surface"/],
      [{ chart: "drives", surface: "soccer", drives: [{ from: 10 }] }, /\bto\b/],
      [{ chart: "drives", surface: "soccer", drives: [{ ...drive, x: 3 }] }, /\bx\b/],
      [{ chart: "drives", surface: "soccer", drives: Array.from({ length: MOST_DRIVES + 1 }, () => drive) }, /^41 drives are too many to tell apart; draw 40 at most/],
      [{ chart: "drives", surface: "soccer", drives: Array.from({ length: 7 }, (_, i) => ({ ...drive, result: `r${i}` })) }, /more results than shapes/],
    ];
    for (const [source, wanted] of cases) {
      const error = yield* problem(source);
      isTrue(error instanceof ChartSourceError, "a ChartSourceError");
      match(error.message, wanted);
      isTrue(!error.message.includes("\n") && error.message.length < 320, `one short line: ${error.message}`);
    }
    // As many as the most are drawn, and those outside the view are left out before they are counted.
    const full = Array.from({ length: MOST_DRIVES }, () => drive);
    equals(drivesIn(yield* svg({ chart: "drives", surface: "soccer", drives: full })).length, MOST_DRIVES);
    const half = yield* parseChart(JSON.stringify({ chart: "drives", surface: "soccer", view: "half", drives: [...full, { from: 60, to: 90, result: "in" }, { from: 40, to: 90, result: "out" }] }));
    equals(half.warnings, ["41 of 42 drives are outside the view and are not drawn"]);
    // A result that is never drawn takes no shape and no place in the key.
    equals(half.kind === "drives" ? half.shapes : [], [["in", "dot"]]);
  }));

it("a drives scene runs its drives one after another, each bar growing to its end before its result arrives", () =>
  Effect.gen(function* () {
    const drives = Array.from({ length: 7 }, (_, i) => ({ from: 10 + i * 5, to: 50 + i * 8, side: i % 2 === 0 ? "RED" : "BLU", result: i === 4 ? "Goal" : "Lost", label: `No. ${i + 1}` }));
    const source = JSON.stringify({ chart: "story", sides: [{ id: "RED", name: "Reds" }, { id: "BLU", name: "Blues" }], scenes: [{ chart: "drives", title: "Every attack", surface: "soccer", drives }] });
    const frame = (at: number) => renderStorySvg(source, { theme: "arc", mode: "light", at });
    const read = yield* parseStory(source);
    const scene = read.scenes[0]!;
    equals([scene.seconds, secondsFor(scene.spec)], [7.2, 7.2]);
    const gap = (scene.seconds - 2) / 6;
    const since = (into: number, i: number) => into - 0.34 - i * gap;
    for (const into of [0, 0.35, 0.34 + gap * 2 + RUN / 2, 0.34 + gap * 2 + RUN + 0.01, 0.34 + gap * 6.01, scene.seconds - SETTLE]) {
      const still = yield* frame(into);
      const started = drives.filter((_, i) => since(into, i) > 0).length;
      equals(all(/<g class="sc-drive"/g, still).length, started);
      equals(all(/<g class="sc-ev"/g, still).length, drives.filter((_, i) => since(into, i) > RUN).length);
      // A drive's label comes with its result, not before it.
      equals(all(/<text class="sc-tag"[^>]*>([^<]*)</g, still).map(([, text]) => text), drives.filter((_, i) => since(into, i) > RUN).map((d) => d.label));
      includes(still, `>${started} of 7</text>`);
      equals(/data-scene="([^"]*)"/.exec(still)![1], `1 drives ${started}`);
    }
    // A result arrives small and grows to its size: the third drive's has only just landed, and the two before it have settled.
    const sizes = drivesIn(yield* frame(0.34 + gap * 2 + RUN + 0.01)).map((d) => numberIn(d.mark, "r"));
    isTrue(sizes.length === 3 && sizes[0] === sizes[1] && sizes[2]! < sizes[0]! / 2, `the results' sizes as the third lands: ${sizes}`);
    // The picture kept of the scene is the whole chart: every bar at its full length, every result at its full size.
    const [kept, end] = [yield* frame(posterOf(read, 0)), yield* frame(scene.seconds)];
    equals(drivesIn(kept), drivesIn(end));
    equals(drivesIn(kept).length, 7);
    equals(new Set(drivesIn(kept).filter((d) => d.mark.startsWith('<circle class="sc-o sc-ring')).map((d) => numberIn(d.mark, "r"))).size, 1);
    // Part of the way through its run a bar has got as far as the easing says, from the same start.
    const full = drivesIn(kept)[2]!.bar!;
    for (const part of [0.25, 0.5, 0.8]) {
      const bar = /data-drive="3"><rect class="sc-h sc-run[^>]*>/.exec(yield* frame(0.34 + gap * 2 + RUN * part))![0];
      near(numberIn(bar, "width"), full.width * ease(part), 0.11, `the bar ${part} of the way through its run`);
      near(numberIn(bar, "x"), full.x, 0.06, "the bar's start");
    }
  }));
