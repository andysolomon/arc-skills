/** How far each spell with the ball went: every drive in a lane of its own across the ground, in the order they came. */
import { fit } from "./frame.ts";
import { filled, popOf, type Body } from "./ground.ts";
import { at, boxOf, drawGround, glyph, key, n, paint, shapeSign, sideSign, words, type Area, type H, type KeyItem, type Mark, type Marks } from "./marks.ts";
import { round, short, widthOf } from "./numbers.ts";
import type { DrivesSpec, Ground } from "./spec.ts";
import { ease } from "./surface.ts";

/** The share of the ground's width kept clear at each edge, so no lane runs along a line. */
export const MARGIN = 0.06;
/** The seconds a drive takes to run from its start to its end when it is played. Its result arrives after it. */
export const RUN = 0.45;
/** The pixels between the end of a drive's bar and the middle of its result, beyond the result's own size, so each reads apart. */
export const GAP = 2.5;
/** A label is written beside its drive when the lanes are this many pixels apart or more, and may go over its drive at twice that. */
const ROOM = 13;

const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));

/** Where across the ground a drive's lane runs: the first is nearest the top edge as the ground is drawn. */
export const laneOf = ({ y0, y1 }: Ground, count: number, index: number): number => y0 + (y1 - y0) * (MARGIN + ((index + 0.5) * (1 - 2 * MARGIN)) / count);
/** A result's radius in pixels, for lanes `pitch` pixels apart: small enough that a star keeps to its own lane. */
export const sizeOf = (pitch: number): number => clamp(0.34 * pitch, 2.6, 5);

/** With `since`, only the drives that have started are drawn: it says how many seconds ago each one did, and a number of 0 or below is not yet. */
export const drivesBody = (h: H, spec: DrivesSpec, area: Area, id: string, since?: (index: number) => number): Body => {
  const { ground, drives } = spec;
  const f = fit(ground, area.left, area.top, area.right - area.left);
  const g = drawGround(h, ground, f, id);
  const pitch = drives.length === 0 ? 0 : ((ground.y1 - ground.y0) * (1 - 2 * MARGIN) * f.scale) / drives.length;
  const [r, thick] = [sizeOf(pitch), clamp(0.4 * pitch, 2, 6.5)];
  const labels = drives.flatMap((d) => (d.label === undefined ? [] : [widthOf(d.label, 12)]));
  // Turned up, the lanes stand side by side, so a label needs its whole width of one.
  const tagged = labels.length > 0 && (ground.up ? pitch >= 2 * (r + 5) + Math.max(...labels) : pitch >= ROOM);

  const drawn: Array<Mark> = [];
  const tags: Array<Mark> = [];
  for (const [i, d] of drives.entries()) {
    const gone = since?.(i);
    if (gone !== undefined && gone <= 0) continue;
    const y = laneOf(ground, drives.length, i);
    const way = Math.sign(d.to - d.from);
    // The bar stops short of the result, and a drive too short for a bar is its result alone.
    const reach = Math.abs(d.to - d.from) - (r + GAP) / f.scale;
    const far = d.from + way * Math.max(0, reach) * (gone === undefined ? 1 : ease(clamp(gone / RUN, 0, 1)));
    const half = thick / f.scale / 2;
    const bar = reach * f.scale >= 1 ? [h.rect.attrs({ ...paint("h", d.side, "sc-run sc-gap"), ...boxOf(f, [d.from, y - half], [far, y + half]), rx: n(thick / 2, 2) })] : [];
    const landed = gone === undefined || gone > RUN;
    const end = f.place([d.to, y]);
    drawn.push(
      h.g.attrs({ class: "sc-drive", "data-drive": `${i + 1}` }).children(
        ...bar,
        ...(landed ? [at(h, "sc-ev", end, glyph(h, d.shape, r * (gone === undefined ? 1 : popOf(gone - RUN)), d.side))] : []),
      ),
    );
    if (!tagged || d.label === undefined || !landed) continue;
    const wide = widthOf(d.label, 12);
    if (ground.up) {
      const left = end[0] + r + 5 + wide > f.left + f.width;
      tags.push(words(h, "sc-tag", left ? end[0] - r - 5 : end[0] + r + 5, end[1] + 4, d.label, left ? "end" : "start"));
      continue;
    }
    // A label goes past the end of its drive, or before its start when the ground ends first, or over the drive when both do and the lane has the room.
    const ahead = way < 0 ? -1 : 1;
    const start = bar.length === 0 ? end[0] - ahead * r : f.place([d.from, y])[0];
    const inside = (x: number) => x >= f.left && x <= f.left + f.width;
    if (inside(end[0] + ahead * (r + 5 + wide))) tags.push(words(h, "sc-tag", end[0] + ahead * (r + 5), end[1] + 4, d.label, ahead > 0 ? "start" : "end"));
    else if (inside(start - ahead * (5 + wide))) tags.push(words(h, "sc-tag", start - ahead * 5, end[1] + 4, d.label, ahead > 0 ? "end" : "start"));
    else if (pitch >= 2 * ROOM) tags.push(words(h, "sc-tag", end[0] - ahead * (r + 5), end[1] - thick / 2 - 6, d.label, ahead > 0 ? "end" : "start"));
  }

  const sides = spec.sides.filter((side) => drives.some((d) => d.side === side));
  const order: ReadonlyArray<KeyItem> = drives.length < 2 ? [] : [{
    name: ground.up ? "In order from the left" : "In order from the top",
    sign: (x, y) => h.path.attrs({ class: "sc-go", d: ground.up ? `M${n(x - 5)} ${n(y)}H${n(x + 5)}M${n(x + 1.5)} ${n(y - 3.5)}L${n(x + 5)} ${n(y)}L${n(x + 1.5)} ${n(y + 3.5)}` : `M${n(x)} ${n(y - 5)}V${n(y + 5)}M${n(x - 3.5)} ${n(y + 1.5)}L${n(x)} ${n(y + 5)}L${n(x + 3.5)} ${n(y + 1.5)}` }),
  }];
  const k = key(h, [...sides.map((side) => sideSign(h, side)), ...spec.shapes.map((shape) => shapeSign(h, shape)), ...order], { ...area, top: f.top + f.height + 16 });
  const unit = ground.surface.unit;
  const along = (x: number) => short(round(x, 2));
  const marks: Marks = [...g.under, ...g.lines, ...drawn, ...tags, ...k.marks];
  return {
    marks,
    bottom: k.bottom,
    table: filled(
      ["Drive", "Side", unit === "" ? "From" : `From (${unit})`, "To", "Gained", "Result", "Label"],
      drives.map((d, i) => [`${i + 1}`, d.side?.name ?? "", along(d.from), along(d.to), along(d.to - d.from), d.result ?? "", d.label ?? ""]),
    ),
  };
};
