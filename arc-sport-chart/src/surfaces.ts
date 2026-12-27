/**
 * The grounds games are played on, each in its own unit. `x` runs along the length, from the end a side defends to the
 * end it attacks, and `y` runs across, from the top edge as the ground is drawn. Lines are regulation size, so a mark
 * placed by its measured spot lands where it happened.
 */
export const SURFACE_NAMES = ["football", "soccer", "basketball", "hockey", "lacrosse", "plane"] as const;
export type SurfaceName = (typeof SURFACE_NAMES)[number];
export type Pt = readonly [x: number, y: number];

export type Prim =
  | { readonly t: "line"; readonly a: Pt; readonly b: Pt; readonly w?: "bold" | "faint" }
  | { readonly t: "box"; readonly a: Pt; readonly b: Pt; readonly filled?: true }
  | { readonly t: "ring"; readonly c: Pt; readonly r: number }
  | { readonly t: "spot"; readonly c: Pt }
  /** Part of a circle, from one angle to the other in degrees, clockwise as drawn, with 0 along the length. */
  | { readonly t: "arc"; readonly c: Pt; readonly r: number; readonly from: number; readonly to: number; readonly filled?: true }
  /** Short marks across a line, one every `every` units, each `long` units long. */
  | { readonly t: "ticks"; readonly a: Pt; readonly b: Pt; readonly every: number; readonly long: number }
  /** Text at a spot. `nudge` moves it by pixels along the length and across, and the text then starts on the side it was moved to. */
  | { readonly t: "word"; readonly at: Pt; readonly text: string; readonly nudge?: Pt };

export interface Surface {
  readonly name: SurfaceName;
  readonly length: number;
  readonly width: number;
  readonly unit: string;
  /** The radius of the corners, which only a rink has. */
  readonly corner: number;
  readonly prims: ReadonlyArray<Prim>;
}

const line = (a: Pt, b: Pt, w?: "bold" | "faint"): Prim => (w === undefined ? { t: "line", a, b } : { t: "line", a, b, w });
const box = (a: Pt, b: Pt, filled = false): Prim => (filled ? { t: "box", a, b, filled } : { t: "box", a, b });
const ring = (c: Pt, r: number): Prim => ({ t: "ring", c, r });
const spot = (c: Pt): Prim => ({ t: "spot", c });
const arc = (c: Pt, r: number, from: number, to: number, filled = false): Prim => (filled ? { t: "arc", c, r, from, to, filled } : { t: "arc", c, r, from, to });

/** The same marks at the other end. */
const mirrored = (length: number, prims: ReadonlyArray<Prim>): ReadonlyArray<Prim> => {
  const m = ([x, y]: Pt): Pt => [length - x, y];
  return prims.map((p): Prim => {
    switch (p.t) {
      case "line": case "box": case "ticks": return { ...p, a: m(p.a), b: m(p.b) };
      case "ring": case "spot": return { ...p, c: m(p.c) };
      case "arc": return { ...p, c: m(p.c), from: 180 - p.to, to: 180 - p.from };
      case "word": return { ...p, at: m(p.at) };
    }
  });
};
const bothEnds = (length: number, prims: ReadonlyArray<Prim>): ReadonlyArray<Prim> => [...prims, ...mirrored(length, prims)];
const degrees = (radians: number) => (radians * 180) / Math.PI;

/** American football, with both end zones: 120 by 53⅓ yards. The goal lines are at 10 and 110. */
const football = (): Surface => {
  const [length, width] = [120, 160 / 3];
  const hash = 70.75 / 3; // 70 ft 9 in from each sideline
  return {
    name: "football", length, width, unit: "yd", corner: 0,
    prims: [
      ...bothEnds(length, [box([0, 0], [10, width], true), line([10, 0], [10, width])]),
      ...Array.from({ length: 19 }, (_, i) => 15 + i * 5).map((x) => line([x, 0], [x, width], x % 10 === 0 ? undefined : "faint")),
      ...[hash, width - hash].map((y): Prim => ({ t: "ticks", a: [10, y], b: [110, y], every: 1, long: 2 / 3 })),
      ...Array.from({ length: 9 }, (_, i) => 20 + i * 10).flatMap((x): ReadonlyArray<Prim> => {
        const text = `${50 - Math.abs(60 - x)}`;
        return [{ t: "word", at: [x, 9], text }, { t: "word", at: [x, width - 9], text }];
      }),
    ],
  };
};

/** Association football: 105 by 68 metres. */
const soccer = (): Surface => {
  const [length, width] = [105, 68];
  const mid = width / 2;
  const reach = degrees(Math.acos(5.5 / 9.15)); // where the arc meets the penalty area
  return {
    name: "soccer", length, width, unit: "m", corner: 0,
    prims: [
      line([length / 2, 0], [length / 2, width]),
      ring([length / 2, mid], 9.15),
      spot([length / 2, mid]),
      ...bothEnds(length, [
        box([0, mid - 20.16], [16.5, mid + 20.16]),
        box([0, mid - 9.16], [5.5, mid + 9.16]),
        spot([11, mid]),
        arc([11, mid], 9.15, -reach, reach),
        line([0, mid - 3.66], [0, mid + 3.66], "bold"),
      ]),
    ],
  };
};

