/** The charts as one still SVG, for places that can't show HTML: a README, a pull request, a slide. */
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { layoutBars, layoutLine, round } from "./geometry.ts";
import { label, percent } from "./numbers.ts";
import type { BarsSpec, ChartSpec, DonutSpec, LineSpec, UnitsSpec } from "./spec.ts";
import { MONO, SANS, type Palette } from "./themes.ts";
import { countOf, DONUT_RADIUS, dots, perRow, summary, unitsKey } from "./view.ts";

type H = Html.H<never>;
/** What a drawing returns: its marks, and where they end. */
interface Drawn {
  readonly marks: ReadonlyArray<View.Content<never>>;
  readonly bottom: number;
}
interface Area {
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

const PAD = 24;
const wide = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︐-﹯＀-￦]|\p{Extended_Pictographic}/u;
/** An estimate on the wide side, since the reader's font is unknown. */
export const widthOf = (text: string, size: number, bold = false): number => [...text].reduce((sum, letter) => sum + (wide.test(letter) ? 1.05 : bold ? 0.66 : 0.62), 0) * size;

const wrap = (text: string, size: number, room: number, bold = false): ReadonlyArray<string> => {
  const lines: Array<string> = [];
  let current = "";
  const push = () => { if (current !== "") lines.push(current); current = ""; };
  for (const word of text.split(/\s+/)) {
    if (current !== "" && widthOf(`${current} ${word}`, size, bold) > room) push();
    current = current === "" ? word : `${current} ${word}`;
    while (widthOf(current, size, bold) > room) {
      const letters = [...current];
      let fits = letters.length;
      while (fits > 1 && widthOf(letters.slice(0, fits).join(""), size, bold) > room) fits--;
      lines.push(letters.slice(0, fits).join(""));
      current = letters.slice(fits).join("");
    }
  }
  push();
  return lines;
};

const words = (h: H, className: string, x: number, y: number, content: string, anchor = "start") =>
  h.svgText.attrs({ class: className, x: `${round(x)}`, y: `${round(y)}`, "text-anchor": anchor }).children(content);
const box = (h: H, className: string, x: number, y: number, width: number, height: number, radius: number) =>
  h.rect.attrs({ class: className, x: `${round(x)}`, y: `${round(y)}`, width: `${round(width)}`, height: `${round(height)}`, rx: `${Math.min(radius, round(width / 2))}` });

const bars = (h: H, spec: BarsSpec, { left, right, top }: Area): Drawn => {
  const rows = layoutBars(spec);
  const moves = rows[0]!.after !== undefined;
  const marks: Array<View.Content<never>> = [];
  const texts = rows.flatMap((bar) => [label(bar.value, spec), ...(bar.after === undefined ? [] : [label(bar.after, spec)])]);
  const valueRoom = Math.min((right - left) / 2, Math.max(...texts.map((text) => widthOf(text, 13))));
  const track = right - left - valueRoom - 12;
  let y = top;
  if (moves) {
    const [, before, after] = spec.columns ?? ["item", "before", "after"];
    marks.push(box(h, "acs-was", left, y, 12, 12, 3), words(h, "acs-dim acs-small", left + 18, y + 11, before!));
    const next = left + 18 + widthOf(before!, 13) + 20;
    marks.push(box(h, "acs-bar", next, y, 12, 12, 3), words(h, "acs-dim acs-small", next + 18, y + 11, after!));
    y += 30;
  }
  for (const bar of rows) {
    for (const text of wrap(bar.label, 14, right - left, bar.isKey)) marks.push(words(h, bar.isKey ? "acs-name acs-bold" : "acs-name", left, (y += 14), text)), (y += 4);
    for (const text of bar.note === undefined ? [] : wrap(bar.note, 12, right - left)) marks.push(words(h, "acs-note", left, (y += 12), text)), (y += 4);
    const paint = bar.isKey ? "acs-key" : "acs-bar";
    const drawn = bar.after === undefined ? [[bar.value, bar.length, paint] as const] : [[bar.value, bar.length, "acs-was"] as const, [bar.after, bar.afterLength!, paint] as const];
    for (const [value, length, className] of drawn) {
      marks.push(box(h, "acs-track", left, y + 2, track, 14, 4), box(h, className, left, y + 2, value === 0 ? 0 : Math.max(2, (length / 100) * track), 14, 4), words(h, "acs-value", right, y + 13.5, label(value, spec), "end"));
      y += 18;
    }
    y += 14;
  }
  return { marks, bottom: y - 14 };
};

const line = (h: H, spec: LineSpec, { left, right, top }: Area): Drawn => {
  const height = 240;
  const plot = layoutLine(spec, { width: right - left, height, axisChar: 7.5 });
  const last = plot.points.at(-1)!;
  return {
    marks: [
      h.g.attrs({ transform: `translate(${left} ${top - 8})` }).children(
        ...plot.ticks.flatMap((tick) => [
          h.line.attrs({ class: "acs-grid", x1: `${plot.left}`, y1: `${tick.y}`, x2: `${plot.right}`, y2: `${tick.y}` }),
          words(h, "acs-axis", plot.left - 8, tick.y + 4, tick.label, "end"),
        ]),
        ...plot.named.map((name) => words(h, "acs-axis", name.x, height - 8, name.label, name.anchor)),
        ...plot.runs.map((run) => h.polyline.attrs({ class: "acs-series", points: run.map(({ x, y }) => `${x},${y}`).join(" ") })),
        ...dots(plot).map(({ x, y }) => h.circle.attrs({ class: "acs-dot", cx: `${x}`, cy: `${y}`, r: "4" })),
        words(h, "acs-end", plot.end.x, plot.end.y, label(last.value, spec), "end"),
      ),
    ],
    bottom: top + height - 12,
  };
};

