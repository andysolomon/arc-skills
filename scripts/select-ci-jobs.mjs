#!/usr/bin/env node
// Picks which template/overlay CI matrix jobs a pull request needs, from its changed paths.
// Non-PR runs (--all) and changes to the workflow or this selector run every job.
//
//   node scripts/select-ci-jobs.mjs --all
//   node scripts/select-ci-jobs.mjs --base <sha> [--head <ref>]
//   node scripts/select-ci-jobs.mjs --files <path> [...]
//
// When GITHUB_OUTPUT (or --github-output <file>) is set, writes:
//   matrix={"include":[...]}
//   has-jobs=true|false
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Changes to these files affect how CI runs, so every matrix job runs.
export const RUN_ALL_PATHS = [
  '.github/workflows/ci.yml',
  'scripts/select-ci-jobs.mjs',
];

// Each matrix job and every repo path its test script reads (its own folder plus any shared
// template, token file, lint script, or repo-local verification skill it depends on).
export const JOBS = [
  {
    name: 'arc-web-production template',
    test: 'arc-web-production/tests/test-template.sh',
    paths: [
      'arc-web-production/',
      'arc-design/tokens.css',
      'arc-design/scripts/check-tokens.mjs',
      'arc-html-response/scripts/lint.sh',
    ],
  },
  {
    name: 'arc-salesforce-engineering template',
    test: 'arc-salesforce-engineering/tests/test-template.sh',
    paths: [
      'arc-salesforce-engineering/',
      'arc-design/tokens.css',
    ],
  },
  {
    name: 'arc-interaction overlay',
    test: 'arc-interaction/tests/test-overlay.sh',
    paths: [
      'arc-interaction/',
      'arc-web-production/template/',
      'arc-design/tokens.css',
    ],
  },
  {
    name: 'arc-realtime overlay',
    test: 'arc-realtime/tests/test-overlay.sh',
    paths: [
      'arc-realtime/',
      'arc-web-production/template/',
      'arc-design/tokens.css',
    ],
  },
  {
    name: 'arc-3d overlay',
    test: 'arc-3d/tests/test-overlay.sh',
    paths: [
      'arc-3d/',
      'arc-web-production/template/',
      'arc-design/tokens.css',
      'arc-design/scripts/check-tokens.mjs',
    ],
  },
  {
    name: 'arc-feature-map app CLI',
    test: 'arc-feature-map/tests/test-app.sh',
    paths: ['arc-feature-map/'],
  },
  {
    name: 'arc-feature-map example, driven',
    test: 'arc-feature-map/tests/test-example.sh',
    paths: [
      'arc-feature-map/',
      'arc-web-production/template/',
    ],
  },
  {
    name: 'arc-feature-map terminal example, driven',
    test: 'arc-feature-map/tests/test-tui.sh',
    apt: 'tmux',
    paths: ['arc-feature-map/'],
  },
  {
    name: 'arc-formal-verification example, checked',
    test: 'arc-formal-verification/tests/test-example.sh',
    paths: [
      'arc-formal-verification/',
      'arc-web-production/template/',
    ],
  },
  {
    name: 'arc-diagram renderer',
    test: 'arc-diagram/test/test-ci.sh',
    paths: [
      'arc-diagram/',
      '.agents/skills/formal-arc-diagram/',
    ],
  },
  {
    name: 'arc-diagram-content example film, built',
    test: 'arc-diagram-content/tests/test-film.sh',
    apt: 'ffmpeg',
    paths: [
      'arc-diagram-content/',
      'arc-diagram/',
    ],
  },
  {
    name: 'arc-interaction and arc-3d together',
    test: 'arc-3d/tests/test-combine.sh',
    paths: [
      'arc-3d/',
      'arc-interaction/',
      'arc-web-production/template/',
    ],
  },
];

const matchesPath = (file, rule) => (rule.endsWith('/') ? file.startsWith(rule) : file === rule);
const toMatrixEntry = ({ name, test, apt }) => (apt ? { name, test, apt } : { name, test });

export function selectJobs(files) {
  const clean = files.map((f) => f.replace(/^\.\//, '').trim()).filter(Boolean);
  if (clean.some((f) => RUN_ALL_PATHS.some((r) => matchesPath(f, r)))) {
    return { reason: 'workflow or selector changed', jobs: JOBS.map(toMatrixEntry) };
  }
  const jobs = JOBS.filter((job) => clean.some((f) => job.paths.some((r) => matchesPath(f, r)))).map(toMatrixEntry);
  return { reason: `${clean.length} changed file(s)`, jobs };
}

function parseArgs(argv) {
  let all = false;
  let base = null;
  let head = 'HEAD';
  let files = null;
  let githubOutput = process.env.GITHUB_OUTPUT ?? null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all') all = true;
    else if (a === '--base') base = argv[++i];
    else if (a === '--head') head = argv[++i];
    else if (a === '--github-output') githubOutput = argv[++i];
    else if (a === '--files') {
      files = [];
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) files.push(argv[++i]);
    }
    else { console.error(`unknown option: ${a}`); process.exit(2); }
  }
  return { all, base, head, files, githubOutput };
}

function diffFiles(base, head) {
  const out = execFileSync('git', ['diff', '--name-only', `${base}...${head}`], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return out.split('\n').filter(Boolean);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { all, base, head, files, githubOutput } = parseArgs(process.argv.slice(2));
  let result;
  if (all) result = { reason: 'full run', jobs: JOBS.map(toMatrixEntry) };
  else if (files !== null) result = selectJobs(files);
  else if (base) result = selectJobs(diffFiles(base, head));
  else {
    console.error('usage: node scripts/select-ci-jobs.mjs [--all | --base <sha> [--head <ref>] | --files <path>...]');
    process.exit(2);
  }

  const matrix = JSON.stringify({ include: result.jobs });
  const hasJobs = result.jobs.length > 0;
  if (githubOutput) {
    appendFileSync(githubOutput, `matrix=${matrix}\nhas-jobs=${hasJobs}\n`);
  }
  const names = result.jobs.map((j) => j.name).join(', ') || '(none)';
  console.log(`Selected ${result.jobs.length} of ${JOBS.length} jobs (${result.reason}): ${names}`);
}
