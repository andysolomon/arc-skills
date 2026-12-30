#!/usr/bin/env node
// Enforces module boundaries and bans compiler/lint suppressions across scripts/ and skills.
// Every failure names the broken rule and explains the safe alternative so agents fix the
// root cause instead of working around it.
//
//   node scripts/check-boundaries.ts [--root <dir>]
import { Console, Effect, FileSystem, Path } from "effect";
import { Command, Flag } from "effect/cli";
import { exists, folders, main, readText, repoRoot, stop } from "./lib.ts";

export interface BoundaryViolation {
  readonly rule: "scripts-no-skill-import" | "no-cross-skill-import" | "no-compiler-suppression";
  readonly file: string;
  readonly line: number;
  readonly detail: string;
  readonly alternative: string;
}

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", ".next", "snapshots"]);
const CODE_EXT_RE = /\.(ts|tsx|js|mjs|cjs)$/;
const STATIC_IMPORT_RE = /^\s*(?:import|export)\s+(?:[^"']*?\bfrom\s+)?["'](\.\.[^"']+)["']/;
const DYNAMIC_IMPORT_RE = /(?:^|[=\s(])(?:import|require)\s*\(\s*["'](\.\.[^"']+)["']\s*\)/g;
const COMMENT_LINE_RE = /^\s*(?:\/\/|\/\*|\*)/;
const SUPPRESS_RE = new RegExp("^\\s*(?:\\/\\/|\\/\\*|\\*)\\s*(?:eslint-disable|" + "@" + "ts-ignore|" + "@" + "ts-nocheck)\\b");

const extractRelativeImports = (line: string): ReadonlyArray<string> => {
  if (COMMENT_LINE_RE.test(line)) return [];
  const specs: Array<string> = [];
  const staticMatch = STATIC_IMPORT_RE.exec(line);
  if (staticMatch?.[1]) specs.push(staticMatch[1]);
  for (const m of line.matchAll(DYNAMIC_IMPORT_RE)) {
    if (m[1]) specs.push(m[1]);
  }
  return specs;
};

export const checkFileBoundaries = (
  ownerFolder: string,
  relPath: string,
  content: string,
): ReadonlyArray<BoundaryViolation> => {
  const violations: Array<BoundaryViolation> = [];
  const lines = content.split("\n");
  const fileDir = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const lineNo = i + 1;

    if (SUPPRESS_RE.test(line)) {
      violations.push({
        rule: "no-compiler-suppression",
        file: relPath,
        line: lineNo,
        detail: `Compiler or lint suppression is banned: ${line.trim()}`,
        alternative: "Fix the type or lint issue directly (use Schema.decodeUnknown or tagged Effect errors) instead of silencing the check.",
      });
    }

    for (const spec of extractRelativeImports(line)) {
      const resolvedParts = normalizeRelative(fileDir, spec);
      const targetTop = resolvedParts[0] ?? "";
      if (targetTop === "" || targetTop === ownerFolder) continue;

      if (ownerFolder === "scripts") {
        violations.push({
          rule: "scripts-no-skill-import",
          file: relPath,
          line: lineNo,
          detail: `scripts/ file imports "${spec}" (resolves into ${targetTop}/)`,
          alternative: "Keep repo-wide helpers in scripts/lib.ts; do not import runtime code from skill folders.",
        });
      } else {
        violations.push({
          rule: "no-cross-skill-import",
          file: relPath,
          line: lineNo,
          detail: `Skill "${ownerFolder}" imports "${spec}" (resolves into ${targetTop}/)`,
          alternative: "Each skill must run standalone when installed via npx skills add; keep helpers inside the skill or declare a SKILL.md handoff.",
        });
      }
    }
  }
  return violations;
};

const normalizeRelative = (baseDir: string, relSpec: string): ReadonlyArray<string> => {
  const stack = baseDir === "" ? [] : baseDir.split("/").filter(Boolean);
  for (const part of relSpec.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack;
};

const walkCode = (dir: string): Effect.Effect<ReadonlyArray<string>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const entries = yield* fs.readDirectoryEntries(dir).pipe(Effect.orElseSucceed(() => []));
    const out: Array<string> = [];
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.type === "Directory") {
        out.push(...(yield* walkCode(full)));
      } else if (entry.type === "File" && CODE_EXT_RE.test(entry.name)) {
        out.push(full);
      }
    }
    return out;
  });

export const checkRepoBoundaries = Effect.fnUntraced(function* (root: string) {
  const path = yield* Path.Path;
  const topFolders = yield* folders(root);
  const rootsToCheck: Array<string> = [];
  if (yield* exists(path.join(root, "scripts"))) rootsToCheck.push("scripts");
  for (const name of topFolders) {
    if (yield* exists(path.join(root, name, "SKILL.md"))) rootsToCheck.push(name);
  }

  let filesChecked = 0;
  const violations: Array<BoundaryViolation> = [];
  for (const owner of rootsToCheck) {
    const files = yield* walkCode(path.join(root, owner));
    for (const full of files.toSorted()) {
      filesChecked++;
      const rel = path.relative(root, full).split(path.sep).join("/");
      const text = yield* readText(full).pipe(Effect.orElseSucceed(() => ""));
      violations.push(...checkFileBoundaries(owner, rel, text));
    }
  }
  return { foldersChecked: rootsToCheck.length, filesChecked, violations };
});

const command = Command.make(
  "check-boundaries",
  {
    root: Flag.String("root").pipe(Flag.withDefault(""), Flag.withDescription("Repo root to validate")),
  },
  Effect.fnUntraced(function* ({ root }) {
    const targetRoot = root.trim() !== "" ? root : yield* repoRoot;
    const { foldersChecked, filesChecked, violations } = yield* checkRepoBoundaries(targetRoot);
    if (violations.length > 0) {
      for (const v of violations) {
        yield* Console.error(`FAIL [${v.rule}] ${v.file}:${v.line}: ${v.detail}`);
        yield* Console.error(`  Safe alternative: ${v.alternative}`);
      }
      return yield* stop(`FAIL boundary gate: ${violations.length} violation(s) across ${filesChecked} files`, 1);
    }
    yield* Console.log(`PASS boundary gate: ${filesChecked} files across ${foldersChecked} folders respect module boundaries`);
  }),
);

if (import.meta.main) {
  main(Command.run(command, { version: "0.1.0" }));
}
