import type { Point, Rect } from "../flowchart/layout.ts";

/**
 * Routes dependency arrows around everything drawn on the timeline.
 *
 * Between two rows there is always an empty strip (a gutter), so an arrow can only hit something
 * while it crosses a row. A route is therefore one column for each row it crosses, moving sideways
 * in the gutters. The columns are chosen together, for the shortest route with the fewest bends.
 */

/** One row of the timeline: where its bars are, and the strips above and below them. */
export interface RouteRow {
  readonly gutterAbove: number;
  readonly gutterBelow: number;
  /** Everything an arrow must not cross here: bars, milestones and the text beside them. */
  readonly blocks: ReadonlyArray<Rect>;
}

export interface RouteEnd {
  readonly row: number;
  readonly bar: Rect;
  readonly milestone: boolean;
}

/** How far an arrow goes straight out of a bar, and straight into one, when it has to turn. */
const EXIT = 8;
const ENTER = 10;
/** The least of each when the two bars are close together. */
const MIN_EXIT = 5;
const MIN_ENTER = 7;
/** Empty space kept on each side of a line that passes something. */
const CLEAR = 3;
const BEND_COST = 14;
/** Cost of running along an arrow between two other tasks, which would look like one line. */
const SHARED_COST = 40;

const simplify = (points: ReadonlyArray<Point>): ReadonlyArray<Point> => {
  const out: Array<Point> = [];
  for (const p of points) {
    const last = out.at(-1);
    if (last !== undefined && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
    const before = out.at(-2);
    const straight =
      before !== undefined &&
      last !== undefined &&
      ((Math.abs(before.x - last.x) < 0.01 && Math.abs(last.x - p.x) < 0.01) ||
        (Math.abs(before.y - last.y) < 0.01 && Math.abs(last.y - p.y) < 0.01));
    if (straight) out.pop();
    out.push(p);
  }
  return out;
};

export type DependencyRouter = (from: RouteEnd, to: RouteEnd) => ReadonlyArray<Point>;

/** A router for one chart. It remembers the arrows it has drawn, to keep later ones off them. */
export const dependencyRouter = (rows: ReadonlyArray<RouteRow>): DependencyRouter => {
  const used: Array<{ readonly row: number; readonly x: number; readonly from: Rect; readonly to: Rect }> = [];

  return (from, to) => {
    const fromX = from.bar.x + from.bar.width;
    const fromY = from.bar.y + from.bar.height / 2;
    const toX = to.bar.x;
    const toY = to.bar.y + to.bar.height / 2;

    const clearAcross = (row: number, x0: number, x1: number): boolean =>
      rows[row]!.blocks.every((b) => b === from.bar || b === to.bar || b.x >= x1 + CLEAR || b.x + b.width <= x0 - CLEAR);
    const clearDown = (row: number, x: number): boolean =>
      rows[row]!.blocks.every((b) => b.x >= x + CLEAR || b.x + b.width <= x - CLEAR);

    if (from.row === to.row && toX >= fromX && clearAcross(from.row, fromX, toX)) {
      return [{ x: fromX, y: fromY }, { x: toX, y: toY }];
    }

    // The rows from the one it leaves to the one it enters. In one row, it dips into the gutter and back.
    const step = to.row < from.row ? -1 : 1;
    const crossed: Array<number> = [];
    for (let r = from.row + step; r !== to.row && from.row !== to.row; r += step) crossed.push(r);
    const layers = [from.row, ...crossed, to.row];

    const columns = new Set<number>([toX - ENTER]);
    if (from.milestone) columns.add(from.bar.x + from.bar.width / 2);
    else {
      columns.add(fromX + EXIT);
      if (toX - fromX >= MIN_EXIT + MIN_ENTER) columns.add(Math.min(fromX + EXIT, toX - MIN_ENTER));
    }
    for (const r of layers) {
      for (const b of rows[r]!.blocks) {
        columns.add(b.x - ENTER);
        columns.add(b.x + b.width + EXIT);
      }
    }
    const xs = [...columns].sort((a, b) => a - b);

    const shared = (row: number, x: number): number =>
      used.some((u) => u.row === row && Math.abs(u.x - x) < 4 && u.from !== from.bar && u.to !== to.bar) ? SHARED_COST : 0;
    const leave = (x: number): number => {
      if (from.milestone) return x === from.bar.x + from.bar.width / 2 ? 0 : Infinity;
      const own = x === fromX + EXIT || x === Math.min(fromX + EXIT, toX - MIN_ENTER);
      return x >= fromX + MIN_EXIT && (own || (clearAcross(from.row, fromX, x) && clearDown(from.row, x))) ? x - fromX + BEND_COST : Infinity;
    };
    const enter = (x: number): number =>
      x <= toX - MIN_ENTER && (x === toX - ENTER || (clearAcross(to.row, x, toX) && clearDown(to.row, x))) ? toX - x + BEND_COST : Infinity;

    // best[i]: the least cost of being in column i in the layer at hand. back: which column led there.
    let best = xs.map(leave);
    const back: Array<ReadonlyArray<number>> = [];
    for (let l = 1; l < layers.length; l += 1) {
      const last = l === layers.length - 1;
      const row = layers[l]!;
      const cameFrom: Array<number> = [];
      best = xs.map((x, i) => {
        const own = last ? enter(x) : clearDown(row, x) ? shared(row, x) : Infinity;
        let least = Infinity;
        let at = i;
        if (own < Infinity) {
          for (let j = 0; j < xs.length; j += 1) {
            const cost = best[j]! + Math.abs(xs[j]! - x) + (j === i ? 0 : 2 * BEND_COST);
            if (cost < least) {
              least = cost;
              at = j;
            }
          }
        }
        cameFrom[i] = at;
        return least + own;
      });
      back.push(cameFrom);
    }

    let at = best.indexOf(Math.min(...best));
    const chosen = [xs[at]!];
    for (const cameFrom of [...back].reverse()) {
      at = cameFrom[at]!;
      chosen.unshift(xs[at]!);
    }

    const points: Array<Point> = from.milestone
      ? [{ x: chosen[0]!, y: step > 0 ? from.bar.y + from.bar.height : from.bar.y }]
      : [{ x: fromX, y: fromY }, { x: chosen[0]!, y: fromY }];
    for (let l = 1; l < layers.length; l += 1) {
      const row = rows[layers[l - 1]!]!;
      const gutter = step > 0 ? row.gutterBelow : row.gutterAbove;
      points.push({ x: chosen[l - 1]!, y: gutter }, { x: chosen[l]!, y: gutter });
      if (l < layers.length - 1) used.push({ row: layers[l]!, x: chosen[l]!, from: from.bar, to: to.bar });
    }
    points.push({ x: chosen.at(-1)!, y: toY }, { x: toX, y: toY });
    return simplify(points);
  };
};
