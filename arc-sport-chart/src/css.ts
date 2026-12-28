/** The stylesheet of a chart. Every class starts with `sc-`, so a page can hold a chart beside anything else. */
import type { Paints } from "./ground.ts";
import { TONES, type Tone } from "./spec.ts";
import { MONO, SANS, THEMES, type Mode, type Palette, type ThemeName } from "./themes.ts";

/** A colour part of the way from one to another, both as #rrggbb. */
export const mix = (from: string, to: string, share: number): string =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(from.slice(i, i + 2), 16) * (1 - share) + parseInt(to.slice(i, i + 2), 16) * share).toString(16).padStart(2, "0")).join("")}`;

export interface Look {
  readonly theme: ThemeName;
  readonly mode: Mode;
}

/** The turf's colour with nothing showing through it: what a surface's lowest patch is filled with. */
const turfOf = (c: Palette): string => mix(c.paper, c.line, 0.42);
const toneOf = (c: Palette, tone: Tone): string => (tone === "s1" ? c.accent : c[tone]);
/** The colours a chart's own rules are mixed from, for one palette. */
export const paintsOf = (c: Palette): Paints => ({ of: (side) => side?.color ?? toneOf(c, side?.tone ?? "s1"), turf: turfOf(c), light: "#ffffff", shade: "#000000", mix });
/** The same for a chart set into a page whose theme is not known here: the page's own colours, mixed by the browser. */
export const PAGE_PAINTS: Paints = {
  of: (side) => side?.color ?? `var(--sc-${side?.tone ?? "s1"})`,
  turf: "var(--sc-turf)",
  light: "#ffffff",
  shade: "#000000",
  mix: (from, to, share) => `color-mix(in srgb,${to} ${Math.round(share * 1000) / 10}%,${from})`,
};

const paint = (c: Palette): string =>
  [
    ...TONES.map((tone) => [tone, toneOf(c, tone)] as const).map(([tone, colour]) => `.sc-f.sc-t-${tone},.sc-h.sc-t-${tone}{fill:${colour}}.sc-o.sc-t-${tone}{stroke:${colour}}`),
    `.sc-f.sc-t-ink,.sc-h.sc-t-ink{fill:${c.ink}}.sc-o.sc-t-ink{stroke:${c.ink}}`,
    `.sc-paper,.sc-on{fill:${c.paper}}.sc-ring{fill:${c.paper}}`,
    `.sc-title,.sc-name,.sc-value,.sc-tag,.sc-cell,.sc-ball{fill:${c.ink}}`,
    `.sc-dim,.sc-axis,.sc-spot,.sc-word{fill:${c.dim}}`,
    `.sc-turf{fill:${c.line};fill-opacity:.42}.sc-zone{fill:${c.dim};fill-opacity:.1}`,
    `.sc-q{stroke:${c.paper}}.sc-slab{fill:${c.dim}}`,
    `.sc-l,.sc-tick{stroke:${c.dim}}.sc-edge{stroke:${c.dim}}`,
    `.sc-grid,.sc-rail{stroke:${c.line}}.sc-rail-fill{fill:${c.line}}.sc-base,.sc-go{stroke:${c.dim}}.sc-head,.sc-done{fill:${c.dim}}`,
    `.sc-f,.sc-tag,.sc-cell,.sc-ball,.sc-h.sc-gap{stroke:${c.paper}}`,
  ].join("");

const SHAPE = [
  `.sc-title,.sc-name,.sc-tag,.sc-word{font-family:${SANS}}.sc-value,.sc-axis,.sc-cell,.sc-small,.sc-on{font-family:${MONO}}`,
  `.sc-title{font-size:16px;font-weight:600}.sc-name{font-size:14px}.sc-bold{font-weight:600}.sc-big{font-size:22px;font-weight:600}`,
  `.sc-value,.sc-small{font-size:13px}.sc-axis,.sc-cell,.sc-tag{font-size:12px}.sc-word{font-size:11px;fill-opacity:.8}.sc-on{font-size:9px;font-weight:600}`,
  `.sc-l{fill:none;stroke-width:1;stroke-opacity:.5}.sc-l-bold{stroke-width:2.25;stroke-opacity:.6}.sc-l-faint{stroke-opacity:.24}.sc-tick{stroke-opacity:.45}`,
  `.sc-edge{fill:none;stroke-width:1.25;stroke-opacity:.7}.sc-spot{fill-opacity:.6}.sc-zone.sc-l{stroke-opacity:.5}`,
  `.sc-f{stroke-width:1.25}.sc-o{fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.sc-o.sc-ring{fill-opacity:.9}`,
  `.sc-h.sc-gap{stroke-width:1}.sc-go{stroke-width:1.25;stroke-opacity:.75;fill:none}.sc-head{fill-opacity:.75}`,
  `.sc-tag,.sc-cell{paint-order:stroke;stroke-width:3.5px;stroke-linejoin:round}.sc-ball{stroke-width:1.5}`,
  `.sc-q{stroke-width:.6;stroke-opacity:.4;stroke-linejoin:round}.sc-slab{fill-opacity:.3}`,
  `.sc-series{stroke-width:2.25}.sc-trail{stroke-width:1.75;stroke-opacity:.55}.sc-grid,.sc-rail{stroke-width:1}.sc-base{stroke-width:1;stroke-dasharray:3 3}`,
].join("");

/** The page's own rules: the figure, its caption and the table of what was drawn. */
const page = (c: Palette): string =>
  `.sc-figure{color:${c.ink};--sc-turf:${turfOf(c)};${TONES.map((tone) => `--sc-${tone}:${toneOf(c, tone)}`).join(";")}}.sc-figure figcaption,.sc-figure summary,.sc-turn{color:${c.dim}}.sc-figure th,.sc-figure td{border-bottom:1px solid ${c.line}}.sc-turn label:has(:checked){background:${c.line};color:${c.ink}}.sc-turn label:has(:focus-visible){outline:2px solid ${c.ink}}`;
const PAGE_SHAPE = [
  `.sc-figure{margin:0;font-family:${SANS};font-size:14px}.sc-figure svg{display:block;max-width:100%;height:auto}`,
  `.sc-figure figcaption{margin-top:8px;font-size:13px}.sc-figure details{margin-top:8px}.sc-figure summary{cursor:pointer;font-size:13px}`,
  `.sc-figure table{border-collapse:collapse;margin-top:8px;font-family:${MONO};font-size:12px}.sc-figure th,.sc-figure td{padding:4px 12px 4px 0;text-align:left;font-weight:400}.sc-figure th{font-weight:600}`,
  `.sc-scroll{overflow-x:auto}`,
  `.sc-turn{border:0;margin:8px 0 0;padding:0;display:flex;flex-wrap:wrap;align-items:center;gap:4px;font-size:13px}.sc-turn legend{float:left;margin-right:8px}`,
  `.sc-turn label{display:inline-flex;align-items:center;min-height:32px;padding:0 12px;border-radius:999px;cursor:pointer;font-family:${MONO}}.sc-turn input{position:absolute;opacity:0;pointer-events:none}`,
].join("");

export const either = (rules: (c: Palette) => string, { theme, mode }: Look): string => {
  const { light, dark } = THEMES[theme];
  return mode === "auto" ? `${rules(light)}@media (prefers-color-scheme:dark){${rules(dark)}}` : rules(mode === "dark" ? dark : light);
};

/** A story's frame: its words are larger than a chart's, and each one's size is on the word itself, since it shrinks to fit. */
const STORY_SHAPE = `.st-strong,.st-ink,.st-dim,.st-on{font-family:${SANS}}.st-strong,.st-on{font-weight:600}`;
const story = (c: Palette): string => {
  // A card stands a little off the paper: lighter than it by day, and toward the ink by night.
  const dark = parseInt(c.paper.slice(1, 3), 16) < 128;
  return `.st-strong,.st-ink{fill:${c.ink}}.st-dim{fill:${c.dim}}.st-on{fill:${c.paper}}.st-pill{fill:${c.ink}}.st-rule{fill:${c.line}}.st-dash{fill:${c.dim};fill-opacity:.5}.st-card{fill:${dark ? mix(c.paper, c.ink, 0.07) : mix(c.paper, "#ffffff", 0.8)}}`;
};
/** What a story's frame carries beside a still picture's own rules. */
export const storyCss = (look: Look): string => `${STORY_SHAPE}${either(story, look)}`;

/** What a still picture carries inside itself. */
export const stillCss = (look: Look): string => `${SHAPE}${either(paint, look)}`;
/** What a page holds once, for every chart on it. */
export const chartCss = (look: Look): string => `${SHAPE}${PAGE_SHAPE}${either((c) => `${paint(c)}${page(c)}`, look)}`;
