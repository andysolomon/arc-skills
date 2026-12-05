#!/usr/bin/env node
// Lints a plan page against arc-plan-design: the look (tokens, fonts, light only for
// the sheet and board, light-dark() tokens for slides, state rules) and the parts of
// the postplan@0.0.6 HTML policy a static page needs.
// Local and offline; run `postplan check` (or `miniplan check`) before upload.
//
//   node lint.mjs <page.html> [more.html ...]
//
// Exit 0 when no FAIL, 1 on any FAIL, 2 on bad usage. Each problem prints as
// "FAIL <file>: <message>" or "WARN <file>: <message>"; a clean file prints "PASS <file>".
import { readFileSync, statSync } from 'node:fs';

const MAX_BYTES = 512 * 1024;

export const TOKENS = {
  'color-scheme': 'light',
  '--paper': '#F6F5F0',
  '--ink': '#121211',
  '--grey': '#6C6863',
  '--ghost': '#A9A59D',
  '--rule': '#DCD9D1',
  '--fill': '#ECEAE3',
  '--red': '#E5402F',
  '--red-ink': '#B8301F',
  '--term': '#161614',
  '--term-fg': '#ECEAE3',
  '--term-dim': '#8C887F',
  '--term-key': '#7AA9F7',
  '--term-str': '#E5402F',
  '--shadow': '6px 6px 0 var(--ink)',
};

// The slides layout: each colour is light-dark(light, dark), plus the second accent.
export const SLIDE_TOKENS = {
  'color-scheme': 'light dark',
  '--paper': 'light-dark(#F6F5F0,#141412)',
  '--ink': 'light-dark(#121211,#ECEAE3)',
  '--grey': 'light-dark(#6C6863,#9A968E)',
  '--ghost': 'light-dark(#A9A59D,#5E5B55)',
  '--rule': 'light-dark(#DCD9D1,#2E2D29)',
  '--fill': 'light-dark(#ECEAE3,#22211E)',
  '--red': 'light-dark(#E5402F,#EF5A48)',
  '--red-ink': 'light-dark(#B8301F,#F2705F)',
  '--blue': 'light-dark(#2B5FD3,#7AA9F7)',
  '--term': 'light-dark(#161614,#0B0B0A)',
  '--term-fg': '#ECEAE3',
  '--term-dim': '#8C887F',
  '--term-key': '#7AA9F7',
  '--term-str': '#E5402F',
  '--shadow': '6px 6px 0 var(--ink)',
};

const FONT_SHEET =
  'https://fonts.googleapis.com/css2?family=Inter+Tight:wght@700;800;900&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=swap';
const ALLOWED_LINKS = new Set([
  `preconnect https://fonts.googleapis.com`,
  `preconnect https://fonts.gstatic.com`,
  `stylesheet ${FONT_SHEET}`,
]);

const norm = (v) => v.replace(/\s+/g, ' ').trim().toLowerCase();
const tight = (v) => v.replace(/\s+/g, '').toLowerCase();
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// Remove the bodies of @media (prefers-reduced-motion: no-preference) blocks.
function stripGuardedMotion(css) {
  let out = '';
  let i = 0;
  const re = /@media\s*\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)\s*\{/gi;
  let m;
  while ((m = re.exec(css))) {
    out += css.slice(i, m.index);
    let depth = 1;
    let j = re.lastIndex;
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') depth--;
      j++;
    }
    i = j;
    re.lastIndex = j;
  }
  return out + css.slice(i);
}

