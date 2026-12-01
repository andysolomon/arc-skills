#!/usr/bin/env node
// Checks that copies of the design tokens match arc-design/tokens.css.
//
//   node check-tokens.mjs                 check the known copies in this repo
//   node check-tokens.mjs <file> [...]    check these files (.css, .html, or the film design.md)
//
// A copy may wrap a value in a host fallback, var(--host-name, VALUE): the VALUE is what
// is compared. A copy may define extra tokens. It may not change a shared one. A .css copy
// may not drop one either; an .html page may omit tokens it has no use for (a page has no
// buttons, so no --on-hi).
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const SOURCE = join(here, '..', 'tokens.css');
const KNOWN = [
  'arc-web-production/template/src/tokens.css',
  'arc-html-response/template.html',
  'arc-design/film/design.md',
];

const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const unwrap = (value) => {
  let v = value.trim();
  for (;;) {
    const m = /^var\(\s*--[\w-]+\s*,([\s\S]*)\)$/.exec(v);
    if (!m) return v.replace(/\s+/g, '');
    v = m[1].trim();
  }
};
const decls = (block) => {
  const out = new Map();
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(m[1], unwrap(m[2]));
  return out;
};
// dark = declarations outside the light media block; light = declarations inside it
const parse = (text) => {
  const css = strip(/<style[^>]*>([\s\S]*?)<\/style>/i.exec(text)?.[1] ?? text);
  const start = css.search(/@media\s*\(\s*prefers-color-scheme\s*:\s*light\s*\)/);
  if (start < 0) return { dark: decls(css), light: new Map() };
  let depth = 0, end = css.indexOf('{', start);
  for (let i = end; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) { end = i; break; }
  }
  return { dark: decls(css.slice(0, start) + css.slice(end + 1)), light: decls(css.slice(start, end + 1)) };
};

// film/design.md repeats the dark token values for HyperFrames. Colours are the frontmatter
// keys, the typefaces are the first family of --sans and --mono, and the motion section
// repeats --ease and --t-enter. --link is left out on purpose: a film has no links.
const firstFamily = (stack) => stack.split(',')[0].replace(/"/g, '').trim();
const filmProblems = (text, source) => {
  const problems = [];
  const want = (token) => source.dark.get(token);
  const colors = new Map();
  const head = text.split(/^typography:/m)[0] ?? '';
  for (const m of head.matchAll(/^  ([a-z0-9-]+):\s*"([^"]*)"/gm)) colors.set(m[1], m[2].replace(/\s+/g, ''));
  const map = {
    bg: '--bg', fg: '--fg', dim: '--dim', line: '--line', surface: '--surface',
    hi: '--hi', 'on-hi': '--on-hi', ok: '--ok', bad: '--bad', warn: '--warn',
    c1: '--c1', c2: '--c2', c3: '--c3', c4: '--c4',
  };
  for (const [key, token] of Object.entries(map)) {
    const got = colors.get(key);
    const expected = want(token);
    if (expected === undefined) problems.push(`source has no dark ${token}`);
    else if (got === undefined) problems.push(`dark ${token} (${key}) is missing`);
    else if (got !== expected) problems.push(`dark ${token} (${key}) is ${got}, expected ${expected}`);
  }
  const sans = /sans:\s*\{[^}]*fontFamily:\s*"([^"]+)"/.exec(text);
  const mono = /mono:\s*\{[^}]*fontFamily:\s*"([^"]+)"/.exec(text);
  // unwrap() drops spaces, so "Geist Mono" and the token's first family compare without them.
  const compact = (value) => value.replace(/\s+/g, '');
  const sansWant = firstFamily(want('--sans') ?? '');
  const monoWant = firstFamily(want('--mono') ?? '');
  if (!sans || compact(sans[1]) !== compact(sansWant)) problems.push(`sans fontFamily is ${sans?.[1] ?? 'missing'}, expected ${sansWant}`);
  if (!mono || compact(mono[1]) !== compact(monoWant)) problems.push(`mono fontFamily is ${mono?.[1] ?? 'missing'}, expected ${monoWant}`);
  const ease = want('--ease');
  if (!ease || !text.includes(ease)) problems.push(`--ease ${ease ?? ''} is not repeated in the file`);
  const bezier = /^cubic-bezier\(([^)]+)\)$/.exec(ease ?? '');
  if (bezier) {
    const nums = bezier[1].split(',').map((n) => String(Number(n))).join(',');
    if (!text.includes(nums)) problems.push(`CustomEase numbers ${nums} from --ease are missing`);
  }
  const enter = /^([\d.]+)ms$/.exec(want('--t-enter') ?? '');
  if (!enter) problems.push('--t-enter is not a millisecond value');
  else {
    const seconds = String(Number(enter[1]) / 1000);
    const phrase = `${seconds} seconds`;
    if (!text.includes(phrase)) problems.push(`entrance should say "${phrase}" to match --t-enter ${want('--t-enter')}`);
  }
  return problems;
};

if (process.argv.slice(2).some((a) => a === '--help' || a === '-h')) {
  console.log('usage: node check-tokens.mjs [file.css|file.html|film/design.md ...]   with no file, checks the known copies in this repo');
  process.exit(0);
}
const source = parse(readFileSync(SOURCE, 'utf8'));
const files = process.argv.slice(2).length > 0 ? process.argv.slice(2) : KNOWN.map((f) => join(repo, f));
let failed = 0;
for (const file of files) {
  const rel = relative(repo, file);
  const name = rel === '' || rel.startsWith('..') ? file : rel;
  if (!existsSync(file)) { console.log(`FAIL ${name}: file not found`); failed++; continue; }
  if (/\.md$/i.test(file)) {
    const problems = filmProblems(readFileSync(file, 'utf8'), source);
    if (problems.length > 0) { failed++; console.log(`FAIL ${name}`); for (const p of problems) console.log(`  ${p}`); }
    else console.log(`PASS ${name}`);
    continue;
  }
  const copy = parse(readFileSync(file, 'utf8'));
  const partial = /\.html?$/i.test(file);
  const problems = [];
  for (const mode of ['dark', 'light']) {
    for (const [token, want] of source[mode]) {
      const got = copy[mode].get(token);
      if (got === undefined) { if (!partial) problems.push(`${mode} ${token} is missing`); }
      else if (got !== want) problems.push(`${mode} ${token} is ${got}, expected ${want}`);
    }
  }
  if (problems.length > 0) { failed++; console.log(`FAIL ${name}`); for (const p of problems) console.log(`  ${p}`); }
  else console.log(`PASS ${name}`);
}
process.exit(failed > 0 ? 1 : 0);
