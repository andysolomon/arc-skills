/** A story is read back frame by frame: which scene is on, how far its chart has got, and the numbers its masthead shows. */
import { Effect, FileSystem, Path } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { equals, includes, isTrue, match } from "effect/testing/Assert";
import { valueAt } from "../src/clock.ts";
import { ChartSourceError, parseChart, parseStory, renderGallery, renderStoryPage, renderStorySvg } from "../src/index.ts";
import { LEAD, MOST_SCENES, posterOf, sceneAt, secondsFor, SETTLE, WIPE } from "../src/story.ts";
import { ease, TURN } from "../src/surface.ts";
import { FPS, storyTimes } from "../src/video.ts";
import { all, it, near, numberIn, tableOf } from "./helpers.ts";

const SIDES = [{ id: "RED", name: "Reds", color: "#b3261e" }, { id: "BLU", name: "Blues" }];
const score = { chart: "periods", title: "Reds 3, Blues 1", note: "Made-up match.", periods: ["1st", "2nd"], scores: [{ side: "RED", values: [1, 2] }, { side: "BLU", values: [1, 0] }] };
const chances = {
  chart: "timeline", title: "The Reds' chance to win", percent: true, baseline: 0.5, periods: [{ name: "1st", length: 2700 }, { name: "2nd", length: 2700 }],
  series: [{ side: "RED", points: [{ t: 0, value: 0.5 }, { t: 1200, value: 0.7 }, { t: 2000, value: 0.45 }, { t: 4000, value: 0.8 }, { t: 5400, value: 1 }] }],
  moments: [{ t: 1200, side: "RED", result: "Goal" }, { t: 2000, side: "BLU", result: "Goal" }, { t: 4000, side: "RED", result: "Goal" }, { t: 5000, side: "RED", result: "Goal" }],
};
const shots = { chart: "events", title: "Every shot", surface: "soccer", events: Array.from({ length: 9 }, (_, i) => ({ x: 60 + i * 4, y: 10 + i * 5, side: i % 2 === 0 ? "RED" : "BLU" })), facts: [{ value: "9", label: "Shots" }] };
const hills = { chart: "surface", title: "Where the Reds shot from", surface: "soccer", side: "RED", events: shots.events };
const move = { chart: "tracks", title: "The third goal", surface: "soccer", duration: 4, tracks: [{ side: "RED", label: "9", points: [{ t: 0, x: 50, y: 30 }, { t: 4, x: 95, y: 34 }] }, { ball: true, points: [{ t: 0, x: 50, y: 31 }, { t: 4, x: 104, y: 34 }] }] };
const story = (...scenes: ReadonlyArray<object>) => JSON.stringify({ chart: "story", brand: "Sunday League", context: "Round 4", sides: SIDES, score: [3, 1], status: "Full time", credit: "Made-up numbers", scenes });
const recap = story(score, chances, shots, hills, move);
const frame = (source: string, at?: number) => renderStorySvg(source, { theme: "arc", mode: "light", ...(at === undefined ? {} : { at }) });
const sceneIn = (svg: string) => /data-scene="([^"]*)"/.exec(svg)![1]!.split(" ");
const scoresIn = (svg: string) => all(/<text[^>]*data-score="([^"]*)"[^>]*>([^<]*)<\/text>/g, svg).map(([, value, text]) => [Number(value), text]);
const problem = (source: string) => Effect.flip(parseStory(source));

