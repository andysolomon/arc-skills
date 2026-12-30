#!/usr/bin/env node
// Scans a repository for comment viruses, workaround hacks, and dead-code smells so agents
// stop copying bad examples. Designed for daily batch weeding (--limit 10) or CI gating.
//
//   node scripts/weed-repo.ts [--root <dir>] [--limit 10] [--run-tools] [--fail-on-findings] [--json]
import { Console, Effect, FileSystem, Path } from "effect";
import { Command, Flag } from "effect/cli";
import { capture, main, readText, repoRoot, stop } from "./lib.ts";

export interface WeedFinding {
  readonly rule: "workaround-comment" | "todo-remove" | "compiler-suppression" | "zero-timeout-hack";
  readonly file: string;
  readonly line: number;
  readonly snippet: string;
  readonly guidance: string;
}

export interface ExternalToolSummary {
  readonly tool: "knip" | "ast-grep";
  readonly available: boolean;
  readonly exitCode: number;
  readonly summary: string;
}

export interface WeedReport {
  readonly root: string;
  readonly filesScanned: number;
  readonly totalFindings: number;
  readonly batchLimit: number;
  readonly remainingAfterBatch: number;
  readonly batch: ReadonlyArray<WeedFinding>;
  readonly tools: ReadonlyArray<ExternalToolSummary>;
}

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", ".next", "coverage", "snapshots"]);
const CODE_EXT_RE = /\.(ts|tsx|js|mjs|cjs|sh|py)$/;
const SELF_FILES = new Set(["scripts/weed-repo.ts", "scripts/test-weed-repo.ts", "scripts/check-boundaries.ts", "scripts/test-boundaries.ts"]);

const PATTERNS: ReadonlyArray<{
  readonly rule: WeedFinding["rule"];
  readonly re: RegExp;
  readonly guidance: string;
}> = [
  {
    rule: "workaround-comment",
    re: /(?:\/\/|\/\*|#).*?\b(?:temporary workaround|temp workaround|quick fix|quick hack|workaround|hacky|kludge)\b/i,
    guidance: "Delete the workaround or fix the root cause; agents copy workaround comments into new code.",
  },
  {
    rule: "todo-remove",
    re: /(?:\/\/|\/\*|#).*?\b(?:TODO\s*:?\s*(?:remove|delete|clean ?up|fix later)|FIXME)\b/i,
    guidance: "Either remove the stale code now or file a tracked issue; remove the comment from source.",
  },
  {
    rule: "compiler-suppression",
    re: new RegExp("(?:\\/\\/|\\/\\*)\\s*(?:eslint-disable|" + "@" + "ts-ignore|" + "@" + "ts-expect-error|" + "@" + "ts-nocheck)\\b"),
    guidance: "Fix the underlying type or lint error instead of silencing the check.",
  },
  {
    rule: "zero-timeout-hack",
    re: /\bsetTimeout\s*\([^,]+,\s*0\s*\)/,
    guidance: "Replace setTimeout(..., 0) timing hacks with an explicit state transition, event, or awaited microtask.",
  },
];

export const scanFileContent = (relPath: string, content: string): ReadonlyArray<WeedFinding> => {
  const findings: Array<WeedFinding> = [];
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    for (const spec of PATTERNS) {
      if (spec.re.test(line)) {
        findings.push({
          rule: spec.rule,
          file: relPath,
          line: i + 1,
          snippet: line.trim().slice(0, 120),
          guidance: spec.guidance,
        });
      }
    }
  }
  return findings;
};

const walkCodeFiles = (
  root: string,
  dir: string,
): Effect.Effect<ReadonlyArray<string>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const entries = yield* fs.readDirectoryEntries(dir).pipe(Effect.orElseSucceed(() => []));
    const out: Array<string> = [];
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.type === "Directory") {
        const nested = yield* walkCodeFiles(root, full);
        out.push(...nested);
      } else if (entry.type === "File" && CODE_EXT_RE.test(entry.name)) {
        const rel = path.relative(root, full).split(path.sep).join("/");
        if (!SELF_FILES.has(rel)) out.push(full);
      }
    }
    return out;
  });

