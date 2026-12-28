/** A story: charts set one after another in a 16:9 frame, with a masthead over them, for a picture to post or a film. */
import { Effect, Schema } from "effect";
import { compareBody, periodAt, periodsBody, timelineBody, valueAt } from "./clock.ts";
import { drivesBody, RUN } from "./drives.ts";
import { densityBody, POP, eventsBody, tracksBody, zonesBody, type Body, type Paints } from "./ground.ts";
import { n, paint, words, type Area, type H, type Mark, type Marks, type Table } from "./marks.ts";
import { label, short, widthOf, wrap } from "./numbers.ts";
import { ChartSourceError, parseChart, TONES, type ChartSpec, type PeriodsSpec, type Side } from "./spec.ts";
import { arrive, ease, poseAt, surfaceBody, TURN } from "./surface.ts";

const S = Schema.String;
const opt = Schema.optionalKey;
const RawStory = Schema.Struct({
  chart: Schema.Literal("story"),
  brand: opt(S),
  context: opt(S),
  sides: opt(Schema.Array(Schema.Struct({ id: S, name: opt(S), color: opt(S) }))),
  score: opt(Schema.Tuple([Schema.Number, Schema.Number])),
  status: opt(S),
  credit: opt(S),
  scenes: Schema.Array(Schema.Record(S, Schema.Unknown)),
});
const Extras = Schema.Struct({ facts: opt(Schema.Array(Schema.Struct({ value: S, label: S }))), seconds: opt(Schema.Number) });

export interface Fact { readonly value: string; readonly label: string }
export interface Scene {
  readonly spec: ChartSpec;
  readonly facts: ReadonlyArray<Fact>;
  /** The second of the film at which the scene starts, and how long it is shown. */
  readonly from: number;
  readonly seconds: number;
}
export interface StorySpec {
  readonly brand?: string;
  readonly context?: string;
  readonly sides: ReadonlyArray<Side>;
  readonly score?: readonly [number, number];
  readonly status?: string;
  readonly credit?: string;
  readonly scenes: ReadonlyArray<Scene>;
  /** The film's length in seconds. */
  readonly total: number;
  readonly source: string;
}

export const MOST_SCENES = 8;
export const MOST_FACTS = 3;
/** The seconds before a scene's end by which its drawing has finished. A film cuts away after it, and a still is taken there. */
export const SETTLE = 0.4;
/** How long before and after a cut the wipe is over the picture. */
export const WIPE = 0.31;
/** The seconds a play waits before it starts, so its first picture can be read. */
export const LEAD = 0.24;

/** The seconds of a drives scene that its drives do not arrive in: the breath before the first, the last one's run and its result's arrival, and the scene's end. */
const SPENT = Math.round((0.34 + RUN + POP + SETTLE + 0.38) * 100) / 100;

/** How long a scene is shown when its source does not say: long enough for its chart to finish, and to be read. */
export const secondsFor = (spec: ChartSpec): number => {
  switch (spec.kind) {
    case "tracks": return Math.round((spec.duration + LEAD + 0.66) * 100) / 100;
    case "surface": return TURN + 0.2;
    case "timeline": return 6;
    case "events": return 6.7;
    case "drives": return 7.2;
    case "periods": return 4.1;
    default: return 4;
  }
};

export const isStory = (source: string): boolean => {
  try { return (JSON.parse(source) as { readonly chart?: unknown } | null)?.chart === "story"; } catch { return false; }
};

const refuse = (message: string) => new ChartSourceError({ message });
const firstLine = (error: unknown): string => String(error instanceof Error ? error.message : error).split("\n").map((line) => line.replace(/^[\s│├└─]+/, "").trim()).filter((line) => line !== "").slice(0, 3).join(": ");

