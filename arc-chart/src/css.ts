/** The one stylesheet for charts in HTML. A page needs it once, however many charts it holds. */
import { MONO, SANS, THEMES, type Mode, type Palette, type ThemeName } from "./themes.ts";

/** The names arc-design gives these colours. A page that defines them colours its charts itself. */
const PAGE_TOKENS: Readonly<Partial<Record<keyof Palette, string>>> = { paper: "--paper", ink: "--fg", dim: "--dim", line: "--line", accent: "--hi", ok: "--ok", bad: "--bad", warn: "--warn" };

/** Each series' colour, by the class its marks carry. */
const TONES = (["s1", "s2", "s3", "s4", "s5", "s6", "dim", "bad", "ok", "warn"] as const).map((tone) => `.ac-t-${tone}{--tone:var(--ac-${tone === "s1" ? "accent" : tone})}`).join("\n");

/** `:where` weighs nothing, so a page can set any `--ac-*` with a plain `.arc-chart` rule. */
const colours = (palette: Palette, fromPage: boolean): string =>
  `:where(.arc-chart){${Object.entries(palette)
    .map(([name, value]) => {
      const token = fromPage ? PAGE_TOKENS[name as keyof Palette] : undefined;
      return `--ac-${name}:${token === undefined ? value : `var(${token},${value})`}`;
    })
    .join(";")}}`;