const probeExternalTool = Effect.fnUntraced(function* (
  tool: "knip" | "ast-grep",
  args: ReadonlyArray<string>,
  cwd: string,
) {
  const res = yield* capture(tool, args, { cwd });
  if (res.code === 127) {
    return { tool, available: false, exitCode: 127, summary: "not installed on PATH" } satisfies ExternalToolSummary;
  }
  const combined = (res.out + "\n" + res.err).trim().split("\n").filter(Boolean);
  return {
    tool,
    available: true,
    exitCode: res.code,
    summary: combined.length === 0 ? "clean (0 lines)" : combined.slice(0, 5).join(" | "),
  } satisfies ExternalToolSummary;
});

export const scanRepo = Effect.fnUntraced(function* (
  targetRoot: string,
  limit: number,
  runTools: boolean,
) {
  const path = yield* Path.Path;
  const files = yield* walkCodeFiles(targetRoot, targetRoot);
  const allFindings: Array<WeedFinding> = [];
  for (const full of files.toSorted()) {
    const rel = path.relative(targetRoot, full).split(path.sep).join("/");
    const text = yield* readText(full).pipe(Effect.orElseSucceed(() => ""));
    allFindings.push(...scanFileContent(rel, text));
  }
  const batchLimit = Math.max(1, limit);
  const batch = allFindings.slice(0, batchLimit);
  const tools: Array<ExternalToolSummary> = [];
  if (runTools) {
    tools.push(yield* probeExternalTool("knip", ["--no-progress"], targetRoot));
    tools.push(yield* probeExternalTool("ast-grep", ["--pattern", "setTimeout($F, 0)", "--lang", "ts", "."], targetRoot));
  }
  return {
    root: targetRoot,
    filesScanned: files.length,
    totalFindings: allFindings.length,
    batchLimit,
    remainingAfterBatch: Math.max(0, allFindings.length - batch.length),
    batch,
    tools,
  } satisfies WeedReport;
});

const command = Command.make(
  "weed-repo",
  {
    root: Flag.String("root").pipe(Flag.withDefault(""), Flag.withDescription("Directory to scan (defaults to repo root)")),
    limit: Flag.Int("limit").pipe(Flag.withDefault(10), Flag.withDescription("Max findings to show in one daily weeding batch")),
    runTools: Flag.Boolean("run-tools").pipe(Flag.withDefault(false), Flag.withDescription("Also run knip and ast-grep when installed")),
    failOnFindings: Flag.Boolean("fail-on-findings").pipe(Flag.withDefault(false), Flag.withDescription("Exit non-zero when any finding is present")),
    json: Flag.Boolean("json").pipe(Flag.withDefault(false), Flag.withDescription("Emit JSON output")),
  },
  Effect.fnUntraced(function* ({ root, limit, runTools, failOnFindings, json }) {
    const targetRoot = root.trim() !== "" ? root : yield* repoRoot;
    const report = yield* scanRepo(targetRoot, limit, runTools);
    if (json) {
      yield* Console.log(JSON.stringify(report, null, 2));
    } else {
      yield* Console.log(
        `Weeding scan (${report.filesScanned} files): ${report.totalFindings} finding(s), showing ${report.batch.length}, ${report.remainingAfterBatch} remaining`,
      );
      for (const f of report.batch) {
        yield* Console.log(`  [${f.rule}] ${f.file}:${f.line}  ${f.snippet}`);
        yield* Console.log(`    fix: ${f.guidance}`);
      }
      for (const t of report.tools) {
        yield* Console.log(`  tool ${t.tool}: ${t.available ? `exit ${t.exitCode} (${t.summary})` : t.summary}`);
      }
    }
    if (failOnFindings && report.totalFindings > 0) {
      return yield* stop(`FAIL weeding gate: ${report.totalFindings} finding(s) in ${targetRoot}`, 1);
    }
  }),
);

if (import.meta.main) {
  main(Command.run(command, { version: "0.1.0" }));
}
