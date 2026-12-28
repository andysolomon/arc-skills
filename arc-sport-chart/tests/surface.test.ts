/** A surface is read back from its drawing: every patch is found where its cell of the ground belongs, turned and lifted as the picture says. */
import { Effect } from "effect";
import { equals, includes, isTrue, match } from "effect/testing/Assert";
import fc from "fast-check";
import { ChartSourceError, parseChart, renderFigure, renderPage, renderSvg } from "../src/index.ts";
import { CELLS, FLOOR, poseAt, STEPS, stepOf, SWEEP, TILT, TURN, TURNS } from "../src/surface.ts";
import { all, groundIn, header, holds, inView, it, layout, near, onGround, spotIn, spotOf } from "./helpers.ts";

const svg = (chart: object, at?: number) => renderSvg(JSON.stringify(chart), { theme: "arc", mode: "light", ...(at === undefined ? {} : { at }) });
/** How the picture says it is seen: the angle, the hills' share of their height, and where the turned ground sits. */
const poseIn = (view: string) => {
  const [angle, lift, scale, high, cx, cy, mx, my] = /data-pose="([^"]*)"/.exec(view)![1]!.split(" ").map(Number);
  return { angle: angle!, lift: lift!, scale: scale!, high: high!, cx: cx!, cy: cy!, mx: mx!, my: my! };
};
const patchesIn = (view: string) =>
  all(/<path class="sc-q sc-z(\d+)([ab]?)" d="M([^"]*)Z" data-at="(\d+) (\d+) ([\d.]+)"/g, view).map(([, step, , d, i, j, share]) => {
    const corners = d!.split("L").map((pair) => pair.split(" ").map(Number));
    return { step: Number(step), i: Number(i), j: Number(j), share: Number(share), x: corners.reduce((sum, c) => sum + c[0]!, 0) / 4, y: corners.reduce((sum, c) => sum + c[1]!, 0) / 4 };
  });
/** Where a spot of the flat ground, `z` high, must be in a picture seen as `pose` says. This is the whole of the projection. */
const cast = (pose: ReturnType<typeof poseIn>, [px, py]: readonly [number, number], z: number) => {
  const [u, v, a] = [(px - pose.mx) * pose.scale, (py - pose.my) * pose.scale, (pose.angle * Math.PI) / 180];
  const toward = u * Math.sin(a) + v * Math.cos(a);
  return { x: pose.cx + u * Math.cos(a) - v * Math.sin(a), y: pose.cy + toward * TILT - z * pose.high * pose.lift, toward };
};
const cellsOf = (g: ReturnType<typeof groundIn>) => { const [long, wide] = [g.x1 - g.x0, g.y1 - g.y0]; return long >= wide ? [CELLS, Math.max(8, Math.round((CELLS * wide) / long))] as const : [Math.max(8, Math.round((CELLS * long) / wide)), CELLS] as const; };

