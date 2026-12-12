#!/usr/bin/env node
// Checks every skill against arc-creating-skill's rules:
//   - manual-only in Claude Code and Pi (disable-model-invocation) and in Codex
//     (agents/openai.yaml), unless it is listed in MODEL_INVOKED below
//   - a manual-only description is one short sentence for people, not a trigger list
//   - a skill that names another arc skill carries the handoff line
//   - steps have completion criteria, SKILL.md is under 200 lines, local links resolve
//
//   node scripts/check-skill-rules.mjs [repo]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Skills that may start by themselves. Empty on purpose: add a name only as a decision.
const MODEL_INVOKED = [];
const MAX_DESCRIPTION = 70;
const MAX_LINES = 200;

const here = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = process.argv[2] ?? here;
const HANDOFF = readFileSync(join(here, 'arc-creating-skill', 'INVOCATION.md'), 'utf8').match(/^> (\*\*Handoffs:\*\*.*)$/m)?.[1];
if (!HANDOFF) { console.log('FAIL arc-creating-skill/INVOCATION.md no longer holds the handoff line'); process.exit(1); }

const skills = readdirSync(repo, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(repo, d.name, 'SKILL.md'))).map((d) => d.name).sort();
let failed = 0;
if (skills.length === 0) { console.log(`FAIL no skills found in ${repo}`); failed++; }

for (const skill of skills) {
  const dir = join(repo, skill);
  const text = readFileSync(join(dir, 'SKILL.md'), 'utf8');
  const [, front = '', body = ''] = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  const problems = [];
  const field = (key) => front.match(new RegExp(`^${key}:[ \\t]*(.*)$`, 'm'))?.[1].trim();
  const manual = field('disable-model-invocation') === 'true';
  const policy = existsSync(join(dir, 'agents', 'openai.yaml')) ? readFileSync(join(dir, 'agents', 'openai.yaml'), 'utf8') : '';
  const codexManual = /^policy:\n(?:[ \t]+.*\n)*?[ \t]+allow_implicit_invocation:[ \t]*false[ \t]*$/m.test(policy);
  const description = field('description') ?? '';

  if (field('name') !== skill) problems.push(`name is ${JSON.stringify(field('name'))}, expected "${skill}"`);
  if (!description) problems.push('no description');
  if (MODEL_INVOKED.includes(skill)) {
    if (manual || codexManual) problems.push('listed in MODEL_INVOKED but still has a manual-only switch');
  } else {
    if (!manual) problems.push('SKILL.md frontmatter lacks disable-model-invocation: true');
    if (!codexManual) problems.push('agents/openai.yaml lacks policy.allow_implicit_invocation: false');
    if (description.length > MAX_DESCRIPTION) problems.push(`description is ${description.length} characters, at most ${MAX_DESCRIPTION}`);
    if (/\b(use when|use whenever|trigger|when asked|do not use)\b/i.test(description)) problems.push('description has trigger wording');
  }

  const others = skills.filter((s) => s !== skill && new RegExp(`(?<![\\w-])${s}(?![\\w-])`).test(body));
  if (others.length && !MODEL_INVOKED.includes(skill) && !body.split('\n').includes(HANDOFF)) problems.push(`names ${others.join(', ')} without the handoff line from arc-creating-skill/INVOCATION.md`);
  if (!/\bcompletion\b|\bdone when\b/i.test(body)) problems.push('no completion criteria');
  const lines = text.split('\n').length - 1;
  if (lines >= MAX_LINES) problems.push(`SKILL.md has ${lines} lines, keep it under ${MAX_LINES}`);

  const prose = body.replace(/```[\s\S]*?```/g, '');
  for (const [, target] of prose.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
    if (/^[a-z]+:/i.test(target) || target.includes('<')) continue;
    if (!existsSync(join(dir, target))) problems.push(`broken link: ${target}`);
  }
  for (const [, target] of body.matchAll(/`\.\.\/([a-z0-9-]+\/[\w./-]+)`/g)) if (!existsSync(join(repo, target))) problems.push(`broken path: ../${target}`);
  if (!existsSync(join(dir, 'evals', 'evals.json'))) problems.push('no evals/evals.json');

  if (problems.length) { failed++; console.log(`FAIL ${skill}`); for (const p of problems) console.log(`  ${p}`); }
}
console.log(failed ? `--- ${failed} of ${skills.length} skills break the rules` : `PASS all ${skills.length} skills follow arc-creating-skill`);
process.exit(failed ? 1 : 0);
