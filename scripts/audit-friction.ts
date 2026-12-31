#!/usr/bin/env node
// Scans local T3 Code (statev2.sqlite), Claude, and Codex session logs for repeated user
// corrections, PR ceremony overhead, and unused skills in this repo. Designed to run weekly.
//
//   node scripts/audit-friction.ts [--days 30] [--json]
import { homedir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { Console, Effect, Path } from "effect";
import { Command, Flag } from "effect/cli";
import { exists, folders, main, readText, repoRoot } from "./lib.ts";

const CORRECTION_RE = /\b(still|broken|didn't|doesn't|wrong|why is|not working|regression)\b/i;
const PR_RE = /\b(pr|pull request|merge|stacked|review)\b/i;
const SKILL_RE = /\b(arc-[a-z0-9-]+|andrew-mode)\b/g;

export interface PromptEntry {
  readonly source: "t3" | "claude" | "codex";
  readonly text: string;
  readonly project: string;
  readonly tsMs: number;
}

export interface AuditReport {
  readonly days: number;
  readonly entriesScanned: number;
  readonly sources: { readonly t3: number; readonly claude: number; readonly codex: number };
  readonly correctionCount: number;
  readonly prOverheadCount: number;
  readonly topCorrectionProjects: ReadonlyArray<{ readonly project: string; readonly count: number }>;
  readonly unusedSkills: ReadonlyArray<string>;
}

const normalizeProject = (raw: unknown): string =>
  String(raw ?? "unknown").split("/").filter(Boolean).pop() ?? "unknown";

const parseJsonlLine = (line: string, source: "claude" | "codex"): PromptEntry | undefined => {
  const trimmed = line.trim();
  if (!trimmed) return undefined;
  const parsed = Effect.runSync(
    Effect.try({
      try: () => JSON.parse(trimmed) as Record<string, unknown>,
      catch: () => ({ _tag: "BadJson" as const }),
    }).pipe(Effect.result),
  );
  if (parsed._tag === "Failure") return undefined;
  const obj = parsed.success;
  const text = String(obj["display"] ?? obj["text"] ?? obj["prompt"] ?? "");
  const project = normalizeProject(obj["project"]);
  const rawTs = obj["timestamp"] ?? obj["ts"];
  const tsMs = typeof rawTs === "number" ? (rawTs < 1e12 ? rawTs * 1000 : rawTs) : 0;
  return { source, text, project, tsMs };
};

export const readT3Entries = (dbPath: string): ReadonlyArray<PromptEntry> => {
  const res = Effect.runSync(
    Effect.try({
      try: () => {
        const db = new DatabaseSync(dbPath, { readOnly: true, timeout: 5000 });
        try {
          const seen = new Set<string>();
          const out: Array<PromptEntry> = [];
          const tables = new Set(
            db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r["name"] ?? "")),
          );

          if (tables.has("orchestration_v2_projection_messages") && tables.has("orchestration_v2_projection_threads")) {
            const hasProjects = tables.has("projection_projects");
            const sql = hasProjects
              ? `SELECT m.message_id, m.created_at, m.payload_json, COALESCE(p.title, 'unknown') AS project
                 FROM orchestration_v2_projection_messages m
                 LEFT JOIN orchestration_v2_projection_threads t ON m.thread_id = t.thread_id
                 LEFT JOIN projection_projects p ON t.project_id = p.project_id
                 WHERE m.role = 'user'`
              : `SELECT m.message_id, m.created_at, m.payload_json, 'unknown' AS project
                 FROM orchestration_v2_projection_messages m
                 WHERE m.role = 'user'`;
            const rows = db.prepare(sql).all();
            for (const row of rows) {
              const messageId = String(row["message_id"] ?? "");
              if (seen.has(messageId)) continue;
              seen.add(messageId);
              const payload = Effect.runSync(
                Effect.try({
                  try: () => JSON.parse(String(row["payload_json"] ?? "{}")) as Record<string, unknown>,
                  catch: () => ({ _tag: "BadPayload" as const }),
                }).pipe(Effect.result),
              );
              const text = payload._tag === "Success" ? String(payload.success["text"] ?? "") : "";
              const tsMs = Date.parse(String(row["created_at"] ?? ""));
              out.push({
                source: "t3",
                text,
                project: normalizeProject(row["project"]),
                tsMs: Number.isFinite(tsMs) ? tsMs : 0,
              });
            }
          }

          if (tables.has("projection_thread_messages") && tables.has("projection_threads")) {
            const hasProjects = tables.has("projection_projects");
            const sql = hasProjects
              ? `SELECT m.message_id, m.created_at, m.text, COALESCE(p.title, 'unknown') AS project
                 FROM projection_thread_messages m
                 LEFT JOIN projection_threads t ON m.thread_id = t.thread_id
                 LEFT JOIN projection_projects p ON t.project_id = p.project_id
                 WHERE m.role = 'user'`
              : `SELECT m.message_id, m.created_at, m.text, 'unknown' AS project
                 FROM projection_thread_messages m
                 WHERE m.role = 'user'`;
            const rows = db.prepare(sql).all();
            for (const row of rows) {
              const messageId = String(row["message_id"] ?? "");
              if (seen.has(messageId)) continue;
              seen.add(messageId);
              const tsMs = Date.parse(String(row["created_at"] ?? ""));
              out.push({
                source: "t3",
                text: String(row["text"] ?? ""),
                project: normalizeProject(row["project"]),
                tsMs: Number.isFinite(tsMs) ? tsMs : 0,
              });
            }
          }

          return out;
        } finally {
          db.close();
        }
      },
      catch: () => ({ _tag: "DbReadError" as const }),
    }).pipe(Effect.result),
  );
  return res._tag === "Success" ? res.success : [];
};

