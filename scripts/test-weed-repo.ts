#!/usr/bin/env node
// Tests for scripts/weed-repo.ts: verifies comment-virus detection, daily batch slicing,
// and fail-closed --fail-on-findings exit behavior on temporary repos.
import assert from "node:assert/strict";
import { Console, Effect, FileSystem, Path } from "effect";
import { capture, main, repoRoot } from "./lib.ts";
import { scanFileContent, scanRepo } from "./weed-repo.ts";

const test = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repoRoot;

  // 1. Unit checks for all four smell classes
  const sample = [
    "// temporary workaround for flaky clock",
    "const x = 1;",
    "// FIXME remove legacy path",
    "//" + " @" + "ts-ignore bad type",
    "setTimeout(() => run(), 0);",
    "// explains why browser drops focus on modal close",
  ].join("\n");

  const unitFindings = scanFileContent("src/app.ts", sample);
  assert.deepEqual(
    unitFindings.map((f) => [f.rule, f.line]),
    [
      ["workaround-comment", 1],
      ["todo-remove", 3],
      ["compiler-suppression", 4],
      ["zero-timeout-hack", 5],
    ],
  );
  assert.ok(unitFindings.every((f) => f.guidance.length > 20), "every finding carries actionable guidance");

  // 2. End-to-end scanRepo + CLI batch limit & fail-closed exit code
  yield* Effect.gen(function* () {
    const tmp = yield* fs.makeTempDirectoryScoped({ prefix: "arc-weed-" });
    yield* fs.makeDirectory(path.join(tmp, "src"), { recursive: true });
    yield* fs.writeFileString(
      path.join(tmp, "src", "messy.ts"),
      [
        "// quick hack to bypass race",
        "// TODO: remove after migration",
        "setTimeout(() => init(), 0);",
        "// kludge until API ships",
      ].join("\n"),
    );
    yield* fs.writeFileString(path.join(tmp, "src", "clean.ts"), "export const ok = 42;\n");

    const report = yield* scanRepo(tmp, 2, false);
    assert.equal(report.filesScanned, 2);
    assert.equal(report.totalFindings, 4);
    assert.equal(report.batch.length, 2);
    assert.equal(report.remainingAfterBatch, 2);

    const cliOk = yield* capture("node", [path.join(root, "scripts", "weed-repo.ts"), "--root", tmp, "--limit", "2", "--json"]);
    assert.equal(cliOk.code, 0, cliOk.err);
    const parsed = JSON.parse(cliOk.out) as { totalFindings: number; remainingAfterBatch: number; batch: ReadonlyArray<unknown> };
    assert.equal(parsed.totalFindings, 4);
    assert.equal(parsed.batch.length, 2);
    assert.equal(parsed.remainingAfterBatch, 2);

    const cliFail = yield* capture("node", [
      path.join(root, "scripts", "weed-repo.ts"),
      "--root",
      tmp,
      "--fail-on-findings",
    ]);
    assert.notEqual(cliFail.code, 0, "must fail closed when --fail-on-findings is set");
  }).pipe(Effect.scoped);

  yield* Console.log("PASS weed-repo tests");
});

if (import.meta.main) main(test);