const RULES = `
${TONES}
.arc-chart{container-type:inline-size;width:100%;margin:0;color:var(--ac-ink);font:14px/1.5 var(--ac-sans);text-align:left;direction:ltr}
.arc-chart *{box-sizing:border-box}
.arc-chart svg{display:block;width:100%;height:auto;overflow:visible}
.ac-title{font-weight:600;margin:0 0 12px;overflow-wrap:anywhere}
.ac-sub{margin:-8px 0 12px;font-size:13px;color:var(--ac-dim);overflow-wrap:anywhere}
.ac-sub.ac-under{max-width:640px;margin:4px 0 0;text-align:center}
.ac-mono,.ac-value,.ac-note,.ac-read,.ac-switch{font-family:var(--ac-mono);font-variant-numeric:tabular-nums}

.ac-bars{display:grid;grid-template-columns:minmax(110px,180px) minmax(0,1fr) auto;gap:10px 12px}
.ac-bar{display:grid;grid-column:1/-1;grid-template-columns:subgrid;align-items:center}
.ac-label{overflow-wrap:anywhere;line-height:1.35}
.ac-bar.is-key .ac-label{font-weight:600}
.ac-note{display:block;font-size:12px;font-weight:400;color:var(--ac-accent)}
.ac-track{position:relative;grid-column:2;height:26px;border-radius:6px;overflow:hidden;background:color-mix(in srgb,var(--ac-line) 55%,transparent)}
.ac-fill{height:100%;border-radius:6px;background:var(--tone,var(--ac-dim));transform:translateX(max(calc(var(--v) * 1% - 100%),calc(3px - 100%)))}
.ac-bar.is-key .ac-fill{background:var(--ac-accent)}
.ac-bar.is-one-of .ac-track{height:16px;border-radius:4px}
.ac-bar.is-one-of .ac-fill{border-radius:4px}
.ac-bar.is-more{margin-top:-7px}
.ac-value{font-size:13px;display:grid;justify-items:end;max-width:45cqi;overflow-wrap:anywhere;text-align:right}
.ac-value>*{grid-area:1/1}
@container (max-width:520px){
  .ac-bars{grid-template-columns:minmax(0,1fr) auto}
  .ac-bar{row-gap:4px}
  .ac-label{grid-column:1/-1}
  .ac-track{grid-column:1}
}

.ac-switch{position:relative;display:inline-flex;align-items:center;gap:10px;font-size:13px;cursor:pointer;margin:0 0 14px;min-height:24px}
.ac-switch input{position:absolute;opacity:0;pointer-events:none}
.ac-switch>span:last-child{min-width:0;overflow-wrap:anywhere}
.ac-knob{position:relative;flex:none;width:34px;height:20px;border-radius:999px;border:1px solid var(--ac-dim)}
.ac-knob::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--ac-dim)}
.ac-switch :checked+.ac-knob{background:var(--ac-accent);border-color:var(--ac-accent)}
.ac-switch :checked+.ac-knob::after{transform:translateX(14px);background:var(--ac-paper)}
.ac-switch :focus-visible+.ac-knob{outline:2px solid var(--ac-accent);outline-offset:2px}
.ac-after{visibility:hidden}
.arc-chart:has(.ac-switch :checked) .ac-after{visibility:visible}
.arc-chart:has(.ac-switch :checked) .ac-before{visibility:hidden}
.arc-chart:has(.ac-switch :checked) .ac-fill{transform:translateX(max(calc(var(--w) * 1% - 100%),calc(3px - 100%)))}
.arc-chart:has(.ac-switch :checked) .ac-track::after{content:"";position:absolute;left:max(calc(var(--v) * 1% - 2px),0px);top:3px;bottom:3px;width:2px;background:var(--ac-ink);opacity:.6}
.ac-bar.from-zero .ac-fill,.arc-chart:has(.ac-switch :checked) .ac-bar.to-zero .ac-fill{transform:translateX(calc(-100% - 2px))}
.arc-chart:has(.ac-switch :checked) .ac-bar.from-zero:not(.to-zero) .ac-fill{transform:translateX(max(calc(var(--w) * 1% - 100%),calc(3px - 100%)))}

.ac-plot{position:relative;max-width:640px}
.ac-grid{stroke:var(--ac-line);stroke-width:1}
.ac-base{stroke:var(--ac-dim);stroke-width:1}
.arc-chart .ac-axis{fill:var(--ac-dim);font:11px var(--ac-mono)}
.ac-col{fill:var(--tone)}
.ac-series{fill:none;stroke:var(--tone);stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round;stroke-dasharray:1}
.ac-dot{fill:var(--tone);stroke:var(--ac-paper);stroke-width:2}
.arc-chart :is(.ac-end,.ac-word,.ac-value-on){fill:var(--ac-ink);font:12px var(--ac-mono)}
.arc-chart :is(.ac-end,.ac-word){paint-order:stroke;stroke:var(--ac-paper);stroke-width:4px;stroke-linejoin:round}
.arc-chart .ac-end{font-weight:700;font-size:13px}
@container (max-width:520px){.arc-chart .ac-axis{font-size:16px}.arc-chart .ac-under-axis{font-size:14px}.arc-chart .ac-end{font-size:17px}.arc-chart :is(.ac-word,.ac-value-on){font-size:15px}}
.ac-points{position:absolute;inset:0}
.ac-point{position:absolute;top:0;bottom:0;left:var(--from);width:var(--wide);cursor:crosshair;--on:0}
.ac-point input{position:absolute;opacity:0;pointer-events:none;margin:0;left:calc(var(--x) - 6px);top:var(--y)}
.ac-point::before,.ac-pin{position:absolute;left:var(--x);opacity:var(--on);pointer-events:none}
.ac-point::before{content:"";top:var(--y);bottom:var(--floor);border-left:1px dashed var(--ac-dim)}
.ac-pin{width:10px;height:10px;margin:-5px;border-radius:50%;background:var(--ac-paper);border:2px solid var(--tone)}
.ac-read{position:absolute;z-index:1;left:var(--x);top:var(--y);width:max-content;max-width:60cqi;transform:translate(-50%,calc(-100% - 10px));padding:2px 8px;border:1px solid var(--ac-line);border-radius:6px;background:var(--ac-paper);font-size:13px;overflow-wrap:anywhere;opacity:var(--on);pointer-events:none}
.ac-point.is-gap::before{display:none}
.ac-read b,.ac-line{display:block}
.ac-line .ac-swatch{display:inline-block;vertical-align:middle}
.ac-point.is-low .ac-read{transform:translate(-50%,10px)}
.ac-point.is-first .ac-read{transform:translate(-6px,calc(-100% - 10px))}
.ac-point.is-first.is-low .ac-read{transform:translate(-6px,10px)}
.ac-point.is-last .ac-read{transform:translate(calc(-100% + 6px),calc(-100% - 10px))}
.ac-point.is-last.is-low .ac-read{transform:translate(calc(-100% + 6px),10px)}
.ac-point:hover,.ac-points:not(:hover) .ac-point:has(:checked,:focus-visible){--on:1}
.ac-point:has(:focus-visible) .ac-read{outline:2px solid var(--ac-accent)}
.ac-plot:has(.ac-point:is(:hover,:has(:checked,:focus-visible))) :is(.ac-end,.ac-word){opacity:0}

.ac-square{max-width:440px}
.ac-square .ac-read{max-width:min(60cqi,264px)}
.ac-web,.ac-frame{fill:none;stroke:var(--ac-line)}
.ac-cross{stroke:var(--ac-line)}
.ac-lit{fill:var(--ac-accent);fill-opacity:.07}
.arc-chart .ac-ring-at{fill:var(--ac-dim);font:11px var(--ac-mono)}
.arc-chart .ac-tag{fill:var(--ac-ink);font:13px var(--ac-sans)}
.arc-chart .ac-quiet{fill:var(--ac-dim)}
.arc-chart .ac-strong{font-weight:600}
.ac-over{paint-order:stroke;stroke:var(--ac-paper);stroke-width:3px;stroke-linejoin:round}
.ac-loop{fill:none;stroke:var(--tone);stroke-width:2;stroke-linejoin:round;stroke-dasharray:1}
.ac-loop.ac-filled{fill:var(--tone);fill-opacity:.12}
.ac-corner{fill:var(--tone);stroke:var(--ac-paper)}
.ac-spot{fill:var(--tone);stroke:var(--ac-paper);stroke-width:1.5}
.ac-leader{stroke:var(--ac-dim)}
.ac-point.is-wedge{left:0;width:100%;pointer-events:none}
.ac-wedge{position:absolute;inset:0;pointer-events:auto}
.ac-point.is-spot{left:var(--from);top:var(--down);bottom:auto;aspect-ratio:1;border-radius:50%;transform:translate(-50%,-50%);cursor:pointer}
.ac-point:is(.is-wedge,.is-spot)::before{display:none}

.ac-donut{display:flex;flex-wrap:wrap;align-items:center;gap:12px 28px}
.ac-donut svg{width:150px;flex:none}
.ac-ring{stroke:var(--ac-line)}
.ac-part{stroke:var(--tone)}
.ac-seam{stroke:var(--ac-paper)}
.arc-chart .ac-big{fill:var(--ac-ink);font:700 8px var(--ac-sans)}
.ac-slices{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;gap:6px 12px;flex:0 1 auto;min-width:0}
.ac-slice{display:grid;grid-column:1/-1;grid-template-columns:subgrid;align-items:baseline;overflow-wrap:anywhere}
.ac-slice.is-key{font-weight:600}
.ac-slice .ac-mono{text-align:right;font-size:13px}
.ac-dim{color:var(--ac-dim)}

.ac-units{display:grid;grid-template-columns:repeat(var(--cols),minmax(0,16px));gap:4px}
.ac-unit{aspect-ratio:1;border-radius:3px}
.ac-unit,.ac-swatch{background:var(--tone,color-mix(in srgb,var(--ac-ink) 22%,transparent))}
.ac-swatch{flex:none;width:10px;height:10px;border-radius:2px}
.ac-swatch.is-line{height:3px;width:14px}
.ac-key{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;color:var(--ac-dim);margin:0 0 12px}
.ac-units+.ac-key{margin:10px 0 0}
.ac-key>span{display:flex;align-items:center;gap:6px;min-width:0;overflow-wrap:anywhere}

.arc-chart .ac-data{margin:14px 0 0;padding:0;border:0;background:none;font-size:13px}
.ac-data summary{cursor:pointer;color:var(--ac-dim);width:max-content;max-width:100%;padding:2px 0}
.ac-data summary:focus-visible{outline:2px solid var(--ac-accent);outline-offset:2px}
.arc-chart .ac-data table{width:100%;border-collapse:collapse;margin:6px 0 0;font-size:13px;font-variant-numeric:tabular-nums}
.arc-chart .ac-data :is(th,td){text-align:left;vertical-align:top;padding:6px 12px 6px 0;border:0;border-top:1px solid var(--ac-line);overflow-wrap:anywhere;font:inherit;color:var(--ac-ink)}
.arc-chart .ac-data thead th{border-top:0;color:var(--ac-dim)}

@media (forced-colors:active){.ac-fill,.ac-unit,.ac-swatch,.ac-pin,.ac-knob,.ac-knob::after,.ac-track::after{forced-color-adjust:none}}
@media (prefers-reduced-motion:no-preference){
  .ac-fill{transition:transform 500ms cubic-bezier(.2,.7,.2,1)}
  .ac-knob::after{transition:transform 160ms cubic-bezier(.2,.7,.2,1)}
  .ac-track{animation:ac-grow 500ms cubic-bezier(.2,.7,.2,1) backwards;animation-delay:calc(var(--i) * 60ms)}
  .ac-col{animation:ac-rise 500ms cubic-bezier(.2,.7,.2,1) backwards}
  .ac-col.ac-below{animation-name:ac-sink}
  .ac-series,.ac-loop{animation:ac-draw 500ms cubic-bezier(.2,.7,.2,1) backwards}
  .ac-part{animation:ac-fill 500ms cubic-bezier(.2,.7,.2,1) backwards}
  .ac-units .ac-unit{animation:ac-pop 220ms cubic-bezier(.2,.7,.2,1) backwards;animation-delay:calc(var(--r) * 60ms)}
}
@keyframes ac-grow{from{clip-path:inset(0 100% 0 0)}}
@keyframes ac-rise{from{clip-path:inset(100% 0 0 0)}}
@keyframes ac-sink{from{clip-path:inset(0 0 100% 0)}}
@keyframes ac-draw{from{stroke-dashoffset:1}}
@keyframes ac-fill{from{stroke-dasharray:0 100}}
@keyframes ac-pop{from{opacity:0;transform:scale(.4)}}`;

export interface Look {
  /** `page` takes the colours of the page around the chart, and is `arc` where it has none. */
  readonly theme: ThemeName | "page";
  readonly mode: Mode;
}

export const chartCss = ({ theme, mode }: Look): string => {
  const { light, dark } = THEMES[theme === "page" ? "arc" : theme];
  const fromPage = theme === "page";
  return [
    `:where(.arc-chart){--ac-sans:${fromPage ? `var(--sans,${SANS})` : SANS};--ac-mono:${fromPage ? `var(--mono,${MONO})` : MONO}}`,
    colours(mode === "dark" ? dark : light, fromPage),
    ...(mode === "auto" ? [`@media (prefers-color-scheme:dark){${colours(dark, fromPage)}}`] : []),
    RULES.trim(),
  ].join("\n");
};
