#!/usr/bin/env node
// Opens a page in headless Chromium and checks what the static lint can't see: at 320, 390
// and 728 px, in light and dark, with every entrance finished.
//
//   node check-layout.mjs <page.html> [--shots <dir>]
//
// FAIL  the page scrolls sideways; a kit class is used without its CSS from components.html;
//       text is cut off by its own box; HTML text on a solid
//       background is under 4.5:1 (3:1 when large); text renders under 9 px; a page error.
// note  a diagram is wider than a phone, so its reader has to scroll it sideways.
// --shots writes <width>-<scheme>.png, full page, for you to look at.
// Uses CHROME_PATH, else chromium or google-chrome on PATH. With no browser it prints
// NOT_RUN and exits 3. No packages: it speaks the DevTools protocol over Node's WebSocket.
// Exits 0 on pass, 1 on FAIL, 2 on bad usage.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const i = args.indexOf('--shots');
const shots = i >= 0 ? args.splice(i, 2)[1] : undefined;
if (args.length !== 1 || !existsSync(args[0])) { console.error('usage: check-layout.mjs <page.html> [--shots <dir>]'); process.exit(2); }
const which = (name) => { try { return execFileSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).trim(); } catch { return ''; } };
const chrome = process.env.CHROME_PATH || ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable'].map(which).find(Boolean);
if (!chrome) { console.log('NOT_RUN layout: no Chromium or Chrome; set CHROME_PATH'); process.exit(3); }

// The classes the kit styles, so a block pasted without its CSS is caught.
const kitFile = join(dirname(fileURLToPath(import.meta.url)), '..', 'components.html');
const kit = existsSync(kitFile) ? [...new Set([...readFileSync(kitFile, 'utf8').split('</style>')[0].replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.([a-z][\w-]*)(?=[^{}]*\{)/g)].map((m) => m[1]))] : [];

