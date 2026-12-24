import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Drawing } from "../src/diagrams/er/fold.ts";
import { untangled } from "../src/diagrams/er/untangle.ts";
import type { Point, Rect } from "../src/diagrams/flowchart/layout.ts";

const route = (...xy: ReadonlyArray<number>): ReadonlyArray<Point> => Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i]!, y: xy[2 * i + 1]! }));
const drawing = (routes: ReadonlyArray<ReadonlyArray<Point>>, labels: ReadonlyArray<readonly [number, Rect]> = []): Drawing<Rect> => ({
  boxes: new Map(),
  routes: new Map(routes.map((r, i) => [i, r])),
  labels: new Map(labels),
});
const anywhere = () => () => true;
const nowhere = () => () => false;

// Both leave one key at 0,0. The first turns down at once. The second goes on, comes back over
// the first between x=300 and x=400, and then leaves it for good.
const first = route(0, 0, 40, 0, 40, 100, 600, 100);
const second = route(0, 0, 40, 0, 40, 200, 300, 200, 300, 100, 400, 100, 400, 160, 700, 160);
const followed = route(0, 0, 40, 0, 40, 100, 400, 100, 400, 160, 700, 160);

describe("untangled", () => {
  it("has a line that meets another again follow it until they part for good", () => {
    const out = untangled(drawing([first, second]), anywhere);
    assert.deepEqual(out.routes.get(0), first);
    assert.deepEqual(out.routes.get(1), followed);
  });

  it("does so from either end, and keeps each line the way round it was", () => {
    const out = untangled(drawing([[...second].reverse(), [...first].reverse()]), anywhere);
    assert.deepEqual(out.routes.get(0), [...followed].reverse());
    assert.deepEqual(out.routes.get(1), [...first].reverse());
  });

  it("sends the line with the longer way round, whichever comes first", () => {
    assert.deepEqual(untangled(drawing([second, first]), anywhere).routes.get(0), followed);
  });

  it("leaves lines that only share their start as they are", () => {
    const apart = drawing([first, route(0, 0, 40, 0, 40, 200, 600, 200), route(0, 0, 90, 0), route(500, 100, 600, 100)]);
    assert.equal(untangled(apart, nowhere), apart);
  });

  it("leaves a line that comes back along another the other way", () => {
    const back = drawing([first, route(0, 0, 40, 0, 40, 200, 500, 200, 500, 100, 300, 100, 300, 160)]);
    assert.equal(untangled(back, anywhere), back);
  });

  it("keeps a label that is still over its line where it is", () => {
    const label = { x: 500, y: 142, width: 60, height: 16 };
    assert.deepEqual(untangled(drawing([first, second], [[1, label]]), nowhere).labels.get(1), label);
  });

  it("moves a label left behind to the middle of a stretch of its own line", () => {
    const out = untangled(drawing([first, second], [[1, { x: 100, y: 182, width: 60, height: 16 }]]), anywhere);
    assert.deepEqual(out.routes.get(1), followed);
    assert.deepEqual(out.labels.get(1), { x: 520, y: 142, width: 60, height: 16 });
  });

  it("moves it only as far from the middle as it has to", () => {
    const room = () => (at: Rect) => at.x >= 560;
    assert.equal(untangled(drawing([first, second], [[1, { x: 100, y: 182, width: 60, height: 16 }]]), room).labels.get(1)!.x, 560);
  });

  it("leaves the line as it was when its label has nowhere to go", () => {
    const stuck = drawing([first, second], [[1, { x: 100, y: 182, width: 60, height: 16 }]]);
    assert.equal(untangled(stuck, nowhere), stuck);
  });
});