/** Reads a story's JSON. Each scene is a chart's own source, with "facts" and "seconds" beside it as the story's. */
export const parseStory = Effect.fn("parseStory")(function* (source: string) {
  const json = yield* Effect.try({ try: (): unknown => JSON.parse(source), catch: (e) => refuse(`the source is not JSON: ${e instanceof Error ? e.message : String(e)}`) });
  const raw = yield* Schema.decodeUnknownEffect(RawStory)(json, { onExcessProperty: "error" }).pipe(Effect.mapError((e) => refuse(firstLine(e))));
  if (raw.scenes.length === 0) return yield* refuse('a story needs "scenes": a list of charts, each as its own source is written');
  if (raw.scenes.length > MOST_SCENES) return yield* refuse(`a story has at most ${MOST_SCENES} scenes, and this has ${raw.scenes.length}`);
  const given = raw.sides ?? [];
  for (const side of given) if (side.color !== undefined && !/^#[0-9a-f]{6}$/i.test(side.color)) return yield* refuse(`the color of side "${side.id}" is ${JSON.stringify(side.color)}; write it as #rrggbb`);
  if (raw.score !== undefined && given.length !== 2) return yield* refuse(`"score" is the two sides' scores, so "sides" lists two; it lists ${given.length}`);
  const sides = given.slice(0, TONES.length).map(({ id, name, color }, i): Side => ({ id, name: name ?? id, tone: TONES[i]!, ...(color === undefined ? {} : { color }) }));

  let from = 0;
  const scenes: Array<Scene> = [];
  for (const [i, scene] of raw.scenes.entries()) {
    const where = `scene ${i + 1}`;
    const { facts, seconds, ...chart } = scene;
    const extras = yield* Schema.decodeUnknownEffect(Extras)({ ...(facts === undefined ? {} : { facts }), ...(seconds === undefined ? {} : { seconds }) }).pipe(Effect.mapError((e) => refuse(`${where}: ${firstLine(e)}`)));
    if ((extras.facts?.length ?? 0) > MOST_FACTS) return yield* refuse(`${where} has ${extras.facts!.length} facts; a scene has room for ${MOST_FACTS}`);
    if (chart["chart"] === "story") return yield* refuse(`${where} is a story; a scene is one chart`);
    // A scene that names no sides takes the story's, so a side keeps one colour from scene to scene.
    const own = JSON.stringify(chart["sides"] === undefined && given.length > 0 ? { ...chart, sides: given } : chart);
    const spec = yield* parseChart(own).pipe(Effect.mapError((e) => refuse(`${where}: ${e.message}`)));
    const length = extras.seconds ?? secondsFor(spec);
    if (!(length >= 1 && length <= 60)) return yield* refuse(`${where} is shown for ${length} seconds; "seconds" is from 1 to 60`);
    scenes.push({ spec, facts: extras.facts ?? [], from, seconds: length });
    from = Math.round((from + length) * 1000) / 1000;
  }
  const story: StorySpec = {
    ...(raw.brand === undefined ? {} : { brand: raw.brand }),
    ...(raw.context === undefined ? {} : { context: raw.context }),
    ...(raw.score === undefined ? {} : { score: raw.score }),
    ...(raw.status === undefined ? {} : { status: raw.status }),
    ...(raw.credit === undefined ? {} : { credit: raw.credit }),
    sides, scenes, total: from, source,
  };
  return story;
});

/** The scene on screen at a second of the film. The last one stays to the end. */
export const sceneAt = (story: StorySpec, at: number): number => Math.max(0, story.scenes.findLastIndex((scene) => scene.from <= at));
/** The second at which a scene's drawing has finished: the picture to keep of it. */
export const posterOf = (story: StorySpec, index: number): number => { const scene = story.scenes[index]!; return Math.round((scene.from + scene.seconds - SETTLE) * 1000) / 1000; };

export const WIDTH = 1280;
export const HEIGHT = 720;
const EDGE = 46;
const CARD = { x: EDGE, y: 200, width: WIDTH - 2 * EDGE, height: 445 } as const;
/** A chart is drawn up to this many times its usual size, so its words can be read on a phone, and never below the smaller number. */
const LARGEST = 1.5;
const SMALLEST = 0.9;

const clamp = (v: number, low = 0, high = 1): number => Math.min(high, Math.max(low, v));
const progress = (t: number, a: number, b: number): number => clamp((t - a) / Math.max(0.001, b - a));
/** Marks that fade in and rise into place as `t` goes from 0 to 1. */
const enter = (h: H, t: number, marks: Marks, rise = 22): Mark => h.g.attrs({ opacity: n(ease(clamp(t * 2.5)), 3), transform: `translate(0 ${n(rise * (1 - arrive(clamp(t))), 2)})` }).children(...marks);
const sized = (h: H, className: string, x: number, y: number, size: number, text: string, anchor = "start"): Mark => h.svgText.attrs({ class: className, x: n(x), y: n(y), "font-size": n(size, 2), "text-anchor": anchor }).children(text);
/** Text at `size`, or as much smaller as it takes to fit `room`. */
const fitted = (h: H, className: string, x: number, y: number, size: number, text: string, room: number, anchor = "start"): Mark => sized(h, className, x, y, Math.min(size, (size * room) / Math.max(1, widthOf(text, size, true))), text, anchor);
const pill = (h: H, right: number, y: number, text: string): Marks => {
  const wide = widthOf(text, 19, true) + 44;
  return [h.rect.attrs({ class: "st-pill", x: n(right - wide), y: n(y - 20), width: n(wide), height: "40", rx: "20" }), sized(h, "st-on", right - wide / 2, y + 6.5, 19, text, "middle")];
};
const swatch = (h: H, side: Side, x: number, y: number, r: number): Mark => h.circle.attrs({ ...paint("h", side), cx: n(x), cy: n(y), r: n(r) });

/** What a scene's chart is doing `time` seconds into the scene, and what the frame says beside its headline. */
const play = (h: H, { spec, seconds }: Scene, area: Area, id: string, time: number): { readonly body: Body; readonly tag?: string; readonly state: string } => {
  switch (spec.kind) {
    case "events": {
      // The marks arrive in the source's order, the first after a breath and the last with time left to read them all.
      const [start, gap] = [0.34, (seconds - 1.55) / Math.max(1, spec.marks.length - 1)];
      const shown = spec.marks.length === 0 ? 0 : clamp(Math.floor((time - start) / gap) + 1, 0, spec.marks.length);
      return { body: eventsBody(h, spec, area, id, (i) => time - start - i * gap), tag: `${shown} of ${spec.marks.length}`, state: `${shown}` };
    }
    case "drives": {
      // The drives run in the source's order, and the last has run and its result has settled before the scene's picture is kept.
      const [start, gap] = [0.34, (seconds - SPENT) / Math.max(1, spec.drives.length - 1)];
      const shown = spec.drives.length === 0 ? 0 : clamp(Math.floor((time - start) / gap) + 1, 0, spec.drives.length);
      return { body: drivesBody(h, spec, area, id, (i) => time - start - i * gap), tag: `${shown} of ${spec.drives.length}`, state: `${shown}` };
    }
    case "timeline": {
      const upTo = spec.total * ease(progress(time, 0.35, seconds - 0.94));
      const first = spec.series[0]!;
      return { body: timelineBody(h, spec, area, id, upTo), tag: `${periodAt(spec, upTo).name} · ${first.name} ${label(valueAt(first, upTo, spec.step), spec.style)}`, state: `${upTo}` };
    }
    case "tracks": {
      const second = clamp(time - LEAD, 0, spec.duration);
      return { body: tracksBody(h, spec, area, id, second), tag: `${second.toFixed(1)} s`, state: `${second}` };
    }
    case "surface": {
      const pose = poseAt(spec, (time * TURN) / (seconds - 0.2));
      return { body: surfaceBody(h, spec, area, id, [pose]), state: `${n(pose.angle, 2)} ${n(pose.lift, 3)}` };
    }
    case "zones": return { body: zonesBody(h, spec, area, id), state: "" };
    case "density": return { body: densityBody(h, spec, area, id), state: "" };
    case "periods": return { body: periodsBody(h, spec, area), state: "" };
    case "compare": return { body: compareBody(h, spec, area), state: "" };
  }
};

interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
interface Fit { readonly by: number; readonly room: number; readonly tall: number }
const fits = new WeakMap<Scene, Fit>();
/**
 * How large a scene's chart is drawn in its box. Of the sizes that fit, the one that fills most of the box is taken, and larger words
 * are worth more than a little more of the box. It is worked out once, from the scene as it ends, so the chart holds still while it plays.
 */
const fitOf = (h: H, scene: Scene, box: Box, id: string): Fit => {
  const known = fits.get(scene);
  if (known !== undefined) return known;
  const tallAt = (room: number) => play(h, scene, { left: 0, right: room, top: 0 }, id, scene.seconds - SETTLE).body.bottom;
  let best = { by: SMALLEST, room: box.width / SMALLEST, filled: 0 };
  for (let by = LARGEST; by >= SMALLEST - 1e-9; by -= 0.1) {
    // A ground keeps its shape, so a narrower one is a shorter one. The widest that is not too tall is found by trying.
    for (let part = 40; part >= 6; part--) {
      const room = ((box.width / by) * part) / 40;
      const tall = by * tallAt(room);
      if (tall > box.height) continue;
      const filled = (by * room * tall) / (box.width * box.height);
      if (filled > best.filled + 0.08) best = { by, room, filled };
      break;
    }
  }
  const tall = tallAt(best.room);
  // Nothing fitted, so the smallest size is made smaller still.
  const fit = { by: best.filled > 0 ? best.by : Math.min(best.by, box.height / tall), room: best.room, tall };
  fits.set(scene, fit);
  return fit;
};
/** A scene's chart in the middle of its box, as it is `time` seconds into the scene. */
const boxed = (h: H, scene: Scene, box: Box, id: string, time: number) => {
  const { by, room, tall } = fitOf(h, scene, box, id);
  const drawn = play(h, scene, { left: 0, right: room, top: 0 }, id, time);
  const [left, top] = [box.x + (box.width - by * room) / 2, box.y + (box.height - by * tall) / 2];
  return { ...drawn, mark: h.g.attrs({ id, class: "st-chart", transform: `translate(${n(left, 2)} ${n(top, 2)}) scale(${n(by, 4)})`, "data-scale": n(by, 4) }).children(...drawn.body.marks) };
};

/** The final score as the whole picture: each side's name and score, and under them the score by period. */
const scoreboard = (h: H, spec: PeriodsSpec, story: StorySpec, time: number): Marks => {
  const [a, b] = [spec.rows[0]!, spec.rows[1]!];
  const column = (i: number) => 340 + (i * 742) / spec.names.length;
  return [
    ...[a, b].map((row, i) => {
      const x = i === 0 ? 250 : WIDTH - 250;
      return enter(h, progress(time, -0.06 + i * 0.09, 0.72 + i * 0.09), [
        h.circle.attrs({ ...paint("h", row.side), cx: n(x), cy: "228", r: "92", "fill-opacity": ".14" }),
        fitted(h, "st-strong", x, 250, 60, row.side.id, 150, "middle"),
        fitted(h, "st-strong", x, 392, 31, row.side.name, 380, "middle"),
      ], 40);
    }),
    enter(h, progress(time, 0.08, 0.69), [
      sized(h, "st-strong", 520, 300, 140, short(a.total), "middle"),
      h.rect.attrs({ class: "st-dash", x: "616", y: "239", width: "48", height: "9", rx: "4.5" }),
      sized(h, "st-strong", 760, 300, 140, short(b.total), "middle"),
      ...(story.status === undefined ? [] : pill(h, 640 + (widthOf(story.status, 19, true) + 44) / 2, 372, story.status)),
    ]),
    enter(h, progress(time, 0.34, 0.95), [
      h.rect.attrs({ class: "st-card", x: "135", y: "453", width: "1010", height: "182", rx: "24" }),
      ...[...spec.names, "Total"].map((name, i) => sized(h, "st-dim", column(i), 496, 19, name, "middle")),
      h.rect.attrs({ class: "st-rule", x: "166", y: "513", width: "947", height: "1" }),
      ...[a, b].flatMap((row, j) => {
        const y = 548 + j * 53;
        return [
          swatch(h, row.side, 180, y, 8),
          fitted(h, "st-strong", 200, y + 8, 24, row.side.id, 100),
          ...[...row.values, row.total].map((value, i) => { const from = 0.48 + i * 0.092 + j * 0.045; return enter(h, progress(time, from, from + 0.54), [h.svgText.attrs({ class: i === row.values.length ? "st-strong" : "st-ink", x: n(column(i)), y: n(y + 9), "font-size": "27", "text-anchor": "middle", "data-score": `${value}` }).children(short(value))], 15); }),
        ];
      }),
    ]),
  ];
};

export interface Frame {
  readonly svg: Mark;
  /** The scene on screen, and what its chart shows as a table. */
  readonly scene: number;
  readonly table: Table;
  readonly paint?: (paints: Paints) => string;
}

/** One frame of the story: the scene on screen at `at` seconds, as far as its chart has got, and the wipe when a cut is near. */
export const storyView = (h: H, story: StorySpec, at: number, id: string, wipes = true): Frame => {
  const index = sceneAt(story, at);
  const scene = story.scenes[index]!;
  const { spec, facts } = scene;
  const time = Math.max(0, at - scene.from);
  const hero = spec.kind === "periods" && spec.rows.length === 2;

  const masthead: Array<Mark> = [];
  if (story.brand !== undefined) masthead.push(fitted(h, "st-strong", EDGE, 57, 24, story.brand, 330));
  if (story.context !== undefined) masthead.push(fitted(h, "st-dim", WIDTH / 2, 56, 19, story.context, 500, "middle"));
  if (hero) {
    if (story.status !== undefined) masthead.push(sized(h, "st-strong", WIDTH - EDGE, 57, 20, story.status, "end"));
  } else if (story.score !== undefined) {
    const [a, b] = [story.sides[0]!, story.sides[1]!];
    const [left, right] = [widthOf(short(story.score[0]), 23, true), widthOf(short(story.score[1]), 23, true)];
    const tail = WIDTH - EDGE - 22;
    const second = tail - widthOf(b.id, 20, true);
    const middle = second - 12 - right - 15;
    masthead.push(
      swatch(h, b, WIDTH - EDGE - 8, 49, 8),
      sized(h, "st-strong", second, 56, 20, b.id),
      h.svgText.attrs({ class: "st-strong", x: n(second - 12), y: "57", "font-size": "23", "text-anchor": "end", "data-score": `${story.score[1]}` }).children(short(story.score[1])),
      h.rect.attrs({ class: "st-rule", x: n(middle), y: "36", width: "1.5", height: "26" }),
      h.svgText.attrs({ class: "st-strong", x: n(middle - 15), y: "57", "font-size": "23", "text-anchor": "end", "data-score": `${story.score[0]}` }).children(short(story.score[0])),
      sized(h, "st-strong", middle - 15 - left - 12, 56, 20, a.id, "end"),
      swatch(h, a, middle - 15 - left - 12 - widthOf(a.id, 20, true) - 14, 49, 8),
    );
  }
  masthead.push(h.rect.attrs({ class: "st-rule", x: n(EDGE), y: "88", width: n(WIDTH - 2 * EDGE), height: "1.5" }));

  const caption: Array<Mark> = [];
  if (spec.note !== undefined) caption.push(fitted(h, "st-dim", EDGE, 688, 17, spec.note, story.credit === undefined ? 1188 : 800));
  if (story.credit !== undefined) caption.push(fitted(h, "st-dim", WIDTH - EDGE, 688, 17, story.credit, 360, "end"));

  let table: Table;
  let state = "";
  let colours: Frame["paint"];
  const picture: Array<Mark> = [];
  if (hero) {
    picture.push(...scoreboard(h, spec, story, time));
    table = periodsBody(h, spec, { left: 0, right: 600, top: 0 }).table;
  } else {
    const inner = facts.length > 0 ? { x: 364, y: CARD.y + 20, width: CARD.x + CARD.width - 24 - 364, height: CARD.height - 40 } : { x: CARD.x + 24, y: CARD.y + 20, width: CARD.width - 48, height: CARD.height - 40 };
    const chart = boxed(h, scene, inner, `${id}-c`, time);
    [table, state, colours] = [chart.body.table, chart.state, chart.body.paint];
    picture.push(
      enter(h, progress(time, 0, 0.5), [
        ...(spec.title === undefined ? [] : [fitted(h, "st-strong", EDGE, 163, 44, spec.title, chart.tag === undefined ? 1188 : 1188 - widthOf(chart.tag, 19, true) - 80)]),
        ...(chart.tag === undefined ? [] : pill(h, WIDTH - EDGE, 146, chart.tag)),
      ], 14),
      h.rect.attrs({ class: "st-card", x: n(CARD.x), y: n(CARD.y), width: n(CARD.width), height: n(CARD.height), rx: "25" }),
      ...facts.map(({ value, label: name }, i) =>
        enter(h, progress(time, i * 0.11, 0.64 + i * 0.11), [
          fitted(h, "st-strong", 85, 280 + i * 123, 39, value, 240),
          ...wrap(name, 17, 250).slice(0, 2).map((line, k) => sized(h, "st-dim", 85, 311 + i * 123 + k * 21, 17, line)),
          ...(i < facts.length - 1 ? [h.rect.attrs({ class: "st-rule", x: "85", y: n(348 + i * 123), width: "226", height: "1" })] : []),
        ]),
      ),
      h.g.attrs({ opacity: n(ease(progress(time, 0.04, 0.4)), 3) }).children(chart.mark),
    );
  }

  // Between two scenes a dark slab crosses the picture, with a stripe for each side behind it.
  const cut = wipes ? story.scenes.slice(1).map((next) => next.from).find((second) => Math.abs(at - second) < WIPE) : undefined;
  const wipe: Array<Mark> = [];
  if (cut !== undefined) {
    const x = ease(progress(at, cut - WIPE, cut + WIPE)) * 2890 - 1438;
    wipe.push(
      h.g.attrs({ class: "st-wipe", transform: "skewX(-9.65)" }).children(
        h.rect.attrs({ class: "st-pill", x: n(x), y: "0", width: "1440", height: n(HEIGHT) }),
        h.rect.attrs({ ...paint("h", story.sides[0]), x: n(x + 1440), y: "0", width: "37", height: n(HEIGHT) }),
        h.rect.attrs({ ...paint("h", story.sides[1] ?? { id: "", name: "", tone: "s2" }), x: n(x + 1477), y: "0", width: "21", height: n(HEIGHT) }),
      ),
    );
  }

  const title = [story.brand, spec.title].filter((text) => text !== undefined).join(": ");
  return {
    scene: index,
    table,
    ...(colours === undefined ? {} : { paint: colours }),
    svg: h.svg
      .attrs({ xmlns: "http://www.w3.org/2000/svg", id, viewBox: `0 0 ${WIDTH} ${HEIGHT}`, width: `${WIDTH}`, height: `${HEIGHT}`, role: "img", "aria-label": title === "" ? "A story" : title, "data-sport-chart": "story", "data-scene": `${index + 1} ${spec.kind} ${state}`.trim() })
      .children(h.rect.attrs({ class: "sc-paper", width: `${WIDTH}`, height: `${HEIGHT}` }), ...masthead, ...picture, ...caption, ...wipe),
  };
};
