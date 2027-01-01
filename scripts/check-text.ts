#!/usr/bin/env node
// Holds the repo's agent-facing Markdown to what a script can check, so the text can't rot
// or grow unnoticed. Offline.
//
//   node scripts/check-text.ts
//
// FAIL  a relative link or a `<skill-dir>/…` path that doesn't exist; a `arc-…` skill that
//       isn't in this repo; a package version in
//       prose that differs from the skill's own package.json; a sentence of 80 characters or
//       more repeated in another file of the same skill; more text than BUDGET.
// BUDGET is a ratchet. To add text, remove some; raise it only with an eval that shows the
// text earns its place (evals/text-ablation).
import { Console, Effect, Path, Schema } from "effect";
import { capture, exists, main, readText, repoRoot, stop } from "./lib.ts";

const BUDGET = 879_300; // bytes

/** The dependencies in a package.json, which are what a skill's text may name with a version. */
const Manifest = Schema.Struct({
  dependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  devDependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});
const readManifest = Schema.decodeUnknownSync(Schema.fromJsonString(Manifest));

/** A doc of the repo: its path, its text, and the text with the code blocks blanked. */
interface Doc { readonly f: string; readonly raw: string }

/** The blocks of code fenced with ``` or ~~~, blanked to spaces so that offsets and lines stay. */
const withoutCode = (raw: string) => raw.replace(/^(```|~~~)[\s\S]*?^\1/gm, (m) => m.replace(/[^\n]/g, " "));

/** The sentences long enough to count as said twice, by line, with a key that ignores case and punctuation. */
export const longSentences = (text: string): ReadonlyArray<{ n: number; s: string; key: string }> =>
  text.split("\n").flatMap((line, n) =>
    line.split(/(?<=[.!?])\s+/).flatMap((s) => {
      const key = s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      return key.length < 80 || /https?:\/\//.test(s) ? [] : [{ n, s, key }];
    }),
  );

/** Where in a version-pinned package a skill's text names a different version than package.json pins. */
export const pinProblems = (at: (i: number) => string, text: string, pins: Readonly<Record<string, string>>): ReadonlyArray<string> => {
  const problems: Array<string> = [];
  for (const [name, range] of Object.entries(pins)) {
    const version = range.replace(/^[~^]/, "");
    for (const m of text.matchAll(new RegExp(`\`${name.replace(/[/.]/g, "\\$&")}\`(?: to| at|@)? \`?[~^]?(\\d+\\.\\d+\\.[\\w.-]*\\w)`, "g"))) {
      if (m[1] !== version) problems.push(`${at(m.index)}: says ${name} ${m[1]}, package.json pins ${version}`);
    }
  }
  return problems;
};

const check = Effect.gen(function* () {
  const path = yield* Path.Path;
  const root = yield* repoRoot;
  const listed = yield* capture("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root });
  if (listed.code !== 0) return yield* stop(`Command failed: git ls-files -co --exclude-standard\n${listed.err}`, 1);
  const tracked: Array<string> = [];
  for (const f of listed.out.split("\n")) if (f && (yield* exists(path.join(root, f)))) tracked.push(f);
  const docs = tracked.filter((f) => f.endsWith(".md") && !f.includes("/evals/files/") && !f.startsWith("evals/") && !/\/examples?\//.test(f));
  const problems: Array<string> = [];
  let total = 0;
  const said = new Map<string, string>(); // skill + sentence -> file:line
  const pins = new Map<string, Record<string, string>>(); // skill -> { package: version }
  for (const f of tracked.filter((f) => f.endsWith("package.json") && !f.includes("/evals/"))) {
    const text = yield* readText(path.join(root, f));
    const manifest = yield* Effect.try({
      try: () => readManifest(text),
      catch: (e) => ({ _tag: "ManifestError" as const, message: `${f}: ${e}` }),
    }).pipe(Effect.catch((e) => stop(e.message, 1)));
    const skill = f.split("/")[0] ?? f;
    pins.set(skill, { ...pins.get(skill), ...manifest.dependencies, ...manifest.devDependencies });
  }
  for (const f of docs) {
    const raw = yield* readText(path.join(root, f));
    total += new TextEncoder().encode(raw).length;
    const skill = f.includes("/") ? f.split("/")[0] ?? "." : ".";
    const text = withoutCode(raw);
    const at = (i: number) => `${f}:${text.slice(0, i).split("\n").length}`;
    for (const m of text.matchAll(/(?<!`)\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
      const target = m[1] ?? "";
      if (/^[a-z]+:|^<|[{$…]/i.test(target)) continue;
      if (!(yield* exists(path.join(root, path.dirname(f), target)))) problems.push(`${at(m.index)}: link to ${target}, which doesn't exist`);
    }
    for (const m of raw.matchAll(/<skill-dir>\/([\w./-]+\w)/g)) if (!(yield* exists(path.join(root, skill, m[1] ?? "")))) problems.push(`${f}: <skill-dir>/${m[1]} doesn't exist`);
    for (const m of raw.matchAll(/`(?!arc-skill-eval`)(arc-[a-z0-9-]+)(?:\/[\w./-]+)?`/g)) if (!(yield* exists(path.join(root, m[1] ?? "")))) problems.push(`${f}: names ${m[1]}, which isn't a skill here`);
    problems.push(...pinProblems(at, text, pins.get(skill) ?? {}));
    for (const { n, s, key } of longSentences(text)) {
      const prior = said.get(`${skill} ${key}`);
      if (prior && !prior.startsWith(`${f}:`)) problems.push(`${f}:${n + 1}: repeats ${prior}: "${s.slice(0, 70)}…"`);
      else said.set(`${skill} ${key}`, `${f}:${n + 1}`);
    }
  }
  if (total > BUDGET) problems.push(`the docs are ${total} bytes, over the budget of ${BUDGET}`);
  if (problems.length) {
    yield* Console.log(`FAIL ${problems.length} problem(s) in the repo's text`);
    for (const p of problems) yield* Console.log(`  ${p}`);
    return yield* stop("", 1);
  }
  yield* Console.log(`PASS ${docs.length} docs, ${total} bytes of ${BUDGET}: links and paths resolve, pins match, nothing is said twice`);
});

if (import.meta.main) main(check);
