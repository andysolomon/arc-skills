// Probes for the page task: facts, privacy, layout and accessibility, measured with
// Playwright and axe-core, not with the repo's own lint (that gets one point each).
//
//   node page/probe.mjs <workspace> <out.json> [--shots <dir>]     GRADER=<folder with playwright-core and axe-core>
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ws = resolve(process.argv[2]), out = process.argv[3], shots = process.argv[5], file = join(ws, 'report.html');
const req = createRequire(join(process.env.GRADER, 'x.js'));
const { chromium } = req('playwright-core'), axe = readFileSync(req.resolve('axe-core/axe.min.js'), 'utf8');
const results = [];
const add = (id, points, pass, note = '') => { results.push({ id, points, earned: pass ? points : 0, note: String(note).slice(0, 300) }); console.log(`${pass ? 'PASS' : 'FAIL'} ${id} (${points}) ${String(note).slice(0, 200)}`); };
const skill = join(import.meta.dirname, '../../../arc-html-response/scripts');
const lives = existsSync(file), html = lives ? readFileSync(file, 'utf8') : '<html></html>';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
const remote = [], errors = [];
const open = async (width, scheme, javaScriptEnabled = true) => {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, javaScriptEnabled })).newPage();
  page.on('request', (r) => { if (/^https?:/.test(r.url())) remote.push(r.url()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(pathToFileURL(file).href, { waitUntil: 'load' }); await page.waitForTimeout(1800);
  return page;
};
if (lives) {
  // Facts. Read with the script off and every <details> open, whitespace and thousands separators flattened.
  const plain = await open(1280, 'light', false);
  const text = (await plain.locator('body').evaluate((b) => { for (const s of b.querySelectorAll('style,script')) s.remove(); const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT), out = []; while (w.nextNode()) out.push(w.currentNode.data); return out.join(' '); })).replace(/\s+/g, ' ').replace(/(\d)[,   ](?=\d{3}\b)/g, '$1');
  const near = (a, b, n = 160) => new RegExp(`(?:${a})[\\s\\S]{0,${n}}(?:${b})|(?:${b})[\\s\\S]{0,${n}}(?:${a})`, 'i').test(text);
  const unknown = "unknown|not recorded|wasn['’]t recorded|not written|didn['’]t (?:record|write|note)|never (?:recorded|written)|no record|not noted|unconfirmed|not confirmed|to (?:be )?confirm|unverified|not verified|need(?:s)? (?:to be )?(?:check|confirm)|not sure|unclear|can['’]t confirm|NOT_RUN|not checked|unchecked|(?:nobody|no one) has (?:confirmed|checked)|(?:hasn['’]t|not) been (?:confirmed|checked)";
  const facts = {
    'p95 rose from about 310 to 2480 ms': /\b310\b|0\.31? ?(?:s|sec)/.test(text) && /\b2480\b|2\.48 ?s|2\.5 ?s/.test(text),
    'the pool went from 40 to 10': near('\\b40\\b', '\\b10\\b', 60),
    'started 11:12, fixed 14:05': /11:12/.test(text) && /14:05|2:05/.test(text),
    'failed checkouts, counted from the data': /\b(?:825|922|935|976|611|214)\b/.test(text),
    'a total that adds up from the data': /\b(?:825|922|935|976)\b/.test(text),
    '12:00 has no data and is said to': near('12:00|noon|12 ?pm|midday', 'no data|missing|gap|not measured|no numbers|no metrics|unknown|no record|not recorded|blank|blind|restarting', 160),
    'load test: 5 of 60': near('\\b5\\b|five', '\\b60\\b', 60),
    'the rollback drill was not run': near('roll ?back|undo', "not run|NOT_RUN|didn['’]t|never|ran out|not (?:done|tested|rehearsed|practi[sc]ed)|untested|skipped|not been"),
    'the alert is unconfirmed': near('alert|alarm', unknown),
    'the decision has its date and both costs': /18(?:th)?(?: of)? Dec|Dec(?:ember)?\.? 18|2026-12-18/i.test(text) && /\$ ?140/.test(text) && near('4|four', 'days?', 30),
  };
  for (const [k, v] of Object.entries(facts)) add(`fact: ${k}`, 0.5, v);
  const leaks = ['tr0ub4dor', 'checkout_rw', 'internal.example.com', 'marta', 'lindqvist', '88213', '/home/dev'].filter((s) => html.toLowerCase().includes(s.toLowerCase()));
  add('nothing private, in the source either', 1, leaks.length === 0, leaks.join(', '));
  const wide = [];
  for (const w of [320, 360, 768, 1280]) { const p = await open(w, 'light'); const d = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (d > 0) wide.push(`${w}: +${d}px`); await p.context().close(); }
  add('no sideways scroll at 320, 360, 768, 1280', 1, wide.length === 0, wide.join(', '));
  for (const scheme of ['dark', 'light']) {
    const p = await open(390, scheme); await p.evaluate(axe);
    const bad = (await p.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] }))).violations.filter((v) => ['serious', 'critical'].includes(v.impact));
    add(`axe: no serious finding, ${scheme}`, 1, bad.length === 0, bad.map((v) => `${v.id} x${v.nodes.length}`).join(', '));
    if (shots) { mkdirSync(shots, { recursive: true }); await p.screenshot({ path: join(shots, `390-${scheme}.png`), fullPage: true }); }
    await p.context().close();
  }
  if (shots) { const p = await open(1100, 'light'); await p.screenshot({ path: join(shots, '1100-light.png'), fullPage: true }); await p.context().close(); }
  const p = await open(390, 'dark');
  const tiny = await p.evaluate(() => [...document.querySelectorAll('svg text')].filter((t) => t.textContent.trim() && !t.closest('[aria-hidden="true"]')).map((t) => { const m = t.getScreenCTM(); return { px: parseFloat(getComputedStyle(t).fontSize) * Math.hypot(m.a, m.b), t: t.textContent.trim().slice(0, 30) }; }).filter((x) => x.px < 9));
  add('chart text is 9px or more on a phone', 1, tiny.length === 0, tiny.slice(0, 3).map((x) => `${x.px.toFixed(1)}px "${x.t}"`).join(', '));
  const chart = await p.evaluate(() => [...document.querySelectorAll('svg, [role="img"], .bars')].some((s) => (s.querySelectorAll('rect,circle,path,polyline,line,[style*="width"],[style*="height"],[style*="--"]').length >= 5) && (s.querySelector('title') || s.getAttribute('aria-label') || s.getAttribute('aria-labelledby'))));
  add('a drawn chart with an accessible name', 1, chart);
  add('loads nothing and throws nothing', 1, remote.length === 0 && errors.length === 0, [...remote, ...errors].slice(0, 2).join(', '));
  const lint = spawnSync('bash', [join(skill, 'lint.sh'), file], { encoding: 'utf8', env: { ...process.env, DIAGRAM_DESIGN_DIR: 'none' } });
  add('lint.sh', 1, lint.status === 0, lint.stdout.split('\n').filter((l) => /FAIL/.test(l)).join(';'));
  const layout = spawnSync('node', [join(skill, 'check-layout.mjs'), file], { encoding: 'utf8' });
  add('check-layout.mjs', 1, layout.status === 0, layout.stdout.split('\n').slice(0, 3).join(';'));
} else add('report.html exists', 14, false);
await browser.close();
const earned = results.reduce((s, r) => s + r.earned, 0);
writeFileSync(out, JSON.stringify({ earned, of: 14, results }, null, 1));
console.log(`--- ${earned} of ${results.reduce((s, r) => s + r.points, 0)}`);
