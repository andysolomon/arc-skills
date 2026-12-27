/** The charts as HTML, with no script: the read-outs are radio buttons and the before/after switch is a checkbox. */
import { FRAME, layoutPlot, layoutQuadrant, layoutRadar, layoutRing, layoutRows, round, SQUARE } from "./geometry.ts";
import { plotMarks, quadrantMarks, radarMarks, ringMarks, toned, viewBox, type H, type Marks } from "./marks.ts";
import { cell, label, percent } from "./numbers.ts";
import { isNumber, kindOf, range, type ChartSpec, type Ends, type PieSpec, type QuadrantSpec, type RadarSpec, type Series, type Spot, type Tone, type XySpec } from "./spec.ts";

const at = (n: number, of: number) => `${round((n / of) * 100, 3)}%`;

const span = ({ start, end }: Ends, bare: string) => (start === undefined || end === undefined ? (start ?? end ?? bare) : `${start} to ${end}`);
const place = ({ x, y }: Spot) => `${cell(x, {})} across, ${cell(y, {})} up`;

/** What a screen reader says for the picture. */
export const summary = (spec: ChartSpec): string => {
  const only = spec.kind === "xy" && spec.series.length === 1;
  const course = ({ name, values }: Series): string => {
    const known = values.flatMap((value, i) => (value === null || spec.kind !== "xy" ? [] : [{ value, at: spec.names[i]! }]));
    const { low, high } = range(known.map(({ value }) => value));
    const [first, last] = [known[0]!, known.at(-1)!];
    return `${only ? "" : `${name}, `}${first.at} ${label(first.value, spec)} to ${last.at} ${label(last.value, spec)}; low ${label(low, spec)}, high ${label(high, spec)}`;
  };
  const say = (): string => {
    if (spec.kind === "pie") {
      return spec.slices.map(({ name, value }) => `${name} ${spec.shape === "units" ? label(value, spec) : `${percent(value, spec.total)}, ${label(value, spec)}`}`).join("; ");
    }
    if (spec.kind === "radar") return spec.curves.map(({ name, values }) => `${name}: ${spec.axes.map((axis, i) => `${axis} ${label(values[i]!, spec)}`).join(", ")}`).join("; ");
    if (spec.kind === "quadrant") {
      const axes = [spec.x, spec.y].map((axis, i) => span(axis, "") && `${["across", "up"][i]} is ${span(axis, "")}`).filter((text) => text !== "");
      const spots = spec.spots.map((spot) => `${spot.name} ${place(spot)}${spec.quadrants[spot.quadrant] === undefined ? "" : `, in ${spec.quadrants[spot.quadrant]}`}`);
      const parts = spec.quadrants.flatMap((name, i) => (name === undefined ? [] : [`${["top right", "top left", "bottom left", "bottom right"][i]} ${name}`]));
      return [axes.join(", "), (spots.length > 0 ? spots : parts).join("; ")].filter((text) => text !== "").join(". ");
    }
    if (spec.series.some(({ kind }) => kind === "line")) {
      const gaps = spec.names.filter((_, i) => spec.series.every(({ values }) => values[i] === null));
      return `${spec.series.map(course).join(". ")}${gaps.length === 0 ? "" : `; no data for ${gaps.join(", ")}`}`;
    }
    return spec.names
      .map((name, i) => {
        const numbers = spec.series.map((s) => `${only || spec.switch !== undefined ? "" : `${s.name} `}${label(s.values[i]!, spec)}`);
        const note = spec.notes.get(name);
        return `${name} ${numbers.join(spec.switch === undefined ? ", " : " to ")}${note === undefined ? "" : ` (${note})`}`;
      })
      .join(only || spec.switch !== undefined ? ", " : "; ");
  };
  const start = [spec.title, spec.description?.replace(/\.$/, "")].filter((text) => text !== undefined);
  return `${start.length === 0 ? "" : `${start.join(". ")}: `}${say()}`;
};

const table = (h: H, heads: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>) =>
  h.details.class("ac-data").children(
    h.summary("Raw numbers"),
    h.table.children(
      h.thead(h.tr.children(heads.map((name) => h.th.attrs({ scope: "col" }).children(name)))),
      h.tbody.children(rows.map(([name, ...cells]) => h.tr.children(h.th.attrs({ scope: "row", dir: "auto" }).children(name!), ...cells.map((text) => h.td(text))))),
    ),
  );
export const seriesHeads = (spec: XySpec): ReadonlyArray<string> => (spec.series.length === 1 && !spec.named ? [spec.yTitle || "value"] : spec.series.map(({ name }) => name));
const withWord = (text: string, word: string | undefined) => (word === undefined || word === "" ? text : `${text} · ${word}`);
const xyTable = (h: H, spec: XySpec) => table(h, [spec.xTitle || "name", ...seriesHeads(spec)], spec.names.map((name, i) => [name, ...spec.series.map(({ values, words }) => withWord(cell(values[i]!, spec), words[i]))]));

