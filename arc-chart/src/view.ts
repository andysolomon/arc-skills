/** The charts as HTML, with no script: the read-outs are radio buttons and the before/after switch is a checkbox. */
import { layoutBars, layoutLine, round, type Frame, type Plot, type Point } from "./geometry.ts";
import { cell, label, percent, short, type NumberStyle } from "./numbers.ts";
import { known, range, type BarsSpec, type ChartSpec, type DonutSpec, type LineSpec, type UnitsSpec } from "./spec.ts";
import type { Html } from "effect/ui/html";

type H = Html.H<never>;

/** A phone draws this frame at three quarters of its size, so the axis is measured at the phone's 16 units. */
export const FRAME: Frame = { width: 480, height: 200, axisChar: 9.8 };
/** Its circumference is 100, so a dash is a percentage. */
export const DONUT_RADIUS = 15.9155;

/** The last point, and any that stands alone between two gaps, which no line would show. */
export const dots = ({ points, runs }: Plot): ReadonlyArray<Point> => [...runs.slice(0, -1).flatMap((run) => (run.length === 1 ? run : [])), points.at(-1)!];

const at = (n: number, of: number) => `${round((n / of) * 100, 3)}%`;
const names = (spec: BarsSpec | LineSpec): ReadonlyArray<string> => spec.columns ?? (spec.kind === "line" ? ["point", "value"] : spec.data[0]!.length === 3 ? ["item", "before", "after"] : ["item", "value"]);

/** What a screen reader says for the picture. */
export const summary = (spec: ChartSpec): string => {
  const count = (part: number, whole: number, noun: string | undefined) => `${short(part)} of ${short(whole)}${noun === undefined ? "" : ` ${noun}`}`;
  const say = (): string => {
    switch (spec.kind) {
      case "bars":
        return layoutBars(spec)
          .map((bar) => `${bar.label} ${label(bar.value, spec)}${bar.after === undefined ? "" : ` to ${label(bar.after, spec)}`}${bar.note === undefined ? "" : ` (${bar.note})`}`)
          .join(", ");
      case "line": {
        const { low, high } = range(known(spec));
        const [first, last] = [spec.data[0]!, spec.data.at(-1)!];
        const gaps = spec.data.filter(([, value]) => value === null).map(([name]) => name);
        return `${first[0]} ${label(first[1], spec)} to ${last[0]} ${label(last[1], spec)}; low ${label(low, spec)}, high ${label(high, spec)}${gaps.length === 0 ? "" : `; no data for ${gaps.join(", ")}`}`;
      }
      case "donut":
        return `${percent(spec.part, spec.whole)}, ${count(spec.part, spec.whole, spec.noun)}`;
      case "units":
        return `${count(spec.part, spec.whole, spec.noun)} ${spec.hit}`;
    }
  };
  return `${spec.title}: ${spec.description === undefined ? "" : `${spec.description.replace(/\.$/, "")}. `}${say()}`;
};

const table = (h: H, spec: BarsSpec | LineSpec, rows: ReadonlyArray<readonly [string, ...ReadonlyArray<number | null>]>, style: NumberStyle) =>
  h.details.class("ac-data").children(
    h.summary("Raw numbers"),
    h.table.children(
      h.thead(h.tr.children(names(spec).map((name) => h.th.attrs({ scope: "col" }).children(name)))),
      h.tbody.children(rows.map(([name, ...values]) => h.tr.children(h.th.attrs({ scope: "row", dir: "auto" }).children(name), ...values.map((value) => h.td(cell(value, style)))))),
    ),
  );

const bars = (h: H, spec: BarsSpec) => {
  const rows = layoutBars(spec);
  const moves = rows[0]!.after !== undefined;
  return [
    ...(moves
      ? [h.label.class("ac-switch").children(h.input.attrs({ type: "checkbox" }), h.span.class("ac-knob").attrs({ "aria-hidden": "true" }), h.span(spec.switch ?? `Show ${names(spec)[2]}`))]
      : []),
    h.div
      .class("ac-bars")
      .attrs({ role: "img", "aria-label": summary(spec) })
      .children(
        rows.map((bar, i) =>
          h.div
            .attrs({
              class: ["ac-bar", bar.isKey && "is-key", bar.value === 0 && "from-zero", bar.after === 0 && "to-zero"].filter(Boolean).join(" "),
              style: `--i:${i};--v:${bar.length}${bar.afterLength === undefined ? "" : `;--w:${bar.afterLength}`}`,
            })
            .children(
              h.div.class("ac-label").attrs({ dir: "auto" }).children(bar.label, ...(bar.note === undefined ? [] : [h.span.class("ac-note").children(bar.note)])),
              h.div.class("ac-track").children(h.div.class("ac-fill")),
              h.div.class("ac-value").children(
                h.span.class("ac-before").children(label(bar.value, spec)),
                ...(bar.after === undefined ? [] : [h.span.class("ac-after").children(label(bar.after, spec))]),
              ),
            ),
        ),
      ),
    table(h, spec, rows.map((bar) => [bar.label, bar.value, ...(bar.after === undefined ? [] : [bar.after])] as const), spec),
  ];
};

