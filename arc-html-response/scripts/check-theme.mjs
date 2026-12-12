#!/usr/bin/env node
// Checks a themed page's tokens against its theme file (themes.md).
//
//   node check-theme.mjs <file.html> [...]
//
// A themed page names its theme on the first line of its token block:
// `/* theme: paper. ... */`. Its :root block must then declare every token in
// themes/<name>.css with the same value. It may add tokens of its own. A page with
// no theme marker is on the default theme: check it with arc-design's check-tokens.mjs.
import { readFileSync, realpathSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const THEMES = join(here, '..', 'themes');

const compact = (v) => v.trim().replace(/\s+/g, '').replace(/"/g, "'");
// The declarations of the first :root{...} block after `marker` (comments kept out).
export const tokensAfter = (css, marker) => {
  const at = css.search(marker);
  if (at < 0) return null;
  const open = css.slice(at).search(/:root\s*\{/);
  if (open < 0) return null;
  const start = css.indexOf('{', at + open);
  const end = css.indexOf('}', start);
  const body = css.slice(start + 1, end).replace(/\/\*[\s\S]*?\*\//g, '');
  const out = new Map();
  for (const m of body.matchAll(/(--[\w-]+|color-scheme)\s*:\s*([^;]+);/g)) out.set(m[1], compact(m[2]));
  return out;
};
export const themeName = (css) => /\/\*\s*theme:\s*([a-z][a-z0-9-]*)/.exec(css)?.[1] ?? null;
export const themeTokens = (name) => {
  const file = join(THEMES, `${name}.css`);
  if (!existsSync(file)) return null;
  return tokensAfter(readFileSync(file, 'utf8'), /\/\*\s*theme:/);
};

const main = () => {
  const files = process.argv.slice(2);
  if (files.length === 0 || files.some((a) => a === '--help' || a === '-h')) {
    console.log('usage: node check-theme.mjs <file.html> [...]   checks a themed page against themes/<name>.css');
    process.exit(files.length === 0 ? 2 : 0);
  }
  let failed = 0;
  for (const file of files) {
    if (!existsSync(file)) { console.log(`FAIL ${file}: file not found`); failed++; continue; }
    const html = readFileSync(file, 'utf8');
    const css = /<style[^>]*>([\s\S]*?)<\/style>/i.exec(html)?.[1] ?? '';
    const name = themeName(css);
    if (!name) { console.log(`FAIL ${file}: no /* theme: <name> */ marker; a default-theme page is checked with arc-design's check-tokens.mjs`); failed++; continue; }
    const want = themeTokens(name);
    if (!want) { console.log(`FAIL ${file}: theme "${name}" has no themes/${name}.css`); failed++; continue; }
    const got = tokensAfter(css, /\/\*\s*theme:/) ?? new Map();
    const problems = [];
    for (const [token, value] of want) {
      if (!got.has(token)) problems.push(`${token} is missing`);
      else if (got.get(token) !== value) problems.push(`${token} is ${got.get(token)}, expected ${value}`);
    }
    if (!/\/\*\s*theme rules:/.test(css)) problems.push(`the theme rules block from themes/${name}.css is missing`);
    if (problems.length) { failed++; console.log(`FAIL ${file} (theme: ${name})`); for (const p of problems) console.log(`  ${p}`); }
    else console.log(`PASS ${file} (theme: ${name})`);
  }
  process.exit(failed ? 1 : 0);
};

// Skills are installed as symlinks: node resolves import.meta.url but not argv[1], so compare real paths.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) main();
