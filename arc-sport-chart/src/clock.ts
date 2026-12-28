/** The charts with no ground: a number over the game's clock, the score by period, and one side's numbers against the other's. */
import type { Body } from "./ground.ts";
import { at, glyph, key, n, paint, shapeSign, sideSign, words, type Area, type H, type KeyItem, type Mark, type Marks } from "./marks.ts";
import { clock, label, niceTicks, short, widthOf } from "./numbers.ts";
import { TONES, type CompareSpec, type PeriodsSpec, type Side, type TimelineSpec } from "./spec.ts";

type Series = TimelineSpec["series"][number];

/** A series' value at a time: held from the point before when it steps, on the line between two points when it doesn't. */
export const valueAt = ({ points }: Series, t: number, step: boolean): number => {
  const next = points.findIndex((p) => p.t > t);
  if (next === 0) return points[0]!.value;
  if (next < 0) return points.at(-1)!.value;
  const [a, b] = [points[next - 1]!, points[next]!];
  return step ? a.value : a.value + ((b.value - a.value) * (t - a.t)) / (b.t - a.t);
};
/** The period a time falls in. The whistle that ends a period belongs to it. */
export const periodAt = (spec: TimelineSpec, t: number) => spec.periods.find((p) => t <= p.from + p.length) ?? spec.periods.at(-1)!;

export const PLOT_HEIGHT = 200;
/** More labelled moments than this would write over each other, so the labels then stay in the table. */
export const MOST_MOMENT_TAGS = 8;

