#!/usr/bin/env node
// Automated fault-injection (mutation) gate for repo scripts.
// Plants realistic single-point bugs into temporary copies of core check scripts and
// asserts that each check/test suite turns red. Fails closed if any mutant survives.
//
//   node scripts/check-mutations.ts
import { Console, Effect, FileSystem, Path } from "effect";
import { capture, main, readText, repoRoot, stop } from "./lib.ts";

interface Mutant {
  readonly id: string;
  readonly file: string;
  readonly target: string;
  readonly replacement: string;
  readonly command: ReadonlyArray<string>;
}

const MUTANTS: ReadonlyArray<Mutant> = [
  {
    id: "select-ci-jobs:skip-run-all-fanout",
    file: "scripts/select-ci-jobs.ts",
    target: "if (clean.some((f) => RUN_ALL_PATHS.some((r) => matchesPath(f, r)))) {",
    replacement: "if (false && clean.some((f) => RUN_ALL_PATHS.some((r) => matchesPath(f, r)))) {",
    command: ["node", "scripts/test-ci-jobs.ts"],
  },
  {
    id: "select-ci-jobs:empty-selection-always",
    file: "scripts/select-ci-jobs.ts",
    target: "const jobs = JOBS.filter((job) => clean.some((f) => job.paths.some((r) => matchesPath(f, r)))).map(toMatrixEntry);",
    replacement: "const jobs: ReadonlyArray<MatrixEntry> = [];",
    command: ["node", "scripts/test-ci-jobs.ts"],
  },
  {
    id: "select-ci-jobs:drop-dir-prefix-match",
    file: "scripts/select-ci-jobs.ts",
    target: "const matchesPath = (file: string, rule: string) => (rule.endsWith('/') ? file.startsWith(rule) : file === rule);",
    replacement: "const matchesPath = (file: string, rule: string) => file === rule;",
    command: ["node", "scripts/test-ci-jobs.ts"],
  },
  {
    id: "check-skill-rules:ignore-manual-switch",
    file: "scripts/check-skill-rules.ts",
    target: 'if (!manual) problems.push("SKILL.md frontmatter lacks disable-model-invocation: true");',
    replacement: 'if (false && !manual) problems.push("SKILL.md frontmatter lacks disable-model-invocation: true");',
    command: [
      "node",
      "--input-type=module",
      "-e",
      `import { skillProblems } from './scripts/check-skill-rules.ts';
       const p = skillProblems({ name: 'demo', text: '---\\nname: demo\\ndescription: Demo.\\n---\\nCompletion: ok\\n', policy: 'policy:\\n  allow_implicit_invocation: false\\n', hasEvals: true, present: () => true }, ['demo'], 'handoff');
       if (!p.some(x => x.includes('disable-model-invocation'))) process.exit(1);`,
    ],
  },
  {
    id: "check-skill-rules:ignore-line-cap",
    file: "scripts/check-skill-rules.ts",
    target: "if (lines >= MAX_LINES) problems.push(`SKILL.md has ${lines} lines, keep it under ${MAX_LINES}`);",
    replacement: "if (false && lines >= MAX_LINES) problems.push(`SKILL.md has ${lines} lines, keep it under ${MAX_LINES}`);",
    command: [
      "node",
      "--input-type=module",
      "-e",
      `import { skillProblems } from './scripts/check-skill-rules.ts';
       const body = '---\\nname: demo\\ndescription: Demo.\\ndisable-model-invocation: true\\n---\\n' + 'Completion: ok\\n'.repeat(205);
       const p = skillProblems({ name: 'demo', text: body, policy: 'policy:\\n  allow_implicit_invocation: false\\n', hasEvals: true, present: () => true }, ['demo'], 'handoff');
       if (!p.some(x => x.includes('keep it under'))) process.exit(1);`,
    ],
  },
  {
    id: "check-text:ignore-version-pin-drift",
    file: "scripts/check-text.ts",
    target: "if (m[1] !== version) problems.push(`${at(m.index)}: says ${name} ${m[1]}, package.json pins ${version}`);",
    replacement: "if (false && m[1] !== version) problems.push(`${at(m.index)}: says ${name} ${m[1]}, package.json pins ${version}`);",
    command: [
      "node",
      "--input-type=module",
      "-e",
      `import { pinProblems } from './scripts/check-text.ts';
       const p = pinProblems(() => 'doc:1', 'Uses \`effect\` 3.0.0.', { effect: '^4.2.2' });
       if (p.length === 0) process.exit(1);`,
    ],
  },
];

const runMutant = Effect.fnUntraced(function* (root: string, mutant: Mutant) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const srcPath = path.join(root, mutant.file);
  const original = yield* readText(srcPath);
  if (!original.includes(mutant.target)) {
    return { id: mutant.id, status: "target-missing" as const };
  }

  return yield* Effect.gen(function* () {
    const tmp = yield* fs.makeTempDirectoryScoped({ prefix: "arc-mut-" });
    // Mirror repo entries by symlink so mutated scripts/ stays isolated while resolving repo paths and node_modules.
    const entries = yield* fs.readDirectory(root);
    for (const entry of entries) {
      if (entry === "scripts" || entry === ".git") continue;
      yield* fs.symlink(path.join(root, entry), path.join(tmp, entry));
    }
    yield* fs.makeDirectory(path.join(tmp, "scripts"), { recursive: true });
    const scriptEntries = yield* fs.readDirectory(path.join(root, "scripts"));
    for (const entry of scriptEntries) {
      const src = path.join(root, "scripts", entry);
      const dst = path.join(tmp, "scripts", entry);
      if (`scripts/${entry}` === mutant.file) {
        yield* fs.writeFileString(dst, original.replace(mutant.target, mutant.replacement));
      } else if (entry.endsWith(".ts")) {
        // Copy sibling .ts files so Node ESM resolves relative imports against tmp/scripts, not realpath(root/scripts).
        yield* fs.writeFileString(dst, yield* readText(src));
      } else {
        yield* fs.symlink(src, dst);
      }
    }
    const [cmd, ...args] = mutant.command;
    const res = yield* capture(cmd!, args, { cwd: tmp });
    return { id: mutant.id, status: res.code !== 0 ? ("killed" as const) : ("survived" as const) };
  }).pipe(Effect.scoped);
});

const check = Effect.gen(function* () {
  const root = yield* repoRoot;
  let killed = 0;
  const failures: Array<string> = [];

  for (const mutant of MUTANTS) {
    const result = yield* runMutant(root, mutant);
    if (result.status === "killed") {
      killed++;
      yield* Console.log(`KILLED   ${mutant.id}`);
    } else {
      failures.push(`${mutant.id} (${result.status})`);
      yield* Console.log(`SURVIVED ${mutant.id} (${result.status})`);
    }
  }

  if (killed === 0 || failures.length > 0) {
    return yield* stop(`FAIL mutation gate: ${killed}/${MUTANTS.length} killed; ${failures.join(", ")}`, 1);
  }
  yield* Console.log(`PASS mutation gate: ${killed}/${MUTANTS.length} planted mutants killed`);
});

if (import.meta.main) main(check);
