#!/usr/bin/env node
// Checks the limits tables in the arc-sf-* skills (references/limits.md).
// Each skill installs alone, so a limit it needs is copied into its own table.
// This keeps the copies honest: every row is well formed, and an id that appears
// in more than one skill has the same value everywhere.
//
//   node scripts/check-sf-limits.mjs
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const header = ["id", "limit", "value", "source", "checked"];
const failures = [];
const seen = new Map(); // id -> { value, file }
let rows = 0;

const files = readdirSync(root)
  .filter((d) => d.startsWith("arc-sf-"))
  .map((d) => join(d, "references", "limits.md"))
  .filter((f) => existsSync(join(root, f)));

for (const file of files) {
  const lines = readFileSync(join(root, file), "utf8").split("\n");
  const tableStart = lines.findIndex((l) => l.trim().startsWith("|"));
  if (tableStart === -1) { failures.push(`${file}: no table`); continue; }
  const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  if (cells(lines[tableStart]).join() !== header.join()) {
    failures.push(`${file}: header must be | ${header.join(" | ")} |`);
    continue;
  }
  const ids = new Set();
  for (let i = tableStart + 2; i < lines.length && lines[i].trim().startsWith("|"); i++) {
    const [id, limit, value, source, checked, ...extra] = cells(lines[i]);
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
    if (prior && prior.value !== value) {
      failures.push(`${at}: "${id}" is "${value}" here but "${prior.value}" in ${prior.file}`);
    } else if (!prior) seen.set(id, { value, file });
  }
}

if (failures.length) {
  console.log(`FAIL ${failures.length} problem(s) in arc-sf limits tables:`);
  for (const f of failures) console.log(`  ${f}`);
  process.exit(1);
}
console.log(`PASS ${rows} rows in ${files.length} arc-sf limits table(s); shared ids agree`);
