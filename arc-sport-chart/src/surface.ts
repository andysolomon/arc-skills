/** Where events lie thickest, raised into hills: the ground seen from above and to one side, turned as far as the pose says. */
import { fit } from "./frame.ts";
import { densityGrid, filled, ramp, spot, type Body, type Paints } from "./ground.ts";
import { drawGround, n, outline, type Area, type H, type Mark } from "./marks.ts";
import { round } from "./numbers.ts";
import type { SurfaceSpec } from "./spec.ts";
import type { Pt } from "./surfaces.ts";

/** How a surface is seen at one moment. */
export interface Pose {
  /** Degrees round the ground: 0 is the flat chart's own view, tipped back. */
  readonly angle: number;
  /** The share of their full height the hills have risen to, from 0 to 1. */
  readonly lift: number;
  /** The first and last angle this picture is one of. Every picture of one range has the same size and scale, so a film of it holds still. */
  readonly range: readonly [number, number];
}

/** How much shorter the ground is drawn front to back than side to side, for being seen from above at a slant. */
export const TILT = 0.42;
/** The height of the thickest spot's hill, as a share of the ground's longer drawn side. */
export const LIFT = 0.22;
/** A film of a surface: the seconds it turns for, how far it turns, and the seconds its hills take to rise. */
export const TURN = 5.2;
export const SWEEP = 46;
export const RISE = 1.48;
/** The seconds the last picture of the turn is held. */
export const REST = 0.6;
/** The grid's cells along the ground's longer side. Each is one patch of the surface. */
export const CELLS = 28;
/** Below this share of the thickest spot a patch is left out, so the ground shows where little happened. */
export const FLOOR = 0.05;
/** The angles a page offers, as degrees to either side of the chart's own. */
export const TURNS = [-40, -20, 0, 20, 40] as const;
const SLAB = 7;

export const ease = (v: number): number => v * v * (3 - 2 * v);
export const arrive = (v: number): number => 1 - (1 - v) ** 4;
const clamp = (v: number, low = 0, high = 1): number => Math.min(high, Math.max(low, v));
const within = (angle: number): number => clamp(angle, -88, 88);

/** The surface as a still: from its own angle, at full height. */
export const stillPose = (spec: SurfaceSpec): Pose => ({ angle: spec.angle, lift: 1, range: [spec.angle, spec.angle] });
/** The surface `time` seconds into its film: the hills rise while the ground turns past the chart's own angle. */
export const poseAt = (spec: SurfaceSpec, time: number): Pose => {
  const range = [within(spec.angle - SWEEP / 2), within(spec.angle + SWEEP / 2)] as const;
  return { angle: range[0] + (range[1] - range[0]) * ease(clamp(time / TURN)), lift: arrive(clamp(time / RISE)), range };
};
/** The poses a page lets its reader pick from. */
export const turnPoses = (spec: SurfaceSpec): ReadonlyArray<Pose> => {
  const angles = TURNS.map((by) => within(spec.angle + by));
  return angles.map((angle) => ({ angle, lift: 1, range: [angles[0]!, angles.at(-1)!] }));
};

/** The steps of colour from the ground's to the side's. A patch takes the step of how thick the events lie on it. */
export const STEPS = 12;
export const stepOf = (share: number): number => Math.min(STEPS - 1, Math.floor(clamp(share) ** 0.8 * STEPS));
/** How a patch is lit, from how it slopes: the light comes from the near left, so a face toward it is brighter and one away from it darker. */
const lit = (a: number, b: number, d: number): "" | "a" | "b" => { const slope = (b - a) * 0.67 - (d - a) * 0.55; return slope > 0.03 ? "a" : slope < -0.03 ? "b" : ""; };
const steps = (id: string, of: SurfaceSpec["of"]) => ({ of: colour, turf, light, shade, mix }: Paints): string =>
  Array.from({ length: STEPS }, (_, k) => {
    const flat = mix(turf, colour(of), 0.06 + (0.94 * k) / (STEPS - 1));
    return `#${id} .sc-z${k}{fill:${flat}}#${id} .sc-z${k}a{fill:${mix(flat, light, 0.1)}}#${id} .sc-z${k}b{fill:${mix(flat, shade, 0.07)}}`;
  }).join("");

