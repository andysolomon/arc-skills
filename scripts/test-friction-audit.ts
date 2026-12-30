#!/usr/bin/env node
// Tests scripts/audit-friction.ts against synthetic session logs.
import assert from "node:assert/strict";
import { Console, Effect, FileSystem, Path } from "effect";
import { capture, main, repoRoot } from "./lib.ts";
import { analyzeLogs } from "./audit-friction.ts";

const test = Effect.gen(function* () {
  const now = Date.parse("2026-12-29T12:00:00Z");
  const recent = now - 2 * 86_400_000;
  const stale = now - 45 * 86_400_000;

  const lines = [
    JSON.stringify({ display: "/arc-work-issue #12 merge this PR", project: "/work/app-a", timestamp: recent }),
    JSON.stringify({ display: "left sidebar is still broken, why is it showing?", project: "/work/app-a", timestamp: recent }),
    JSON.stringify({ display: "old regression outside window", project: "/work/app-b", timestamp: stale }),
    "not-valid-json",
  ];

  const report = analyzeLogs(lines, ["arc-work-issue", "arc-unused-skill"], 30, now);
  assert.equal(report.entriesScanned, 2);
  assert.equal(report.correctionCount, 1);
  assert.equal(report.prOverheadCount, 1);
  assert.deepEqual(report.topCorrectionProjects, [{ project: "app-a", count: 1 }]);
  assert.deepEqual(report.unusedSkills, ["arc-unused-skill"]);

  // CLI JSON smoke test on temp fixture
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repoRoot;
  yield* Effect.gen(function* () {
    const tmp = yield* fs.makeTempDirectoryScoped({ prefix: "audit-test-" });
    const log = path.join(tmp, "history.jsonl");
    yield* fs.writeFileString(log, lines.join("\n"));
    const res = yield* capture("node", [path.join(root, "scripts", "audit-friction.ts"), "--days", "30", "--claude-log", log, "--codex-log", path.join(tmp, "none"), "--json"], { cwd: root });
    assert.equal(res.code, 0);
    assert.match(res.out, /"unusedSkills"/);
  }).pipe(Effect.scoped);

  yield* Console.log("PASS friction audit tool (windowing, corrections, unused skills)");
});

if (import.meta.main) main(test);
