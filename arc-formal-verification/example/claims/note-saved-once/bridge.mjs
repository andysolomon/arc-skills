#!/usr/bin/env node
// Runs the real update, SaveNote and Worker beside the model Notes.tla, on every step TLC found.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const root = process.env.CODE_ROOT;
const load = (path) => import(pathToFileURL(join(root, path)));
// Packages come from the code's own folder, and the Worker's one Cloudflare import is a plain class.
registerHooks({ resolve: (s, c, next) => (s === 'cloudflare:workers'
  ? { url: 'data:text/javascript,export class DurableObject { constructor(ctx) { this.ctx = ctx } }', shortCircuit: true }
  : next(s, c.parentURL === import.meta.url ? { ...c, parentURL: pathToFileURL(join(root, 'package.json')).href } : c)) });

const { Option, Effect } = await import('effect');
const { AsyncData } = await import('foldkit');
const { HttpClient, HttpClientRequest, HttpClientResponse, HttpClientError } = await import('effect/http');
const { emptyModel, init, update } = await load('src/main.ts');
const { Message, Phase } = await load('src/model.ts');
const { SaveNote } = await load('src/commands.ts');
const worker = await load('cloudflare/worker.ts');

let compared = 0;
const failures = [];
const check = (what, actual, expected) => {
  compared++;
  try { assert.deepEqual(actual, expected); } catch { failures.push(`${what}\n  code:  ${JSON.stringify(actual)}\n  model: ${JSON.stringify(expected)}`); }
};

// update ------------------------------------------------------------------------------
const note = (id) => ({ id, text: `text ${id}` });
const phases = { Saving: () => Phase.Saving(), Saved: () => Phase.Saved(), Failed: () => Phase.Failed({ error: 'down' }) };
const lists = {
  Loading: () => AsyncData.Loading(), Failure: () => AsyncData.Failure({ error: 'down' }),
  Success: (data) => AsyncData.Success({ data }), Refreshing: (data) => AsyncData.Refreshing({ data }), Stale: (data) => AsyncData.Stale({ data, error: 'down' }),
};
const toModel = (s) => ({
  ...emptyModel,
  draft: 'text',
  draftRequestId: s.draftKey === 'None' ? Option.none() : Option.some(s.draftKey),
  pending: Object.entries(s.phase).filter(([, p]) => p !== 'gone').map(([requestId, p]) => ({ requestId, text: note(requestId).text, phase: phases[p]() })),
  notes: lists[s.list](s.loaded.set.map(note)),
});
const ofModel = (m, keys) => ({
  draftKey: Option.getOrElse(m.draftRequestId, () => 'None'),
  phase: Object.fromEntries(keys.map((k) => { const rows = m.pending.filter((p) => p.requestId === k); return [k, rows.length === 0 ? 'gone' : rows.map((p) => p.phase._tag).join('+')]; })),
  strangers: m.pending.filter((p) => !keys.includes(p.requestId)).length,
  list: m.notes._tag,
  loaded: Option.getOrElse(AsyncData.getData(m.notes), () => []).map((n) => n.id).sort(),
});
const ofState = (s) => ({ draftKey: s.draftKey, phase: s.phase, strangers: 0, list: s.list, loaded: [...s.loaded.set].sort() });
const commandsOf = (r) => (r.commands ?? []).map((c) => (c.name === 'SaveNote' ? `SaveNote ${c.args.requestId}` : c.name)).sort();