/** Basketball on a professional floor: 94 by 50 feet, with the arc 23 ft 9 in from the hoop. */
const basketball = (): Surface => {
  const [length, width] = [94, 50];
  const mid = width / 2;
  const hoop: Pt = [5.25, mid];
  const corner = degrees(Math.atan2(22, 14 - hoop[0])); // where the arc meets the corner line
  return {
    name: "basketball", length, width, unit: "ft", corner: 0,
    prims: [
      line([length / 2, 0], [length / 2, width]),
      ring([length / 2, mid], 6),
      ...bothEnds(length, [
        box([0, mid - 8], [19, mid + 8]),
        arc([19, mid], 6, -90, 90),
        line([4, mid - 3], [4, mid + 3], "bold"),
        ring(hoop, 0.75),
        arc(hoop, 4, -90, 90),
        line([0, 3], [14, 3]),
        line([0, width - 3], [14, width - 3]),
        arc(hoop, 23.75, -corner, corner),
      ]),
    ],
  };
};

/** Ice hockey on a North American rink: 200 by 85 feet, with the goal lines 11 feet in. */
const hockey = (): Surface => {
  const [length, width, corner] = [200, 85, 28];
  const mid = width / 2;
  const cut = corner - Math.sqrt(corner ** 2 - (corner - 11) ** 2); // where the goal line meets the curved boards
  return {
    name: "hockey", length, width, unit: "ft", corner,
    prims: [
      line([length / 2, 0], [length / 2, width], "bold"),
      ring([length / 2, mid], 15),
      spot([length / 2, mid]),
      ...bothEnds(length, [
        line([75, 0], [75, width], "bold"),
        line([11, cut], [11, width - cut]),
        arc([11, mid], 6, -90, 90, true),
        line([11, mid - 3], [11, mid + 3], "bold"),
        ...[20.5, width - 20.5].flatMap((y): ReadonlyArray<Prim> => [ring([31, y], 15), spot([31, y]), spot([80, y])]),
      ]),
    ],
  };
};

/** Men's field lacrosse: 110 by 60 yards, with each goal 15 yards from its end line. */
const lacrosse = (): Surface => {
  const [length, width] = [110, 60];
  const mid = width / 2;
  return {
    name: "lacrosse", length, width, unit: "yd", corner: 0,
    prims: [
      line([length / 2, 0], [length / 2, width]),
      spot([length / 2, mid]),
      line([45, 10], [65, 10], "faint"),
      line([45, width - 10], [65, width - 10], "faint"),
      ...bothEnds(length, [
        line([35, 0], [35, width]),
        line([0, 10], [35, 10], "faint"),
        line([0, width - 10], [35, width - 10], "faint"),
        ring([15, mid], 3),
        line([15, mid - 1], [15, mid + 1], "bold"),
      ]),
    ],
  };
};

const NAMED: Readonly<Record<Exclude<SurfaceName, "plane">, Surface>> = { football: football(), soccer: soccer(), basketball: basketball(), hockey: hockey(), lacrosse: lacrosse() };
export const surfaceOf = (name: Exclude<SurfaceName, "plane">): Surface => NAMED[name];

export interface PlaneOptions {
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
  readonly unit: string;
  /** A labelled line across the plane at every multiple of this, along `x`. */
  readonly tick?: number | undefined;
  /** Names of equal bands across `y`, first at the top. */
  readonly lanes: ReadonlyArray<string>;
  readonly lines: ReadonlyArray<{ readonly x: number; readonly label?: string | undefined }>;
}

/** A plain rectangle for what has no ground of its own, such as throws by depth and lane. Its marks are given from `x[0]` and `y[0]`. */
export const plane = ({ x, y, unit, tick, lanes, lines }: PlaneOptions): Surface => {
  const [length, width] = [x[1] - x[0], y[1] - y[0]];
  const prims: Array<Prim> = [];
  if (tick !== undefined && tick > 0) {
    for (let at = Math.ceil(x[0] / tick) * tick; at < x[1]; at += tick) {
      if (at <= x[0] || lines.some((l) => l.x === at)) continue;
      prims.push(line([at - x[0], 0], [at - x[0], width], "faint"), { t: "word", at: [at - x[0], 0], text: `${at}`, nudge: [5, 11] });
    }
  }
  for (let i = 1; i < lanes.length; i++) prims.push(line([0, (i * width) / lanes.length], [length, (i * width) / lanes.length], "faint"));
  for (const [i, text] of lanes.entries()) prims.push({ t: "word", at: [length, ((i + 0.5) * width) / lanes.length], text, nudge: [-8, 0] });
  for (const l of lines) {
    prims.push(line([l.x - x[0], 0], [l.x - x[0], width], "bold"));
    if (l.label !== undefined) prims.push({ t: "word", at: [l.x - x[0], width], text: l.label, nudge: [-5, -8] });
  }
  return { name: "plane", length, width, unit, corner: 0, prims };
};

/** One line on each ground, for the tool's help. */
export const SURFACE_NOTES: Readonly<Record<SurfaceName, string>> = {
  football: "120 x 53.33 yd with both end zones; the goal lines are at x 10 and 110",
  soccer: "105 x 68 m",
  basketball: "94 x 50 ft; the hoops are at x 5.25 and 88.75, y 25",
  hockey: "200 x 85 ft; the goal lines are at x 11 and 189",
  lacrosse: "110 x 60 yd; the goals are at x 15 and 95, y 30",
  plane: 'a plain rectangle; give "plane": {"x": [from, to], "y": [from, to]} and, as needed, "unit", "tick", "lanes" and "lines"',
};