it("each scene of a story starts where the one before it ends, and is shown for as long as its chart needs", () =>
  Effect.gen(function* () {
    const read = yield* parseStory(recap);
    equals(read.scenes.map((scene) => scene.spec.kind), ["periods", "timeline", "events", "surface", "tracks"]);
    equals(read.scenes.map((scene) => scene.seconds), [4.1, 6, 6.7, TURN + 0.2, 4 + LEAD + 0.66]);
    equals(read.scenes.map((scene) => scene.seconds), read.scenes.map((scene) => secondsFor(scene.spec)));
    equals([...read.scenes.map((scene) => scene.from), read.total], [0, 4.1, 10.1, 16.8, 22.2, 27.1]);
    equals([0, 4.09, 4.1, 16.79, 16.8, 27.1, 99].map((at) => sceneAt(read, at)), [0, 0, 1, 2, 3, 4, 4]);
    equals(posterOf(read, 1), 10.1 - SETTLE);
    // A scene that names no sides takes the story's, so a side keeps its colour from scene to scene.
    equals(read.scenes.map((scene) => scene.spec.sides.find((side) => side.id === "RED")?.color), read.scenes.map(() => "#b3261e"));
    equals((yield* parseStory(story({ ...shots, seconds: 3 }, move))).scenes.map((scene) => scene.from), [0, 3]);
    // A film has a frame for every thirtieth of a second, the last one included.
    const times = storyTimes(read.total);
    equals([times.length, times[0], times[FPS], times.at(-1)], [Math.round(27.1 * FPS) + 1, 0, 1, 27.1]);
  }));

it("the masthead carries the story's score, and the scoreboard every period's", () =>
  Effect.gen(function* () {
    const poster = yield* frame(recap);
    equals(sceneIn(poster).slice(0, 2), ["1", "periods"]);
    // The first scene is the whole frame: each side's total, then its periods and total as a row.
    equals(scoresIn(poster), [[1, "1"], [2, "2"], [3, "3"], [1, "1"], [0, "0"], [1, "1"]]);
    equals(all(/<text[^>]*font-size="140"[^>]*>([^<]*)<\/text>/g, poster).map(([, text]) => text), ["3", "1"]);
    for (const word of ["Sunday League", "Round 4", "Full time", "Reds", "Blues", "1st", "2nd", "Total", "Made-up match.", "Made-up numbers"]) includes(poster, `>${word}</text>`);
    isTrue(!poster.includes("st-wipe"), "a picture kept of a scene has no wipe over it");
    // On every other scene the masthead has the score, the first side's and then the second's.
    const later = yield* frame(recap, 9);
    equals(sceneIn(later).slice(0, 2), ["2", "timeline"]);
    // Read from left to right: the first side's name and score, then the second's score and name.
    const top = all(/<text[^>]*x="([\d.]+)" y="5[67]"[^>]*>([^<]*)<\/text>/g, later).sort((a, b) => Number(a[1]) - Number(b[1])).map(([, , text]) => text);
    equals(top, ["Sunday League", "Round 4", "RED", "3", "1", "BLU"]);
    equals(all(/<text[^>]*x="([\d.]+)"[^>]*data-score="(\d+)"/g, later).sort((a, b) => Number(a[1]) - Number(b[1])).map(([, , value]) => Number(value)), [3, 1]);
    includes(later, ">The Reds' chance to win</text>");
    match(later, /role="img" aria-label="Sunday League: The Reds' chance to win"/);
    // A story whose scenes name their own sides, and that gives no score, has no score in its masthead.
    equals(scoresIn(yield* frame(JSON.stringify({ chart: "story", scenes: [chances] }), 3)), []);
  }));