/** What the real update is sent for a step, and the commands the model says it starts. */
const messages = {
  Minted: (s, t) => [Message.MintedRequestId({ requestId: t.draftKey }), []],
  Submit: (s) => [Message.SubmittedNote(), [`SaveNote ${s.draftKey}`, 'MintRequestId']],
  Retry: (s, t, k) => [Message.ClickedRetry({ requestId: k }), [`SaveNote ${k}`]],
  SaveSucceeded: (s, t, k) => [Message.SucceededSaveNote({ requestId: k }), []],
  SaveFailed: (s, t, k) => [Message.FailedSaveNote({ requestId: k, error: 'down' }), []],
  Tick: () => [Message.TickedRefresh(), ['FetchNotes']],
  FetchSucceeded: (s) => [Message.SucceededFetchNotes({ notes: s.answer.set.map(note) }), []],
  FetchFailed: () => [Message.FailedFetchNotes({ error: 'down' }), []],
};
const edges = readFileSync(process.env.EDGES, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const keys = Object.keys(edges[0].from.phase);
check('init starts the same commands', commandsOf(init()), ['FetchNotes', 'MintRequestId']);
check('init', ofModel(init().model, keys), ofState(edges.find((e) => e.from.minting && e.from.unminted.set.length === keys.length && e.from.list === 'Loading').from));
const seen = new Set();
const canDo = new Map();
for (const { action, from: s, to } of edges) {
  const here = JSON.stringify(ofState(s));
  if (!canDo.has(here)) canDo.set(here, { s, steps: new Set() });
  const k = keys.find((x) => s.phase[x] !== to.phase[x]);
  canDo.get(here).steps.add(action === 'Retry' ? `Retry ${k}` : action);
  if (!messages[action]) continue;
  const id = `${action} ${here} ${JSON.stringify(ofState(to))} ${action === 'FetchSucceeded' ? JSON.stringify(s.answer) : ''}`;
  if (seen.has(id)) continue;
  seen.add(id);
  const [message, commands] = messages[action](s, to, k);
  const r = update(toModel(s), message);
  check(`${action} from ${here}`, { ...ofModel(r.model, keys), commands: commandsOf(r) }, { ...ofState(to), commands: commands.sort() });
}
// A person or a timer can send these at any moment. Where the model has no such step, the code must do nothing.
for (const [here, { s, steps }] of canDo) {
  const tries = [['Submit', Message.SubmittedNote()], ['Tick', Message.TickedRefresh()], ...keys.map((k) => [`Retry ${k}`, Message.ClickedRetry({ requestId: k })])];
  for (const [step, message] of tries) {
    if (steps.has(step)) continue;
    const r = update(toModel(s), message);
    check(`${step} must do nothing from ${here}`, { ...ofModel(r.model, keys), commands: commandsOf(r) }, { ...ofState(s), commands: [] });
  }
}

// SaveNote: every post carries the one key, and only a 200 counts as saved --------------
for (const [script, expected] of [[[200], 'SucceededSaveNote'], [[500, 200], 'SucceededSaveNote'], ['x', 'FailedSaveNote'], [[400], 'FailedSaveNote'], [['lost', 200], 'SucceededSaveNote']]) {
  const bodies = [];
  const stub = HttpClient.make((request) => {
    bodies.push(JSON.parse(new TextDecoder().decode(request.body.body)));
    const answer = script === 'x' ? 'lost' : script[Math.min(bodies.length, script.length) - 1];
    return answer === 'lost'
      ? Effect.fail(new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request, cause: 'lost' }) }))
      : Effect.succeed(HttpClientResponse.fromWeb(request, new Response('{}', { status: answer })));
  });
  const client = stub.pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl('http://app.test')));
  const message = await Effect.runPromise(SaveNote({ requestId: 'k1', text: 'text' }).effect.pipe(Effect.provideService(HttpClient.HttpClient, client)));
  check(`SaveNote when the network answers ${script}`, { tag: message._tag, key: message.requestId, posted: [...new Set(bodies.map((b) => b.id))] }, { tag: expected, key: 'k1', posted: ['k1'] });
}

// The Worker: ServerStores and ServerLists ------------------------------------------------
for (const seed of new Set(edges.filter((e) => e.action === 'ServerStores').map((e) => JSON.stringify([e.from.stored, keys.find((k) => e.from.wire[k] !== e.to.wire[k]), e.to.stored])))) {
  const [before, k, after] = JSON.parse(seed);
  const db = new DatabaseSync(':memory:');
  const sql = { exec: (q, ...p) => { const rows = /^\s*SELECT/i.test(q) ? db.prepare(q).all(...p) : void db.prepare(q).run(...p); return { toArray: () => rows.map((r) => ({ ...r })) }; } };
  const server = new worker.Notes({ storage: { sql } }, {});
  const post = (id) => server.fetch(new Request('http://x/api/notes', { method: 'POST', body: JSON.stringify(note(id)) }));
  const rows = async () => { const all = await (await server.fetch(new Request('http://x/api/notes'))).json(); return Object.fromEntries(keys.map((x) => [x, all.filter((n) => n.id === x).length])); };
  for (const x of keys) for (let i = 0; i < before[x]; i++) await post(x);
  const r = await post(k).catch((e) => ({ status: e.message }));
  check(`ServerStores ${k} on ${JSON.stringify(before)}`, { status: r.status, stored: await rows() }, { status: 200, stored: after });
}

if (failures.length > 0) { console.log(`differ ${failures.length} of ${compared}. The first:\n${failures.slice(0, 2).join('\n')}`); process.exit(1); }
console.log(`compared ${compared} steps of update, SaveNote and the Worker`);
