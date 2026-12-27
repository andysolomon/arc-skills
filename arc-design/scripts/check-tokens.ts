#!/usr/bin/env node
/**
 * Checks that copies of the design tokens match arc-design/tokens.css.
 *
 *   node check-tokens.ts                 check the known copies in this repo
 *   node check-tokens.ts <file> [...]    check these files (.css, .html, or the film design.md)
 *
 * A copy may wrap a value in a host fallback, var(--host-name, VALUE): the VALUE is what
 * is compared. A copy may define extra tokens. It may not change a shared one. A .css copy
 * may not drop one either; an .html page may omit tokens it has no use for (a page has no
 * buttons, so no --on-hi). Node 24.2 or newer; run `npm install` here once.
 */
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, FileSystem, Path } from "effect";
import { Argument, CliConfig, CliError, CliOutput, Command, Flag } from "effect/cli";

const KNOWN = ["arc-web-production/template/src/tokens.css", "arc-html-response/template.html", "arc-design/film/design.md"];

/** The tokens of one copy: dark are the declarations outside the light media block, light the ones inside it. */
export interface Tokens {
  readonly dark: ReadonlyMap<string, string>;
  readonly light: ReadonlyMap<string, string>;
}

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const unwrap = (value: string): string => {
  let v = value.trim();
  for (;;) {
    const m = /^var\(\s*--[\w-]+\s*,([\s\S]*)\)$/.exec(v);
    if (!m) return v.replace(/\s+/g, "");
    v = m[1]!.trim();
  }
};
const decls = (block: string): Map<string, string> => {
  const out = new Map<string, string>();
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(m[1]!, unwrap(m[2]!));
  return out;
};

export const parse = (text: string): Tokens => {
  const css = strip(/<style[^>]*>([\s\S]*?)<\/style>/i.exec(text)?.[1] ?? text);
  const start = css.search(/@media\s*\(\s*prefers-color-scheme\s*:\s*light\s*\)/);
  if (start < 0) return { dark: decls(css), light: new Map() };
  let depth = 0;
  let end = css.indexOf("{", start);
  for (let i = end; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  return { dark: decls(css.slice(0, start) + css.slice(end + 1)), light: decls(css.slice(start, end + 1)) };
};

// film/design.md repeats the dark token values for HyperFrames. Colours are the frontmatter
// keys, the typefaces are the first family of --sans and --mono, and the motion section
// repeats --ease and --t-enter. --link is left out on purpose: a film has no links.
const firstFamily = (stack: string) => stack.split(",")[0]!.replace(/"/g, "").trim();
const FILM_COLORS: Readonly<Record<string, string>> = {
  bg: "--bg", fg: "--fg", dim: "--dim", line: "--line", surface: "--surface",
  hi: "--hi", "on-hi": "--on-hi", ok: "--ok", bad: "--bad", warn: "--warn",
  c1: "--c1", c2: "--c2", c3: "--c3", c4: "--c4",
};

/** What is wrong with a film's design.md beside the dark tokens. */
export const filmProblems = (text: string, source: Tokens): ReadonlyArray<string> => {
  const problems: Array<string> = [];
  const want = (token: string) => source.dark.get(token);
  const colors = new Map<string, string>();
  const head = text.split(/^typography:/m)[0] ?? "";
  for (const m of head.matchAll(/^ {2}([a-z0-9-]+):\s*"([^"]*)"/gm)) colors.set(m[1]!, m[2]!.replace(/\s+/g, ""));
  for (const [key, token] of Object.entries(FILM_COLORS)) {
    const got = colors.get(key);
    const expected = want(token);
    if (expected === undefined) problems.push(`source has no dark ${token}`);
    else if (got === undefined) problems.push(`dark ${token} (${key}) is missing`);
    else if (got !== expected) problems.push(`dark ${token} (${key}) is ${got}, expected ${expected}`);
  }
  const sans = /sans:\s*\{[^}]*fontFamily:\s*"([^"]+)"/.exec(text);
  const mono = /mono:\s*\{[^}]*fontFamily:\s*"([^"]+)"/.exec(text);
  // unwrap() drops spaces, so "Geist Mono" and the token's first family compare without them.
  const spaceless = (value: string) => value.replace(/\s+/g, "");
  const sansWant = firstFamily(want("--sans") ?? "");
  const monoWant = firstFamily(want("--mono") ?? "");
  if (!sans || spaceless(sans[1]!) !== spaceless(sansWant)) problems.push(`sans fontFamily is ${sans?.[1] ?? "missing"}, expected ${sansWant}`);
  if (!mono || spaceless(mono[1]!) !== spaceless(monoWant)) problems.push(`mono fontFamily is ${mono?.[1] ?? "missing"}, expected ${monoWant}`);
  const ease = want("--ease");
  if (!ease || !text.includes(ease)) problems.push(`--ease ${ease ?? ""} is not repeated in the file`);
  const bezier = /^cubic-bezier\(([^)]+)\)$/.exec(ease ?? "");
  if (bezier) {
    const nums = bezier[1]!.split(",").map((n) => String(Number(n))).join(",");
    if (!text.includes(nums)) problems.push(`CustomEase numbers ${nums} from --ease are missing`);
  }
  const enter = /^([\d.]+)ms$/.exec(want("--t-enter") ?? "");
  if (!enter) problems.push("--t-enter is not a millisecond value");
  else {
    const phrase = `${String(Number(enter[1]) / 1000)} seconds`;
    if (!text.includes(phrase)) problems.push(`entrance should say "${phrase}" to match --t-enter ${want("--t-enter")}`);
  }
  return problems;
};

