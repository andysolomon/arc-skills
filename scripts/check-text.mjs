#!/usr/bin/env node
// Holds the repo's agent-facing Markdown to what a script can check, so the text can't rot
// or grow unnoticed. Offline.
//
//   node scripts/check-text.mjs
//
// FAIL  a relative link or a `<skill-dir>/…` path that doesn't exist; a `arc-…` skill that
//       isn't in this repo; a package version in
//       prose that differs from the skill's own package.json; a sentence of 80 characters or
//       more repeated in another file of the same skill; more text than BUDGET.
// BUDGET is a ratchet. To add text, remove some; raise it only with an eval that shows the
// text earns its place (evals/text-ablation).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BUDGET = 836_000; // bytes
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tracked = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => f && existsSync(join(root, f)));
const docs = tracked.filter((f) => f.endsWith('.md') && !f.includes('/evals/files/') && !f.startsWith('evals/') && !/\/examples?\//.test(f));
const problems = [];
let total = 0;
const said = new Map(); // skill + sentence -> file:line
const pins = new Map(); // skill -> { package: version }
for (const f of tracked.filter((f) => f.endsWith('package.json') && !f.includes('/evals/'))) {
  const { dependencies = {}, devDependencies = {} } = JSON.parse(readFileSync(join(root, f), 'utf8'));
  const skill = f.split('/')[0];
  pins.set(skill, { ...pins.get(skill), ...dependencies, ...devDependencies });
}
for (const f of docs) {
  const raw = readFileSync(join(root, f), 'utf8');
  total += Buffer.byteLength(raw);
  const skill = f.includes('/') ? f.split('/')[0] : '.';
  const text = raw.replace(/^(```|~~~)[\s\S]*?^\1/gm, (m) => m.replace(/[^\n]/g, ' ')); // not code blocks
  const at = (i) => `${f}:${text.slice(0, i).split('\n').length}`;
  for (const m of text.matchAll(/(?<!`)\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
    if (/^[a-z]+:|^<|[{$…]/i.test(m[1])) continue;
    if (!existsSync(join(root, dirname(f), m[1]))) problems.push(`${at(m.index)}: link to ${m[1]}, which doesn't exist`);
  }
  for (const m of raw.matchAll(/<skill-dir>\/([\w./-]+\w)/g)) if (!existsSync(join(root, skill, m[1]))) problems.push(`${f}: <skill-dir>/${m[1]} doesn't exist`);
  for (const m of raw.matchAll(/`(?!arc-skill-eval`)(arc-[a-z0-9-]+)(?:\/[\w./-]+)?`/g)) if (!existsSync(join(root, m[1]))) problems.push(`${f}: names ${m[1]}, which isn't a skill here`);
  for (const [name, range] of Object.entries(pins.get(skill) ?? {})) {
    const version = range.replace(/^[~^]/, '');
    for (const m of text.matchAll(new RegExp(`\`${name.replace(/[/.]/g, '\\$&')}\`(?: to| at|@)? \`?[~^]?(\\d+\\.\\d+\\.[\\w.-]*\\w)`, 'g'))) if (m[1] !== version) problems.push(`${at(m.index)}: says ${name} ${m[1]}, package.json pins ${version}`);
  }
  for (const [n, line] of text.split('\n').entries()) for (const s of line.split(/(?<=[.!?])\s+/)) {
    const key = s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (key.length < 80 || /https?:\/\//.test(s)) continue; // each file cites its own sources
    const prior = said.get(`${skill} ${key}`);
    if (prior && !prior.startsWith(`${f}:`)) problems.push(`${f}:${n + 1}: repeats ${prior}: "${s.slice(0, 70)}…"`);
    else said.set(`${skill} ${key}`, `${f}:${n + 1}`);
  }
}
if (total > BUDGET) problems.push(`the docs are ${total} bytes, over the budget of ${BUDGET}`);
if (problems.length) { console.log(`FAIL ${problems.length} problem(s) in the repo's text`); for (const p of problems) console.log(`  ${p}`); process.exit(1); }
console.log(`PASS ${docs.length} docs, ${total} bytes of ${BUDGET}: links and paths resolve, pins match, nothing is said twice`);
