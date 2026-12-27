// Writes the HyperFrames project: a page per scene, the captions, and the root that times them.
import { Effect, FileSystem, Path } from "effect";
import type { Chart, Size } from "./chart.ts";
import { nodeIds, parseSay, reveal, sentences, type Beat, type Film, type Scene } from "./storyboard.ts";
import { camera, r3, sequenceCamera, type Planned, type Span } from "./timing.ts";

const W = 1920, H = 1080, EDGE = 192, TOP = 236, VH = 580;
const SHOT = { w: 688, h: 430 }, NARROW = 808;
const FONTS: ReadonlyArray<readonly [string, string, number]> = [["Geist", "Geist-Regular.ttf", 400], ["Geist", "Geist-SemiBold.ttf", 600], ["Geist Mono", "GeistMono-Regular.ttf", 400]];
const FACES = FONTS.map(([family, file, weight]) => `@font-face{font-family:'${family}';src:url('assets/fonts/${file}');font-weight:${weight};font-display:block}`).join("\n");
const esc = (s: unknown): string => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const json = (v: unknown): string => JSON.stringify(v).replace(/</g, "\\u003c");

/** The size a PNG's bytes say, or null when they aren't a PNG. */
export const pngInfo = (bytes: Uint8Array): Size | null => {
  try {
    const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return b.readUInt32BE(12) === 0x49484452 ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null;
  } catch { return null; }
};
/** The size of the PNG in a file, or null when there is no such PNG. */
export const pngSize = (file: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFile(file).pipe(Effect.map(pngInfo), Effect.orElseSucceed(() => null)));

