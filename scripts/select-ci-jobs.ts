#!/usr/bin/env node
// Picks which template/overlay CI matrix jobs a pull request needs, from its changed paths.
// Non-PR runs (--all) and changes to the workflow or this selector run every job.
//
//   node scripts/select-ci-jobs.ts --all
//   node scripts/select-ci-jobs.ts --base <sha> [--head <ref>]
//   node scripts/select-ci-jobs.ts --files <path> [...]
//
// When GITHUB_OUTPUT (or --github-output <file>) is set, writes:
//   matrix={"include":[...]}
//   has-jobs=true|false
import { Config, Console, Effect, FileSystem, Option } from "effect";
import { Argument, CliError, CliOutput, Command, Flag } from "effect/cli";
import { capture, main, repoRoot, stop } from "./lib.ts";

/** A CI matrix job: its test script, the apt package it needs, and every repo path the test reads. */
export interface Job {
  readonly name: string;
  readonly test: string;
  readonly apt?: string;
  readonly paths: ReadonlyArray<string>;
}
/** What the CI matrix gets of a job. */
export interface MatrixEntry {
  readonly name: string;
  readonly test: string;
  readonly apt?: string;
}
export interface Selection { readonly reason: string; readonly jobs: ReadonlyArray<MatrixEntry> }

// Changes to these files affect how CI runs, so every matrix job runs. The selector reads its
// packages from scripts/package.json and the lock file, and its helpers from scripts/lib.ts.
export const RUN_ALL_PATHS: ReadonlyArray<string> = [
  '.github/workflows/ci.yml',
  'scripts/select-ci-jobs.ts',
  'scripts/lib.ts',
  'scripts/package.json',
  'scripts/package-lock.json',
  'scripts/tsconfig.json',
];

// Each matrix job and every repo path its test script reads (its own folder plus any shared
// template, token file, lint script, or repo-local verification skill it depends on).
export const JOBS: ReadonlyArray<Job> = [
  {
    name: 'arc-web-production template',
    test: 'arc-web-production/tests/test-template.sh',
    paths: [
      'arc-web-production/',
      'arc-design/tokens.css',
      'arc-design/scripts/check-tokens.ts',
      'arc-design/package-lock.json',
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
      'arc-design/scripts/check-tokens.ts',
      'arc-design/package-lock.json',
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
const matchesPath = (file: string, rule: string) => (rule.endsWith('/') ? file.startsWith(rule) : file === rule);
const toMatrixEntry = ({ name, test, apt }: Job): MatrixEntry => (apt ? { name, test, apt } : { name, test });

export function selectJobs(files: ReadonlyArray<string>): Selection {
  const clean = files.map((f) => f.replace(/^\.\//, '').trim()).filter(Boolean);
  if (clean.some((f) => RUN_ALL_PATHS.some((r) => matchesPath(f, r)))) {
    return { reason: 'workflow or selector changed', jobs: JOBS.map(toMatrixEntry) };
  }
  const jobs = JOBS.filter((job) => clean.some((f) => job.paths.some((r) => matchesPath(f, r)))).map(toMatrixEntry);
  return { reason: `${clean.length} changed file(s)`, jobs };
}

/** The files that differ between base and head, as git lists them. */
const diffFiles = Effect.fnUntraced(function* (base: string, head: string) {
  const { out, err, code } = yield* capture('git', ['diff', '--name-only', `${base}...${head}`], { cwd: yield* repoRoot });
  if (code !== 0) return yield* stop(`Command failed: git diff --name-only ${base}...${head}\n${err}`, 1);
  return out.split('\n').filter(Boolean);
});

const USAGE = 'usage: node scripts/select-ci-jobs.ts [--all | --base <sha> [--head <ref>] | --files <path>...]';
const given = (o: Option.Option<string>) => Option.filter(o, (s) => s !== '');

const select = Effect.fnUntraced(function* (input: {
  readonly all: boolean;
  readonly base: Option.Option<string>;
  readonly head: string;
  readonly files: boolean;
  readonly paths: ReadonlyArray<string>;
  readonly githubOutput: Option.Option<string>;
}) {
  const fs = yield* FileSystem.FileSystem;
  const base = given(input.base);
  // A path is only a path after --files.
  if (!input.files && input.paths[0] !== undefined) return yield* stop(`unknown option: ${input.paths[0]}`);
  let result: Selection;
  if (input.all) result = { reason: 'full run', jobs: JOBS.map(toMatrixEntry) };
  else if (input.files) result = selectJobs(input.paths);
  else if (Option.isSome(base)) result = selectJobs(yield* diffFiles(base.value, input.head));
  else return yield* stop(USAGE);

  const matrix = JSON.stringify({ include: result.jobs });
  const hasJobs = result.jobs.length > 0;
  const githubOutput = given(input.githubOutput);
  if (Option.isSome(githubOutput)) yield* fs.writeFileString(githubOutput.value, `matrix=${matrix}\nhas-jobs=${hasJobs}\n`, { flag: 'a' });
  const names = result.jobs.map((j) => j.name).join(', ') || '(none)';
  yield* Console.log(`Selected ${result.jobs.length} of ${JOBS.length} jobs (${result.reason}): ${names}`);
});

const command = Command.make(
  'select-ci-jobs',
  {
    all: Flag.Boolean('all').pipe(Flag.withDefault(false), Flag.withDescription('Every job: a full run')),
    base: Flag.String('base').pipe(Flag.optional, Flag.withDescription('Select by what differs from this commit (base...head)')),
    head: Flag.String('head').pipe(Flag.withDefault('HEAD'), Flag.withDescription('The end of the range for --base')),
    files: Flag.Boolean('files').pipe(Flag.withDefault(false), Flag.withDescription('Select by the paths that follow')),
    githubOutput: Flag.String('github-output').pipe(Flag.optional, Flag.withDescription('Append matrix and has-jobs to this file (default: $GITHUB_OUTPUT)')),
    paths: Argument.String('path').pipe(Argument.atLeast(0), Argument.withDescription('The changed paths, after --files')),
  },
  Effect.fnUntraced(function* (input) {
    const env = yield* Config.String('GITHUB_OUTPUT').pipe(Config.option);
    yield* select({ ...input, githubOutput: Option.orElse(input.githubOutput, () => env) });
  }),
).pipe(Command.withDescription('Pick the template and overlay CI jobs that a change needs'));

if (import.meta.main) {
  main(
    Command.run(command, { version: '0.1.0' }).pipe(
      // A usage error ends with its short message and exit code 2, not the page of help.
      Effect.catch((e) => (CliError.isCliError(e) && e._tag === 'ShowHelp' && e.errors[0] !== undefined ? stop(e.errors[0]._tag === 'UnrecognizedOption' ? `unknown option: ${e.errors[0].option}` : USAGE) : Effect.fail(e))),
      Effect.provide(CliOutput.layerPresenter({ present: (event) => (event._tag === 'InvalidInvocation' ? Effect.void : CliOutput.defaultPresenter.present(event)) })),
    ),
  );
}
