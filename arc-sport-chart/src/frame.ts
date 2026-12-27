/** Where a ground sits in the picture, and where each of its spots lands. */
import type { Ground } from "./spec.ts";
import type { Pt } from "./surfaces.ts";

export interface Frame {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** Pixels for one of the ground's units. */
  readonly scale: number;
  readonly place: (at: Pt) => Pt;
}

/** A ground drawn end on would be far taller than it is wide, so it is held to this many times the room. */
const TALLEST = 1.3;

/** Fits the drawn part of a ground into `room` pixels of width, from `left` and `top`. Turned up, the attacking end is at the top and nothing is mirrored. */
export const fit = ({ x0, x1, y0, y1, up }: Ground, left: number, top: number, room: number): Frame => {
  const [long, wide] = [x1 - x0, y1 - y0];
  const scale = Math.min(room / (up ? wide : long), up ? (room * TALLEST) / long : Infinity);
  const [width, height] = up ? [wide * scale, long * scale] : [long * scale, wide * scale];
  const from = left + (room - width) / 2;
  return { left: from, top, width, height, scale, place: ([x, y]) => (up ? [from + (y - y0) * scale, top + (x1 - x) * scale] : [from + (x - x0) * scale, top + (y - y0) * scale]) };
};
