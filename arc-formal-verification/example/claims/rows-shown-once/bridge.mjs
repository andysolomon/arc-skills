#!/usr/bin/env node
// Runs the proved Lean functions and the real update and view on the same lists.
import { execFileSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.CODE_ROOT;
const load = (path) => import(pathToFileURL(join(root, path)));
registerHooks({ resolve: (s, c, next) => next(s, c.parentURL === import.meta.url ? { ...c, parentURL: pathToFileURL(join(root, 'package.json')).href } : c) });
const { Effect, Schema } = await import('effect');
const { AsyncData } = await import('foldkit');
const { Server } = await import('foldkit/experimental');
const { emptyModel, update, view } = await load('src/main.ts');
const { Message, Phase } = await load('src/model.ts');

// Every case of up to three pending rows and three notes out of four ids, then random longer ones.
const choose = (xs, max) => (max === 0 ? [[]] : [[], ...xs.flatMap((x) => choose(xs.filter((y) => y !== x), max - 1).map((rest) => [x, ...rest]))]);
const lists = choose([1, 2, 3, 4], 3);
const cases = [];
for (const p of lists) for (const n of lists) for (let bits = 0; bits < 2 ** p.length; bits++) cases.push([p.map((id, i) => ({ id, saving: Boolean(bits & (1 << i)) })), n]);
let seed = 7;
const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const some = (max) => { const out = new Set(); for (let i = random(max); i > 0; i--) out.add(1 + random(max)); return [...out]; };
for (let i = 0; i < 200; i++) cases.push([some(30).map((id) => ({ id, saving: random(2) === 0 })), some(30)]);

const input = cases.map(([p, n]) => `${p.map((x) => `${x.id}${x.saving ? 's' : 'f'}`).join(' ')}|${n.join(' ')}`).join('\n');
const proved = execFileSync(process.env.LEAN, ['--run', process.env.SPEC], { input: `${input}\n`, encoding: 'utf8', maxBuffer: 1 << 28 }).trim().split('\n');
if (proved.length !== cases.length) throw new Error(`Lean answered ${proved.length} of ${cases.length} cases`);

const rows = async (model) => {
  const { html } = await Effect.runPromise(Server.renderToString({ Flags: Schema.Struct({}), init: () => ({ model }), view }, { flags: {}, isHydratable: false }));
  return [...html.matchAll(/<span class="text">(\d+)<\/span>/g)].map((m) => Number(m[1]));
};
const list = (xs) => `[${xs.join(', ')}]`;
const differ = [];
let compared = 0;
for (const [i, [p, n]] of cases.entries()) {
  const notes = n.map((id) => ({ id: String(id), text: String(id) }));
  // A row that is not saving is either saved or failed: both must behave alike.
  for (const other of p.some((x) => !x.saving) ? [Phase.Saved(), Phase.Failed({ error: 'down' })] : [Phase.Saved()]) {
    const model = { ...emptyModel, notes: AsyncData.Refreshing({ data: notes }), pending: p.map((x) => ({ requestId: String(x.id), text: String(x.id), phase: x.saving ? Phase.Saving() : other })) };
    const after = update(model, Message.SucceededFetchNotes({ notes })).model;
    compared++;
    const code = `${list(await rows(model))} ${list(after.pending.map((x) => Number(x.requestId)))} ${list(await rows(after))}`;
    if (code !== proved[i]) differ.push(`pending ${JSON.stringify(p)}, notes ${list(n)}, not saving = ${other._tag}\n  code: ${code}\n  Lean: ${proved[i]}`);
  }
}
if (differ.length > 0) { console.log(`differ ${differ.length} of ${compared}. The first:\n${differ[0]}`); process.exit(1); }
console.log(`compared ${compared} lists`);