/** Runs in the page. Returns the problems it can measure there. */
const measure = (kit) => {
  const out = [];
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n');
  const bare = kit.filter((c) => document.querySelector(`body .${c}`) && !new RegExp(`\\.${c}(?![\\w-])`).test(css));
  if (bare.length) out.push(`no CSS on the page for ${bare.map((c) => `.${c}`).join(', ')}: copy the block's CSS from components.html`);
  for (const w of document.querySelectorAll('.dd-wrap')) if (innerWidth < 400 && w.scrollWidth > w.clientWidth + 1) out.push('note: a diagram is wider than a phone; draw it top to bottom as .dd.tall if it can fold');
  const name = (el) => `<${el.tagName.toLowerCase()}${el.classList?.length ? `.${[...el.classList].join('.')}` : ''}> "${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  const wide = document.documentElement.scrollWidth - innerWidth;
  if (wide > 0) {
    const inScroller = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true; return false; };
    const over = (e) => e.getBoundingClientRect().right > innerWidth + 1;
    // Where each overflow starts: an element over the edge inside a parent that isn't.
    const from = [...document.body.querySelectorAll('*')].filter((e) => over(e) && !over(e.parentElement) && !inScroller(e));
    out.push(`scrolls sideways by ${wide}px${from.length ? `, from ${from.slice(0, 4).map(name).join(', ')}` : ''}`);
  }
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (a, b) => [0, 1, 2].map((k) => a[k] * a[3] + b[k] * (1 - a[3])).concat(1);
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ground = (el) => { // the solid colour behind el, or null when an image, a gradient or opacity makes it unknown
    const stack = [];
    for (let p = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.backgroundImage !== 'none' || Number(s.opacity) < 1) return null;
      const c = rgba(s.backgroundColor);
      stack.push(c);
      if (c[3] === 1) break;
    }
    return stack.reverse().reduce((b, c) => over(c, b), matchMedia('(prefers-color-scheme: dark)').matches ? [0, 0, 0, 1] : [255, 255, 255, 1]);
  };
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement;
    if (!walker.currentNode.data.trim() || seen.has(el) || el.closest('style,script,title,desc,[aria-hidden="true"]')) continue;
    seen.add(el);
    const s = getComputedStyle(el), box = el.getBoundingClientRect();
    if (s.visibility !== 'visible' || box.width < 2 || box.height < 2) continue;
    const svg = el.ownerSVGElement;
    const size = parseFloat(s.fontSize) * (svg ? Math.hypot(el.getScreenCTM().a, el.getScreenCTM().b) : 1);
    if (size < 9) out.push(`text renders at ${size.toFixed(1)}px: ${name(el)}`);
    if (svg) continue;
    if (s.overflowX !== 'visible' && s.overflowX !== 'auto' && s.overflowX !== 'scroll' && el.scrollWidth > el.clientWidth + 1) out.push(`text is cut off: ${name(el)}`);
    const back = ground(el);
    if (!back) continue;
    const fore = over(rgba(s.color), back), [hi, lo] = [lum(fore), lum(back)].sort((a, b) => b - a), ratio = (hi + 0.05) / (lo + 0.05);
    const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5) - 0.01) out.push(`contrast ${ratio.toFixed(2)}:1: ${name(el)}`);
  }
  return out;
};

const profile = mkdtempSync(join(tmpdir(), 'check-layout-'));
const browser = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const bye = async (code) => {
  const gone = new Promise((r) => browser.once('exit', r));
  browser.kill();
  await Promise.race([gone, new Promise((r) => setTimeout(r, 3000))]);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  process.exit(code);
};
const endpoint = await new Promise((ok, no) => {
  let text = '';
  browser.stderr.on('data', (d) => { text += d; const m = /DevTools listening on (ws:\S+)/.exec(text); if (m) ok(m[1]); });
  browser.once('error', no);
  browser.once('exit', () => no(new Error(`the browser exited: ${text.slice(-300)}`)));
}).catch((e) => { console.log(`NOT_RUN layout: ${e.message}`); rmSync(profile, { recursive: true, force: true }); process.exit(3); });
const ws = new WebSocket(endpoint);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const waiting = new Map(), events = [];
ws.addEventListener('message', ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) { const { ok, no } = waiting.get(m.id); waiting.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); } else events.push(m);
});
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

const problems = new Map(); // problem -> the views it shows in
try {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const tab = (method, params) => send(method, params, sessionId);
  await tab('Page.enable'); await tab('Runtime.enable');
  if (shots) mkdirSync(shots, { recursive: true });
  for (const scheme of ['dark', 'light']) for (const width of [320, 390, 728]) {
    events.length = 0;
    await tab('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await tab('Page.navigate', { url: pathToFileURL(resolve(args[0])).href });
    for (let n = 0; n < 200 && !events.some((e) => e.method === 'Page.loadEventFired'); n++) await new Promise((r) => setTimeout(r, 50));
    const settle = `document.fonts.ready.then(() => { for (const a of document.getAnimations()) { try { a.finish() } catch { a.cancel() } } return (${measure})(${JSON.stringify(kit)}) })`;
    const { result, exceptionDetails } = await tab('Runtime.evaluate', { expression: settle, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    const thrown = events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => `page error: ${e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text}`);
    for (const p of new Set([...result.value, ...thrown])) problems.set(p, [...(problems.get(p) ?? []), `${width} ${scheme}`]);
    if (shots) {
      const { data } = await tab('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      writeFileSync(join(shots, `${width}-${scheme}.png`), Buffer.from(data, 'base64'));
    }
  }
} catch (e) { console.log(`FAIL layout: ${e.message}`); await bye(1); }
for (const p of [...problems.keys()].filter((p) => p.startsWith('note: '))) { console.log(p); problems.delete(p); }
if (problems.size) { console.log('FAIL layout'); for (const [p, at] of problems) console.log(`  ${p} (${at.join(', ')})`); await bye(1); }
console.log('ok  layout: 320, 390 and 728 px, light and dark');
await bye(0);
