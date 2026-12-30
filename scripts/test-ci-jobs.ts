#!/usr/bin/env node
// Tests scripts/select-ci-jobs.ts against the real repo layout and scripts/ci.sh.
import assert from 'node:assert/strict';
import { Console, Effect, FileSystem, Path } from 'effect';
import { capture, main, readText, repoRoot, exists } from './lib.ts';
import { JOBS, RUN_ALL_PATHS, selectJobs } from './select-ci-jobs.ts';

const namesOf = (files: ReadonlyArray<string>) => selectJobs(files).jobs.map((j) => j.name);

const test = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const ROOT = yield* repoRoot;

  // 1. Every declared job script and watched path exists in the repo.
  for (const p of RUN_ALL_PATHS) {
    assert.ok(yield* exists(path.join(ROOT, p)), `RUN_ALL_PATHS entry missing: ${p}`);
  }
  for (const job of JOBS) {
    assert.ok(yield* exists(path.join(ROOT, job.test)), `missing test script: ${job.test}`);
    assert.ok(job.paths.length > 0, `${job.name} must declare at least one path`);
    for (const p of job.paths) {
      const target = p.endsWith('/') ? p.slice(0, -1) : p;
      assert.ok(yield* exists(path.join(ROOT, target)), `${job.name} watches missing path: ${p}`);
    }
  }

  // 2. scripts/ci.sh TEMPLATES stays in sync with JOBS.
  const ciSh = yield* readText(path.join(ROOT, 'scripts/ci.sh'));
  const templatesBlock = ciSh.match(/TEMPLATES=\(([\s\S]*?)\n\)/)?.[1] ?? '';
  const ciShEntries = [...templatesBlock.matchAll(/"([^|]+)\|bash ([^"]+)"/g)].map(([, name, test]) => ({ name, test }));
  assert.deepEqual(
    JOBS.map(({ name, test }) => ({ name, test })),
    ciShEntries,
    'JOBS in select-ci-jobs.ts must match TEMPLATES in scripts/ci.sh',
  );

  // 3. Single-skill changes select only their own jobs.
  assert.deepEqual(namesOf(['arc-diagram/src/diagrams/flowchart/layout.ts']), ['arc-diagram renderer', 'arc-diagram-content example film, built']);
  assert.deepEqual(namesOf(['arc-diagram-content/scripts/lib/scenes.ts']), ['arc-diagram-content example film, built']);
  assert.deepEqual(namesOf(['.agents/skills/formal-arc-diagram/claims/nothing-off-canvas/sync.json']), ['arc-diagram renderer']);
  assert.deepEqual(namesOf(['arc-salesforce-engineering/SKILL.md']), ['arc-salesforce-engineering template']);
  assert.deepEqual(namesOf(['arc-formal-verification/assets/formal.mjs']), ['arc-formal-verification example, checked']);
  assert.deepEqual(namesOf(['arc-feature-map/assets/app']), [
    'arc-feature-map app CLI',
    'arc-feature-map example, driven',
    'arc-feature-map terminal example, driven',
  ]);
  assert.deepEqual(namesOf(['arc-interaction/overlay/src/interaction.css']), [
    'arc-interaction overlay',
    'arc-interaction and arc-3d together',
  ]);
  assert.deepEqual(namesOf(['arc-3d/overlay/src/scene.ts']), [
    'arc-3d overlay',
    'arc-interaction and arc-3d together',
  ]);

  // 4. Shared dependencies fan out to every dependent job (and non-shared docs do not).
  assert.deepEqual(namesOf(['arc-web-production/SKILL.md']), ['arc-web-production template']);
  assert.deepEqual(namesOf(['arc-web-production/template/src/main.ts']), [
    'arc-web-production template',
    'arc-interaction overlay',
    'arc-realtime overlay',
    'arc-3d overlay',
    'arc-feature-map example, driven',
    'arc-formal-verification example, checked',
    'arc-interaction and arc-3d together',
  ]);
  assert.deepEqual(namesOf(['arc-design/tokens.css']), [
    'arc-web-production template',
    'arc-salesforce-engineering template',
    'arc-interaction overlay',
    'arc-realtime overlay',
    'arc-3d overlay',
  ]);
  assert.deepEqual(namesOf(['arc-design/SKILL.md']), []);
  assert.deepEqual(namesOf(['arc-html-response/scripts/lint.ts']), ['arc-web-production template']);

  // 5. Workflow or selector changes run all jobs; unrelated changes run none.
  assert.equal(namesOf(['.github/workflows/ci.yml']).length, JOBS.length);
  for (const p of ['scripts/select-ci-jobs.ts', 'scripts/lib.ts', 'scripts/package.json', 'scripts/package-lock.json', 'scripts/tsconfig.json']) {
    assert.equal(namesOf([p]).length, JOBS.length, `${p} must run every job`);
  }
  assert.deepEqual(namesOf(['scripts/check-text.ts', 'scripts/ci.sh']), []);
  assert.deepEqual(namesOf(['README.md', 'arc-conventional-commits/SKILL.md']), []);

  // 6. CLI emits valid single-line GITHUB_OUTPUT for both non-empty and empty selections.
  const select = (...args: ReadonlyArray<string>) => capture('node', [path.join(ROOT, 'scripts/select-ci-jobs.ts'), ...args], { cwd: ROOT });
  yield* Effect.gen(function* () {
    const tmp = yield* fs.makeTempDirectoryScoped({ prefix: 'ci-jobs-' });
    const out1 = path.join(tmp, 'one.out');
    assert.equal((yield* select('--files', '.agents/skills/formal-arc-diagram/SKILL.md', '--github-output', out1)).code, 0);
    const lines1 = (yield* readText(out1)).trim().split('\n');
    assert.equal(lines1.length, 2);
    assert.equal(lines1[1], 'has-jobs=true');
    const parsed1 = JSON.parse((lines1[0] ?? '').replace(/^matrix=/, ''));
    assert.deepEqual(parsed1, { include: [{ name: 'arc-diagram renderer', test: 'arc-diagram/test/test-ci.sh' }] });

    const out0 = path.join(tmp, 'zero.out');
    assert.equal((yield* select('--files', 'README.md', '--github-output', out0)).code, 0);
    const lines0 = (yield* readText(out0)).trim().split('\n');
    assert.equal(lines0[0], 'matrix={"include":[]}');
    assert.equal(lines0[1], 'has-jobs=false');
  }).pipe(Effect.scoped);

  yield* Console.log(`PASS CI job selector (${JOBS.length} jobs verified)`);
});

if (import.meta.main) main(test);