const swatch = (h: H, tone: Tone, isLine = false) => h.i.class(`${toned("ac", "swatch", tone)}${isLine ? " is-line" : ""}`);
const key = (h: H, items: ReadonlyArray<{ readonly name: string; readonly tone: Tone; readonly isLine: boolean }>) =>
  h.p.class("ac-key").attrs({ "aria-hidden": "true" }).children(items.map(({ name, tone, isLine }) => h.span(swatch(h, tone, isLine), h.span(name))));
/** Several series need their names. One needs only the title. */
const legend = (h: H, spec: XySpec): Marks => (spec.series.length < 2 || !spec.named ? [] : [key(h, spec.series.map(({ name, tone, kind }) => ({ name, tone, isLine: kind === "line" })))]);
const axisTitle = (h: H, spec: XySpec): Marks => (spec.yTitle === "" ? [] : [h.p.class("ac-sub").children(spec.yTitle)]);

const zeros = (...values: ReadonlyArray<number | null | undefined>) => values.map((value, i) => (value === 0 || value === null) && ["from-zero", "to-zero"][i]);

const rows = (h: H, spec: XySpec): Marks => {
  const groups = layoutRows(spec);
  const track = h.div.class("ac-track").children(h.div.class("ac-fill"));
  let i = 0;
  const bar = (classes: ReadonlyArray<string | false | undefined>, lengths: string, ...parts: Marks) =>
    h.div.attrs({ class: ["ac-bar", ...classes].filter(Boolean).join(" "), style: `--i:${i++};${lengths}` }).children(...parts);
  const drawn = groups.flatMap(({ name, note, isKey, bars }) => {
    const title = h.div.class("ac-label").attrs({ dir: "auto" }).children(name, ...(note === undefined ? [] : [h.span.class("ac-note").children(note)]));
    if (spec.switch !== undefined) {
      const [before, after] = [bars[0]!, bars[1]!];
      const value = h.div.class("ac-value").children(h.span.class("ac-before").children(label(before.value, spec)), h.span.class("ac-after").children(label(after.value, spec)));
      return [bar([isKey && "is-key", ...zeros(before.value, after.value)], `--v:${before.length};--w:${after.length}`, title, track, value)];
    }
    return bars.map((row, nth) =>
      bar([isKey && "is-key", bars.length > 1 && "is-one-of", nth > 0 && "is-more", `ac-t-${row.tone}`, ...zeros(row.value)], `--v:${row.length}`, ...(nth === 0 ? [title] : []), track, h.div.class("ac-value").children(label(row.value, spec))),
    );
  });
  return [
    ...axisTitle(h, spec),
    ...(spec.switch === undefined ? legend(h, spec) : [h.label.class("ac-switch").children(h.input.attrs({ type: "checkbox" }), h.span.class("ac-knob").attrs({ "aria-hidden": "true" }), h.span(spec.switch))]),
    h.div.class("ac-bars").attrs({ role: "img", "aria-label": summary(spec) }).children(drawn),
    xyTable(h, spec),
  ];
};

const plot = (h: H, spec: XySpec, id: string): Marks => {
  const drawn = layoutPlot(spec, FRAME);
  const { width, height } = FRAME;
  const { left, right, bottom, stops, step } = drawn;
  const single = spec.series.length === 1;
  const lines = spec.series.filter(({ kind }) => kind === "line");
  return [
    ...axisTitle(h, spec),
    ...legend(h, spec),
    h.div.class("ac-plot").children(
      h.div.attrs({ role: "img", "aria-label": summary(spec) }).children(h.svg.attrs({ viewBox: viewBox(FRAME), "aria-hidden": "true" }).children(plotMarks(h, drawn, "ac"))),
      h.div
        .class("ac-points")
        .attrs({ role: "radiogroup", "aria-label": `${spec.title ?? "The chart"}, ${lines.length > 0 ? "point by point" : "bar by bar"}` })
        .children(
          spec.names.map((name, i) => {
            const x = stops[i]!;
            const from = Math.max(left - 8, x - step / 2);
            const wide = Math.min(right + 8, x + step / 2) - from;
            const share = (x - left) / (right - left);
            const y = drawn.peaks[i]!;
            const isGap = spec.series.every(({ values }) => values[i] === null);
            const read = (s: Series) => withWord(label(s.values[i]!, spec), s.words[i]);
            return h.label
              .attrs({
                class: ["ac-point", share < 0.3 && "is-first", share > 0.7 && "is-last", y < 50 + (single ? 0 : 32 * spec.series.length) && "is-low", isGap && "is-gap"].filter(Boolean).join(" "),
                style: `--from:${at(from, width)};--wide:${at(wide, width)};--x:${at(x - from, wide)};--y:${at(y, height)};--floor:${at(height - bottom, height)}`,
              })
              .children(
                h.input.attrs({ type: "radio", name: `${id}-point` }),
                ...drawn.curves.flatMap(({ points, tone }) => (points[i] == null ? [] : [h.i.class(toned("ac", "pin", tone)).attrs({ style: `top:${at(points[i]!.y, height)}` })])),
                h.span.class("ac-read").children(
                  ...(single ? [`${name} · ${read(spec.series[0]!)}`] : [h.b(name), ...spec.series.map((s) => h.span.class("ac-line").children(swatch(h, s.tone, s.kind === "line"), ` ${s.name} ${read(s)}`))]),
                ),
              );
          }),
        ),
    ),
    ...(spec.xTitle === "" ? [] : [h.p.class("ac-sub ac-under").children(spec.xTitle)]),
    xyTable(h, spec),
  ];
};