/** With `upTo`, the lines are drawn as far as that second of the game, with a mark where the first one has got to. */
export const timelineBody = (h: H, spec: TimelineSpec, area: Area, id: string, upTo?: number): Body => {
  const { min, max, total, style, step } = spec;
  const whole = min === 0 && max === 1 && style.percent;
  const ticks = whole ? [0, 0.25, 0.5, 0.75, 1] : niceTicks(min, max);
  // The unit is written once, at the top of the axis.
  const tickText = ticks.map((tick, i) => label(tick, i === ticks.length - 1 ? style : { ...style, unit: "" }));
  const plot = { left: area.left + Math.max(...tickText.map((text) => widthOf(text, 12))) + 10, right: area.right - 6, top: area.top + 8, bottom: area.top + 8 + PLOT_HEIGHT };
  const X = (t: number) => plot.left + (t / total) * (plot.right - plot.left);
  const Y = (value: number) => plot.bottom - ((value - min) / (max - min)) * (plot.bottom - plot.top);
  const pathOf = ({ points }: Series) => points.map((p, i) => (i === 0 ? `M${n(X(p.t))} ${n(Y(p.value))}` : step ? `H${n(X(p.t))}V${n(Y(p.value))}` : `L${n(X(p.t))} ${n(Y(p.value))}`)).join("");

  const frame: Array<Mark> = [
    ...ticks.flatMap((tick, i) => [h.line.attrs({ class: "sc-grid", x1: n(plot.left), y1: n(Y(tick)), x2: n(plot.right), y2: n(Y(tick)) }), words(h, "sc-axis", plot.left - 8, Y(tick) + 4, tickText[i]!, "end")]),
    ...spec.periods.flatMap((p, i) => [
      ...(i === 0 ? [] : [h.line.attrs({ class: "sc-grid", x1: n(X(p.from)), y1: n(plot.top), x2: n(X(p.from)), y2: n(plot.bottom + 5) })]),
      words(h, "sc-axis", X(p.from + p.length / 2), plot.bottom + 18, p.name, "middle"),
    ]),
    ...(spec.baseline === undefined ? [] : [h.line.attrs({ class: "sc-base", x1: n(plot.left), y1: n(Y(spec.baseline)), x2: n(plot.right), y2: n(Y(spec.baseline)), "data-baseline": `${spec.baseline}` })]),
  ];

  // One number that two sides pull on, such as the chance to win: over the line is one side's, under it the other's.
  const first = spec.series[0]!;
  const tug = spec.baseline !== undefined && spec.sides.length === 2 && spec.series.length === 1;
  const [over, below] = tug ? [first.side ?? spec.sides[0]!, spec.sides.find((side) => side !== (first.side ?? spec.sides[0]))!] : [undefined, undefined];
  const lines: Array<Mark> = [];
  const items: Array<KeyItem> = [];
  if (tug && over !== undefined && below !== undefined && spec.baseline !== undefined) {
    const [base, d] = [Y(spec.baseline), pathOf(first)];
    const closed = `${d}L${n(X(first.points.at(-1)!.t))} ${n(base)}L${n(X(first.points[0]!.t))} ${n(base)}Z`;
    const half = (name: string, top: number, bottom: number) => h.clipPath.attrs({ id: `${id}-${name}` }).children(h.rect.attrs({ x: n(plot.left - 2), y: n(top), width: n(plot.right - plot.left + 4), height: n(Math.max(0, bottom - top)) }));
    lines.push(half("over", plot.top - 2, base), half("under", base, plot.bottom + 2));
    for (const [side, name] of [[over, "over"], [below, "under"]] as const) {
      lines.push(h.path.attrs({ ...paint("h", side), d: closed, "fill-opacity": ".16", "clip-path": `url(#${id}-${name})` }), h.path.attrs({ ...paint("o", side, "sc-series"), d, "clip-path": `url(#${id}-${name})`, "data-series": first.name }));
      items.push(sideSign(h, side));
    }
  } else {
    for (const [i, series] of spec.series.entries()) {
      const side: Side = series.side ?? { id: "", name: series.name, tone: TONES[i]! };
      lines.push(h.path.attrs({ ...paint("o", side, "sc-series"), d: pathOf(series), "data-series": series.name }));
      if (spec.series.length > 1 || series.side !== undefined) items.push({ name: series.name, sign: (x, y) => h.rect.attrs({ ...paint("h", side), x: n(x - 6), y: n(y - 1.5), width: "12", height: "3", rx: "1.5" }) });
    }
  }

  const tagged = spec.moments.filter((m) => m.label !== undefined).length <= MOST_MOMENT_TAGS;
  const moments = spec.moments.flatMap((m): Marks => {
    if (upTo !== undefined && m.t > upTo) return [];
    // A moment sits on its own side's line when that side has one.
    const value = valueAt(spec.series.find((series) => m.side !== undefined && series.side === m.side) ?? first, m.t, step);
    const [x, y] = [X(m.t), Y(value)];
    const mark = at(h, "sc-ev", [x, y], glyph(h, m.shape, 5, m.side ?? "ink"));
    if (!tagged || m.label === undefined) return [mark];
    const wide = widthOf(m.label, 12);
    const anchor = x - wide / 2 < plot.left ? "start" : x + wide / 2 > plot.right ? "end" : "middle";
    // A label goes on the far side of its mark from the baseline, so the line does not run through it.
    const over = (spec.baseline === undefined || value >= spec.baseline) && y - 12 >= plot.top + 10;
    return [mark, words(h, "sc-tag", x, over ? y - 11 : y + 20, m.label, anchor)];
  });
  const k = key(h, [...items, ...spec.shapes.map((shape) => shapeSign(h, shape))], { ...area, top: plot.bottom + 34 });
  const numbers = (t: number) => spec.series.map((series) => label(valueAt(series, t, step), style));
  const names = spec.series.map((series) => series.name);
  const rows = spec.moments.map((m) => [clock(m.t), periodAt(spec, m.t).name, m.side?.name ?? "", m.result ?? "", m.label ?? "", ...numbers(m.t)]);
  const keep = ["Time", "Period", "Side", "Result", "Label"].map((_, i) => i < 2 || rows.some((row) => row[i] !== ""));
  return {
    marks: [
      ...frame,
      ...(upTo === undefined
        ? lines
        : [
            h.clipPath.attrs({ id: `${id}-so-far` }).children(h.rect.attrs({ x: n(plot.left - 3), y: n(plot.top - 4), width: n(X(upTo) - plot.left + 3), height: n(plot.bottom - plot.top + 8) })),
            h.g.attrs({ "clip-path": `url(#${id}-so-far)` }).children(...lines),
            h.line.attrs({ class: "sc-base sc-now", x1: n(X(upTo)), y1: n(plot.top), x2: n(X(upTo)), y2: n(plot.bottom), "data-now": `${upTo} ${valueAt(first, upTo, step)}` }),
            h.circle.attrs({ ...paint("f", tug ? (valueAt(first, upTo, step) >= (spec.baseline ?? 0) ? over : below) : (first.side ?? { id: "", name: first.name, tone: TONES[0] }), "sc-now"), cx: n(X(upTo)), cy: n(Y(valueAt(first, upTo, step))), r: "5.5" }),
          ]),
      ...moments, ...k.marks,
    ],
    bottom: Math.max(k.bottom, plot.bottom + 24),
    table:
      spec.moments.length > 0
        ? { head: [...["Time", "Period", "Side", "Result", "Label"].filter((_, i) => keep[i]), ...names], rows: rows.map((row) => row.filter((_, i) => i >= 5 || keep[i])) }
        : { head: ["End of", ...names], rows: spec.periods.map((p) => [p.name, ...numbers(p.from + p.length)]) },
  };
};

