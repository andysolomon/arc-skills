#!/usr/bin/env node
// Runs arc-diagram's canvas property and its regression examples on the code in $CODE_ROOT,
// and reports them in formal.mjs's contract: `compared <n>`, or `differ <n>` and the shrunk case.
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const RUNS = 1000;
const TESTS = 4; // the property, and three shrunk counterexamples kept as examples
const root = process.env["CODE_ROOT"] ?? process.cwd();
const env: NodeJS.ProcessEnv = { ...process.env, FC_RUNS: String(RUNS) };
delete env["FC_SEED"]; // the test file's fixed seed, so a failure is the same everywhere

const r = spawnSync(
  process.execPath,
  ["--test", "--test-reporter=tap", "--test-name-pattern=(off|on) the canvas", "test/properties.test.ts"],
  { cwd: join(root, "arc-diagram"), env, encoding: "utf8", maxBuffer: 1 << 26 },
);
const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
const count = (name: string): number => Number(new RegExp(`^# ${name} (\\d+)$`, "m").exec(out)?.[1] ?? -1);
const tests = count("tests");
const failed = count("fail");

if (tests !== TESTS || failed < 0) {
  console.log(`expected ${TESTS} canvas tests, the run reported ${tests} (exit ${r.status})\n${out.slice(-2000)}`);
  process.exit(2);
}
if (failed > 0) {
  // Each failing test's error: the seed, the Mermaid source fast-check shrank to, and what was off the canvas.
  const lines = out.split("\n");
  const detail: Array<string> = [];
  lines.forEach((line, i) => {
    if (!/^ {4}not ok /.test(line)) return;
    detail.push(line.trim());
    const from = lines.findIndex((l, j) => j > i && /^ {6}error: /.test(l));
    for (let j = from + 1; from > i && j < lines.length && !/^ {6}\S/.test(lines[j]!); j += 1) {
      const text = lines[j]!.slice(8);
      if (!/^\s*(Hint:|Shrunk|Counterexample:|at |$)/.test(text)) detail.push(`  ${text}`);
    }
  });
  console.log(`differ ${failed}\n${detail.slice(0, 60).join("\n")}`);
  process.exit(1);
}
console.log(`compared ${RUNS + TESTS - 1} diagrams: ${RUNS} generated and ${TESTS - 1} kept examples, none drawn off the canvas`);