it("a timeline scene is drawn as far as the game has got, with only the moments that have happened", () =>
  Effect.gen(function* () {
    const read = yield* parseStory(recap);
    const scene = read.scenes[1]!;
    if (scene.spec.kind !== "timeline") return isTrue(false, "a timeline");
    for (const into of [0.2, 1.5, 3, 4.4, scene.seconds - SETTLE]) {
      const svg = yield* frame(recap, scene.from + into);
      const upTo = 5400 * ease(Math.min(1, Math.max(0, (into - 0.35) / (scene.seconds - 0.94 - 0.35))));
      const [shown, value] = /data-now="([^"]*)"/.exec(svg)![1]!.split(" ").map(Number);
      near(shown!, upTo, 1e-6, `the second of the game at ${into}`);
      near(value!, valueAt(scene.spec.series[0]!, upTo, false), 1e-9, "the value there");
      equals(Number(sceneIn(svg)[2]), shown);
      equals(all(/<g class="sc-ev"/g, svg).length, chances.moments.filter((moment) => moment.t <= upTo).length);
      // The lines stop at the mark: what hides the rest ends where the mark stands.
      const hide = /-so-far"><rect x="([-\d.]+)" y="[-\d.]+" width="([-\d.]+)"/.exec(svg)!;
      const mark = /<line class="sc-base sc-now" x1="([-\d.]+)"/.exec(svg)!;
      near(Number(hide[1]) + Number(hide[2]), Number(mark[1]), 0.11, "the edge of what is drawn");
      includes(svg, `· Reds ${Math.round(value! * 100)}%</text>`);
    }
    // The mark crosses the whole plot: it starts at the first grid line's left end and ends at its right.
    const [first, last] = [yield* frame(recap, scene.from), yield* frame(recap, posterOf(read, 1))];
    const grid = /<line class="sc-grid" x1="([-\d.]+)" y1="[-\d.]+" x2="([-\d.]+)"/.exec(first)!;
    near(numberIn(/<line class="sc-base sc-now"[^>]*>/.exec(first)![0], "x1"), Number(grid[1]), 0.11, "the start");
    near(numberIn(/<line class="sc-base sc-now"[^>]*>/.exec(last)![0], "x1"), Number(grid[2]), 0.11, "the end");
  }));

it("an events scene brings its marks in one at a time, and a tracks scene plays from its own start", () =>
  Effect.gen(function* () {
    const read = yield* parseStory(recap);
    const [events, tracks] = [read.scenes[2]!, read.scenes[4]!];
    const gap = (events.seconds - 1.55) / 8;
    for (const into of [0, 0.35, 0.34 + gap * 3.5, 0.34 + gap * 8.01, events.seconds - SETTLE]) {
      const svg = yield* frame(recap, events.from + into);
      const here = shots.events.filter((_, i) => into - 0.34 - i * gap > 0).length;
      equals(all(/<g class="sc-ev"/g, svg).length, here);
      includes(svg, `>${here} of 9</text>`);
      equals(sceneIn(svg), ["3", "events", `${here}`]);
    }
    for (const word of ["9", "Shots"]) includes(yield* frame(recap, posterOf(read, 2)), `>${word}</text>`);
    for (const [into, second] of [[0, 0], [LEAD, 0], [LEAD + 1.5, 1.5], [tracks.seconds - SETTLE, 4]] as const) {
      const svg = yield* frame(recap, tracks.from + into);
      near(numberIn(/<rect class="sc-done"[^>]*>/.exec(svg)![0], "data-seconds"), second, 1e-6, `the play at ${into}`);
      includes(svg, `>${second.toFixed(1)} s</text>`);
    }
  }));

it("a scene's chart holds its place and size while it plays, and a surface in a story has its colours", () =>
  Effect.gen(function* () {
    const read = yield* parseStory(recap);
    for (const [index, scene] of read.scenes.entries()) {
      if (index === 0) continue;
      const places = yield* Effect.forEach([0.1, scene.seconds / 2, scene.seconds - SETTLE], (into) => Effect.map(frame(recap, scene.from + into), (svg) => /class="st-chart" transform="([^"]*)"/.exec(svg)![1]));
      equals(new Set(places).size, 1);
      // Never larger than half as large again as a chart alone, and never so small its words can't be read.
      const by = Number(/scale\(([\d.]+)\)/.exec(places[0]!)![1]);
      isTrue(by >= 0.9 - 1e-9 && by <= 1.5 + 1e-9, `scene ${index + 1} is drawn ${by} times its size`);
    }
    const svg = yield* frame(recap, posterOf(read, 3));
    const id = /<g id="([^"]*)" class="st-chart"/.exec(svg)![1]!;
    match(svg, new RegExp(`#${id} \\.sc-z11\\{fill:#b3261e\\}`));
    isTrue(all(/<path class="sc-q sc-z\d+/g, svg).length > 20, "the hills are drawn");
    // Everything a frame draws is inside it.
    equals(/viewBox="([^"]*)"/.exec(svg)![1], "0 0 1280 720");
  }));

