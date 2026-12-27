#!/usr/bin/env node
// Film a page's motion as a contact sheet: the same page frozen at several moments, stacked
// in one HTML file you preview once. Each frame is the page in a srcdoc iframe with a small
// script that pauses every CSS animation at that time. Stagger delays are kept, so a broken
// order or a one-frame jump shows up. The last frame is always the poster: every finite
// animation finished, loops at their start, which is what a screenshot, a thumbnail and
// reduced motion show. The idea is Stageshow's rehearsal: read every frame, and make sure
// the poster tells the story on its own.
//
//   node frames.ts <page.html> [--at 0,120,240,500,800] [--select ".bars"] [--states "<sel>;<sel>"]
//                   [--width 728] [--height 560] [--out <file>]
//
// --at       times in ms to freeze at, before the poster (default 0,120,240,500,800).
// --select   scrolls this element to the top of each frame (default: the page's top).
// --states   inputs to switch on, separated by ";": after the poster, one settled frame per selector
//            with that radio or checkbox checked, so each step or toggle state can be read at rest.
// --width    frame width in px (default 728, T3's reply width; try 390 for a phone).
// --height   frame height in px (default 560).
// --out      the contact sheet (default <page>.frames.html next to the page).
// Each frame's label also reports what is moving: how many animations, the longest one's own
// duration, when the last one settles (stagger included), and how many loop forever. An
// animation that runs longer than 1000 ms on its own is flagged: the skill's limit.
// The contact sheet runs a script, so it is for previewing only: never publish it.
// Exits 2 on bad input, with the reason on stderr.

import { Console, Effect, FileSystem, Path } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { headerHelp, main, markFailed, readText, stop } from "./lib.ts";

/** A moment to freeze at: a time in ms, the poster, or a state (the poster after checking that input). */
type Moment = number | "poster" | { readonly state: string };

const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const keyOf = (t: Moment) => (typeof t === "object" ? t.state : String(t));

// t is a time in ms, 'poster', or { state: selector } (the poster after checking that input).
/** The script that freezes a frame. */
const freeze = (t: Moment, select: string | undefined) => `<script>(() => {
  const sel = ${JSON.stringify(select ?? null)};
  const state = ${JSON.stringify(typeof t === "object" ? t.state : null)};
  const run = () => {
    if (state) {
      const input = document.querySelector(state);
      if (!input) { parent.postMessage({ frame: ${JSON.stringify(keyOf(t))}, missing: true }, '*'); return; }
      input.checked = true;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      getComputedStyle(document.body).opacity; // flush styles so the state's transitions exist
    }
    if (sel) { const el = document.querySelector(sel); if (el) el.scrollIntoView({ block: 'start' }); }
    const all = document.getAnimations();
    let end = 0, longest = 0, loops = 0;
    for (const a of all) {
      const timing = a.effect && a.effect.getComputedTiming();
      const finite = timing && timing.endTime !== Infinity;
      if (finite) { end = Math.max(end, timing.endTime); longest = Math.max(longest, timing.activeDuration); } else loops++;
      a.pause();
      a.currentTime = ${t === "poster" || typeof t === "object" ? "finite ? timing.endTime : 0" : t};
    }
    parent.postMessage({ frame: ${JSON.stringify(keyOf(t))}, count: all.length, end: Math.round(end), longest: Math.round(longest), loops }, '*');
  };
  if (document.readyState === 'complete') run(); else addEventListener('load', run);
})();</script>`;
const frameDoc = (page: string, t: Moment, select: string | undefined) =>
  /<\/body>/i.test(page) ? page.replace(/<\/body>/i, `${freeze(t, select)}</body>`) : page + freeze(t, select);

const title = (t: Moment) => (t === "poster" ? "poster (all settled)" : typeof t === "object" ? `state: ${esc(t.state)}` : `${t} ms`);

/** What a command line asks for, once it has passed every check. */
interface Plan {
  readonly at: ReadonlyArray<number>;
  readonly width: number;
  readonly height: number;
  readonly select: string | undefined;
  readonly states: ReadonlyArray<string>;
}

/** The plan for the raw option text, or the first reason it can't be. The checks run in the order the options are listed. */
const planOf = (raw: { readonly at: string; readonly width: string; readonly height: string; readonly select: string | undefined; readonly states: string }): Plan | string => {
  const at: Array<number> = [];
  for (const s of raw.at.split(",")) {
    const n = Number(s.trim());
    if (s.trim() === "" || !Number.isFinite(n) || n < 0) return `--at has a time that is not a number of ms: "${s}"`;
    at.push(n);
  }
  const width = Number(raw.width);
  const height = Number(raw.height);
  if (!(width >= 240 && width <= 1600)) return "--width must be between 240 and 1600";
  if (!(height >= 120 && height <= 4000)) return "--height must be between 120 and 4000";
  const states = raw.states.split(";").map((s) => s.trim()).filter(Boolean);
  return { at, width, height, select: raw.select, states };
};