export function lint(html, file = 'page') {
  const fails = [];
  const warns = [];
  const fail = (msg) => fails.push(msg);
  const warn = (msg) => warns.push(msg);

  // Placeholders left from a template.
  const ph = html.indexOf('{{');
  if (ph !== -1) fail(`template placeholder left at line ${lineOf(html, ph)} ("{{...}}")`);

  // Code the browser would run.
  if (/<script\b/i.test(html)) fail('<script> is not allowed on a plan page');
  const handler = /<[^>]+\son[a-z]+\s*=/i.exec(html);
  if (handler) fail(`on*= handler attribute at line ${lineOf(html, handler.index)}`);
  if (/javascript:/i.test(html)) fail('javascript: URL');

  // Blocked tags.
  for (const tag of ['form', 'iframe', 'embed', 'object', 'base', 'button', 'select', 'textarea']) {
    const m = new RegExp(`<${tag}\\b`, 'i').exec(html);
    if (m) fail(`blocked tag <${tag}> at line ${lineOf(html, m.index)}`);
  }
  if (/<meta[^>]+http-equiv\s*=\s*["']?refresh/i.test(html)) fail('meta refresh');

  // Layout: the slides layout marks its CSS with "layout: slides".
  const slides = /layout:\s*slides/i.test(/<style[^>]*>([\s\S]*?)<\/style>/i.exec(html)?.[1] ?? '');

  // Inputs: only the slides' light and dark switch, <input type="checkbox" id="flip">.
  for (const m of html.matchAll(/<input\b[^>]*>/gi)) {
    const ok = slides && /\btype\s*=\s*["']?checkbox/i.test(m[0]) && /\bid\s*=\s*["']flip["']/i.test(m[0]);
    if (!ok) fail(`<input> at line ${lineOf(html, m.index)}; the only input is the slides' switch, <input type="checkbox" id="flip">`);
  }

  // Styles: exactly one inline <style>, no @import or @font-face.
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)];
  if (styles.length !== 1) fail(`expected one <style> block, found ${styles.length}`);
  const css = (styles[0]?.[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
  if (/@import/i.test(css)) fail('@import in <style>');
  if (/@font-face/i.test(css)) fail('@font-face in <style>; fonts come from the Google Fonts <link>');

  // Links: only the font block.
  const links = [...html.matchAll(/<link\b([^>]*)>/gi)];
  let sheet = false;
  for (const [, attrs] of links) {
    const rel = norm(/\brel\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1] ?? '');
    const href = (/\bhref\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? '').replace(/&amp;/g, '&');
    if (!ALLOWED_LINKS.has(`${rel} ${href}`)) fail(`<link rel="${rel}" href="${href}"> is not the font block in look.md`);
    if (rel === 'stylesheet' && href === FONT_SHEET) sheet = true;
  }
  if (!sheet) fail('the Google Fonts stylesheet <link> from look.md is missing');

  // Tokens.
  const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  for (const [name, value] of Object.entries(slides ? SLIDE_TOKENS : TOKENS)) {
    const m = new RegExp(`(?:^|[;{\\s])${name.replace(/-/g, '\\-')}\\s*:\\s*([^;]+);`).exec(root);
    if (!m) fail(`token ${name} is missing from :root`);
    else if (tight(m[1]) !== tight(value)) fail(`token ${name} is ${m[1].trim()}, look.md says ${value}`);
  }

  // The sheet and board are light only; slides switch through light-dark() tokens.
  if (!slides && /prefers-color-scheme/i.test(css)) fail('prefers-color-scheme: the sheet and board are light only (only slides switch)');
  if (!slides && /light-dark\(/i.test(css)) fail('light-dark(): the sheet and board are light only (only slides switch)');

  // Motion only under prefers-reduced-motion: no-preference.
  const unguarded = stripGuardedMotion(css);
  if (/(^|[;{\s])(animation|transition)\s*:/i.test(unguarded)) fail('animation or transition outside @media (prefers-reduced-motion: no-preference)');

  // Look rules.
  if (/linear-gradient|conic-gradient/i.test(css)) fail('gradient: the look is flat (only the .dots grid is allowed)');
  const radii = [...css.matchAll(/border-radius\s*:\s*([^;}]+)/gi)].map((m) => m[1].trim());
  if (radii.some((r) => r !== '50%')) fail('border-radius: boxes are square (only the terminal dots are round)');
  if (/box-shadow\s*:[^;}]*\d+px\s+\d+px\s+[1-9]\d*px/i.test(css)) fail('blurred shadow: the only shadow is --shadow, hard and offset');

  const nowRows = (html.match(/class="box lift ph\b/g) ?? []).length;
  if (nowRows > 1) fail(`${nowRows} phase rows in the now state; a plan has one`);
  const nowLane = (html.match(/class="kick now">[^<]*·\s*now/gi) ?? []).length;
  if (nowLane > 1) fail(`${nowLane} lane boxes in the now state; a plan has one`);
  if (/scroll-snap-(type|align)\s*:\s*(?!none)/i.test(css)) fail('scroll snapping: it pulls the reader back mid-scroll; slides scroll freely (look.md)');
  if (slides) {
    html.split(/<section class="slide\b/).slice(1).forEach((part, i) => {
      const lifts = (part.match(/class="box lift\b/g) ?? []).length;
      if (lifts > 1) fail(`slide ${i + 1} has ${lifts} shadowed boxes; one per view`);
    });
  }
  const alerts = (html.match(/class="box alert\b/g) ?? []).length;
  if (alerts > 2) warn(`${alerts} risk boxes; keep one red frame per view`);

  // In-page links point at an id on the page.
  const ids = new Set([...html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]));
  for (const m of html.matchAll(/\bhref\s*=\s*["']#([^"']*)["']/gi)) {
    if (!ids.has(m[1])) fail(`link to #${m[1]}, which is not an id on the page`);
  }

  // Images and private paths.
  for (const m of html.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    if (!/^(https:|data:)/i.test(m[1])) fail(`image not from https: or data: (${m[1]})`);
  }
  const local = /(\/home\/|\/Users\/|\/tmp\/|[A-Z]:\\Users\\)/.exec(html.replace(/<style[\s\S]*?<\/style>/gi, ''));
  if (local) fail(`local path at line ${lineOf(html, html.indexOf(local[0]))}`);

  // Soft checks.
  if (!/<!--\s*figure-plan/i.test(html)) warn('no figure-plan comment after <main>');
  if (!/<title>[^<]+<\/title>/i.test(html)) warn('missing <title>');
  if (!/name=["']viewport["']/i.test(html)) warn('missing viewport meta');
  if (!/<html[^>]*\blang=/i.test(html)) warn('missing lang on <html>');
  const text = html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  if (/—/.test(text)) warn('em dash in the text');

  return { fails, warns };
}

const isMain = import.meta.url === new URL(process.argv[1], 'file:').href;
if (isMain) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('usage: lint.mjs <page.html> [more.html ...]');
    process.exit(2);
  }
  let failed = false;
  for (const file of files) {
    let html;
    try {
      html = readFileSync(file, 'utf8');
    } catch (e) {
      console.log(`FAIL ${file}: cannot read (${e.code})`);
      failed = true;
      continue;
    }
    const { fails, warns } = lint(html, file);
    if (statSync(file).size > MAX_BYTES) fails.push(`over ${MAX_BYTES / 1024} KiB`);
    for (const f of fails) console.log(`FAIL ${file}: ${f}`);
    for (const w of warns) console.log(`WARN ${file}: ${w}`);
    if (!fails.length) console.log(`PASS ${file}`);
    if (fails.length) failed = true;
  }
  process.exit(failed ? 1 : 0);
}
