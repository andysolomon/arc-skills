import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { lint, parseSay, reveal, sentences } from "../scripts/lib/storyboard.mjs";
import { align, camera, quietest, schedule, sequenceCamera, voiced } from "../scripts/lib/timing.mjs";

const box = (x, y = 0) => ({ x, y, w: 100, h: 40, rx: 6 });
const STATE = { layout: "graph", w: 1200, h: 300, nodes: { s: box(0), A: box(100), B: box(400), C: box(700), e: box(1000) }, arrows: {}, groups: {}, marks: [{ id: "s", shape: "start" }, { id: "e", shape: "end" }],
  edges: [{ i: 0, from: "s", to: "A" }, { i: 1, from: "A", to: "B" }, { i: 2, from: "B", to: "A" }, { i: 3, from: "B", to: "C" }, { i: 4, from: "C", to: "e" }] };
const film = (scene = {}, top = {}) => ({ name: "f", voice: "kokoro:af_heart", ...top, scenes: [{ id: "a", chart: "a.mmd", title: "A", say: "First {2} second {3} third.", beats: [{ show: ["A"] }, { show: ["B"] }, { show: ["C"] }], ...scene }] });
const errors = (f, charts = { "a.mmd": STATE }) => lint(f, charts, () => null).errors;
const heard = (text, step = 0.5) => text.split(" ").map((t, i) => ({ text: t, start: i * step, end: i * step + 0.4 }));

test("marks leave the narration and point at the next word", () => {
  const { text, marks, words } = parseSay("A new play starts in {1}Formations. {2} Pick a card.");
  assert.equal(text, "A new play starts in Formations. Pick a card.");
  assert.deepEqual([words[marks[1]], words[marks[2]]], ["Formations.", "Pick"]);
});
test("a decimal or a version does not end a caption", () => assert.deepEqual(sentences("It is 2.5 times faster. Yes!".split(" ")).map((s) => s.text), ["It is 2.5 times faster.", "Yes!"]));