it("a wipe crosses the picture at each cut, and at no other time", () =>
  Effect.gen(function* () {
    const read = yield* parseStory(recap);
    const cut = read.scenes[1]!.from;
    const wiped = (at: number) => Effect.map(frame(recap, at), (svg) => svg.includes('class="st-wipe"'));
    equals(yield* Effect.forEach([cut - WIPE - 0.01, cut - WIPE + 0.01, cut, cut + WIPE - 0.01, cut + WIPE + 0.01, 0, read.total], wiped), [false, true, true, true, false, false, false]);
    // At the cut the slab covers the frame's left edge to past its right one, so the change of scene is not seen.
    const slab = /class="st-wipe"[^>]*><rect class="st-pill" x="([-\d.]+)" y="0" width="(\d+)"/.exec(yield* frame(recap, cut))!;
    isTrue(Number(slab[1]) <= 130 && Number(slab[1]) + Number(slab[2]) >= 1280 + 130, "the slab covers the frame, slant and all");
    // A scene's picture is taken before the wipe that ends it begins, so no kept picture has one.
    isTrue(SETTLE > WIPE, "a scene has settled before its wipe begins");
    equals(sceneIn(yield* frame(recap, cut - 0.001))[0], "1");
    equals(sceneIn(yield* frame(recap, cut))[0], "2");
  }));

