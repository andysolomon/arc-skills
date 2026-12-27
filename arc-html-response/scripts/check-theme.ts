#!/usr/bin/env node
/**
 * Checks a themed page's tokens against its theme file (themes.md).
 *
 *   node check-theme.ts <file.html> [...]
 *
 * A themed page names its theme on the first line of its token block:
 * `/* theme: paper. ... *\/`. Its :root block must then declare every token in
 * themes/<name>.css with the same value. It may add tokens of its own. A page with
 * no theme marker is on the default theme: check it with arc-design's check-tokens.ts.
 */
import { Console, Effect, FileSystem, Path } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { failureCode, main, markFailed, readText, skillDirectory } from "./lib.ts";

const compact = (v: string) => v.trim().replace(/\s+/g, "").replace(/"/g, "'");

/** The declarations of the first :root{...} block after `marker` (comments kept out), or null when there is none. */
export const tokensAfter = (css: string, marker: RegExp): Map<string, string> | null => {
  const at = css.search(marker);
  if (at < 0) return null;
  const open = css.slice(at).search(/:root\s*\{/);
  if (open < 0) return null;
  const start = css.indexOf("{", at + open);
  const end = css.indexOf("}", start);
  const body = css.slice(start + 1, end).replace(/\/\*[\s\S]*?\*\//g, "");
  const out = new Map<string, string>();
  for (const m of body.matchAll(/(--[\w-]+|color-scheme)\s*:\s*([^;]+);/g)) out.set(m[1]!, compact(m[2]!));
  return out;
};

export const themeName = (css: string): string | null => /\/\*\s*theme:\s*([a-z][a-z0-9-]*)/.exec(css)?.[1] ?? null;

/** The tokens a theme file declares, or null when there is no such theme. */
export const themeTokens = Effect.fnUntraced(function* (name: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(yield* skillDirectory, "themes", `${name}.css`);
  if (!(yield* fs.exists(file))) return null;
  return tokensAfter(yield* readText(file), /\/\*\s*theme:/);
});

/** What is wrong with a page's tokens beside the theme's, in the order they are told. */
export const tokenProblems = (css: string, name: string, want: ReadonlyMap<string, string>): ReadonlyArray<string> => {
  const got = tokensAfter(css, /\/\*\s*theme:/) ?? new Map<string, string>();
  const problems: Array<string> = [];
  for (const [token, value] of want) {
    if (!got.has(token)) problems.push(`${token} is missing`);
    else if (got.get(token) !== value) problems.push(`${token} is ${got.get(token)}, expected ${value}`);
  }
  if (!/\/\*\s*theme rules:/.test(css)) problems.push(`the theme rules block from themes/${name}.css is missing`);
  return problems;
};

const USAGE = "usage: node check-theme.ts <file.html> [...]   checks a themed page against themes/<name>.css";

const checkFile = Effect.fnUntraced(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  if (!(yield* fs.exists(file))) {
    yield* Console.log(`FAIL ${file}: file not found`);
    return false;
  }
  const html = yield* readText(file).pipe(Effect.catchTag("PlatformError", (e) => Effect.as(Console.log(`FAIL ${file}: cannot read it (${failureCode(e)})`), null)));
  if (html === null) return false;
  const css = /<style[^>]*>([\s\S]*?)<\/style>/i.exec(html)?.[1] ?? "";
  const name = themeName(css);
  if (!name) {
    yield* Console.log(`FAIL ${file}: no /* theme: <name> */ marker; a default-theme page is checked with arc-design's check-tokens.ts`);
    return false;
  }
  const want = yield* themeTokens(name);
  if (!want) {
    yield* Console.log(`FAIL ${file}: theme "${name}" has no themes/${name}.css`);
    return false;
  }
  const problems = tokenProblems(css, name, want);
  if (problems.length) {
    yield* Console.log(`FAIL ${file} (theme: ${name})`);
    for (const p of problems) yield* Console.log(`  ${p}`);
    return false;
  }
  yield* Console.log(`PASS ${file} (theme: ${name})`);
  return true;
});

const command = Command.make(
  "check-theme.ts",
  {
    files: Argument.String("file.html").pipe(Argument.variadic(), Argument.withDescription("Themed pages to check")),
    help: Flag.Boolean("help").pipe(Flag.withAlias("h"), Flag.withDefault(false), Flag.withDescription("Print the usage line")),
  },
  Effect.fnUntraced(function* ({ files, help }) {
    if (files.length === 0 || help) {
      yield* Console.log(USAGE);
      if (files.length === 0 && !help) yield* markFailed(2);
      return;
    }
    let failed = 0;
    for (const file of files) if (!(yield* checkFile(file))) failed++;
    if (failed) yield* markFailed(1);
  }),
).pipe(Command.withDescription("Check a themed page's tokens against its theme file"));

if (import.meta.main) main(Command.run(command, { version: "0.1.0" }), (message) => `${USAGE}\n${message}`);