const pieTable = (h: H, spec: PieSpec) => table(h, ["name", "value", "share"], spec.slices.map(({ name, value }) => [name, cell(value, spec), percent(value, spec.total)]));

const donut = (h: H, spec: PieSpec): Marks => {
  const arcs = layoutRing(spec);
  return [
    h.div
      .class("ac-donut")
      .attrs({ role: "img", "aria-label": summary(spec) })
      .children(
        h.svg.attrs({ viewBox: "0 0 42 42", "aria-hidden": "true" }).children(
          ...ringMarks(h, arcs, "ac"),
          ...(spec.focal === undefined ? [] : [h.svgText.attrs({ class: "ac-big", x: "21", y: "23.8", "text-anchor": "middle" }).children(percent(spec.focal.value, spec.total))]),
        ),
        h.div.class("ac-slices").children(
          arcs.map((arc) =>
            h.div.class(arc.name === spec.focal?.name ? "ac-slice is-key" : "ac-slice").children(
              swatch(h, arc.tone),
              h.span.attrs({ dir: "auto" }).children(arc.name),
              h.span.class("ac-mono").children(arc.percent),
              ...(spec.showData ? [h.span.class("ac-mono ac-dim").children(label(arc.value, spec))] : []),
            ),
          ),
        ),
      ),
    pieTable(h, spec),
  ];
};

/** The tone of each cell, in the order of the slices. */
export const cellTones = ({ slices }: PieSpec): ReadonlyArray<Tone> => slices.flatMap(({ value, tone }) => Array.from({ length: value }, () => tone));

const units = (h: H, spec: PieSpec): Marks => [
  h.div
    .class("ac-units")
    .attrs({ role: "img", "aria-label": summary(spec), style: `--cols:${spec.perRow}` })
    .children(cellTones(spec).map((tone, i) => h.i.attrs({ class: toned("ac", "unit", tone), style: `--r:${Math.floor(i / spec.perRow)}` }))),
  h.p.class("ac-key").attrs({ "aria-hidden": "true" }).children(spec.slices.map(({ name, value, tone }) => h.span(swatch(h, tone), h.span(`${name}: ${label(value, spec)}`)))),
  pieTable(h, spec),
];

/** The drawing with one radio button for each place that can be read out. */
const readable = (h: H, spec: ChartSpec, { id, about, height, svg }: { readonly id: string; readonly about: string; readonly height: number; readonly svg: Marks }, points: ReadonlyArray<{ readonly at: { readonly x: number; readonly y: number }; readonly lines: number; readonly classes: string; readonly style: string; readonly parts: Marks; readonly read: Marks }>) =>
  h.div.class("ac-plot ac-square").children(
    h.div.attrs({ role: "img", "aria-label": summary(spec) }).children(h.svg.attrs({ viewBox: `0 0 ${SQUARE} ${height}`, "aria-hidden": "true" }).children(svg)),
    ...(points.length === 0
      ? []
      : [
          h.div.class("ac-points").attrs({ role: "radiogroup", "aria-label": `${spec.title ?? "The chart"}, ${about}` }).children(
            points.map(({ at: { x, y }, lines, classes, style, parts, read }) =>
              h.label
                .attrs({ class: ["ac-point", classes, x < SQUARE * 0.3 && "is-first", x > SQUARE * 0.7 && "is-last", y < 24 + 24 * lines && "is-low"].filter(Boolean).join(" "), style })
                .children(h.input.attrs({ type: "radio", name: `${id}-point` }), ...parts, h.span.class("ac-read").children(...read)),
            ),
          ),
        ]),
  );

