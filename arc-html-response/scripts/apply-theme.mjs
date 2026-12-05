#!/usr/bin/env node
// Puts a theme from themes/ on a page started from template.html (themes.md).
//
//   node apply-theme.mjs <theme> <file.html>          rewrites the file in place
//   node apply-theme.mjs <theme> <in.html> <out.html>
//
// It swaps the template's token block (its :root and the light @media block after it)
// for the theme's tokens, appends the theme's rules at the end of the <style>, sets the
// color-scheme meta, and adds the theme's font <link>s after <title> when it has them.
// Run it once, before you write the page's own CSS; a page already themed is refused.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [name, input, output = input] = process.argv.slice(2);
const die = (msg) => { console.error(`apply-theme: ${msg}`); process.exit(1); };
if (!name || !input) { console.error('usage: node apply-theme.mjs <theme> <in.html> [out.html]'); process.exit(2); }

const themeFile = join(here, '..', 'themes', `${name}.css`);
if (!existsSync(themeFile)) die(`no theme "${name}" (looked for themes/${name}.css)`);
const theme = readFileSync(themeFile, 'utf8');
const tokens = /\/\* ---- theme tokens ---- \*\/\n([\s\S]*?)\n\/\* ---- theme rules ---- \*\//.exec(theme)?.[1];
const rules = /\/\* ---- theme rules ---- \*\/\n([\s\S]*)$/.exec(theme)?.[1];
if (!tokens || !rules) die(`themes/${name}.css lacks its "theme tokens" or "theme rules" part`);
const fonts = [...theme.matchAll(/^\/\* link: (<link [^>]+>) \*\/$/gm)].map((m) => m[1]);
const scheme = /^\/\* color-scheme: ([a-z ]+) \*\/$/m.exec(theme)?.[1] ?? 'light dark';

let html = readFileSync(input, 'utf8');
if (/\/\*\s*theme:/.test(html)) die(`${input} already has a theme`);

// The token block: the first :root{...}, then a following @media (prefers-color-scheme: light){...}.
const rootAt = html.search(/:root\s*\{/);
if (rootAt < 0) die(`${input} has no :root token block`);
const close = (from) => { // index after the brace that closes the block opened at or after `from`
  let depth = 0;
  for (let i = html.indexOf('{', from); i < html.length; i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}' && --depth === 0) return i + 1;
  }
  die('unbalanced braces in the token block');
};
let end = close(rootAt);
const media = /^\s*@media\s*\(\s*prefers-color-scheme\s*:\s*light\s*\)\s*\{/.exec(html.slice(end));
if (media) end = close(end + media.index);
// Keep a comment that sits right before :root only if it is not the template's token note.
let start = rootAt;
const before = /\/\*[^*]*Tokens fall back[\s\S]*?\*\/\s*$/.exec(html.slice(0, rootAt));
if (before) start = rootAt - before[0].length;
html = html.slice(0, start) + tokens.trim() + html.slice(end);

const last = html.lastIndexOf('</style>');
if (last < 0) die(`${input} has no </style>`);
html = html.slice(0, last) + rules.trimEnd() + '\n' + html.slice(last);

html = html.replace(/<meta name="color-scheme" content="[^"]*">/, `<meta name="color-scheme" content="${scheme}">`);
if (fonts.length) html = html.replace(/(<title>[^<]*<\/title>\n?)/, `$1${fonts.join('\n')}\n`);

writeFileSync(output, html);
console.log(`apply-theme: ${name} on ${output}`);
