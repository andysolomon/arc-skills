/** A whole chart: its title, its drawing and its note as one picture, and that picture with its numbers as a figure for a page. */
import { compareBody, periodsBody, timelineBody } from "./clock.ts";
import { drivesBody } from "./drives.ts";
import { densityBody, eventsBody, tracksBody, zonesBody, type Body } from "./ground.ts";
import { words, type Area, type H, type Mark, type Table } from "./marks.ts";
import { wrap } from "./numbers.ts";
import type { ChartSpec } from "./spec.ts";
import { poseAt, stillPose, surfaceBody, turnPoses, TURN } from "./surface.ts";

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
      case "surface": return `where ${count(spec.points.length, "event")} lie thickest${on(spec)}, raised into hills`;
      case "tracks": return `${count(spec.tracks.length, "track")} over ${count(Math.round(spec.duration * 10) / 10, "second")}${on(spec)}`;
      case "drives": return `${count(spec.drives.length, "drive")}${on(spec)}, in order from the ${spec.ground.up ? "left" : "top"}`;
      case "timeline": return `${spec.series.map((s) => s.name).join(", ")} over ${count(spec.periods.length, "period")}`;
      case "periods": return `the score of ${spec.rows.map((row) => row.side.name).join(" and ")} by period`;
      case "compare": return `${spec.sides[0]!.name} against ${spec.sides[1]!.name} on ${count(spec.stats.length, "number")}`;
    }
  })();
  return spec.title === undefined ? what : `${spec.title}: ${what}`;
};

/** The seconds a chart runs for when it is filmed, or nothing for a chart that holds still. */
export const runOf = (spec: ChartSpec): number | undefined => (spec.kind === "tracks" ? spec.duration : spec.kind === "surface" ? TURN : undefined);

const body = (h: H, spec: ChartSpec, area: Area, id: string, time: number | undefined, turns: boolean): Body => {
  switch (spec.kind) {
    case "events": return eventsBody(h, spec, area, id);
    case "zones": return zonesBody(h, spec, area, id);
    case "density": return densityBody(h, spec, area, id);
    case "surface": return surfaceBody(h, spec, area, id, time !== undefined ? [poseAt(spec, time)] : turns ? turnPoses(spec) : [stillPose(spec)]);
    case "tracks": return tracksBody(h, spec, area, id, time);
    case "drives": return drivesBody(h, spec, area, id);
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
  /** Rules whose colours are still to be mixed from a theme's. */
  readonly paint?: Body["paint"];
}

/**
 * The chart as one picture, `width` units wide. A chart that runs is drawn at `time` seconds: with no time, tracks play their whole run
 * and a surface is seen from its own angle. With `turns`, a surface holds every angle a page lets its reader pick.
 */
export const stillView = (h: H, spec: ChartSpec, width: number, id: string, time?: number, turns = false): Still => {
  const room = width - 2 * PAD;
  const title = spec.title === undefined ? [] : wrap(spec.title, 16, room, true);
  const drawn = body(h, spec, { left: PAD, right: width - PAD, top: PAD + title.length * 22 + (title.length === 0 ? 0 : 10) }, id, time, turns);
  const note = spec.note === undefined ? [] : wrap(spec.note, 13, room);
  const height = Math.ceil(drawn.bottom + (note.length === 0 ? 0 : 6 + note.length * 18) + PAD);
  return {
    table: drawn.table,
    motion: drawn.css ?? "",
    ...(drawn.paint === undefined ? {} : { paint: drawn.paint }),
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
export const figureView = (h: H, still: Still, turn?: { readonly id: string; readonly angles: ReadonlyArray<number>; readonly own: number }): Mark =>
  h.figure.attrs({ class: "sc-figure" }).children(
    still.svg,
    ...(turn === undefined
      ? []
      : [
          h.fieldset.attrs({ class: "sc-turn" }).children(
            h.legend.children("Seen from"),
            ...turn.angles.map((angle, i) => h.label.children(h.input.attrs({ type: "radio", name: `${turn.id}-turn`, id: `${turn.id}-turn-${i}`, ...(i === turn.own ? { checked: "" } : {}) }), `${Math.round(angle)}°`)),
          ),
        ]),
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
