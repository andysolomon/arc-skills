#!/usr/bin/env node
// Runs one of arc-diagram's canvas properties and its regression examples on the code in
// $CODE_ROOT, and reports them in formal.mjs's contract: `compared <n>`, or `differ <n>` and the
// shrunk case. Each canvas claim passes its own test file, test names and number of examples:
//   check.ts <test file> <test name pattern> <kept examples> [properties, 1 if left out]
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const RUNS = 1000;
const SAMPLE = 10;
const [file, pattern, kept, properties = "1"] = process.argv.slice(2);
if (file === undefined || pattern === undefined || !/^\d+$/.test(kept ?? "") || !/^[1-9]$/.test(properties)) {
  console.log("usage: check.ts <test file> <test name pattern> <kept examples> [properties]");
  process.exit(2);
}
const TESTS = Number(properties) + Number(kept); // the properties, and shrunk counterexamples kept as examples
const root = process.env["CODE_ROOT"] ?? process.cwd();
const env: NodeJS.ProcessEnv = { ...process.env, FC_RUNS: String(RUNS) };
delete env["FC_SEED"]; // the test file's fixed seed, so a failure is the same everywhere
// formal.mjs reads Node's coverage only for the files that were loaded, and a few diagrams load
// them all. Collected over every diagram it made the entity check three times as slow.
// Node's child_process copies the parent's NODE_V8_COVERAGE if the key is missing, so set it to
// empty to turn coverage off in the full run.
const loads = env["NODE_V8_COVERAGE"];
env["NODE_V8_COVERAGE"] = "";
const run = (extra: NodeJS.ProcessEnv) =>
  spawnSync(
    process.execPath,
    ["--test", "--test-reporter=tap", `--test-name-pattern=${pattern}`, file],
    { cwd: join(root, "arc-diagram"), env: { ...env, ...extra }, encoding: "utf8", maxBuffer: 1 << 26 },
  );
if (loads !== undefined && loads !== "") run({ FC_RUNS: String(SAMPLE), NODE_V8_COVERAGE: loads });

const r = run({});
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
const generated = RUNS * Number(properties);
console.log(`compared ${generated + Number(kept)} diagrams: ${generated} generated and ${kept} kept examples, none drawn off the canvas`);
