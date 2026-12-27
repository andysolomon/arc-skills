#!/usr/bin/env node
/**
 * Puts a theme from themes/ on a page started from template.html (themes.md).
 *
 *   node apply-theme.ts <theme> <file.html>          rewrites the file in place
 *   node apply-theme.ts <theme> <in.html> <out.html>
 *
 * It swaps the template's token block (its :root and the light @media block after it)
 * for the theme's tokens, appends the theme's rules at the end of the <style>, sets the
 * color-scheme meta, and adds the theme's font <link>s after <title> when it has them.
 * Run it once, before you write the page's own CSS; a page already themed is refused.
 */
import { Console, Effect, FileSystem, Path } from "effect";
import { Argument, Command } from "effect/cli";
import { failureCode, main, readText, skillDirectory, stop } from "./lib.ts";

/** What a theme file gives a page. */
export interface Theme {
  readonly tokens: string;
  readonly rules: string;
  readonly fonts: ReadonlyArray<string>;
  readonly scheme: string;
}

/** The theme a file holds, or null when it lacks its "theme tokens" or "theme rules" part. */
export const parseTheme = (css: string): Theme | null => {
  const tokens = /\/\* ---- theme tokens ---- \*\/\n([\s\S]*?)\n\/\* ---- theme rules ---- \*\//.exec(css)?.[1];
  const rules = /\/\* ---- theme rules ---- \*\/\n([\s\S]*)$/.exec(css)?.[1];
  if (!tokens || !rules) return null;
  const fonts = [...css.matchAll(/^\/\* link: (<link [^>]+>) \*\/$/gm)].map((m) => m[1]!);
  const scheme = /^\/\* color-scheme: ([a-z ]+) \*\/$/m.exec(css)?.[1] ?? "light dark";
  return { tokens, rules, fonts, scheme };
};

/** The index after the brace that closes the block opened at or after `from`, or -1 when it never closes. */
const closeAfter = (html: string, from: number): number => {
  let depth = 0;
  for (let i = html.indexOf("{", from); i < html.length; i++) {
    if (html[i] === "{") depth++;
    else if (html[i] === "}" && --depth === 0) return i + 1;
  }
  return -1;
};

/** The page with `theme` on it: its text, or why it can't be done. `input` is only named in the reasons. */
export const applyTheme = (page: string, theme: Theme, input: string): { readonly html: string } | { readonly problem: string } => {
  let html = page;
  if (/\/\*\s*theme:/.test(html)) return { problem: `${input} already has a theme` };

  // The token block: the first :root{...}, then a following @media (prefers-color-scheme: light){...}.
  const rootAt = html.search(/:root\s*\{/);
  if (rootAt < 0) return { problem: `${input} has no :root token block` };
  let end = closeAfter(html, rootAt);
  if (end < 0) return { problem: "unbalanced braces in the token block" };
  const media = /^\s*@media\s*\(\s*prefers-color-scheme\s*:\s*light\s*\)\s*\{/.exec(html.slice(end));
  if (media) {
    end = closeAfter(html, end + media.index);
    if (end < 0) return { problem: "unbalanced braces in the token block" };
  }
  // Keep a comment that sits right before :root only if it is not the template's token note.
  let start = rootAt;
  const before = /\/\*[^*]*Tokens fall back[\s\S]*?\*\/\s*$/.exec(html.slice(0, rootAt));
  if (before) start = rootAt - before[0].length;
  html = html.slice(0, start) + theme.tokens.trim() + html.slice(end);

  const last = html.lastIndexOf("</style>");
  if (last < 0) return { problem: `${input} has no </style>` };
  html = html.slice(0, last) + theme.rules.trimEnd() + "\n" + html.slice(last);

  html = html.replace(/<meta name="color-scheme" content="[^"]*">/, `<meta name="color-scheme" content="${theme.scheme}">`);
  if (theme.fonts.length) html = html.replace(/(<title>[^<]*<\/title>\n?)/, `$1${theme.fonts.join("\n")}\n`);
  return { html };
};

const USAGE = "usage: node apply-theme.ts <theme> <in.html> [out.html]";

const command = Command.make(
  "apply-theme.ts",
  { args: Argument.String("theme in.html [out.html]").pipe(Argument.variadic(), Argument.withDescription("A theme, the page to change, and where to write it (default: the page)")) },
  Effect.fnUntraced(function* ({ args }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const [name, input, output] = args;
    const die = (msg: string, code = 1) => stop(`apply-theme: ${msg}`, code);
    if (!name || !input) return yield* stop(USAGE);

    const themeFile = path.join(yield* skillDirectory, "themes", `${name}.css`);
    if (!(yield* fs.exists(themeFile))) return yield* die(`no theme "${name}" (looked for themes/${name}.css)`);
    const theme = parseTheme(yield* readText(themeFile));
    if (!theme) return yield* die(`themes/${name}.css lacks its "theme tokens" or "theme rules" part`);

    const page = yield* readText(input).pipe(Effect.catchTag("PlatformError", (e) => die(`cannot read ${input} (${failureCode(e)})`)));
    const done = applyTheme(page, theme, input);
    if ("problem" in done) return yield* die(done.problem);
    const to = output ?? input;
    yield* fs.writeFileString(to, done.html);
    yield* Console.log(`apply-theme: ${name} on ${to}`);
  }),
).pipe(Command.withDescription("Put a theme from themes/ on a page started from template.html"));

if (import.meta.main) main(Command.run(command, { version: "0.1.0" }), () => USAGE);