/** How strongly a period's cell is tinted, from its share of the highest score in any period. */
export const tint = (share: number): number => (share <= 0 ? 0 : Math.round((0.1 + 0.5 * Math.min(1, share)) * 1000) / 1000);
const ROW = 44;

export const periodsBody = (h: H, spec: PeriodsSpec, area: Area): Body => {
  const room = area.right - area.left;
  const nameWide = Math.min(0.42 * room, Math.max(...spec.rows.map(({ side }) => widthOf(side.name, 14, true))) + 30);
  const totalWide = Math.max(56, ...spec.rows.map(({ total }) => widthOf(short(total), 22, true) + 18));
  const wide = (room - nameWide - totalWide) / spec.names.length;
  const most = Math.max(1e-9, ...spec.rows.flatMap(({ values }) => values));
  const edge = (i: number) => area.left + nameWide + (i + 1) * wide;
  const marks: Array<Mark> = [...spec.names.map((name, i) => words(h, "sc-axis", edge(i) - 12, area.top + 12, name, "end")), words(h, "sc-axis", area.right, area.top + 12, "Total", "end")];
  for (const [r, { side, values, total }] of spec.rows.entries()) {
    const y = area.top + 24 + r * ROW;
    marks.push(
      h.rect.attrs({ ...paint("h", side), x: n(area.left), y: n(y + 12), width: "11", height: "11", rx: "2" }),
      words(h, "sc-name sc-bold", area.left + 20, y + 23, side.name),
      ...values.flatMap((value, i) => [
        h.rect.attrs({ ...paint("h", side), x: n(edge(i) - wide + 3), y: n(y), width: n(Math.max(0, wide - 6)), height: "36", rx: "5", "fill-opacity": `${tint(value / most)}`, "data-score": `${value}` }),
        words(h, "sc-value", edge(i) - 12, y + 23, short(value), "end"),
      ]),
      words(h, "sc-title sc-big", area.right, y + 26, short(total), "end"),
    );
  }
  return {
    marks,
    bottom: area.top + 24 + spec.rows.length * ROW - 8,
    table: { head: ["", ...spec.names, "Total"], rows: spec.rows.map(({ side, values, total }) => [side.name, ...values.map((value) => short(value)), short(total)]) },
  };
};

const GAP = 3;

export const compareBody = (h: H, spec: CompareSpec, area: Area): Body => {
  const [a, b] = [spec.sides[0]!, spec.sides[1]!];
  const [centre, half] = [(area.left + area.right) / 2, (area.right - area.left) / 2 - GAP];
  const marks: Array<Mark> = [
    h.rect.attrs({ ...paint("h", a), x: n(area.left), y: n(area.top + 2), width: "11", height: "11", rx: "2" }),
    words(h, "sc-name sc-bold", area.left + 18, area.top + 12, a.name),
    h.rect.attrs({ ...paint("h", b), x: n(area.right - 11), y: n(area.top + 2), width: "11", height: "11", rx: "2" }),
    words(h, "sc-name sc-bold", area.right - 18, area.top + 12, b.name, "end"),
  ];
  for (const [i, { name, values, style }] of spec.stats.entries()) {
    const y = area.top + 34 + i * 46;
    const most = Math.max(...values) || 1;
    const [left, right] = [(values[0] / most) * half, (values[1] / most) * half];
    marks.push(
      words(h, values[0] > values[1] ? "sc-value sc-bold" : "sc-value", area.left, y + 11, label(values[0], style)),
      words(h, "sc-dim sc-small", centre, y + 11, name, "middle"),
      words(h, values[1] > values[0] ? "sc-value sc-bold" : "sc-value", area.right, y + 11, label(values[1], style), "end"),
      h.rect.attrs({ class: "sc-rail-fill", x: n(area.left), y: n(y + 19), width: n(half), height: "10", rx: "3" }),
      h.rect.attrs({ class: "sc-rail-fill", x: n(centre + GAP), y: n(y + 19), width: n(half), height: "10", rx: "3" }),
      // Each bar grows from the middle, so the longer one is the larger number whichever side it is on.
      h.rect.attrs({ ...paint("h", a, "sc-bar"), x: n(centre - GAP - left), y: n(y + 19), width: n(left), height: "10", rx: "3" }),
      h.rect.attrs({ ...paint("h", b, "sc-bar"), x: n(centre + GAP), y: n(y + 19), width: n(right), height: "10", rx: "3" }),
    );
  }
  return {
    marks,
    bottom: area.top + 34 + spec.stats.length * 46 - 12,
    table: { head: ["", a.name, b.name], rows: spec.stats.map(({ name, values, style }) => [name, label(values[0], style), label(values[1], style)]) },
  };
};