/** What is wrong with a CSS or HTML copy beside the source. A `partial` copy (a page) may omit tokens. */
export const copyProblems = (copy: Tokens, source: Tokens, partial: boolean): ReadonlyArray<string> => {
  const problems: Array<string> = [];
  for (const mode of ["dark", "light"] as const) {
    for (const [token, want] of source[mode]) {
      const got = copy[mode].get(token);
      if (got === undefined) {
        if (!partial) problems.push(`${mode} ${token} is missing`);
      } else if (got !== want) problems.push(`${mode} ${token} is ${got}, expected ${want}`);
    }
  }
  return problems;
};

const USAGE = "usage: node check-tokens.ts [file.css|file.html|film/design.md ...]   with no file, checks the known copies in this repo";

const command = Command.make(
  "check-tokens.ts",
  {
    files: Argument.String("file").pipe(Argument.variadic(), Argument.withDescription("Copies to check (default: the known copies in this repo)")),
    help: Flag.Boolean("help").pipe(Flag.withAlias("h"), Flag.withDefault(false), Flag.withDescription("Print the usage line")),
  },
  Effect.fnUntraced(function* ({ files, help }) {
    if (help) return yield* Console.log(USAGE);
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const here = path.dirname(yield* path.fromFileUrl(new URL(import.meta.url)));
    const repo = path.join(here, "..", "..");
    const text = (file: string) => fs.readFileString(file);
    const source = parse(yield* text(path.join(here, "..", "tokens.css")));
    const targets = files.length > 0 ? files : KNOWN.map((f) => path.join(repo, f));
    let failed = 0;
    for (const file of targets) {
      const rel = path.relative(repo, file);
      const name = rel === "" || rel.startsWith("..") ? file : rel;
      if (!(yield* fs.exists(file))) {
        yield* Console.log(`FAIL ${name}: file not found`);
        failed++;
        continue;
      }
      const body = yield* text(file);
      const problems = /\.md$/i.test(file) ? filmProblems(body, source) : copyProblems(parse(body), source, /\.html?$/i.test(file));
      if (problems.length > 0) {
        failed++;
        yield* Console.log(`FAIL ${name}`);
        for (const p of problems) yield* Console.log(`  ${p}`);
      } else yield* Console.log(`PASS ${name}`);
    }
    if (failed > 0) process.exitCode = 1;
  }),
).pipe(Command.withDescription("Check that copies of the design tokens match arc-design/tokens.css"));

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(
    // A command line error prints the usage line and the reason, with exit code 2, not the page of help.
    Effect.catch((e) =>
      CliError.isCliError(e) && e._tag === "ShowHelp" && e.errors[0] !== undefined
        ? Console.error(`${USAGE}\n${e.errors[0]._tag === "UnrecognizedOption" ? `unknown option ${e.errors[0].option}` : e.errors[0].message}`).pipe(
            Effect.andThen(Effect.sync(() => { process.exitCode = 2; })),
          )
        : Effect.fail(e),
    ),
    // The built-in --help is off: the script prints its own usage line.
    Effect.provide(CliConfig.layer({ builtIns: [] })),
    Effect.provide(CliOutput.layerPresenter({ present: (event) => (event._tag === "InvalidInvocation" ? Effect.void : CliOutput.defaultPresenter.present(event)) })),
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