export const surfaceBody = (h: H, spec: SurfaceSpec, area: Area, id: string, poses: ReadonlyArray<Pose>): Body => {
  const room = area.right - area.left;
  // The flat chart's own picture. Every spot is turned about its middle, squeezed front to back, and lifted by what lies there.
  const flat = fit(spec.ground, 0, 0, room);
  const middle: Pt = [flat.left + flat.width / 2, flat.height / 2];
  const [from, to] = poses[0]!.range;
  const seen = [...Array.from({ length: Math.floor((to - from) / 2) + 1 }, (_, i) => from + i * 2), to, ...poses.map((pose) => pose.angle)];
  const turned = (angle: number) => { const a = (angle * Math.PI) / 180; return [Math.cos(a), Math.sin(a)] as const; };
  const widest = Math.max(...seen.map((angle) => { const [cos, sin] = turned(angle); return flat.width * Math.abs(cos) + flat.height * Math.abs(sin); }));
  const scale = Math.min(1, room / widest);
  const high = LIFT * Math.max(flat.width, flat.height) * scale;

  const grid = densityGrid(spec.ground, spec.points, spec.bandwidth, CELLS);
  const corners = Array.from({ length: (grid.nx + 1) * (grid.ny + 1) }, (_, k) => {
    const [i, j] = [k % (grid.nx + 1), Math.floor(k / (grid.nx + 1))];
    const [x, y] = flat.place(grid.spot(i, j));
    return { u: (x - middle[0]) * scale, v: (y - middle[1]) * scale, z: grid.value(i, j) };
  });
  const cornerAt = (i: number, j: number) => corners[j * (grid.nx + 1) + i]!;
  /** Where a corner is in a pose, before the picture is placed: across, down the picture, and how far toward the reader. */
  const cast = ({ u, v, z }: { readonly u: number; readonly v: number; readonly z: number }, { angle, lift }: Pose) => {
    const [cos, sin] = turned(angle);
    const toward = u * sin + v * cos;
    return { x: u * cos - v * sin, y: toward * TILT - z * high * lift, toward };
  };
  // The room over the ground's middle is what the tallest hill needs anywhere in the range, so no pose of it is cut off.
  const top = Math.min(...seen.flatMap((angle) => corners.map((corner) => cast(corner, { angle, lift: 1, range: [from, to] }).y)));
  const half = Math.max(...seen.map((angle) => { const [cos, sin] = turned(angle); return ((flat.width * Math.abs(sin) + flat.height * Math.abs(cos)) / 2) * scale * TILT; }));
  const centre: Pt = [(area.left + area.right) / 2, area.top - top + 2];
  const bottom = centre[1] + half + SLAB;
  const edge = outline(spec.ground, flat);

  const views = poses.map((pose, k): Mark => {
    const place = (x: number, y: number) => `translate(${n(centre[0], 2)} ${n(centre[1] + y, 2)}) scale(${n(scale, 4)} ${n(scale * TILT, 4)}) rotate(${n(pose.angle, 3)}) translate(${n(-middle[0], 2)} ${n(-middle[1], 2)})`;
    const g = drawGround(h, spec.ground, flat, `${id}-${k}`);
    const patches: Array<{ readonly toward: number; readonly mark: Mark }> = [];
    for (let j = 0; j < grid.ny; j++) {
      for (let i = 0; i < grid.nx; i++) {
        const [a, b, c, d] = [cornerAt(i, j), cornerAt(i + 1, j), cornerAt(i + 1, j + 1), cornerAt(i, j + 1)];
        if (Math.max(a.z, b.z, c.z, d.z) < FLOOR) continue;
        const share = (a.z + b.z + c.z + d.z) / 4;
        const drawn = [a, b, c, d].map((corner) => cast(corner, pose));
        const path = `M${drawn.map(({ x, y }) => `${n(centre[0] + x)} ${n(centre[1] + y)}`).join("L")}Z`;
        patches.push({
          toward: (drawn[0]!.toward + drawn[1]!.toward + drawn[2]!.toward + drawn[3]!.toward) / 4,
          mark: h.path.attrs({ class: `sc-q sc-z${stepOf(share)}${lit(a.z, b.z, d.z)}`, d: path, "data-at": `${i} ${j} ${round(share, 3)}` }),
        });
      }
    }
    // The far patches are drawn first, so a near hill covers a far one.
    patches.sort((p, q) => p.toward - q.toward);
    return h.g.attrs({ class: `sc-view sc-view-${k}`, "data-pose": [pose.angle, pose.lift, scale, high, centre[0], centre[1], middle[0], middle[1]].map((value) => n(value, 4)).join(" ") }).children(
      h.path.attrs({ class: "sc-slab", d: edge, transform: place(0, SLAB) }),
      h.g.attrs({ transform: place(0, 0) }).children(h.path.attrs({ class: "sc-paper", d: edge }), ...g.under, ...g.lines),
      ...patches.map((patch) => patch.mark),
    );
  });

  const k = ramp(h, spec.of, "fewer", "more", { ...area, top: bottom + 14 });
  let peak: readonly [number, number] = [0, 0];
  for (let j = 0; j <= grid.ny; j++) for (let i = 0; i <= grid.nx; i++) if (grid.value(i, j) > grid.value(...peak)) peak = [i, j];
  // One view shows at a time. Which one is the page's to say; alone, the picture shows the chart's own.
  const own = poses.findIndex((pose) => pose.angle === spec.angle);
  return {
    marks: [...views, ...k.marks],
    bottom: k.bottom,
    table: filled(["Of", "Events", `Thickest at (${spec.ground.surface.unit || "x, y"})`], [[spec.of?.name ?? "", `${spec.points.length}`, spot(grid.spot(...peak))]]),
    paint: steps(id, spec.of),
    ...(poses.length === 1 ? {} : { css: `#${id} .sc-view{display:none}#${id} .sc-view-${Math.max(0, own)}{display:inline}${poses.map((_, i) => `.sc-figure:has(#${id}-turn-${i}:checked) #${id} .sc-view{display:none}.sc-figure:has(#${id}-turn-${i}:checked) #${id} .sc-view-${i}{display:inline}`).join("")}` }),
  };
};
