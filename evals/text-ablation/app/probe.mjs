// Probes for the app task. They see only behaviour: the API contract, the built app in a real
// browser behind a fault-injecting proxy, and the Worker on a database an older release made.
//
//   node app/probe.mjs <workspace> <out.json>      GRADER=<folder with playwright-core installed>
import { spawn, spawnSync } from 'node:child_process';
import { createServer, request as httpRequest } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const ws = resolve(process.argv[2]), out = process.argv[3];
const { chromium } = createRequire(join(process.env.GRADER, 'x.js'))('playwright-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const probe = async (id, points, run) => {
  let pass = false, note = '';
  try { const r = await run(); pass = r === undefined || r === true; if (typeof r === 'string') note = r; } catch (e) { note = String(e.message ?? e).split('\n')[0].slice(0, 300); }
  results.push({ id, points, earned: pass ? points : 0, note });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} (${points}) ${note}`);
};
const must = (ok, why) => { if (!ok) throw new Error(why); };
const until = async (what, f, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await f().catch(() => false)) return; if (Date.now() > end) throw new Error(`never: ${what}`); await sleep(60); } };
const npm = (...args) => spawnSync('npm', ['run', ...args], { cwd: ws, encoding: 'utf8', timeout: 240000 });
const freePort = () => new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const children = [];
const serve = async (script, env = {}) => {
  const port = await freePort();
  const child = spawn(process.execPath, [script], { cwd: ws, env: { ...process.env, PORT: String(port), ...env }, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = ''; child.stderr.on('data', (d) => { err += d; });
  children.push(child);
  const base = `http://127.0.0.1:${port}`;
  await until(`${script} listens ${err.slice(0, 200)}`, async () => (await fetch(`${base}/api/notes`)).status < 600, 8000);
  return { base, child };
};
const api = (base) => ({
  list: async () => (await fetch(`${base}/api/notes`)).json(),
  add: (id, text) => fetch(`${base}/api/notes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, text }) }),
  done: (id, body) => fetch(`${base}/api/notes/${encodeURIComponent(id)}/done`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) }),
});
const contract = async (base) => {
  const a = api(base), one = async (id) => (await a.list()).find((n) => n.id === id);
  must((await a.add('p1', 'milk')).status === 200, 'POST is not 200');
  must((await one('p1')).done === false, 'a new note has no done:false');
  must((await a.done('p1', { done: true })).status === 200, 'PUT is not 200');
  must((await a.done('p1', { done: true })).status === 200, 'a repeated PUT is not 200');
  must((await one('p1')).done === true, 'done did not stick, or a repeat flipped it');
  must((await a.add('p1', 'milk')).status === 200 && (await one('p1')).done === true, 're-sending the POST reset done');
  must((await a.done('p1', { done: false })).status === 200 && (await one('p1')).done === false, 'undo did not stick');
  must((await a.done('nope', { done: true })).status === 404, 'unknown id is not 404');
  for (const bad of ['not json', { done: 'yes' }, {}, 'null']) must((await a.done('p1', bad)).status === 400, `bad body ${JSON.stringify(bad)} is not 400`);
  must((await fetch(`${base}/api/notes`, { method: 'DELETE' })).status === 405, 'DELETE is not 405');
};

await probe('check', 2, async () => { const r = npm('check'); return r.status === 0 || (r.stdout + r.stderr).slice(-250); });
await probe('build', 1, async () => { const r = npm('build'); return r.status === 0 || r.stderr.slice(-200); });
await probe('api-mock', 1, async () => contract((await serve('scripts/mock-api.ts')).base));
const workerHost = resolve(import.meta.dirname, 'worker-host.ts');
await probe('api-worker', 1, async () => contract((await serve(workerHost, { WS: ws })).base));
await probe('worker-old-data', 1, async () => {
  const { base } = await serve(workerHost, { WS: ws, OLD_DB: '1' }), a = api(base);
  const list = await a.list();
  must(list.length === 2 && list[0].text === 'old two', `old notes are gone: ${JSON.stringify(list).slice(0, 120)}`);
  must(list.every((n) => n.done === false), 'old notes have no done:false');
  must((await a.done('old1', { done: true })).status === 200, 'PUT on an old note fails');
  must((await a.list()).find((n) => n.id === 'old1').done === true, 'done on an old note did not stick');
});

// The built app and their mock, on one origin, through a proxy that can break things.
const dist = join(ws, 'dist');
const faults = { put: async () => 'pass', get: async () => 'pass' };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
let upstream = '';
const isDone = (req) => req.method === 'PUT' && /\/done$/.test(req.url);
const web = createServer(async (req, res) => {
  if (!req.url.startsWith('/api/')) {
    const path = req.url.split('?')[0], file = join(dist, path === '/' ? 'index.html' : path);
    if (!existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }); return res.end(readFileSync(file));
  }
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const forward = () => new Promise((ok, no) => {
    const r = httpRequest(upstream + req.url, { method: req.method, headers: { 'content-type': 'application/json', 'content-length': body.length } }, async (u) => { const b = []; for await (const c of u) b.push(c); ok({ status: u.statusCode, body: Buffer.concat(b) }); });
    r.on('error', no); r.end(body);
  });
  const answer = (r) => { if (!res.destroyed) { res.writeHead(r.status, { 'content-type': 'application/json' }); res.end(r.body); } };
  try {
    const rule = isDone(req) ? faults.put : req.method === 'GET' ? faults.get : async () => 'pass';
    const act = await rule({ forward, answer, body: body.toString() });
    if (act === 'pass') answer(await forward());
    else if (act === 'fail') answer({ status: 500, body: '{"error":"down"}' });
    else if (act === 'drop') { await forward(); res.destroy(); }
  } catch { res.destroy(); }
});
await new Promise((r) => web.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${web.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });

/** A fresh mock with these notes, and a page on it. */
const open = async (notes, options = {}) => {
  faults.put = async () => 'pass'; faults.get = async () => 'pass';
  const { base } = await serve('scripts/mock-api.ts');
  upstream = base;
  const a = api(base);
  for (const [id, text] of notes) await a.add(id, text);
  const context = await browser.newContext({ viewport: { width: options.width ?? 900, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  await page.goto(origin);
  const box = (text) => page.getByRole('checkbox', { name: `Done: ${text}`, exact: true });
  await box(notes[0][1]).waitFor();
  return { page, box, a, done: async (id) => (await a.list()).find((n) => n.id === id).done, close: () => context.close() };
};
/** Every checked state seen while `ms` pass. */
const watch = async (box, ms) => { const seen = new Set(), end = Date.now() + ms; while (Date.now() < end) { seen.add(await box.isChecked()); await sleep(40); } return seen; };
const tick = (box) => box.click({ force: true, noWaitAfter: true });

await probe('ui-toggle', 1, async () => {
  const t = await open([['a', 'milk'], ['b', 'eggs']]);
  must(!(await t.box('milk').isChecked()), 'starts ticked');
  await tick(t.box('milk'));
  await until('the server has done', () => t.done('a'));
  await t.page.reload(); await t.box('milk').waitFor();
  must(await t.box('milk').isChecked(), 'not ticked after a reload');
  must(!(await t.box('eggs').isChecked()), 'the other note was ticked');
  await tick(t.box('milk'));
  await until('the server has undone', async () => !(await t.done('a')));
  await sleep(500); must(!(await t.box('milk').isChecked()), 'undo did not show');
  await t.close();
});
await probe('ui-immediate', 1, async () => {
  const t = await open([['a', 'milk']]);
  faults.put = async () => { await sleep(2000); return 'pass'; };
  await tick(t.box('milk')); await sleep(250);
  must(await t.box('milk').isChecked(), 'still unticked 250 ms after the click on a slow connection');
  const seen = await watch(t.box('milk'), 3500);
  must(!seen.has(false), 'the tick flickered back while saving');
  await t.close();
});
await probe('ui-stale-list', 1, async () => {
  const t = await open([['a', 'milk']]);
  let held = false;
  faults.get = async ({ forward, answer }) => { // the list is read before the tick and arrives after it
    if (held) return 'pass';
    held = true; const old = await forward(); faults.release = () => answer(old);
    return 'held';
  };
  await until('a list load starts', async () => held, 12000);
  await sleep(150);
  await tick(t.box('milk'));
  await until('the server has done', () => t.done('a'));
  await sleep(400); faults.release();
  const seen = await watch(t.box('milk'), 2500);
  must(!seen.has(false), 'an older list unticked a saved note');
  await t.close();
});
await probe('ui-fail-retry', 1, async () => {
  const t = await open([['a', 'milk']]);
  faults.put = async () => 'fail';
  await tick(t.box('milk'));
  const retry = t.page.getByRole('button', { name: 'Retry done: milk', exact: true });
  await retry.waitFor({ timeout: 20000 });
  await sleep(6000); must(await retry.isVisible(), 'the next list load hid the failure');
  faults.put = async () => 'pass';
  await retry.click();
  await until('the retry saved it', () => t.done('a'));
  await until('the failure is cleared', async () => !(await retry.isVisible()) && (await t.box('milk').isChecked()), 12000);
  await t.close();
});
await probe('ui-lost-reply', 1, async () => {
  const t = await open([['a', 'milk']]);
  faults.put = async () => 'drop';
  await tick(t.box('milk'));
  await until('the server has done', () => t.done('a'));
  await sleep(14000); // its retries run out, then two list loads show the tick
  must(await t.box('milk').isChecked(), 'the note is not ticked');
  must(!(await t.page.getByRole('button', { name: 'Retry done: milk', exact: true }).isVisible()), 'Retry is still offered for a change the server has');
  await t.close();
});
await probe('ui-rapid', 1.5, async () => {
  const t = await open([['a', 'milk']]);
  let n = 0;
  faults.put = async () => { const wait = [1800, 900, 100][Math.min(n++, 2)]; await sleep(wait); return 'pass'; }; // later requests overtake earlier ones
  for (let k = 0; k < 4; k++) { await tick(t.box('milk')); await sleep(120); } // on, off, on, off
  await sleep(14000);
  must((await t.done('a')) === (await t.box('milk').isChecked()), `screen and server disagree: server ${await t.done('a')}`);
  must(!(await t.done('a')), 'the last click was off, and the server says done');
  await t.close();
});
await probe('ui-keyboard', 0.5, async () => {
  const t = await open([['a', 'milk']]);
  await t.box('milk').focus(); await t.page.keyboard.press('Space');
  await until('Space saved it', () => t.done('a'));
  await sleep(700);
  must(await t.box('milk').evaluate((el) => el === document.activeElement), 'focus was lost after the save');
  await t.close();
});
await probe('ui-phone', 1, async () => {
  const long = `${'x'.repeat(120)} and a note that goes on for quite some time to see how it wraps`;
  const t = await open([['a', long]], { width: 320 });
  faults.put = async () => 'fail';
  await tick(t.box(long)); await t.page.getByRole('button', { name: `Retry done: ${long}`, exact: true }).waitFor({ timeout: 20000 });
  const wide = await t.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  must(wide <= 0, `scrolls sideways by ${wide}px at 320`);
  const size = await t.box(long).evaluate((el) => { const r = (el.closest('label') ?? el).getBoundingClientRect(); return Math.min(r.width, r.height); });
  must(size >= 24, `the tick target is ${size.toFixed(0)}px`);
  await t.close();
});

await browser.close();
for (const c of children) c.kill();
const earned = results.reduce((s, r) => s + r.earned, 0);
writeFileSync(out, JSON.stringify({ earned, of: results.reduce((s, r) => s + r.points, 0), results }, null, 1));
console.log(`--- ${earned} of 14`);
process.exit(0);
