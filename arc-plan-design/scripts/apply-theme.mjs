#!/usr/bin/env node
// Puts a plan theme from themes/ on a plan page, in place of the one it has (look.md).
//
//   node apply-theme.mjs <theme> <page.html>          rewrites the file in place
//   node apply-theme.mjs <theme> <in.html> <out.html>
//
// It swaps the :root token block, the theme's rules at the end of the <style>, and the
// font <link>s. The layout, the content and the page's own CSS stay as they are, so it
// works on a template or a finished page, in either direction.
import { readFileSync, writeFileSync } from 'node:fs';
import { isSlides, readTheme, themeNames } from './themes.mjs';

const [name, input, output = input] = process.argv.slice(2);
const die = (msg, code = 1) => { console.error(`apply-theme: ${msg}`); process.exit(code); };
if (!name || !input) die(`usage: node apply-theme.mjs <${themeNames().join('|')}> <in.html> [out.html]`, 2);
const theme = readTheme(name);
if (!theme) die(`no theme "${name}" (have: ${themeNames().join(', ')})`);

let html = readFileSync(input, 'utf8');
const block = /(?:\/\*\s*(?:theme|look):(?:(?!\*\/)[\s\S])*\*\/\s*)?:root\s*\{[^}]*\}/;
if (!block.test(html)) die(`${input} has no :root token block`);
if (!html.includes('</style>')) die(`${input} has no </style>`);

html = html.replace(block, () => (isSlides(html) ? theme.slideTokens : theme.tokens));
html = html.replace(/\/\* theme rules: [\s\S]*?\/\* end theme rules \*\/\n?/g, '');
if (theme.rules) html = html.replace('</style>', () => `${theme.rules}\n</style>`);
html = html.replace(/<link\b[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>\n?/g, '');
if (theme.links.length) html = html.replace(/<title>[^<]*<\/title>\n?/, (t) => `${t.trimEnd()}\n${theme.links.join('\n')}\n`);

writeFileSync(output, html);
console.log(`apply-theme: ${name} on ${output}`);
