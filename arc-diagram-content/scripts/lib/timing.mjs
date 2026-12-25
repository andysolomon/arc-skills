// Puts the script's own words on the recording's clock, and lays the scenes out in time.
const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const plain = (w) => { const t = w.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!/^\d{1,2}$/.test(t)) return t;
  return +t < 20 ? ONES[+t] : TENS[Math.floor(t / 10) - 2] + (t % 10 ? ONES[t % 10] : ""); };
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
}
/** 1 for the same word, down to 0. The recogniser spells "routes" as "roots" and "thirty-two" as "32". */
export const alike = (a, b) => { const x = plain(a), y = plain(b); return x === y ? 1 : 1 - distance(x, y) / Math.max(x.length, y.length, 1); };

/**
 * Times for each word of the script, from the words the recogniser heard ({ text, start, end }).
 * A word it missed gets its place between its neighbours. `matched` is the share it heard.
 */
export function align(script, heard) {
  const n = script.length, m = heard.length, GAP = -0.4;
  const score = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0) * GAP));
  const pair = (i, j) => { const s = alike(script[i], heard[j].text); return s >= 0.45 ? s : -1; };
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) score[i][j] = Math.max(score[i - 1][j - 1] + pair(i - 1, j - 1), score[i - 1][j] + GAP, score[i][j - 1] + GAP);
  const times = Array(n).fill(null);
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const s = pair(i - 1, j - 1);
    if (score[i][j] === score[i - 1][j - 1] + s) { if (s > 0) times[i - 1] = { start: heard[j - 1].start, end: heard[j - 1].end }; i--; j--; }
    else if (score[i][j] === score[i - 1][j] + GAP) i--; else j--;
  }
  const matched = times.filter(Boolean).length / Math.max(n, 1);
  const missed = script.filter((_, i) => !times[i]);
  for (let i = 0; i < n; i++) if (!times[i]) {
    let k = i; while (k < n && !times[k]) k++;
    const from = i ? times[i - 1].end : heard[0]?.start ?? 0, to = k < n ? times[k].start : heard.at(-1)?.end ?? from;
    for (let w = i, step = Math.max(0, to - from) / (k - i); w < k; w++) times[w] = { start: from + (w - i) * step, end: from + (w - i + 1) * step };
  }
  return { times, matched, missed };
}

/** The spoken part of samples[from..to) seconds: trimmed to where the voice starts and stops. */
export function voiced(samples, rate, from, to) {
  const win = Math.round(rate * 0.02), a = Math.max(0, Math.floor(from * rate / win)), z = Math.min(Math.floor(samples.length / win), Math.ceil(to * rate / win));
  const level = []; let peak = 0;
  for (let k = a; k < z; k++) { let sum = 0; for (let i = k * win; i < (k + 1) * win; i++) sum += samples[i] ** 2; level.push(Math.sqrt(sum / win)); peak = Math.max(peak, level.at(-1)); }
  const loud = level.map((l) => l > peak * 0.03);
  const first = loud.indexOf(true), last = loud.lastIndexOf(true);
  return first < 0 ? [from, to] : [Math.max(from, (a + first) * win / rate - 0.06), Math.min(to, (a + last + 1) * win / rate + 0.1)];
}
/** The quietest moment between two scenes, where the recording is cut. */
export function quietest(samples, rate, from, to) {
  const win = Math.round(rate * 0.12); let best = (from + to) / 2, low = Infinity;
  for (let i = Math.max(0, Math.round(from * rate)); i + win < Math.min(samples.length, to * rate); i += Math.round(rate * 0.01)) { let sum = 0; for (let k = i; k < i + win; k += 4) sum += Math.abs(samples[k]); if (sum < low) { low = sum; best = (i + win / 2) / rate; } }
  return best;
}

export const r3 = (n) => Math.round(n * 1000) / 1000;
const LEAD = 0.9, TAIL = 0.7, LAST_TAIL = 2.6;
/** The shortest a beat can hold and still be read. */
export const HOLD = 0.9;
/**
 * scenes: [{ id, chart, from, to, marks: [raw seconds or null], times }]. Each scene is a lead,
 * its voice at `tempo`, then for a chart a closing view of the whole of it, and a tail.
 */