/** Ids are one namespace on a page, and every scene lives in one page. */
const scoped = (svg: string, id: string): string => svg.replace(/ id="([^"]+)"/g, ` id="${id}--$1"`).replace(/url\(#([^)]+)\)/g, `url(#${id}--$1)`).replace(/(aria-labelledby|aria-describedby)="([^"]+)"/g, (_, a: string, v: string) => `${a}="${v.split(" ").map((x) => `${id}--${x}`).join(" ")}"`).replace("<svg ", '<svg style="display:block" ');

const page = (id: string, css: string, body: string, script: string, attrs = ""): string => `<template>
<style>
${FACES}
#root{position:absolute;inset:0;font-family:'Geist',sans-serif}
${css}
</style>
<div id="root" data-composition-id="${id}" data-width="${W}" data-height="${H}"${attrs}>
${body}
</div>
<script>
(function(){
var tl=gsap.timeline({paused:true});
${script}
window.__timelines["${id}"]=tl;
})();
</script>
</template>
`;

// The browser's side, the same for every chart. S is the scene's own data.
const PLAY = `
var cam=document.getElementById(S.id+'-cam'),stage=document.getElementById(S.id+'-stage');
// arc-diagram's own selectors say which elements each part is.
S.parts.forEach(function(p){Array.prototype.forEach.call(cam.querySelectorAll(p[2]),function(el){el.setAttribute('data-'+p[0],p[1])})});
var part=function(k,v){return Array.prototype.slice.call(cam.querySelectorAll('[data-'+k+'="'+v+'"]'))};
var shot=function(i){return document.getElementById(S.id+'-shot-'+i)};
var ring=document.getElementById(S.id+'-ring');
// A sequence's actors stay at the top of the window while the camera goes down the messages.
var band=document.getElementById(S.id+'-band');
if(band){var top=part('n',S.heads[0])[0];top.parentNode.insertBefore(band,top)}
var move=function(c,at,dur){tl.to(cam,{x:c.x,y:c.y,scale:c.scale,duration:dur,ease:'power3.inOut'},at);
  if(S.heads.length)tl.to(S.heads.reduce(function(a,n){return a.concat(part('n',n))},[band]),{y:c.head,duration:dur,ease:'power3.inOut'},at)};
tl.set(cam,{x:S.wide.x,y:S.wide.y,scale:S.wide.scale},0);
if(!S.first)tl.to(stage,{opacity:1,duration:0.35,ease:'power2.out'},0);
var up=-1;
S.beats.forEach(function(b,i){
  move(b.cam,b.t-0.3,i?0.7:0.9);
  b.nodes.forEach(function(n,k){tl.to(part('n',n),{opacity:1,duration:0.3,ease:'power2.out'},b.t+k*0.12)});
  b.edges.forEach(function(e,k){tl.to(part('e',e),{opacity:1,duration:0.3,ease:'power2.out'},b.t+k*0.1)});
  if(ring&&b.ring){tl.to(ring,{opacity:0,duration:0.12},b.t-0.12);tl.set(ring,{attr:b.ring},b.t);tl.to(ring,{opacity:1,duration:0.25,ease:'power2.out'},b.t+0.05)}
  if(b.shot>=0){if(up>=0)tl.to(shot(up),{opacity:0,duration:0.25},b.t);
    tl.fromTo(shot(b.shot),{opacity:0,y:14},{opacity:1,y:0,duration:0.35,ease:'power2.out'},b.t+0.1);up=b.shot}
});
// The closing view: every part on, across the whole width.
move(S.whole,S.pull,0.8);
if(up>=0)tl.to(document.getElementById(S.id+'-shots'),{opacity:0,duration:0.35,ease:'power2.in'},S.pull);
if(ring)tl.to(ring,{opacity:0,duration:0.3},S.pull);
tl.to(cam.querySelectorAll('[data-n],[data-e]'),{opacity:1,duration:0.4},S.pull+0.15);
tl.to(stage,{opacity:0,duration:0.3,ease:'power2.in'},S.end);`;

/** The PNG each beat's `shot` names, as { w, h }. */
export type Shots = ReadonlyMap<string, Size>;
type Time = Pick<Planned, "dur" | "beats" | "pull" | "voiceEnd">;

function chartScene(film: Film, sizes: Shots, scene: Scene, c: Chart, time: Time, n: number, of: number, first: boolean): string {
  const id = scene.id, sceneBeats = scene.beats!, shots = sceneBeats.filter((b) => b.shot);
  const full = { w: W - EDGE * 2, h: VH }, view = shots.length ? { w: NARROW, h: VH } : full;
  const heads = c.layout === "sequence" ? Object.keys(c.nodes) : [];
  const steps = reveal(c, sceneBeats);
  const beats = sceneBeats.map((b, i) => {
    const focus = c.layout === "sequence" ? null : c.nodes[nodeIds(c, (b.focus ?? b.show!.at(-1))!)[0]!]!;
    const cam = focus ? camera(c, view, [...(b.show ?? []).flatMap((x) => nodeIds(c, x)).map((x) => c.nodes[x]!), focus], focus) : sequenceCamera(c, view, b.steps!);
    return { t: time.beats[i], ...steps[i], cam, shot: b.shot ? shots.indexOf(b) : -1,
      ring: focus && { x: focus.x - 3, y: focus.y - 3, width: focus.w + 6, height: focus.h + 6, rx: (focus.rx ?? NaN) + 3 } };
  });
  const S = { id, first, heads, parts: c.parts, wide: { ...camera(c, view), head: 0 }, whole: { ...camera(c, full), head: 0 }, beats, pull: time.pull, end: r3(time.dur - 0.4) };
  const p = c.colors;
  let svg = scoped(c.svg, id);
  if (heads.length) {
    // Paper behind the actors, so messages that have gone by don't show between them.
    const foot = Math.max(...heads.map((h) => c.nodes[h]!.y + c.nodes[h]!.h)) + 4;
    svg = svg.replace("</svg>", `<rect id="${id}-band" x="0" y="${r3(foot - c.h)}" width="${c.w}" height="${c.h}" fill="${p.paper}"></rect></svg>`);
  } else svg = svg.replace("</svg>", `<rect id="${id}-ring" x="0" y="0" width="10" height="10" rx="8" fill="none" stroke="${p.accent}" stroke-width="2.2" style="opacity:0"></rect></svg>`);
  const cards = shots.map((b, i) => { const s = sizes.get(b.shot!)!;
    return `<div class="shot${s.h > s.w ? " tall" : ""}" id="${id}-shot-${i}" style="opacity:0"><div class="frame"><img src="assets/shots/${id}-${i}.png" alt="" /></div><div class="label"><span class="dot"></span>${esc(b.label)}</div></div>`; }).join("\n");
  const marks = nodeIds(c, "[*]").map((m) => `#${id}-cam [data-n="${m}"]{opacity:1}`).join("");
  const eyebrow = `${film.eyebrow ?? "Chart"}${of > 1 ? ` ${n} of ${of}` : ""}`.toUpperCase();
  return page(id, `#root{color:${p.ink}}#root .stage{position:absolute;inset:0}
#root .eyebrow{position:absolute;left:${EDGE}px;top:100px;font:400 28px 'Geist Mono',monospace;letter-spacing:0.12em;color:${p.accent}}
#root .title{position:absolute;left:${EDGE}px;top:142px;font:600 56px/1.1 'Geist',sans-serif;letter-spacing:-0.01em}
#root .view{position:absolute;left:${EDGE}px;top:${TOP}px;width:${full.w}px;height:${VH}px;overflow:hidden;border:1px solid ${p.rule};border-radius:18px;background:${p.paper}}
#root .cam{position:absolute;left:0;top:0;width:${c.w}px;height:${c.h}px;transform-origin:0 0}
#${id}-cam [data-n]{opacity:0.22}#${id}-cam [data-e]{opacity:0.16}${marks}
#root .shots{position:absolute;left:${EDGE + NARROW}px;top:${TOP}px;width:${full.w - NARROW + 1}px;height:${VH}px;border-left:1px solid ${p.rule};background:${p.paper}}
#root .shot{position:absolute;top:0;bottom:0;right:1px;width:${SHOT.w}px;display:flex;flex-direction:column;align-items:flex-start;gap:20px}
#root .shot .frame{width:${SHOT.w}px;height:${SHOT.h}px;border-radius:14px;overflow:hidden;border:1px solid ${p.rule};background:${p.card}}
#root .shot img{display:block;width:100%;height:100%;object-fit:cover;object-position:left top}
#root .shot.tall{align-items:center}#root .shot.tall .frame{width:auto;height:500px}#root .shot.tall img{width:auto;object-fit:contain}
#root .label{display:flex;align-items:center;gap:12px;font:600 28px 'Geist',sans-serif}#root .dot{width:12px;height:12px;border-radius:6px;background:${p.accent}}`,
  `<div class="stage" id="${id}-stage" style="opacity:${first ? 1 : 0}">
<div class="eyebrow">${esc(eyebrow)}</div>
<div class="title">${esc(scene.title)}</div>
<div class="view"><div class="cam" id="${id}-cam" data-layout-allow-overlap data-layout-allow-overflow>${svg}</div></div>
${cards ? `<div class="shots" id="${id}-shots">\n${cards}\n</div>` : ""}
</div>`, `var S=${json(S)};${PLAY}`);
}

/** Words on a card, over the film's first chart. The first card's first line is there at 0 s: it is the thumbnail. */
function cardScene(scene: Scene, backdrop: Chart, time: Time, first: boolean, last: boolean): string {
  const id = scene.id, p = backdrop.colors, longest = Math.max(...scene.lines.map((l) => l.length));
  const size = Math.round(Math.min(120, 900 / (longest * 0.52))), fit = Math.min(1, 800 / backdrop.w, 620 / backdrop.h);
  const at = scene.lines.map((_, i) => (i === 0 ? (first ? 0 : 0.35) : time.beats[i]!));
  const rest: Array<[string, number]> = [...(scene.eyebrow ? [["eyebrow", 0.3] as [string, number]] : []), ...(scene.sub ? [["sub", scene.lines.length > 1 ? r3(Math.max(time.voiceEnd + 0.2, at.at(-1)! + 0.6)) : 0.6] as [string, number]] : [])];
  const enter = [...scene.lines.map((_, i): [string, number] => [`line-${i}`, at[i]!]), ...rest].filter(([k]) => !(first && k === "line-0"));
  return page(id, `#root{color:${p.ink}}#root .stage{position:absolute;inset:0}
#root .behind{position:absolute;left:${W - 96 - backdrop.w}px;top:${(H - backdrop.h) / 2}px;width:${backdrop.w}px;height:${backdrop.h}px;transform-origin:100% 50%;opacity:0.12}
#root .copy{position:absolute;left:${EDGE}px;top:0;bottom:160px;width:1536px;display:flex;flex-direction:column;justify-content:center}
#root .eyebrow{font:400 28px 'Geist Mono',monospace;letter-spacing:0.2em;color:${p.accent};margin-bottom:22px}
#root .line{font:600 ${size}px/1.08 'Geist',sans-serif;letter-spacing:-0.02em}
#root .accent{color:${p.accent}}#root .sub{margin-top:30px;font:400 34px/1.35 'Geist',sans-serif;color:${p.muted}}`,
  `<div class="stage" id="${id}-stage" style="opacity:${first ? 1 : 0}">
<div class="behind" id="${id}-behind" aria-hidden="true">${scoped(backdrop.svg, id)}</div>
<div class="copy">
${scene.eyebrow ? `<div class="eyebrow" id="${id}-eyebrow">${esc(scene.eyebrow.toUpperCase())}</div>` : ""}
${scene.lines.map((l, i) => `<div class="line${i && i === scene.lines.length - 1 ? " accent" : ""}" id="${id}-line-${i}">${esc(l)}</div>`).join("\n")}
${scene.sub ? `<div class="sub" id="${id}-sub">${esc(scene.sub)}</div>` : ""}
</div>
</div>`, `var el=function(k){return document.getElementById('${id}-'+k)};
tl.fromTo(el('behind'),{scale:${r3(fit)}},{scale:${r3(fit * 1.05)},duration:${time.dur},ease:'none'},0);
${first ? "" : "tl.to(el('stage'),{opacity:1,duration:0.35,ease:'power2.out'},0);\n"}${json(enter)}.forEach(function(e){tl.fromTo(el(e[0]),{opacity:0,y:26},{opacity:1,y:0,duration:0.5,ease:'power3.out'},e[1])});
${last ? "" : `tl.to(el('stage'),{opacity:0,duration:0.3,ease:'power2.in'},${r3(time.dur - 0.4)});`}`, " data-layout-allow-overlap");
}

function captionLines(film: Film, plan: ReadonlyArray<Planned>, times: ReadonlyArray<ReadonlyArray<Span>>): Array<{ text: string; start: number; end: number }> {
  const lines: Array<{ text: string; start: number; end: number }> = [];
  film.scenes.forEach((scene, i) => {
    const t = plan[i]!, list = sentences(parseSay(scene.say).words);
    list.forEach((s, k) => {
      const start = k ? t.start + t.local(times[i]![s.from]!.start) - 0.05 : t.start + t.lead - 0.1;
      const end = k === list.length - 1 ? t.start + t.voiceEnd + 0.35 : t.start + t.local(times[i]![list[k + 1]!.from]!.start) - 0.1;
      lines.push({ text: s.text, start: r3(start), end: r3(end) });
    });
  });
  return lines;
}

/** Writes the project into `dir`. Returns the caption lines. */
export const writeProject = Effect.fnUntraced(function* ({ film, filmDir, charts, plan, total, times, dir, fonts, gsap, mix }: {
  film: Film; filmDir: string; charts: Readonly<Record<string, Chart>>; plan: ReadonlyArray<Planned>; total: number;
  times: ReadonlyArray<ReadonlyArray<Span>>; dir: string; fonts: string; gsap: string; mix: number;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  for (const d of ["assets/fonts", "assets/vendor", "assets/shots", "compositions"]) yield* fs.makeDirectory(path.join(dir, d), { recursive: true });
  for (const [, file] of FONTS) yield* fs.copyFile(path.join(fonts, file), path.join(dir, "assets/fonts", file));
  yield* fs.copyFile(gsap, path.join(dir, "assets/vendor/gsap.min.js"));
  yield* fs.writeFileString(path.join(dir, "hyperframes.json"), JSON.stringify({ name: film.name }) + "\n");
  const drawn = film.scenes.filter((s) => s.chart), backdrop = charts[drawn[0]!.chart!]!, p = backdrop.colors;
  const sizes = new Map<string, Size>();
  for (const scene of film.scenes) for (const b of scene.beats ?? []) if (b.shot && !sizes.has(b.shot)) { const size = yield* pngSize(path.join(filmDir, b.shot)); if (size) sizes.set(b.shot, size); }
  const clip = (id: string, start: number, dur: number, track: number, kind: string, z: number) => `  <div id="${id}" class="clip" data-composition-id="${id}" data-composition-src="compositions/${id}.html" data-start="${start}" data-duration="${dur}" data-track-index="${track}" data-track-kind="${kind}" data-width="${W}" data-height="${H}" style="z-index:${z}"></div>`;
  for (const [i, scene] of film.scenes.entries()) {
    for (const [k, b] of (scene.beats ?? []).filter((b: Beat) => b.shot).entries()) yield* fs.copyFile(path.join(filmDir, b.shot!), path.join(dir, "assets/shots", `${scene.id}-${k}.png`));
    yield* fs.writeFileString(path.join(dir, "compositions", `${scene.id}.html`), scene.chart
      ? chartScene(film, sizes, scene, charts[scene.chart]!, plan[i]!, drawn.indexOf(scene) + 1, drawn.length, i === 0)
      : cardScene(scene, backdrop, plan[i]!, i === 0, i === plan.length - 1));
  }
  const lines = captionLines(film, plan, times);
  yield* fs.writeFileString(path.join(dir, "compositions/captions.html"), page("captions", `#root .line{position:absolute;left:${EDGE}px;top:852px;width:1536px;font:400 36px/1.32 'Geist',sans-serif;color:${p.ink}}`,
    lines.map((l, i) => `<div class="line" id="cap-${i}" style="opacity:0">${esc(l.text)}</div>`).join("\n"),
    `${json(lines.map((l) => [l.start, l.end]))}.forEach(function(l,i){var el=document.getElementById('cap-'+i);tl.fromTo(el,{opacity:0,y:10},{opacity:1,y:0,duration:0.22,ease:'power2.out'},l[0]);tl.to(el,{opacity:0,duration:0.14,ease:'power2.in'},l[1]-0.14)});`, " data-layout-allow-overlap"));
  yield* fs.writeFileString(path.join(dir, "index.html"), `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=${W}, height=${H}" />
<title>${esc(film.name)}</title>
<script src="assets/vendor/gsap.min.js"></script>
<style>
${FACES}
*{margin:0;padding:0;box-sizing:border-box}html,body,#root{width:${W}px;height:${H}px;overflow:hidden;background:${p.paper}}#root{position:relative}
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${W}" data-height="${H}" data-fps="30">
${plan.map((s) => clip(s.id, s.start, s.dur, 0, "graphics", 2)).join("\n")}
${clip("captions", 0, total, 1, "captions", 5)}
${mix ? `  <audio id="mix" class="clip" src="assets/mix.wav" data-start="0" data-duration="${r3(Math.min(total, mix) - 0.01)}" data-track-index="3" data-volume="1"></audio>` : ""}
</div>
<script>
window.__timelines=window.__timelines||{};var tl=gsap.timeline({paused:true});window.__timelines["main"]=tl;
</script>
</body>
</html>
`);
  return lines;
});