export const analyzeEntries = (
  entries: ReadonlyArray<PromptEntry>,
  allSkills: ReadonlyArray<string>,
  days: number,
  nowMs: number,
): AuditReport => {
  const cutoff = nowMs - days * 86_400_000;
  let entriesScanned = 0;
  let correctionCount = 0;
  let prOverheadCount = 0;
  const sources = { t3: 0, claude: 0, codex: 0 };
  const byProject = new Map<string, number>();
  const usedSkills = new Set<string>();

  for (const rec of entries) {
    if (rec.tsMs > 0 && rec.tsMs < cutoff) continue;
    entriesScanned++;
    sources[rec.source]++;
    if (CORRECTION_RE.test(rec.text)) {
      correctionCount++;
      byProject.set(rec.project, (byProject.get(rec.project) ?? 0) + 1);
    }
    if (PR_RE.test(rec.text)) prOverheadCount++;
    for (const m of rec.text.matchAll(SKILL_RE)) {
      if (m[1]) usedSkills.add(m[1]);
    }
  }

  const topCorrectionProjects = [...byProject.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([project, count]) => ({ project, count }));
  const unusedSkills = allSkills.filter((s) => !usedSkills.has(s)).sort();

  return { days, entriesScanned, sources, correctionCount, prOverheadCount, topCorrectionProjects, unusedSkills };
};

export const analyzeLogs = (
  lines: ReadonlyArray<string>,
  allSkills: ReadonlyArray<string>,
  days: number,
  nowMs: number,
): AuditReport => {
  const entries: Array<PromptEntry> = [];
  for (const line of lines) {
    const rec = parseJsonlLine(line, "claude");
    if (rec) entries.push(rec);
  }
  return analyzeEntries(entries, allSkills, days, nowMs);
};

const command = Command.make(
  "audit-friction",
  {
    days: Flag.Int("days").pipe(Flag.withDefault(30), Flag.withDescription("Lookback window in days")),
    t3Db: Flag.String("t3-db").pipe(Flag.withDefault(`${homedir()}/.t3/userdata/statev2.sqlite`), Flag.withDescription("T3 Code statev2.sqlite path")),
    claudeLog: Flag.String("claude-log").pipe(Flag.withDefault(`${homedir()}/.claude/history.jsonl`), Flag.withDescription("Claude history.jsonl path")),
    codexLog: Flag.String("codex-log").pipe(Flag.withDefault(`${homedir()}/.codex/history.jsonl`), Flag.withDescription("Codex history.jsonl path")),
    json: Flag.Boolean("json").pipe(Flag.withDefault(false), Flag.withDescription("Emit JSON output")),
  },
  Effect.fnUntraced(function* ({ days, t3Db, claudeLog, codexLog, json }) {
    const path = yield* Path.Path;
    const root = yield* repoRoot;
    const allSkills: Array<string> = [];
    for (const name of yield* folders(root)) {
      if (yield* exists(path.join(root, name, "SKILL.md"))) allSkills.push(name);
    }
    const entries: Array<PromptEntry> = [];
    if (yield* exists(t3Db)) {
      entries.push(...readT3Entries(t3Db));
    }
    for (const [source, logPath] of [
      ["claude", claudeLog],
      ["codex", codexLog],
    ] as const) {
      if (yield* exists(logPath)) {
        const raw = yield* readText(logPath);
        for (const line of raw.split("\n")) {
          const rec = parseJsonlLine(line, source);
          if (rec) entries.push(rec);
        }
      }
    }
    const report = analyzeEntries(entries, allSkills, days, Date.now());
    if (json) {
      yield* Console.log(JSON.stringify(report, null, 2));
      return;
    }
    yield* Console.log(
      `Friction audit (${report.days}d): ${report.entriesScanned} prompts scanned (t3=${report.sources.t3}, claude=${report.sources.claude}, codex=${report.sources.codex}), ${report.correctionCount} corrections, ${report.prOverheadCount} PR/review prompts`,
    );
    if (report.topCorrectionProjects.length > 0) {
      yield* Console.log("Top correction projects: " + report.topCorrectionProjects.map((p) => `${p.project} (${p.count})`).join(", "));
    }
    yield* Console.log(`Unused skills (${report.unusedSkills.length}/${allSkills.length}): ${report.unusedSkills.slice(0, 12).join(", ")}${report.unusedSkills.length > 12 ? ", ..." : ""}`);
  }),
);

if (import.meta.main) {
  main(Command.run(command, { version: "0.2.0" }));
}
