/** The stylesheet of a chart. Every class starts with `sc-`, so a page can hold a chart beside anything else. */
import { TONES } from "./spec.ts";
import { MONO, SANS, THEMES, type Mode, type Palette, type ThemeName } from "./themes.ts";

export interface Look {
  readonly theme: ThemeName;
  readonly mode: Mode;
}

const paint = (c: Palette): string =>
  [
    ...TONES.map((tone) => [tone, tone === "s1" ? c.accent : c[tone]] as const).map(([tone, colour]) => `.sc-f.sc-t-${tone},.sc-h.sc-t-${tone}{fill:${colour}}.sc-o.sc-t-${tone}{stroke:${colour}}`),
    `.sc-f.sc-t-ink,.sc-h.sc-t-ink{fill:${c.ink}}.sc-o.sc-t-ink{stroke:${c.ink}}`,
    `.sc-paper,.sc-on{fill:${c.paper}}.sc-ring{fill:${c.paper}}`,
    `.sc-title,.sc-name,.sc-value,.sc-tag,.sc-cell,.sc-ball{fill:${c.ink}}`,
    `.sc-dim,.sc-axis,.sc-spot,.sc-word{fill:${c.dim}}`,
    `.sc-turf{fill:${c.line};fill-opacity:.42}.sc-zone{fill:${c.dim};fill-opacity:.1}`,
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
  `.sc-series{stroke-width:2.25}.sc-trail{stroke-width:1.75;stroke-opacity:.55}.sc-grid,.sc-rail{stroke-width:1}.sc-base{stroke-width:1;stroke-dasharray:3 3}`,
].join("");

/** The page's own rules: the figure, its caption and the table of what was drawn. */
const page = (c: Palette): string =>
  `.sc-figure{color:${c.ink}}.sc-figure figcaption,.sc-figure summary{color:${c.dim}}.sc-figure th,.sc-figure td{border-bottom:1px solid ${c.line}}`;
const PAGE_SHAPE = [
  `.sc-figure{margin:0;font-family:${SANS};font-size:14px}.sc-figure svg{display:block;max-width:100%;height:auto}`,
  `.sc-figure figcaption{margin-top:8px;font-size:13px}.sc-figure details{margin-top:8px}.sc-figure summary{cursor:pointer;font-size:13px}`,
  `.sc-figure table{border-collapse:collapse;margin-top:8px;font-family:${MONO};font-size:12px}.sc-figure th,.sc-figure td{padding:4px 12px 4px 0;text-align:left;font-weight:400}.sc-figure th{font-weight:600}`,
  `.sc-scroll{overflow-x:auto}`,
].join("");

const either = (rules: (c: Palette) => string, { theme, mode }: Look): string => {
  const { light, dark } = THEMES[theme];
  return mode === "auto" ? `${rules(light)}@media (prefers-color-scheme:dark){${rules(dark)}}` : rules(mode === "dark" ? dark : light);
};

/** What a still picture carries inside itself. */
export const stillCss = (look: Look): string => `${SHAPE}${either(paint, look)}`;
/** What a page holds once, for every chart on it. */
export const chartCss = (look: Look): string => `${SHAPE}${PAGE_SHAPE}${either((c) => `${paint(c)}${page(c)}`, look)}`;
