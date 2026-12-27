/** The charts as one still SVG, for places that can't show HTML: a README, a pull request, a slide. */
import type { View } from "effect/ui";
import { layoutPlot, layoutQuadrant, layoutRadar, layoutRing, layoutRows, round, SQUARE } from "./geometry.ts";
import { plotMarks, quadrantMarks, radarMarks, ringMarks, toned, type H, type Marks } from "./marks.ts";
import { label, percent, widthOf } from "./numbers.ts";
import { kindOf, type ChartSpec, type PieSpec, type QuadrantSpec, type RadarSpec, type Tone, type XySpec } from "./spec.ts";
import { MONO, SANS, type Palette } from "./themes.ts";
import { cellTones, summary } from "./view.ts";

/** What a drawing returns: its marks, and where they end. */
interface Drawn {
  readonly marks: Marks;
  readonly bottom: number;
}
interface Area {
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

const PAD = 24;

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

/** Swatches with their names, on as many lines as they need. */
const legend = (h: H, items: ReadonlyArray<{ readonly name: string; readonly tone: Tone; readonly isLine?: boolean }>, { left, right, top }: Area): Drawn => {
  const marks: Array<View.Content<never>> = [];
  let [x, y] = [left, top];
  for (const { name, tone, isLine = false } of items) {
    const lines = wrap(name, 13, right - left - 18);
    const wide = 18 + Math.max(...lines.map((text) => widthOf(text, 13)));
    if (x > left && x + wide > right) [x, y] = [left, y + 20];
    marks.push(box(h, toned("acs", "swatch", tone), x, isLine ? y + 5 : y + 1, 11, isLine ? 3 : 11, 2));
    for (const [i, text] of lines.entries()) marks.push(words(h, "acs-dim acs-small", x + 18, y + 11 + i * 18, text));
    if (lines.length > 1) [x, y] = [left, y + lines.length * 18 + 2];
    else x += wide + 20;
  }
  return { marks, bottom: x === left ? y - 4 : y + 16 };
};
const seriesKey = (h: H, spec: XySpec, area: Area): Drawn => {
  const { series } = spec;
  if (spec.switch !== undefined) return legend(h, series.map(({ name }, i) => ({ name, tone: i === 0 ? "rest" : "dim" })), area);
  return series.length < 2 || !spec.named ? { marks: [], bottom: area.top - 12 } : legend(h, series.map(({ name, tone, kind }) => ({ name, tone, isLine: kind === "line" })), area);
};

const rows = (h: H, spec: XySpec, area: Area): Drawn => {
  const { left, right } = area;
  const groups = layoutRows(spec);
  const key = seriesKey(h, spec, area);
  const marks: Array<View.Content<never>> = [...key.marks];
  const valueRoom = Math.min((right - left) / 2, Math.max(...groups.flatMap(({ bars }) => bars.map(({ value }) => widthOf(label(value, spec), 13)))));
  const track = right - left - valueRoom - 12;
  let y = key.bottom + 12;
  for (const { name, note, isKey, bars } of groups) {
    for (const text of wrap(name, 14, right - left, isKey)) marks.push(words(h, isKey ? "acs-name acs-bold" : "acs-name", left, (y += 14), text)), (y += 4);
    for (const text of note === undefined ? [] : wrap(note, 12, right - left)) marks.push(words(h, "acs-note", left, (y += 12), text)), (y += 4);
    for (const [i, { value, length, tone }] of bars.entries()) {
      const paint = spec.switch !== undefined && i === 0 ? "rest" : isKey ? "s1" : tone;
      const wide = value === 0 || value === null ? 0 : Math.max(2, (length / 100) * track);
      marks.push(box(h, "acs-track", left, y + 2, track, 14, 4), box(h, toned("acs", "bar", paint), left, y + 2, wide, 14, 4), words(h, "acs-value", right, y + 13.5, label(value, spec), "end"));
      y += 18;
    }
    y += 14;
  }
  return { marks, bottom: y - 14 };
};

const plot = (h: H, spec: XySpec, area: Area): Drawn => {
  const { left, right } = area;
  const height = 240;
  const key = seriesKey(h, spec, area);
  const drawn = layoutPlot(spec, { width: right - left, height, axisChar: 7.5, nameChar: 7.5 });
  const bottom = key.bottom + 4 + height;
  const under = spec.xTitle === "" ? [] : wrap(spec.xTitle, 13, right - left);
  return {
    marks: [
      ...key.marks,
      h.g.attrs({ transform: `translate(${left} ${key.bottom + 4})` }).children(plotMarks(h, drawn, "acs")),
      ...under.map((text, i) => words(h, "acs-dim acs-small", (left + right) / 2, bottom + 12 + i * 18, text, "middle")),
    ],
    bottom: bottom + under.length * 18,
  };
};

const donut = (h: H, spec: PieSpec, { left, right, top }: Area): Drawn => {
  const scale = 4;
  const size = 42 * scale;
  const arcs = layoutRing(spec);
  const from = left + size + 24;
  const lines = arcs.map((arc) => ({ ...arc, text: wrap(`${arc.name} · ${arc.percent}${spec.showData ? ` · ${label(arc.value, spec)}` : ""}`, 14, right - from - 18, true) }));
  const tall = lines.reduce((sum, { text }) => sum + text.length * 18 + 6, -6);
  let y = top + Math.max(0, (size - tall) / 2);
  const start = y;
  const marks: Array<View.Content<never>> = [h.g.attrs({ transform: `translate(${left} ${top}) scale(${scale})` }).children(ringMarks(h, arcs, "acs"))];
  if (spec.focal !== undefined) marks.push(words(h, "acs-big", left + size / 2, top + size / 2 + 11, percent(spec.focal.value, spec.total), "middle"));
  for (const { name, tone, text } of lines) {
    marks.push(box(h, toned("acs", "swatch", tone), from, y + 3, 11, 11, 2));
    for (const part of text) marks.push(words(h, name === spec.focal?.name ? "acs-name acs-bold" : "acs-name", from + 18, y + 13, part)), (y += 18);
    y += 6;
  }
  return { marks, bottom: Math.max(top + size, start + tall) };
};

const units = (h: H, spec: PieSpec, area: Area): Drawn => {
  const { left, right, top } = area;
  const side = Math.min(18, (right - left + 4) / spec.perRow - 4);
  const cells = cellTones(spec).map((tone, i) => box(h, toned("acs", "unit", tone), left + (i % spec.perRow) * (side + 4), top + Math.floor(i / spec.perRow) * (side + 4), side, side, 3));
  const key = legend(h, spec.slices.map(({ name, value, tone }) => ({ name: `${name}: ${label(value, spec)}`, tone })), { ...area, top: top + Math.ceil(spec.total / spec.perRow) * (side + 4) + 8 });
  return { marks: [...cells, ...key.marks], bottom: key.bottom };
};

/** In the middle, no wider than its words need. */
const centred = (h: H, { left, right, top }: Area, draw: (width: number) => { readonly height: number; readonly marks: Marks }): Drawn => {
  const width = Math.min(right - left, SQUARE + 40);
  const { height, marks } = draw(width);
  return { marks: [h.g.attrs({ transform: `translate(${round((left + right - width) / 2)} ${top})` }).children(marks)], bottom: top + height };
};
const radar = (h: H, spec: RadarSpec, area: Area): Drawn => {
  const key = spec.showLegend ? legend(h, spec.curves.map(({ name, tone }) => ({ name, tone, isLine: true })), area) : { marks: [], bottom: area.top - 12 };
  const { marks, bottom } = centred(h, { ...area, top: key.bottom + 12 }, (width) => { const drawn = layoutRadar(spec, width); return { height: drawn.height, marks: radarMarks(h, drawn, spec.graticule === "circle", "acs") }; });
  return { marks: [...key.marks, ...marks], bottom };
};
const quadrant = (h: H, spec: QuadrantSpec, area: Area): Drawn => centred(h, area, (width) => { const drawn = layoutQuadrant(spec, width); return { height: drawn.height, marks: quadrantMarks(h, drawn, "acs") }; });

const body = (h: H, spec: ChartSpec, area: Area): Drawn => {
  switch (spec.kind) {
    case "pie": return (spec.shape === "donut" ? donut : units)(h, spec, area);
    case "xy": return (spec.shape === "rows" ? rows : plot)(h, spec, area);
    case "radar": return radar(h, spec, area);
    case "quadrant": return quadrant(h, spec, area);
  }
};

const TONES: ReadonlyArray<readonly [Tone, keyof Palette]> = [["s1", "accent"], ["s2", "s2"], ["s3", "s3"], ["s4", "s4"], ["s5", "s5"], ["s6", "s6"], ["dim", "dim"], ["bad", "bad"], ["ok", "ok"], ["warn", "warn"]];
const paint = (c: Palette): string =>
  [
    ...TONES.map(([tone, name]) => `.acs-t-${tone}{fill:${c[name]}}.acs-series.acs-t-${tone},.acs-part.acs-t-${tone},.acs-loop.acs-t-${tone}{fill:none;stroke:${c[name]}}.acs-loop.acs-filled.acs-t-${tone}{fill:${c[name]}}`),
    `.acs-t-rest{fill:${c.ink};fill-opacity:.28}`,
    `.acs-paper{fill:${c.paper}}`,
    `.acs-title,.acs-name,.acs-value,.acs-value-on,.acs-big,.acs-end,.acs-word,.acs-tag{fill:${c.ink}}`,
    `.acs-dim,.acs-axis,.acs-ring-at,.acs-quiet{fill:${c.dim}}`,
    `.acs-note{fill:${c.accent}}`,
    `.acs-track{fill:${c.line};fill-opacity:.55}`,
    `.acs-grid,.acs-ring,.acs-web,.acs-frame,.acs-cross{stroke:${c.line}}.acs-lit{fill:${c.accent}}`,
    `.acs-base,.acs-leader{stroke:${c.dim}}`,
    `.acs-end,.acs-word,.acs-dot,.acs-seam,.acs-corner,.acs-spot,.acs-over{stroke:${c.paper}}`,
  ].join("");
const SHAPE = [
  `.acs-title,.acs-name,.acs-big,.acs-tag{font-family:${SANS}}`,
  `.acs-value,.acs-value-on,.acs-axis,.acs-end,.acs-word,.acs-note,.acs-small,.acs-ring-at{font-family:${MONO}}`,
  `.acs-title{font-size:16px;font-weight:600}.acs-bold{font-weight:600}.acs-big{font-size:32px;font-weight:600}`,
  `.acs-name{font-size:14px}.acs-value,.acs-small{font-size:13px}.acs-axis,.acs-note,.acs-value-on,.acs-word{font-size:12px}`,
  `.acs-end{font-size:13px;font-weight:600}.acs-end,.acs-word{paint-order:stroke;stroke-width:4px;stroke-linejoin:round}.acs-dot{stroke-width:2}`,
  `.acs-tag{font-size:13px}.acs-ring-at{font-size:11px}.acs-web,.acs-frame{fill:none}.acs-lit{fill-opacity:.07}.acs-over{paint-order:stroke;stroke-width:3px;stroke-linejoin:round}.acs-strong{font-weight:600}`,
  `.acs-loop{stroke-width:2;stroke-linejoin:round;fill-opacity:.12}.acs-corner{stroke-width:1}.acs-spot{stroke-width:1.5}`,
  `.acs-series{stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round}`,
].join("");

export interface StillLook {
  readonly palette: Palette;
  /** The palette for a reader whose system is dark, when the file should follow it. */
  readonly dark?: Palette | undefined;
}

export const stillCss = ({ palette, dark }: StillLook): string => `${SHAPE}${paint(palette)}${dark === undefined ? "" : `@media (prefers-color-scheme:dark){${paint(dark)}}`}`;

export const stillView = (h: H, spec: ChartSpec, width: number) => {
  const room = width - 2 * PAD;
  const title = spec.title === undefined ? [] : wrap(spec.title, 16, room, true);
  const sub = spec.kind === "xy" && spec.yTitle !== "" ? wrap(spec.yTitle, 13, room) : [];
  const from = PAD + title.length * 22;
  const area = { left: PAD, right: width - PAD, top: from + sub.length * 18 + (title.length + sub.length === 0 ? 0 : 10) };
  const { marks, bottom } = body(h, spec, area);
  const height = Math.ceil(bottom + PAD);
  return h.svg
    .attrs({ xmlns: "http://www.w3.org/2000/svg", viewBox: `0 0 ${width} ${height}`, width: `${width}`, height: `${height}`, role: "img", "aria-label": summary(spec), "data-arc-chart": kindOf(spec) })
    .children(
      h.rect.attrs({ class: "acs-paper", width: `${width}`, height: `${height}` }),
      ...title.map((text, i) => words(h, "acs-title", PAD, PAD + 16 + i * 22, text)),
      ...sub.map((text, i) => words(h, "acs-dim acs-small", PAD, from + 14 + i * 18, text)),
      ...marks,
    );
};