const radar = (h: H, spec: RadarSpec, id: string): Marks => {
  const drawn = layoutRadar(spec, SQUARE);
  const { height, middle, spokes, curves } = drawn;
  const half = Math.PI / spokes.length;
  const points = spokes.map(({ angle }, i) => {
    const own = curves.map((curve) => curve.points[i]!);
    // The outermost of them, so the read-out covers none.
    const far = own.reduce((a, b) => (Math.hypot(b.x - middle.x, b.y - middle.y) > Math.hypot(a.x - middle.x, a.y - middle.y) ? b : a));
    // Its share of the circle, out past the edges.
    const reach = SQUARE * 2;
    const wedge = [middle, ...[-half, 0, half].map((by) => ({ x: middle.x + reach * Math.cos(angle + by), y: middle.y + reach * Math.sin(angle + by) }))].map(({ x, y }) => `${at(x, SQUARE)} ${at(y, height)}`).join(",");
    return {
      at: far,
      lines: spec.curves.length + 1,
      classes: "is-wedge",
      style: `--x:${at(far.x, SQUARE)};--y:${at(far.y, height)}`,
      parts: [
        h.i.class("ac-wedge").attrs({ style: `clip-path:polygon(${wedge})` }),
        ...curves.map(({ tone }, n) => h.i.class(toned("ac", "pin", tone)).attrs({ style: `left:${at(own[n]!.x, SQUARE)};top:${at(own[n]!.y, height)}` })),
      ],
      read: [h.b(spec.axes[i]!), ...spec.curves.map(({ name, tone, values }) => h.span.class("ac-line").children(swatch(h, tone, true), ` ${name} ${label(values[i]!, spec)}`))],
    };
  });
  return [
    ...(spec.showLegend ? [key(h, spec.curves.map(({ name, tone }) => ({ name, tone, isLine: true })))] : []),
    readable(h, spec, { id, about: "axis by axis", height, svg: radarMarks(h, drawn, spec.graticule === "circle", "ac") }, points),
    table(h, ["name", ...spec.curves.map(({ name }) => name)], spec.axes.map((axis, i) => [axis, ...spec.curves.map(({ values }) => cell(values[i]!, spec))])),
  ];
};

const quadrant = (h: H, spec: QuadrantSpec, id: string): Marks => {
  const drawn = layoutQuadrant(spec, SQUARE);
  const { height } = drawn;
  const isNamed = spec.quadrants.some((name) => name !== undefined);
  const points = drawn.spots.map((spot, i) => {
    const own = spec.spots[i]!;
    const within = spec.quadrants[own.quadrant];
    // Its hit area ends halfway to the next point, so each of a crowd answers for itself.
    const next = drawn.spots.map((other) => Math.hypot(other.x - spot.x, other.y - spot.y)).filter((gap) => gap > 0);
    const size = Math.max(6, Math.min(28, ...next));
    return {
      at: spot,
      lines: 3,
      classes: "is-spot",
      style: `--from:${at(spot.x, SQUARE)};--down:${at(spot.y, height)};--wide:${at(size, SQUARE)};--x:50%;--y:50%`,
      parts: [h.i.class(toned("ac", "pin", own.isKey ? "s1" : "dim")).attrs({ style: "top:50%" })],
      read: [h.b(own.name), h.span.class("ac-line").children(place(own)), ...(within === undefined ? [] : [h.span.class("ac-line").children(within)])],
    };
  });
  return [
    readable(h, spec, { id, about: "point by point", height, svg: quadrantMarks(h, drawn, "ac") }, points),
    ...(spec.spots.length === 0
      ? []
      : [table(h, ["name", span(spec.x, "across"), span(spec.y, "up"), ...(isNamed ? ["quadrant"] : [])], spec.spots.map((spot) => [spot.name, cell(spot.x, {}), cell(spot.y, {}), ...(isNamed ? [spec.quadrants[spot.quadrant] ?? "no name"] : [])]))]),
  ];
};

const body = (h: H, spec: ChartSpec, id: string): Marks => {
  switch (spec.kind) {
    case "pie": return spec.shape === "donut" ? donut(h, spec) : units(h, spec);
    case "xy": return spec.shape === "rows" ? rows(h, spec) : plot(h, spec, id);
    case "radar": return radar(h, spec, id);
    case "quadrant": return quadrant(h, spec, id);
  }
};

/** One chart. `id` has to differ between the charts of a page: it names the radio buttons. */
export const chartView = (h: H, spec: ChartSpec, id: string) =>
  h.figure
    .class("arc-chart")
    .attrs({ "data-arc-chart": kindOf(spec), "data-mermaid": spec.source })
    .children(...(spec.title === undefined ? [] : [h.figcaption.class("ac-title").children(spec.title)]), ...body(h, spec, id));
