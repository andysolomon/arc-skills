#!/usr/bin/env node
// Checks the limits tables in the arc-sf-* skills (references/limits.md).
// Each skill installs alone, so a limit it needs is copied into its own table.
// This keeps the copies honest: every row is well formed, and an id that appears
// in more than one skill has the same value everywhere.
//
//   node scripts/check-sf-limits.ts
import { Console, Effect, Path } from "effect";
import { exists, folders, main, readText, repoRoot, stop } from "./lib.ts";

const header = ["id", "limit", "value", "source", "checked"];

/** The cells of a table row. */
const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

/** What is wrong with one limits table, and how many rows it has. Values already seen are in `seen`. */
const checkTable = (file: string, lines: ReadonlyArray<string>, seen: Map<string | undefined, { value: string | undefined; file: string }>) => {
  const failures: Array<string> = [];
  const tableStart = lines.findIndex((l) => l.trim().startsWith("|"));
  if (tableStart === -1) return { failures: [`${file}: no table`], rows: 0 };
  if (cells(lines[tableStart] ?? "").join() !== header.join()) return { failures: [`${file}: header must be | ${header.join(" | ")} |`], rows: 0 };
  const ids = new Set<string | undefined>();
  let rows = 0;
  for (let i = tableStart + 2; i < lines.length && (lines[i] ?? "").trim().startsWith("|"); i++) {
    const [id, limit, value, source, checked, ...extra] = cells(lines[i] ?? "");
    const at = `${file}:${i + 1}`;
    rows++;
    if (extra.length) failures.push(`${at}: more than ${header.length} cells (escape a | in the text)`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id ?? "")) failures.push(`${at}: id "${id}" is not kebab-case`);
    if (ids.has(id)) failures.push(`${at}: id "${id}" appears twice in this table`);
    ids.add(id);
    if (!limit || !value) failures.push(`${at}: empty limit or value`);
    if (!/^https:\/\//.test(source ?? "")) failures.push(`${at}: source is not an https URL`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checked ?? "")) failures.push(`${at}: checked is not a YYYY-MM-DD date`);
    const prior = seen.get(id);
    if (prior && prior.value !== value) failures.push(`${at}: "${id}" is "${value}" here but "${prior.value}" in ${prior.file}`);
    else if (!prior) seen.set(id, { value, file });
  }
  return { failures, rows };
};

const check = Effect.gen(function* () {
  const path = yield* Path.Path;
  const root = yield* repoRoot;
  const files: Array<string> = [];
  for (const d of (yield* folders(root)).filter((d) => d.startsWith("arc-sf-"))) {
    const f = path.join(d, "references", "limits.md");
    if (yield* exists(path.join(root, f))) files.push(f);
  }
  const failures: Array<string> = [];
  const seen = new Map<string | undefined, { value: string | undefined; file: string }>(); // id -> value and the file that said it
  let rows = 0;
  for (const file of files) {
    const table = checkTable(file, (yield* readText(path.join(root, file))).split("\n"), seen);
    failures.push(...table.failures);
    rows += table.rows;
  }
  if (failures.length) {
    yield* Console.log(`FAIL ${failures.length} problem(s) in arc-sf limits tables:`);
    for (const f of failures) yield* Console.log(`  ${f}`);
    return yield* stop("", 1);
  }
  yield* Console.log(`PASS ${rows} rows in ${files.length} arc-sf limits table(s); shared ids agree`);
});

if (import.meta.main) main(check);
