#!/usr/bin/env node
// Tests scripts/audit-friction.ts against synthetic JSONL and T3 Code SQLite session logs.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Console, Effect, FileSystem, Path } from "effect";
import { capture, main, repoRoot } from "./lib.ts";
import { analyzeLogs, readT3Entries } from "./audit-friction.ts";

const seedT3Db = (dbPath: string, recentIso: string, staleIso: string): void => {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE projection_projects (project_id TEXT PRIMARY KEY, title TEXT NOT NULL);
      CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT PRIMARY KEY, project_id TEXT NOT NULL);
      CREATE TABLE orchestration_v2_projection_messages (
        message_id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      INSERT INTO projection_projects VALUES ('p1', 'arc-chalk'), ('p2', 'content-studio');
      INSERT INTO orchestration_v2_projection_threads VALUES ('t1', 'p1'), ('t2', 'p2');
    `);
    const ins = db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, ?, ?, ?)");
    ins.run("m1", "t1", "user", recentIso, JSON.stringify({ text: "the canvas is still broken, use arc-verification" }));
    ins.run("m2", "t1", "assistant", recentIso, JSON.stringify({ text: "still broken assistant echo should be ignored" }));
    ins.run("m3", "t2", "user", recentIso, JSON.stringify({ text: "merge the stacked PR" }));
    ins.run("m4", "t2", "user", staleIso, JSON.stringify({ text: "old regression outside window" }));
  } finally {
    db.close();
  }
};

const test = Effect.gen(function* () {
  const now = Date.now();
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

  // End-to-end CLI JSON smoke test combining T3 SQLite + JSONL fixtures
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repoRoot;
  yield* Effect.gen(function* () {
    const tmp = yield* fs.makeTempDirectoryScoped({ prefix: "audit-test-" });
    const log = path.join(tmp, "history.jsonl");
    const dbPath = path.join(tmp, "statev2.sqlite");
    yield* fs.writeFileString(log, lines.join("\n"));
    seedT3Db(dbPath, new Date(recent).toISOString(), new Date(stale).toISOString());

    const t3Entries = readT3Entries(dbPath);
    assert.equal(t3Entries.length, 3, "ignores assistant messages and reads all 3 user messages");

    const res = yield* capture(
      "node",
      [
        path.join(root, "scripts", "audit-friction.ts"),
        "--days",
        "30",
        "--t3-db",
        dbPath,
        "--claude-log",
        log,
        "--codex-log",
        path.join(tmp, "none"),
        "--json",
      ],
      { cwd: root },
    );
    assert.equal(res.code, 0, res.err);
    const parsed = JSON.parse(res.out) as {
      entriesScanned: number;
      sources: { t3: number; claude: number; codex: number };
      correctionCount: number;
      prOverheadCount: number;
      unusedSkills: ReadonlyArray<string>;
    };
    assert.equal(parsed.sources.t3, 2, "window filters out stale T3 entry");
    assert.equal(parsed.sources.claude, 2);
    assert.equal(parsed.entriesScanned, 4);
    assert.equal(parsed.correctionCount, 2);
    assert.equal(parsed.prOverheadCount, 2);
    assert.ok(!parsed.unusedSkills.includes("arc-verification"), "detects skill mention in T3 message");
  }).pipe(Effect.scoped);

  yield* Console.log("PASS friction audit tool (T3 SQLite + JSONL windowing, corrections, unused skills)");
});

if (import.meta.main) main(test);
