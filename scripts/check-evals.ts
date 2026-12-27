#!/usr/bin/env node
// Checks every skill's evals/evals.json: it parses, names its own skill, and every eval
// has an id, a prompt and at least one assertion. The design pyramid's skills must have
// evals, each with an expected output; other skills without evals are listed, not failed.
//
//   node scripts/check-evals.ts
import { Console, Effect, FileSystem, Path } from "effect";
import { exists, folders, main, readText, repoRoot, stop } from "./lib.ts";

const REQUIRED = [
  "arc-design", "arc-html-response", "arc-web-production", "arc-interaction", "arc-realtime",
  "arc-3d", "arc-salesforce-engineering", "arc-system-architecture",
];

/** A field of something parsed from JSON. Nothing is a field of what is not an object. */
const field = (x: unknown, key: string): unknown => (typeof x === "object" && x !== null ? Reflect.get(x, key) : undefined);
const isBlank = (x: unknown) => typeof x !== "string" || x.trim() === "";

/** What is wrong with the assertions of one eval. */
const assertionProblems = (at: string, assertions: ReadonlyArray<unknown>): ReadonlyArray<string> => {
  const problems: Array<string> = [];
  const seen = new Set<unknown>();
  for (const a of assertions) {
    if (typeof a === "string") { if (a.trim() === "") problems.push(`${at}: an empty assertion`); continue; }
    if (!a || typeof a !== "object" || (!field(a, "kind") && !field(a, "type"))) { problems.push(`${at}: an assertion has no kind or type`); continue; }
    const id = field(a, "id");
    if (id !== undefined) { if (seen.has(id)) problems.push(`${at}: assertion id ${id} is used twice`); seen.add(id); }
    if (field(a, "method") === "judge" && isBlank(field(a, "prompt"))) problems.push(`${at}: judge assertion ${id ?? ""} has no prompt`);
  }
  return problems;
};

/** What is wrong with a skill's evals document, in the order it is found. */
const evalsProblems = (skill: string, doc: unknown): ReadonlyArray<string> => {
  const problems: Array<string> = [];
  if (field(doc, "skill_name") !== skill) problems.push(`skill_name is ${JSON.stringify(field(doc, "skill_name"))}, expected "${skill}"`);
  const listed = field(doc, "evals");
  const evals: ReadonlyArray<unknown> = Array.isArray(listed) ? listed : [];
  if (evals.length < 2) problems.push(`${evals.length} eval(s): a skill needs at least a positive path and an adjacent negative`);
  const ids = new Set<unknown>();
  for (const [i, e] of evals.entries()) {
    const id = field(e, "id");
    const at = `eval ${id ?? `#${i + 1}`}`;
    if (typeof id !== "string" && typeof id !== "number") problems.push(`${at}: no id`);
    else if (ids.has(id)) problems.push(`${at}: id is used twice`);
    ids.add(id);
    if (isBlank(field(e, "prompt"))) problems.push(`${at}: no prompt`);
    if (REQUIRED.includes(skill) && isBlank(field(e, "expected_output"))) problems.push(`${at}: no expected_output`);
    const assertions = field(e, "assertions");
    const list: ReadonlyArray<unknown> = Array.isArray(assertions) ? assertions : [];
    if (list.length === 0) problems.push(`${at}: no assertions`);
    problems.push(...assertionProblems(at, list));
  }
  return problems;
};

const check = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repo = yield* repoRoot;
  const skills: Array<string> = [];
  for (const name of yield* folders(repo)) if (yield* exists(path.join(repo, name, "SKILL.md"))) skills.push(name);

  let failed = 0;
  const without: Array<string> = [];
  for (const skill of REQUIRED) if (!skills.includes(skill)) { failed++; yield* Console.log(`FAIL ${skill}: the skill folder or its SKILL.md is missing`); }
  for (const skill of skills) {
    const file = path.join(repo, skill, "evals", "evals.json");
    if (!(yield* fs.exists(file))) {
      if (REQUIRED.includes(skill)) { failed++; yield* Console.log(`FAIL ${skill}: evals/evals.json is missing`); }
      else without.push(skill);
      continue;
    }
    const problems: Array<string> = [];
    let doc: unknown;
    try { doc = JSON.parse(yield* readText(file)); } catch (e) { problems.push(`not valid JSON: ${e instanceof Error ? e.message : e}`); }
    // An eval of null stopped the old script on the spot, before it said anything of this skill.
    if (doc && Array.isArray(field(doc, "evals")) && (field(doc, "evals") as ReadonlyArray<unknown>).includes(null)) return yield* stop("TypeError: Cannot read properties of null (reading 'id')", 1);
    if (doc) problems.push(...evalsProblems(skill, doc));
    if (problems.length) { failed++; yield* Console.log(`FAIL ${skill}`); for (const p of problems) yield* Console.log(`  ${p}`); }
    // A document of null, false, 0 or "" slips past the checks above, then stops the old script here.
    else if (!doc) return yield* stop(`TypeError: Cannot read properties of ${doc === null ? "null (reading 'evals')" : "undefined (reading 'length')"}`, 1);
    else yield* Console.log(`PASS ${skill} (${(field(doc, "evals") as ReadonlyArray<unknown>).length} evals)`);
  }
  if (without.length) yield* Console.log(`note: no evals yet for ${without.join(", ")}`);
  if (failed > 0) return yield* stop("", 1);
});

if (import.meta.main) main(check);
