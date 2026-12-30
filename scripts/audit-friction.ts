#!/usr/bin/env node
// Scans local Claude and Codex session logs for repeated user corrections, PR ceremony overhead,
// and unused skills in this repo. Designed to run on a weekly schedule.
//
//   node scripts/audit-friction.ts [--days 30] [--json]
import { homedir } from "node:os";
import { Console, Effect, Path } from "effect";
import { Command, Flag } from "effect/cli";
import { exists, folders, main, readText, repoRoot } from "./lib.ts";

const CORRECTION_RE = /\b(still|broken|didn't|doesn't|wrong|why is|not working|regression)\b/i;
const PR_RE = /\b(pr|pull request|merge|stacked|review)\b/i;
const SKILL_RE = /\b(arc-[a-z0-9-]+|andrew-mode)\b/g;

export interface AuditReport {
  readonly days: number;
  readonly entriesScanned: number;
  readonly correctionCount: number;
  readonly prOverheadCount: number;
  readonly topCorrectionProjects: ReadonlyArray<{ readonly project: string; readonly count: number }>;
  readonly unusedSkills: ReadonlyArray<string>;
}

const parseJsonlLine = (line: string): { readonly text: string; readonly project: string; readonly tsMs: number } | undefined => {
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
  const project = String(obj["project"] ?? "unknown").split("/").filter(Boolean).pop() ?? "unknown";
  const rawTs = obj["timestamp"] ?? obj["ts"];
  const tsMs = typeof rawTs === "number" ? (rawTs < 1e12 ? rawTs * 1000 : rawTs) : 0;
  return { text, project, tsMs };
};

export const analyzeLogs = (
  lines: ReadonlyArray<string>,
  allSkills: ReadonlyArray<string>,
  days: number,
  nowMs: number,
): AuditReport => {
  const cutoff = nowMs - days * 86_400_000;
  let entriesScanned = 0;
  let correctionCount = 0;
  let prOverheadCount = 0;
  const byProject = new Map<string, number>();
  const usedSkills = new Set<string>();

  for (const line of lines) {
    const rec = parseJsonlLine(line);
    if (!rec) continue;
    if (rec.tsMs > 0 && rec.tsMs < cutoff) continue;
    entriesScanned++;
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

  return { days, entriesScanned, correctionCount, prOverheadCount, topCorrectionProjects, unusedSkills };
};

const command = Command.make(
  "audit-friction",
  {
    days: Flag.Int("days").pipe(Flag.withDefault(30), Flag.withDescription("Lookback window in days")),
    claudeLog: Flag.String("claude-log").pipe(Flag.withDefault(`${homedir()}/.claude/history.jsonl`), Flag.withDescription("Claude history.jsonl path")),
    codexLog: Flag.String("codex-log").pipe(Flag.withDefault(`${homedir()}/.codex/history.jsonl`), Flag.withDescription("Codex history.jsonl path")),
    json: Flag.Boolean("json").pipe(Flag.withDefault(false), Flag.withDescription("Emit JSON output")),
  },
  Effect.fnUntraced(function* ({ days, claudeLog, codexLog, json }) {
    const path = yield* Path.Path;
    const root = yield* repoRoot;
    const allSkills: Array<string> = [];
    for (const name of yield* folders(root)) {
      if (yield* exists(path.join(root, name, "SKILL.md"))) allSkills.push(name);
    }
    const lines: Array<string> = [];
    for (const logPath of [claudeLog, codexLog]) {
      if (yield* exists(logPath)) {
        const raw = yield* readText(logPath);
        lines.push(...raw.split("\n"));
      }
    }
    const report = analyzeLogs(lines, allSkills, days, Date.now());
    if (json) {
      yield* Console.log(JSON.stringify(report, null, 2));
      return;
    }
    yield* Console.log(`Friction audit (${report.days}d): ${report.entriesScanned} prompts scanned, ${report.correctionCount} corrections, ${report.prOverheadCount} PR/review prompts`);
    if (report.topCorrectionProjects.length > 0) {
      yield* Console.log("Top correction projects: " + report.topCorrectionProjects.map((p) => `${p.project} (${p.count})`).join(", "));
    }
    yield* Console.log(`Unused skills (${report.unusedSkills.length}/${allSkills.length}): ${report.unusedSkills.slice(0, 12).join(", ")}${report.unusedSkills.length > 12 ? ", ..." : ""}`);
  }),
);

if (import.meta.main) {
  main(Command.run(command, { version: "0.1.0" }));
}