it("every patch of a surface is where its cell of the ground belongs, turned by the angle and lifted by what lies there", () =>
  holds(fc.tuple(layout, fc.integer({ min: -70, max: 70 }), fc.double({ min: 0.15, max: 0.85, noNaN: true }), fc.double({ min: 0.15, max: 0.85, noNaN: true }), fc.integer({ min: 3, max: 12 })), ([how, angle, a, b, count]) =>
    Effect.gen(function* () {
      // One tight cluster and one stray event, so the thickest spot is known.
      const [x, y] = spotOf(how, how.view === "half" ? 0.5 + a / 2 : a, b);
      const [sx, sy] = spotOf(how, how.view === "half" ? 0.97 : 0.05, 0.05);
      const still = yield* svg({ chart: "surface", ...header(how), angle, events: [...Array.from({ length: count }, () => ({ x, y })), { x: sx, y: sy }] });
      equals(all(/class="sc-view /g, still).length, 1);
      const [g, pose, patches] = [groundIn(still), poseIn(still), patchesIn(still)];
      equals([pose.angle, pose.lift], [angle, 1]);
      const [nx, ny] = cellsOf(g);
      const middle = (i: number, j: number) => spotIn(g, [g.x0 + ((i + 0.5) * (g.x1 - g.x0)) / nx, g.y0 + ((j + 0.5) * (g.y1 - g.y0)) / ny]);
      isTrue(patches.length > 0, "some patches");
      let last = -Infinity;
      for (const patch of patches) {
        const wanted = cast(pose, middle(patch.i, patch.j), patch.share);
        near(patch.x, wanted.x, 0.12, `patch ${patch.i},${patch.j} x`);
        near(patch.y, wanted.y, 0.12, `patch ${patch.i},${patch.j} y`);
        // A patch nearer the reader is drawn later, so it covers the ones behind it.
        isTrue(wanted.toward >= last - 0.06, "far to near");
        last = wanted.toward;
        // The share is written to three places, so at the edge of a step it may be read as either side of it.
        isTrue([stepOf(patch.share - 0.0006), stepOf(patch.share + 0.0006)].includes(patch.step), `step ${patch.step} for ${patch.share}`);
        isTrue(patch.share >= 0 && patch.share <= 1, "a share of the thickest");
      }
      // The highest patch is the one over the cluster.
      const top = patches.reduce((best, patch) => (patch.share > best.share ? patch : best));
      const [cx, cy] = onGround(how, x, y);
      isTrue(inView(how, [cx, cy]), "the cluster is in view");
      const [wide, high] = [(g.x1 - g.x0) / nx, (g.y1 - g.y0) / ny];
      near(g.x0 + (top.i + 0.5) * wide, cx, wide * 1.01, "the top patch, along");
      near(g.y0 + (top.j + 0.5) * high, cy, high * 1.01, "the top patch, across");
      // A patch is the mean of its four corners, so even the one over the peak is a little under 1.
      isTrue(top.share > 0.5 && top.step >= STEPS / 2, `the top patch is in the deeper steps: ${top.share}`);
      // The picture is as wide as the chart: nothing is drawn outside it.
      const width = Number(/viewBox="0 0 (\d+)/.exec(still)![1]);
      isTrue(patches.every((patch) => patch.x >= 0 && patch.x <= width && patch.y >= 0), "inside the picture");
    }),
  ));

it("a surface's film turns past its own angle while the hills rise, and every frame has one size", () =>
  Effect.gen(function* () {
    const source = { chart: "surface", surface: "basketball", angle: 10, events: [{ x: 80, y: 20 }, { x: 82, y: 22 }, { x: 60, y: 40 }] };
    const spec = yield* parseChart(JSON.stringify(source));
    if (spec.kind !== "surface") return isTrue(false, "a surface");
    equals([poseAt(spec, 0).angle, poseAt(spec, TURN).angle, poseAt(spec, TURN / 2).angle], [10 - SWEEP / 2, 10 + SWEEP / 2, 10]);
    equals([poseAt(spec, 0).lift, poseAt(spec, TURN).lift], [0, 1]);
    const frames = yield* Effect.forEach([0, 0.4, TURN / 2, TURN], (at) => svg(source, at));
    equals(new Set(frames.map((frame) => /viewBox="[^"]*"/.exec(frame)![0])).size, 1);
    equals(new Set(frames.map((frame) => poseIn(frame).scale)).size, 1);
    // Before the hills rise, every patch lies on the ground: its middle is where the flat cell's is.
    const [flat, pose, g] = [patchesIn(frames[0]!), poseIn(frames[0]!), groundIn(frames[0]!)];
    equals(pose.lift, 0);
    const [nx, ny] = cellsOf(g);
    for (const patch of flat) near(patch.y, cast({ ...pose, lift: 1 }, spotIn(g, [g.x0 + ((patch.i + 0.5) * (g.x1 - g.x0)) / nx, g.y0 + ((patch.j + 0.5) * (g.y1 - g.y0)) / ny]), 0).y, 0.12, "flat");
    // Risen, the top patch stands above where it lay.
    const top = (frame: string) => patchesIn(frame).reduce((best, patch) => (patch.share > best.share ? patch : best));
    isTrue(top(frames[3]!).share >= FLOOR && poseIn(frames[3]!).high * top(frames[3]!).share > 20, "the hill has a height to see");
  }));

it("a page offers a surface from five angles with no script, and a picture shows its own", () =>
  Effect.gen(function* () {
    const source = JSON.stringify({ chart: "surface", surface: "hockey", angle: -20, sides: [{ id: "h", name: "Home", color: "#2255aa" }], side: "h", events: [{ x: 150, y: 40, side: "h" }, { x: 40, y: 20, side: "a" }] });
    const page = yield* renderPage(source, { theme: "arc", mode: "auto" });
    const views = all(/<g class="sc-view sc-view-(\d)" data-pose="([-\d.]+) /g, page);
    equals(views.map(([, , angle]) => Number(angle)), TURNS.map((by) => -20 + by));
    const turns = all(/<input type="radio" name="([^"]*)" id="([^"]*)"( checked)?[^>]*>/g, page);
    equals(turns.length, TURNS.length);
    equals(turns.map(([, , , on]) => on !== undefined), TURNS.map((by) => by === 0));
    equals(all(/<label><input[^>]*>(-?\d+)°<\/label>/g, page).map(([, text]) => Number(text)), TURNS.map((by) => -20 + by));
    // The rules show the chart's own view, and the one a checked angle names.
    const id = /<svg[^>]* id="([^"]*)"/.exec(page)![1]!;
    includes(page, `#${id} .sc-view{display:none}#${id} .sc-view-2{display:inline}`);
    for (const [, , radio] of turns) includes(page, `.sc-figure:has(#${radio}:checked) #${id} .sc-view-${radio!.at(-1)}{display:inline}`);
    isTrue(!/<script/.test(page), "no script");
    // One side's events are counted, and the steps run from the turf to that side's own colour, by day and by night.
    match(page, new RegExp(`#${id} \\.sc-z${STEPS - 1}\\{fill:#2255aa\\}`));
    includes(page, "@media (prefers-color-scheme:dark)");
    equals(/<td>Home<\/td><td>(\d+)<\/td>/.exec(page)?.[1], "1");

    const still = yield* renderSvg(source, { theme: "arc", mode: "dark" });
    equals(all(/class="sc-view /g, still).length, 1);
    isTrue(!still.includes("@media") && !still.includes("color-mix"), "a picture carries its colours as they are");
    // Set into a page whose theme is not known here, the steps are mixed from that page's colours.
    const figure = yield* renderFigure(source.replace('"color":"#2255aa"', '"name":"Home"'));
    match(figure, /\.sc-z0\{fill:color-mix\(in srgb,var\(--sc-s1\) 6%,var\(--sc-turf\)\)\}/);
  }));

it("a hill's colour deepens faster low down, so a few events still show against the turf", () =>
  Effect.sync(() => {
    equals([0, 0.05, 0.2, 0.5, 0.8, 1, 1.4].map(stepOf), [0, 1, 3, 6, 10, STEPS - 1, STEPS - 1]);
  }));

it("a surface seen from behind is refused", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(parseChart(JSON.stringify({ chart: "surface", surface: "soccer", angle: 120, events: [{ x: 10, y: 10 }] })));
    isTrue(error instanceof ChartSourceError, "a ChartSourceError");
    match(error.message, /"angle" is how far round .* from -70 to 70/);
    match((yield* Effect.flip(parseChart(JSON.stringify({ chart: "surface", surface: "soccer", events: [{ x: 500, y: 1 }] })))).message, /a surface chart needs at least one event inside the view/);
  }));

it("a chart of one side counts that side's events and those that name no side, and leaves the other side's out", () =>
  Effect.gen(function* () {
    const spots = [{ x: 88, y: 25 }, { x: 86, y: 22 }, { x: 70, y: 8 }];
    const patches = (events: ReadonlyArray<object>) => Effect.map(svg({ chart: "surface", surface: "basketball", side: "KES", sides: [{ id: "KES" }, { id: "OWL" }], events }), (drawn) => all(/<path class="sc-q[^>]*>/g, drawn).map(([tag]) => tag));
    const named = yield* patches(spots.map((spot) => ({ ...spot, side: "KES" })));
    isTrue(named.length > 10, "the hills are drawn");
    equals(yield* patches(spots), named);
    equals(yield* patches([...spots, { x: 20, y: 40, side: "OWL" }, { x: 22, y: 41, side: "OWL" }]), named);
    for (const chart of ["surface", "density", "zones"]) {
      const error = yield* Effect.flip(parseChart(JSON.stringify({ chart, surface: "basketball", grid: [4, 2], side: "KES", events: spots.map((spot) => ({ ...spot, side: "OWL" })) })));
      match(error.message, /^"side" is "KES", and none of the 3 events is that side's$/);
    }
    // The count in a zone is the same: two of the Kestrels' and one with no side, and not the Owls'.
    const zones = yield* parseChart(JSON.stringify({ chart: "zones", surface: "basketball", grid: [1, 1], side: "KES", events: [{ x: 1, y: 1, side: "KES" }, { x: 2, y: 2, side: "KES" }, { x: 3, y: 3 }, { x: 4, y: 4, side: "OWL" }] }));
    equals(zones.kind === "zones" ? zones.values : [], [[3]]);
  }));