const line = (h: H, spec: LineSpec, id: string) => {
  const plot = layoutLine(spec, FRAME);
  const { width, height } = FRAME;
  const last = plot.points.length - 1;
  const step = (plot.right - plot.left) / last;
  return [
    h.div.class("ac-plot").children(
      h.div.attrs({ role: "img", "aria-label": summary(spec) }).children(
        h.svg.attrs({ viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true" }).children(
          ...plot.ticks.flatMap((tick) => [
            h.line.attrs({ class: "ac-grid", x1: `${plot.left}`, y1: `${tick.y}`, x2: `${plot.right}`, y2: `${tick.y}` }),
            h.svgText.attrs({ class: "ac-axis", x: `${plot.left - 8}`, y: `${round(tick.y + 4)}`, "text-anchor": "end" }).children(tick.label),
          ]),
          ...plot.named.map((name) => h.svgText.attrs({ class: "ac-axis", x: `${name.x}`, y: `${height - 8}`, "text-anchor": name.anchor }).children(name.label)),
          ...plot.runs.map((run) => h.polyline.attrs({ class: "ac-series", pathLength: "1", points: run.map(({ x, y }) => `${x},${y}`).join(" ") })),
          ...dots(plot).map(({ x, y }) => h.circle.attrs({ class: "ac-dot", cx: `${x}`, cy: `${y}`, r: "4" })),
          h.svgText.attrs({ class: "ac-end", x: `${plot.end.x}`, y: `${plot.end.y}`, "text-anchor": "end" }).children(label(spec.data[last]![1], spec)),
        ),
      ),
      h.div
        .class("ac-points")
        .attrs({ role: "radiogroup", "aria-label": `${spec.title}, point by point` })
        .children(
          plot.points.map((point, i) => {
            const from = Math.max(plot.left - 8, point.x - step / 2);
            const wide = Math.min(plot.right + 8, point.x + step / 2) - from;
            const share = plot.points.length < 3 ? i / last : (point.x - plot.left) / (plot.right - plot.left);
            return h.label
              .attrs({
                class: ["ac-point", share < 0.3 && "is-first", share > 0.7 && "is-last", point.y < 50 && "is-low", point.value === null && "is-gap"].filter(Boolean).join(" "),
                style: `--from:${at(from, width)};--wide:${at(wide, width)};--x:${at(point.x - from, wide)};--y:${at(point.y, height)};--floor:${at(height - plot.bottom, height)}`,
              })
              .children(h.input.attrs({ type: "radio", name: `${id}-point` }), h.span.class("ac-read").children(`${point.label} · ${label(point.value, spec)}`));
          }),
        ),
    ),
    table(h, spec, spec.data, spec),
  ];
};

const donut = (h: H, spec: DonutSpec) => {
  const share = round((spec.part / spec.whole) * 100, 3);
  const ring = { cx: "21", cy: "21", r: `${DONUT_RADIUS}` };
  return [
    h.div
      .class("ac-donut")
      .attrs({ role: "img", "aria-label": summary(spec) })
      .children(
        h.svg.attrs({ viewBox: "0 0 42 42", "aria-hidden": "true" }).children(
          h.circle.attrs({ class: "ac-ring", ...ring }),
          h.circle.attrs({ class: "ac-part", ...ring, "stroke-dasharray": `${share} ${round(100 - share, 3)}`, transform: "rotate(-90 21 21)" }),
          h.svgText.attrs({ class: "ac-big", x: "21", y: "23.8", "text-anchor": "middle" }).children(percent(spec.part, spec.whole)),
        ),
        h.span.class("ac-count ac-mono").children(countOf(spec)),
      ),
  ];
};
export const countOf = (spec: DonutSpec): string => `${cell(spec.part, {})} / ${cell(spec.whole, {})}${spec.noun === undefined ? "" : ` ${spec.noun}`}`;

export const perRow = (spec: UnitsSpec): number => spec.perRow ?? (spec.whole <= 20 ? spec.whole : 10);
export const unitsKey = (spec: UnitsSpec): readonly [string, string] => [`${spec.hit}: ${spec.part}`, `${spec.miss ?? "other"}: ${spec.whole - spec.part}`];

const units = (h: H, spec: UnitsSpec) => {
  const cols = perRow(spec);
  const tone = spec.tone === undefined || spec.tone === "accent" ? "" : `;--ac-tone:var(--ac-${spec.tone})`;
  const [hit, miss] = unitsKey(spec);
  return [
    h.div
      .class("ac-units")
      .attrs({ role: "img", "aria-label": summary(spec), style: `--cols:${cols}${tone}` })
      .children(Array.from({ length: spec.whole }, (_, i) => h.i.attrs({ class: i < spec.part ? "ac-unit is-hit" : "ac-unit", style: `--r:${Math.floor(i / cols)}` }))),
    h.p.class("ac-key").attrs(tone === "" ? {} : { style: tone.slice(1) }).children(h.span(h.i.class("ac-unit is-hit"), hit), h.span(h.i.class("ac-unit"), miss)),
  ];
};

/** One chart. `id` has to differ between the charts of a page: it names a line's radio buttons. */
export const chartView = (h: H, spec: ChartSpec, id: string) => {
  const body = spec.kind === "bars" ? bars(h, spec) : spec.kind === "line" ? line(h, spec, id) : spec.kind === "donut" ? donut(h, spec) : units(h, spec);
  return h.figure.class("arc-chart").attrs({ "data-arc-chart": spec.kind }).children(h.figcaption.class("ac-title").children(spec.title), ...body);
};
