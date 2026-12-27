// Reads a storyboard and says what is wrong with it, before anything slow runs.
import type { Chart } from "./chart.ts";

/** A beat of a chart scene. */
export interface Beat { show?: ReadonlyArray<string>; steps?: ReadonlyArray<number>; focus?: string; shot?: string; label?: string; [field: string]: unknown }
/** A scene as a person wrote it: lint says what is missing or wrong, so nothing here is sure to be there. */
export interface RawScene { id?: string; chart?: string; title?: string; say?: string; beats?: ReadonlyArray<Beat>; eyebrow?: string; lines?: ReadonlyArray<string>; sub?: string; [field: string]: unknown }
export interface RawFilm { name?: string; theme?: string; mode?: string; eyebrow?: string; voice?: string; tempo?: number; music?: string; scenes?: ReadonlyArray<RawScene>; [field: string]: unknown }

/** A scene that passed lint. */
export interface Scene { id: string; chart?: string; title: string; say: string; beats?: ReadonlyArray<Beat>; eyebrow?: string; lines: ReadonlyArray<string>; sub?: string }
/** A storyboard that passed lint. */
export interface Film { name: string; theme?: string; mode?: string; eyebrow?: string; voice: string; tempo?: number; music?: string; scenes: ReadonlyArray<Scene> }

/** The parts of a chart that lint and reveal read. */
export type Drawn = Pick<Chart, "layout" | "nodes" | "marks" | "groups" | "edges">

const KEYS = { film: ["name", "theme", "mode", "eyebrow", "voice", "tempo", "music", "scenes"], chart: ["id", "chart", "title", "say", "beats"], card: ["id", "eyebrow", "lines", "sub", "say"], beat: ["show", "steps", "focus", "shot", "label"] };

/** Narration without its beat marks, and the word each mark {n} comes before. */
export function parseSay(say: string): { words: Array<string>; marks: Record<string, number>; text: string } {
  const words: Array<string> = [], marks: Record<string, number> = {};
  for (const token of say.replace(/\{(\d+)\}/g, " {$1} ").split(/\s+/).filter(Boolean)) {
    const mark = token.match(/^\{(\d+)\}$/);
    if (mark) marks[mark[1]!] = words.length; else words.push(token);
  }
  return { words, marks, text: words.join(" ") };
}