it("a story that can't be drawn is refused in one line that says which scene and what to change", () =>
  Effect.gen(function* () {
    const cases: ReadonlyArray<readonly [string, RegExp]> = [
      ["{", /not JSON/],
      [JSON.stringify({ chart: "story" }), /scenes/],
      [JSON.stringify({ chart: "story", scenes: [] }), /needs "scenes"/],
      [JSON.stringify({ chart: "story", scenes: Array.from({ length: MOST_SCENES + 1 }, () => score) }), /at most 8 scenes/],
      [JSON.stringify({ chart: "story", score: [1, 2], scenes: [score] }), /"sides" lists two; it lists 0/],
      [JSON.stringify({ chart: "story", sides: [{ id: "a", color: "red" }], scenes: [score] }), /#rrggbb/],
      [JSON.stringify({ chart: "story", colour: "red", scenes: [score] }), /colour/],
      [story(score, { chart: "events", events: [] }), /^scene 2: an events chart needs "surface"/],
      [story({ ...shots, facts: Array.from({ length: 4 }, () => ({ value: "1", label: "x" })) }), /^scene 1 has 4 facts; a scene has room for 3/],
      [story({ ...shots, facts: [{ value: 9, label: "Shots" }] }), /^scene 1: .*value/],
      [story({ ...shots, seconds: 0.2 }), /^scene 1 is shown for 0.2 seconds; "seconds" is from 1 to 60/],
      [story({ chart: "story", scenes: [score] }), /^scene 1 is a story; a scene is one chart/],
    ];
    for (const [source, wanted] of cases) {
      const error = yield* problem(source);
      isTrue(error instanceof ChartSourceError, "a ChartSourceError");
      match(error.message, wanted);
      isTrue(!error.message.includes("\n") && error.message.length < 320, `one short line: ${error.message}`);
    }
    match((yield* Effect.flip(parseChart(recap))).message, /this is a story, which is drawn on its own/);
    match((yield* Effect.flip(renderGallery([{ name: "recap", source: recap }], { theme: "arc", mode: "light" }))).message, /^recap: this is a story/);
  }));

it("the story example draws as a page of its scenes, a 1920 by 1080 picture and a film", () =>
  Effect.gen(function* () {
    const [fs, path, spawner] = [yield* FileSystem.FileSystem, yield* Path.Path, yield* ChildProcessSpawner.ChildProcessSpawner];
    const skill = path.dirname(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))));
    const out = yield* fs.makeTempDirectoryScoped({ prefix: "arc-sport-chart-" });
    const cli = (...args: ReadonlyArray<string>) => spawner.string(ChildProcess.make(process.execPath, [path.join(skill, "src/cli.ts"), ...args]), { includeStderr: true });
    const example = path.join(skill, "examples/football-recap.json");
    const read = yield* parseStory(yield* fs.readFileString(example));
    equals(read.scenes.flatMap((scene) => scene.spec.warnings), []);
    yield* cli("render", example, "-o", out);
    const png = yield* fs.readFile(path.join(out, "football-recap.png"));
    equals([new DataView(png.buffer, png.byteOffset).getUint32(16), new DataView(png.buffer, png.byteOffset).getUint32(20)], [1920, 1080]);
    const page = yield* fs.readFileString(path.join(out, "football-recap.html"));
    equals(all(/<figure class="sc-figure">/g, page).length, read.scenes.length);
    equals(new Set(all(/<svg[^>]* id="([^"]*)"/g, page).map(([, id]) => id)).size, read.scenes.length);
    // The figures are the scenes in the film's order, each as it ends.
    equals(all(/data-scene="(\d+) (\w+)/g, page).map(([, number, kind]) => `${number} ${kind}`), read.scenes.map((scene, i) => `${i + 1} ${scene.spec.kind}`));
    isTrue(!/<script/.test(page) && !page.includes("st-wipe"), "no script, and no wipe on a page");
    // Under each scene is what its chart shows, as a table. The first is the score by period.
    equals(tableOf(yield* renderStoryPage(recap, { theme: "arc", mode: "light" })).slice(0, 3), [["", "1st", "2nd", "Total"], ["Reds", "1", "2", "3"], ["Blues", "1", "0", "1"]]);
    match(yield* cli("render", example, "-o", out, "-f", "svg", "--at", "999"), /arc-sport-chart: --at is a number from 0 to [\d.]+, the seconds the story runs/);
    yield* cli("render", example, "-o", out, "-f", "svg", "-n", "late", "--at", `${read.scenes[2]!.from + 1}`);
    equals(sceneIn(yield* fs.readFileString(path.join(out, "late.svg")))[0], "3");
    match(yield* cli("gallery", example, "-o", out), /arc-sport-chart: football-recap: this is a story/);
    // What a story takes is in what `kinds` prints, with the limits the reader holds it to.
    const guide = yield* cli("kinds");
    for (const word of ['"chart": "story"', '"scenes"', `${MOST_SCENES} at most`, '"facts"', '"seconds"', '"score"', "1920 by 1080 png"]) includes(guide, word);

    const hasFfmpeg = yield* spawner.exitCode(ChildProcess.make("ffmpeg", ["-version"])).pipe(Effect.map((code) => code === 0), Effect.catch(() => Effect.succeed(false)));
    if (!hasFfmpeg) return;
    yield* fs.writeFileString(path.join(out, "short.json"), story({ ...score, seconds: 1 }, { ...move, duration: 0.5, seconds: 1, tracks: move.tracks.map((track) => ({ ...track, points: track.points.map((p) => ({ ...p, t: p.t / 8 })) })) }));
    yield* cli("render", path.join(out, "short.json"), "-o", out, "-f", "mp4");
    const film = yield* fs.readFile(path.join(out, "short.mp4"));
    equals(new TextDecoder().decode(film.slice(4, 8)), "ftyp");
    const probe = yield* spawner.string(ChildProcess.make("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=width,height,nb_read_frames", "-of", "csv=p=0", path.join(out, "short.mp4")])).pipe(Effect.catch(() => Effect.succeed("")));
    if (probe.trim() !== "") equals(probe.trim(), `1920,1080,${2 * FPS + 1}`);
  }));
