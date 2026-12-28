/** A whole chart: its title, its drawing and its note as one picture, and that picture with its numbers as a figure for a page. */
import { compareBody, periodsBody, timelineBody } from "./clock.ts";
import { densityBody, eventsBody, tracksBody, zonesBody, type Body } from "./ground.ts";
import { words, type Area, type H, type Mark, type Table } from "./marks.ts";
import { wrap } from "./numbers.ts";
import type { ChartSpec } from "./spec.ts";

const PAD = 24;
export const DEFAULT_WIDTH = 640;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const on = (spec: { readonly ground: { readonly surface: { readonly name: string } } }) => (spec.ground.surface.name === "plane" ? "" : ` on a ${spec.ground.surface.name} ground`);
/** What the chart is, for a reader who can't see it. The table under it has the numbers. */
export const summary = (spec: ChartSpec): string => {
  const what = (() => {
    switch (spec.kind) {
      case "events": return `${count(spec.marks.length, "event")}${on(spec)}`;
      case "zones": return `${count(spec.cols * spec.rows, "zone")}${on(spec)}`;
      case "density": return `where ${count(spec.points.length, "event")} lie thickest${on(spec)}`;
      case "tracks": return `${count(spec.tracks.length, "track")} over ${count(Math.round(spec.duration * 10) / 10, "second")}${on(spec)}`;
      case "timeline": return `${spec.series.map((s) => s.name).join(", ")} over ${count(spec.periods.length, "period")}`;
      case "periods": return `the score of ${spec.rows.map((row) => row.side.name).join(" and ")} by period`;
      case "compare": return `${spec.sides[0]!.name} against ${spec.sides[1]!.name} on ${count(spec.stats.length, "number")}`;
    }
  })();
  return spec.title === undefined ? what : `${spec.title}: ${what}`;
};

const body = (h: H, spec: ChartSpec, area: Area, id: string, time: number | undefined): Body => {
  switch (spec.kind) {
    case "events": return eventsBody(h, spec, area, id);
    case "zones": return zonesBody(h, spec, area, id);
    case "density": return densityBody(h, spec, area, id);
    case "tracks": return tracksBody(h, spec, area, id, time);
    case "timeline": return timelineBody(h, spec, area, id);
    case "periods": return periodsBody(h, spec, area);
    case "compare": return compareBody(h, spec, area);
  }
};

export interface Still {
  readonly svg: Mark;
  readonly table: Table;
  /** The rules that move it, which go in a stylesheet beside the picture's own. */
  readonly motion: string;
}

/** The chart as one picture, `width` units wide. A tracks chart is drawn at `time` seconds, or with no time as the whole run. */
export const stillView = (h: H, spec: ChartSpec, width: number, id: string, time?: number): Still => {
  const room = width - 2 * PAD;
  const title = spec.title === undefined ? [] : wrap(spec.title, 16, room, true);
  const drawn = body(h, spec, { left: PAD, right: width - PAD, top: PAD + title.length * 22 + (title.length === 0 ? 0 : 10) }, id, time);
  const note = spec.note === undefined ? [] : wrap(spec.note, 13, room);
  const height = Math.ceil(drawn.bottom + (note.length === 0 ? 0 : 6 + note.length * 18) + PAD);
  return {
    table: drawn.table,
    motion: drawn.css ?? "",
    svg: h.svg
      .attrs({ xmlns: "http://www.w3.org/2000/svg", id, viewBox: `0 0 ${width} ${height}`, width: `${width}`, height: `${height}`, role: "img", "aria-label": summary(spec), "data-sport-chart": spec.kind })
      .children(
        h.rect.attrs({ class: "sc-paper", width: `${width}`, height: `${height}` }),
        ...title.map((text, i) => words(h, "sc-title", PAD, PAD + 16 + i * 22, text)),
        ...drawn.marks,
        ...note.map((text, i) => words(h, "sc-dim sc-small", PAD, drawn.bottom + 22 + i * 18, text)),
      ),
  };
};

/** The picture with what it shows as a table, which a screen reader reads and a sighted reader can open. */
export const figureView = (h: H, still: Still): Mark =>
  h.figure.attrs({ class: "sc-figure" }).children(
    still.svg,
    h.details.children(
      h.summary.children("The numbers"),
      h.div.attrs({ class: "sc-scroll" }).children(
        h.table.children(
          h.thead.children(h.tr.children(...still.table.head.map((text) => h.th.attrs({ scope: "col" }).children(text)))),
          h.tbody.children(...still.table.rows.map((row) => h.tr.children(...row.map((text) => h.td.children(text))))),
        ),
      ),
    ),
  );