export function schedule(scenes, tempo) {
  let at = 0; const warnings = [];
  const plan = scenes.map((s, i) => {
    const local = (raw) => r3(LEAD + (raw - s.from) / tempo);
    const voiceEnd = LEAD + (s.to - s.from) / tempo;
    const beats = s.marks.map((raw, k) => (raw === null ? (k ? null : 0.45) : Math.max(0.45, r3(local(raw) - 0.12))));
    const pull = s.chart ? r3(Math.max(voiceEnd - 0.75, beats.at(-1) + 1.3)) : null;
    beats.forEach((t, k) => { const held = (beats[k + 1] ?? (s.chart ? pull : Infinity)) - t; if (held < HOLD) warnings.push(`scene ${s.id}: ${s.chart ? "beat" : "line"} ${k + 1} holds ${held.toFixed(1)} s; join it to the next, or say more before {${k + 2}}`); });
    const dur = r3(Math.max(voiceEnd + (i === scenes.length - 1 ? LAST_TAIL : TAIL), s.chart ? pull + 2 : 0));
    const out = { id: s.id, start: r3(at), dur, lead: LEAD, from: r3(s.from), to: r3(s.to), voiceEnd: r3(voiceEnd), beats, pull, local };
    at += dur; return out;
  });
  return { plan, total: r3(at), warnings };
}

/**
 * Where the camera stands for a sequence's messages, with the actors pinned above them. A message
 * sits right under the actors, so none is half hidden, and earlier ones show only to fill the window.
 */
export function sequenceCamera(chart, view, steps) {
  const heads = Object.values(chart.nodes), top = Math.min(...heads.map((h) => h.y)), foot = Math.max(...heads.map((h) => h.y + h.h));
  const boxes = steps.map((s) => chart.arrows[s]), first = Math.min(...boxes.map((b) => b.y)), last = Math.max(...boxes.map((b) => b.y + b.h));
  const base = camera(chart, view, boxes), scale = r3(Math.min(base.scale, (view.h - 80) / (foot - top + last - first)));
  const under = 14 + (foot - top) * scale + 40, middle = Math.min(...boxes.map((b) => b.x)) / 2 + Math.max(...boxes.map((b) => b.x + b.w)) / 2;
  const width = chart.w * scale, x = width <= view.w ? (view.w - width) / 2 : Math.min(40, Math.max(view.w - width - 40, view.w / 2 - middle * scale));
  let y = under - first * scale;
  for (const b of Object.values(chart.arrows).filter((b) => b.y < first).sort((a, b) => b.y - a.y)) { if (y + chart.h * scale >= view.h - 20) break; y = under - b.y * scale; }
  y = Math.min(y, 14 - top * scale);
  return { x: r3(x), y: r3(y), scale, head: r3(Math.max(0, (14 - y) / scale - top)) };
}

/** Where the camera stands to show `boxes` of a chart in a window. */
export function camera(chart, view, boxes, prefer) {
  const whole = Math.min(view.w / chart.w, view.h / chart.h) * 0.92;
  const span = (list) => { const x = Math.min(...list.map((b) => b.x)), y = Math.min(...list.map((b) => b.y)); return { x, y, w: Math.max(...list.map((b) => b.x + b.w)) - x, h: Math.max(...list.map((b) => b.y + b.h)) - y }; };
  const fit = (b) => Math.min(view.w * 0.82 / b.w, view.h * 0.74 / b.h, 2.4);
  let scale = whole, box = { x: 0, y: 0, w: chart.w, h: chart.h };
  if (boxes?.length) {
    box = span(boxes); scale = fit(box);
    // Too much to read at once: go to the one part that matters most.
    if (scale < 1.5 && prefer) { box = prefer; scale = fit(box); }
    scale = Math.max(scale, whole);
  }
  const hold = (size, room, centre) => { const s = size * scale; return s <= room ? (room - s) / 2 : Math.min(40, Math.max(room - s - 40, room / 2 - centre * scale)); };
  return { x: r3(hold(chart.w, view.w, box.x + box.w / 2)), y: r3(hold(chart.h, view.h, box.y + box.h / 2)), scale: r3(scale) };
}