test("the sound storyboard passes", () => assert.deepEqual(errors(film()), []));
test("each mistake is named", () => {
  const has = (f, re) => assert.match(errors(f).join("\n"), re);
  has(film({ beats: [{ show: ["A"] }, { show: ["Bee"] }, { show: ["C"] }] }), /has no "Bee"; it has \[\*\], A, B, C$/m);
  has(film({ say: "First second {3} third." }), /beat 2 has no \{2\}/);
  has(film({ say: "First {3} second {2} third." }), /\{3\} doesn't come after beat 2/);
  has(film({ say: "First {2} second {3} third {4} fourth." }), /marks \{4\}, but there are 3/);
  has(film({ say: "First {2} second third. {3}" }), /\{3\} comes after the last word/);
  has(film({ say: "First {2} second {3} third" }), /doesn't end its last sentence/);
  has(film({ say: `{2} One {3} ${"very ".repeat(40)}long.` }), /holds 165 characters/);
  has(film({ beats: [{ show: ["A"], steps: [1] }, { show: ["B"] }, { show: ["C"] }] }), /"steps" are a sequence diagram's/);
  has(film({ beats: [{ show: ["A"], shot: "x.png", label: "X" }, { show: ["B"] }, { show: ["C"] }] }), /x\.png isn't a PNG/);
  has(film({ beats: [{ shows: ["A"] }, { show: ["B"] }, { show: ["C"] }] }), /"shows" isn't a field/);
  has(film({}, { voice: "elevenlabs:x" }), /"voice" is studio/);
  has(film({ chart: "b.mmd" }), /b\.mmd doesn't exist/);
});

test("edges come on when both ends are on, and the end mark with what leads to it", () => {
  assert.deepEqual(reveal(STATE, [{ show: ["A"] }, { show: ["B"] }, { show: ["C"] }]), [
    { nodes: ["A"], edges: [0] }, { nodes: ["B"], edges: [1, 2] }, { nodes: ["C", "e"], edges: [3, 4] }]);
});
test("a group comes on with the first node in it, and brings its own start mark", () => {
  const c = { ...STATE, groups: { g: "G", B: "G" }, nodes: { ...STATE.nodes, G: box(300), g: box(320) }, marks: [...STATE.marks, { id: "g", shape: "start" }], edges: [{ i: 0, from: "A", to: "G" }, { i: 1, from: "g", to: "B" }] };
  assert.deepEqual(reveal(c, [{ show: ["A"] }, { show: ["B"] }]), [{ nodes: ["A"], edges: [] }, { nodes: ["G", "g", "B"], edges: [0, 1] }]);
});
test("a sequence beat brings its messages and their actors", () => {
  const seq = { layout: "sequence", groups: {}, marks: [], edges: [{ i: 1, from: "X", to: "Y" }, { i: 2, from: "Y", to: "Z" }] };
  assert.deepEqual(reveal(seq, [{ steps: [1] }, { steps: [2] }]), [{ nodes: ["X", "Y"], edges: [1] }, { nodes: ["Z"], edges: [2] }]);
});

test("words line up through what the recogniser misspells, splits, joins and drops", () => {
  const script = "Open Playbooks and draw the routes for all thirty-two men now.".split(" ");
  const { times, matched } = align(script, heard("open play books and draw the roots for all 32 now"));
  assert.equal(times[5].start, 3); // routes, heard as roots
  assert.equal(times[7].start, 4); // thirty-two, heard as 32
  assert.equal(times.at(-1).start, 5);
  assert.ok(times.every((t, i) => i === 0 || t.start >= times[i - 1].start), "in order");
  assert.ok(matched > 0.75 && matched < 1);
});
test("a recording of something else is not taken for the script", () => assert.ok(align("Click a man and his panel opens".split(" "), heard("seven hundred green bottles hanging under bridges")).matched < 0.5));

test("the recording is cut in the pause and trimmed to the voice", () => {
  const rate = 1000, data = Float32Array.from({ length: 4000 }, (_, i) => (i > 500 && i < 1500) || (i > 2300 && i < 3500) ? (i % 2 ? 9000 : -9000) : 3);
  const mid = quietest(data, rate, 1.3, 2.5); assert.ok(mid > 1.5 && mid < 2.3);
  const [a, z] = voiced(data, rate, 0, mid); assert.ok(Math.abs(a - 0.44) < 0.05 && Math.abs(z - 1.6) < 0.05);
});

test("scenes follow each other, and the whole chart is seen before each ends", () => {
  const { plan, total, warnings } = schedule([{ id: "a", chart: "x", from: 0, to: 5, marks: [null, 4.8] }, { id: "b", from: 5, to: 7, marks: [null] }], 1);
  assert.equal(plan[1].start, plan[0].dur); assert.equal(total, plan[0].dur + plan[1].dur);
  assert.ok(plan[0].pull >= plan[0].beats[1] + 1.3 && plan[0].dur >= plan[0].pull + 2);
  assert.deepEqual(warnings, []);
});
test("a beat too short to read is reported", () => assert.match(schedule([{ id: "a", chart: "x", from: 0, to: 5, marks: [null, 2, 2.4] }], 1).warnings.join(), /beat 2 holds 0\.4 s/));

test("the camera shows all of a beat when it stays readable, else its focus, and never leaves the chart", () => {
  const view = { w: 808, h: 580 }, near = camera(STATE, view, [box(100), box(250)], box(250));
  assert.ok(near.scale >= 1.5 && near.x + 100 * near.scale >= 0 && near.x + 350 * near.scale <= view.w);
  const far = camera(STATE, view, [box(0), box(1000)], box(1000)), at = far.x + 1050 * far.scale;
  assert.ok(far.scale > 1.5 && at > 0 && at < view.w);
  const whole = camera(STATE, view); assert.ok(whole.x >= 0 && whole.x + STATE.w * whole.scale <= view.w);
});

test("a sequence's messages sit whole under the pinned actors, however far down they are", () => {
  const arrows = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 1, { x: 100 + (i % 3) * 200, y: 130 + i * 52, w: 200, h: 16 }]));
  const seq = { w: 900, h: 660, nodes: { A: { x: 40, y: 48, w: 144, h: 56 }, B: { x: 640, y: 48, w: 144, h: 56 } }, arrows };
  for (const w of [808, 1536]) for (const steps of [[1], [4], [5, 6], [9], [1, 2, 3, 4]]) {
    const c = sequenceCamera(seq, { w, h: 580 }, steps), foot = c.y + (104 + c.head) * c.scale;
    for (const b of Object.values(arrows)) { const y = c.y + b.y * c.scale; assert.ok(y >= foot || y + b.h * c.scale <= foot, `a message is half hidden at step ${steps}`); }
    for (const s of steps) { const b = arrows[s]; assert.ok(c.y + b.y * c.scale >= foot && c.y + (b.y + b.h) * c.scale <= 580, `step ${s} is in the window`); }
  }
});
test("the example covers a card, nodes, steps and a closing line", () => {
  const example = JSON.parse(readFileSync(new URL("../example/order/storyboard.json", import.meta.url), "utf8"));
  const beats = example.scenes.flatMap((s) => s.beats ?? []);
  assert.ok(beats.some((b) => b.steps) && beats.some((b) => b.show) && example.scenes.some((s) => s.lines?.length > 1));
});