const donut = (h: H, spec: DonutSpec, { left, right, top }: Area): Drawn => {
  const scale = 4;
  const share = (spec.part / spec.whole) * 100;
  const ring = { cx: "21", cy: "21", r: `${DONUT_RADIUS}`, "stroke-width": "5", fill: "none" };
  const size = 42 * scale;
  const lines = wrap(countOf(spec), 14, right - left - size - 20);
  const from = top + size / 2 + 5 - ((lines.length - 1) * 18) / 2;
  return {
    marks: [
      h.g.attrs({ transform: `translate(${left} ${top}) scale(${scale})` }).children(
        h.circle.attrs({ class: "acs-ring", ...ring }),
        h.circle.attrs({ class: "acs-part", ...ring, "stroke-dasharray": `${round(share, 3)} ${round(100 - share, 3)}`, transform: "rotate(-90 21 21)" }),
      ),
      words(h, "acs-big", left + size / 2, top + size / 2 + 11, percent(spec.part, spec.whole), "middle"),
      ...lines.map((text, i) => words(h, "acs-dim acs-count", left + size + 20, from + i * 18, text)),
    ],
    bottom: Math.max(top + size, from + lines.length * 18),
  };
};

const units = (h: H, spec: UnitsSpec, { left, right, top }: Area): Drawn => {
  const cols = perRow(spec);
  const side = Math.min(18, (right - left + 4) / cols - 4);
  const cells = Array.from({ length: spec.whole }, (_, i) => box(h, i < spec.part ? "acs-hit" : "acs-unit", left + (i % cols) * (side + 4), top + Math.floor(i / cols) * (side + 4), side, side, 3));
  let y = top + Math.ceil(spec.whole / cols) * (side + 4) + 10;
  const marks: Array<View.Content<never>> = [...cells];
  for (const [i, name] of unitsKey(spec).entries()) {
    marks.push(box(h, i === 0 ? "acs-hit" : "acs-unit", left, y, 10, 10, 2));
    for (const text of wrap(name, 13, right - left - 16)) marks.push(words(h, "acs-dim acs-small", left + 16, y + 10, text)), (y += 18);
  }
  return { marks, bottom: y - 4 };
};

const paint = (c: Palette, tone: string): string =>
  [
    `.acs-paper{fill:${c.paper}}`,
    `.acs-title,.acs-name,.acs-value,.acs-big,.acs-end{fill:${c.ink}}`,
    `.acs-dim,.acs-axis,.acs-bar{fill:${c.dim}}`,
    `.acs-key,.acs-dot,.acs-note{fill:${c.accent}}`,
    `.acs-hit{fill:${tone}}`,
    `.acs-track{fill:${c.line};fill-opacity:.55}`,
    `.acs-was{fill:${c.dim};fill-opacity:.45}`,
    `.acs-unit{fill:${c.ink};fill-opacity:.22}`,
    `.acs-grid,.acs-ring{stroke:${c.line}}`,
    `.acs-series,.acs-part{stroke:${c.accent}}`,
    `.acs-end{stroke:${c.paper}}`,
  ].join("");
const SHAPE = [
  `.acs-title,.acs-name,.acs-count,.acs-big{font-family:${SANS}}`,
  `.acs-value,.acs-axis,.acs-end,.acs-note,.acs-small{font-family:${MONO}}`,
  `.acs-title{font-size:16px;font-weight:600}.acs-bold{font-weight:600}.acs-big{font-size:32px;font-weight:600}`,
  `.acs-name,.acs-count{font-size:14px}.acs-value,.acs-small{font-size:13px}.acs-axis,.acs-note{font-size:12px}`,
  `.acs-end{font-size:13px;font-weight:600;paint-order:stroke;stroke-width:4px;stroke-linejoin:round}`,
  `.acs-series{fill:none;stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round}`,
].join("");

export interface StillLook {
  readonly palette: Palette;
  /** The palette for a reader whose system is dark, when the file should follow it. */
  readonly dark?: Palette | undefined;
}

export const stillCss = (spec: ChartSpec, { palette, dark }: StillLook): string => {
  const tone = (c: Palette) => c[spec.kind === "units" ? (spec.tone ?? "accent") : "accent"];
  return `${SHAPE}${paint(palette, tone(palette))}${dark === undefined ? "" : `@media (prefers-color-scheme:dark){${paint(dark, tone(dark))}}`}`;
};

export const stillView = (h: H, spec: ChartSpec, width: number) => {
  const title = wrap(spec.title, 16, width - 2 * PAD, true);
  const area = { left: PAD, right: width - PAD, top: PAD + title.length * 22 + 8 };
  const { marks, bottom } = spec.kind === "bars" ? bars(h, spec, area) : spec.kind === "line" ? line(h, spec, area) : spec.kind === "donut" ? donut(h, spec, area) : units(h, spec, area);
  const height = Math.ceil(bottom + PAD);
  return h.svg
    .attrs({ xmlns: "http://www.w3.org/2000/svg", viewBox: `0 0 ${width} ${height}`, width: `${width}`, height: `${height}`, role: "img", "aria-label": summary(spec), "data-arc-chart": spec.kind })
    .children(
      h.rect.attrs({ class: "acs-paper", width: `${width}`, height: `${height}` }),
      ...title.map((text, i) => words(h, "acs-title", PAD, PAD + 16 + i * 22, text)),
      ...marks,
    );
};