/** The contact sheet: one frame for each moment, in a page that reads their messages back. */
const sheetOf = (page: string, file: string, plan: Plan): string => {
  const { at, width, height, select, states } = plan;
  const moments: ReadonlyArray<Moment> = [...at, "poster", ...states.map((state) => ({ state }))];
  const cells = moments.map((t) => `<figure>
  <figcaption><b>${title(t)}</b> <span data-t="${esc(keyOf(t))}"></span></figcaption>
  <iframe width="${width}" height="${height}" srcdoc="${esc(frameDoc(page, t, select))}"></iframe>
</figure>`).join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Frames: ${esc(file.split("/").pop() ?? "")}</title>
<style>
body{margin:0;padding:12px;background:#18181b;color:#e4e4e7;font:13px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace}
figure{margin:0 0 14px}
figcaption{margin:0 0 4px}
figcaption .late{color:#ff5a5f}
iframe{display:block;max-width:100%;border:1px solid #3f3f46;border-radius:6px;background:#fff}
</style></head><body>
<p>Contact sheet for preview only (it runs a script). ${at.length + 1 + states.length} frames at ${width}×${height}${select ? `, scrolled to ${esc(select)}` : ""}.</p>
${cells}
<script>
addEventListener('message', e => {
  const d = e.data; if (!d || typeof d.frame !== 'string') return;
  for (const span of document.querySelectorAll('span[data-t="' + CSS.escape(d.frame) + '"]')) {
    if (d.missing) { span.className = 'late'; span.textContent = '· no element matches this selector'; continue; }
    span.textContent = '· ' + d.count + ' animation' + (d.count === 1 ? '' : 's') + ', longest ' + d.longest + ' ms, all settled by ' + d.end + ' ms' + (d.loops ? ', ' + d.loops + ' looping' : '');
    if (d.longest > 1000) { span.className = 'late'; span.textContent += ' · one runs over 1000 ms'; }
  }
});
</script>
</body></html>
`;
};

const command = Command.make(
  "frames.ts",
  {
    page: Argument.String("page.html").pipe(Argument.variadic(), Argument.withDescription("The page to film; further arguments are ignored")),
    at: Flag.String("at").pipe(Flag.withDefault("0,120,240,500,800"), Flag.withDescription("Times in ms to freeze at, before the poster")),
    select: Flag.String("select").pipe(Flag.optional, Flag.withDescription("Scrolls this element to the top of each frame")),
    states: Flag.String("states").pipe(Flag.withDefault(""), Flag.withDescription("Inputs to switch on, separated by \";\": one settled frame each")),
    width: Flag.String("width").pipe(Flag.withDefault("728"), Flag.withDescription("Frame width in px")),
    height: Flag.String("height").pipe(Flag.withDefault("560"), Flag.withDescription("Frame height in px")),
    out: Flag.String("out").pipe(Flag.optional, Flag.withDescription("The contact sheet (default <page>.frames.html next to the page)")),
    help: Flag.Boolean("help").pipe(Flag.withAlias("h"), Flag.withDefault(false), Flag.withDescription("Print the help")),
  },
  Effect.fnUntraced(function* (args) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const die = (msg: string) => stop(`frames.ts: ${msg}`);
    const [file] = args.page;
    if (file === undefined || args.help) {
      yield* Console.log(yield* headerHelp(import.meta.url));
      if (file === undefined && !args.help) yield* markFailed(2);
      return;
    }
    const page = yield* readText(file).pipe(Effect.catchTag("PlatformError", () => die(`can't read ${file}`)));
    const select = args.select._tag === "Some" ? args.select.value : undefined;
    const plan = planOf({ at: args.at, width: args.width, height: args.height, select, states: args.states });
    if (typeof plan === "string") return yield* die(plan);
    const out = args.out._tag === "Some" ? args.out.value : file.replace(/\.html?$/i, "") + ".frames.html";
    yield* fs.makeDirectory(path.dirname(out), { recursive: true });
    yield* fs.writeFileString(out, sheetOf(page, file, plan));
    const { at, states, width } = plan;
// The sheet adds 12px padding and a 1px border each side; previewing at this width shows frames 1:1.
    yield* Console.error(`frames.ts: ${at.length} frames + poster${states.length ? ` + ${states.length} state(s)` : ""} → ${out}\nframes.ts: preview it at width ${width + 26}`);
  }),
).pipe(Command.withDescription("Film a page's motion as a contact sheet"));

if (import.meta.main) main(Command.run(command, { version: "0.1.0" }), (message) => `frames.ts: ${message}`);