/** Sentences as ranges of words: a caption each. */
export function sentences(words: ReadonlyArray<string>): Array<{ from: number; to: number; text: string }> {
  const out: Array<{ from: number; to: number; text: string }> = []; let from = 0;
  words.forEach((w, i) => { if (/[.!?]["')\]]*$/.test(w) || i === words.length - 1) { out.push({ from, to: i + 1, text: words.slice(from, i + 1).join(" ") }); from = i + 1; } });
  return out;
}

/** charts: { "<file>": chart from readChart }. shotSize(file) gives { w, h }, or null when there is no such PNG. */
export function lint(film: RawFilm, charts: Readonly<Record<string, Drawn>>, shotSize: (file: string) => { w: number; h: number } | null): { errors: Array<string>; warnings: Array<string> } {
  const errors: Array<string> = [], warnings: Array<string> = [];
  const unknown = (o: object, kind: keyof typeof KEYS, at: string) => { for (const k of Object.keys(o)) if (!KEYS[kind].includes(k)) errors.push(`${at}: "${k}" isn't a field here; the fields are ${KEYS[kind].join(", ")}`); };
  unknown(film, "film", "storyboard");
  if (!/^[a-z0-9-]+$/.test(film.name ?? "")) errors.push('storyboard: "name" is the file name of the film: lower case, digits and hyphens');
  if (!["light", "dark"].includes(film.mode ?? "dark")) errors.push("storyboard: mode is light or dark");
  if (!/^(studio|kokoro|file):.+/.test(film.voice ?? "")) errors.push('storyboard: "voice" is studio:<channel>, kokoro:<voice> or file:<recording>');
  if (!/^(studio|none|file:.+)$/.test(film.music ?? "none")) errors.push('storyboard: "music" is studio, none or file:<track>');
  if (film.tempo !== undefined && !(film.tempo >= 0.8 && film.tempo <= 1.25)) errors.push("storyboard: tempo is 0.8 to 1.25");
  const scenes = Array.isArray(film.scenes) ? film.scenes : [];
  if (!scenes.some((s) => s.chart)) errors.push("storyboard: no scene has a chart");
  const ids = new Set<string | undefined>(); let count = 0;
  for (const [i, s] of scenes.entries()) {
    const at = `scene ${s.id ?? i + 1}`;
    unknown(s, s.chart ? "chart" : "card", at);
    if (!/^[a-z][a-z0-9-]*$/.test(s.id ?? "") || ["main", "captions", "mix"].includes(s.id!)) errors.push(`${at}: "id" starts with a letter, then lower case, digits and hyphens; main, captions and mix are taken`);
    if (ids.has(s.id)) errors.push(`${at}: the id is used twice`); ids.add(s.id);
    const { words, marks } = parseSay(s.say ?? ""); count += words.length;
    if (!words.length) { errors.push(`${at}: "say" is empty; every scene is narrated`); continue; }
    if (!/[.!?]["')\]]*$/.test(words.at(-1)!)) errors.push(`${at}: "say" doesn't end its last sentence`);
    for (const line of sentences(words)) if (line.text.length > 165) errors.push(`${at}: a caption holds 165 characters and this sentence has ${line.text.length}: "${line.text.slice(0, 50)}…"`);
    const parts: ReadonlyArray<unknown> = s.chart ? s.beats ?? [] : s.lines ?? [];
    const what = s.chart ? "beat" : "line";
    if (!parts.length) errors.push(`${at}: no ${what}s`);
    for (const n of Object.keys(marks)) if (Number(n) < 1 || Number(n) > parts.length) errors.push(`${at}: "say" marks {${n}}, but there are ${parts.length} ${what}s`);
    parts.forEach((_, k) => {
      if (k > 0 && marks[k + 1] === undefined) errors.push(`${at}: ${what} ${k + 1} has no {${k + 1}} in "say" before the word it lands on`);
      if ((marks[k + 1] ?? NaN) >= words.length) errors.push(`${at}: {${k + 1}} comes after the last word`);
      if (k > 0 && (marks[k + 1] ?? NaN) <= (marks[k] ?? 0)) errors.push(`${at}: {${k + 1}} doesn't come after ${what} ${k}`);
    });
    if (!s.chart) { for (const l of s.lines ?? []) if (l.length > 28) errors.push(`${at}: a line on a card holds 28 characters: "${l}"`); continue; }
    if ((s.title ?? "").length < 1 || s.title!.length > 48) errors.push(`${at}: "title" is 1 to 48 characters`);
    const c = charts[s.chart];
    if (!c) { errors.push(`${at}: ${s.chart} doesn't exist`); continue; }
    const names = nodeNames(c), steps = c.edges.map((e) => e.i);
    const seen = new Set<string | number>();
    const beats: ReadonlyArray<Beat> = s.beats ?? [];
    beats.forEach((b, k) => {
      const on = `${at}, beat ${k + 1}`;
      unknown(b, "beat", on);
      for (const n of [...(b.show ?? []), ...(b.focus ? [b.focus] : [])]) if (!names.includes(n)) errors.push(`${on}: ${s.chart} has no "${n}"; it has ${names.join(", ")}`);
      for (const n of b.steps ?? []) if (!steps.includes(n)) errors.push(`${on}: ${s.chart} has no step ${n}; it has ${steps[0]} to ${steps.at(-1)}`);
      if (b.steps && c.layout !== "sequence") errors.push(`${on}: "steps" are a sequence diagram's messages; here use "show", and the edges between shown nodes come up by themselves`);
      if (c.layout === "sequence" ? !b.steps?.length : !b.show?.length && !b.focus) errors.push(`${on}: ${c.layout === "sequence" ? 'a sequence beat needs "steps"' : 'needs "show" or "focus"'}`);
      for (const n of c.layout === "sequence" ? b.steps ?? [] : b.show ?? []) { if (seen.has(n)) warnings.push(`${on}: "${n}" is already on; use "focus" to go back to it`); seen.add(n); }
      if (b.shot) {
        const size = shotSize(b.shot);
        if (!size) errors.push(`${on}: ${b.shot} isn't a PNG in the film's folder`);
        else if (size.w >= size.h && size.w < 1200) warnings.push(`${on}: ${b.shot} is ${size.w} px wide and will look soft; 1200 or more is sharp`);
        if (!b.label) errors.push(`${on}: a shot needs a "label" that says what it shows`);
      }
    });
    const left = (c.layout === "sequence" ? steps : names.filter((n) => n !== "[*]")).filter((n) => !seen.has(n));
    if (left.length) warnings.push(`${at}: the narrator never reaches ${left.join(", ")}; they light up only in the closing view`);
  }
  if (count > 330) warnings.push(`the narration is ${count} words, over two minutes`);
  return { errors, warnings };
}

const isMark = (c: Pick<Drawn, "marks">, id: string, shape?: string) => c.marks.some((m) => m.id === id && (!shape || m.shape === shape));
/** The names a storyboard may use: a diagram's own ids, with "[*]" for a state diagram's start. */
export const nodeNames = (c: Pick<Drawn, "nodes" | "marks" | "groups">): Array<string> => [...new Set(Object.keys(c.nodes).filter((n) => !isMark(c, n, "note") && !isMark(c, n, "end")).map((n) => (isMark(c, n, "start") ? (c.groups[n] ? null : "[*]") : n)).filter((n): n is string => Boolean(n)))];
export const nodeIds = (c: Pick<Drawn, "marks" | "groups">, name: string): Array<string> => (name === "[*]" ? c.marks.filter((m) => m.shape === "start" && !c.groups[m.id]).map((m) => m.id) : [name]);

/** What one beat turns on. */
export interface Revealed { nodes: Array<string>; edges: Array<number> }

/**
 * What each beat turns on. A sequence beat turns on its messages and whoever sends or gets them.
 * Any other beat turns on its nodes, then every edge whose two ends are now on. Notes and end
 * marks come on with the first node that leads to them, a group with the first node in it, and
 * a group's own start mark with the group.
 */
export function reveal(c: Pick<Drawn, "layout" | "marks" | "groups" | "edges">, beats: ReadonlyArray<Beat>): Array<Revealed> {
  const on = new Set<string>(c.layout === "sequence" ? [] : nodeIds(c, "[*]")), lit = new Set<number>();
  return beats.map((b) => {
    const nodes: Array<string> = [], edges: Array<number> = [];
    const add = (id: string): void => {
      if (on.has(id)) return;
      const parent = c.groups[id];
      if (parent) add(parent);
      on.add(id); nodes.push(id);
      for (const m of c.marks) if (m.shape === "start" && c.groups[m.id] === id) add(m.id);
    };
    if (c.layout === "sequence") {
      for (const e of c.edges) if (b.steps!.includes(e.i) && !lit.has(e.i)) { lit.add(e.i); edges.push(e.i); add(e.from); add(e.to); }
    } else {
      for (const n of [...(b.show ?? []), ...(b.focus ? [b.focus] : [])]) for (const id of nodeIds(c, n)) add(id);
      for (const e of c.edges) for (const [a, z] of [[e.from, e.to], [e.to, e.from]] as const) if (on.has(a) && (isMark(c, z, "end") || isMark(c, z, "note"))) add(z);
      for (const e of c.edges) if (!lit.has(e.i) && on.has(e.from) && on.has(e.to)) { lit.add(e.i); edges.push(e.i); }
    }
    return { nodes, edges };
  });
}
