#!/usr/bin/env node
/**
 * Puts a plan theme from themes/ on a plan page, in place of the one it has (look.md).
 *
 *   node apply-theme.ts <theme> <page.html>          rewrites the file in place
 *   node apply-theme.ts <theme> <in.html> <out.html>
 *
 * It swaps the :root token block, the theme's rules at the end of the <style>, and the
 * font <link>s. The layout, the content and the page's own CSS stay as they are, so it
 * works on a template or a finished page, in either direction.
 */
import { Console, Effect, FileSystem } from "effect";
import { Argument, Command } from "effect/cli";
import { failureCode, main, readText, stop } from "./lib.ts";
import { isSlides, readTheme, themeNames, type Theme } from "./themes.ts";

/** The :root token block, with the comment that names its theme when there is one. */
export const TOKEN_BLOCK = /(?:\/\*\s*(?:theme|look):(?:(?!\*\/)[\s\S])*\*\/\s*)?:root\s*\{[^}]*\}/;

/** The page with `theme` in place of the one it had. Pure: the page must have a token block and a </style>. */
export function applyTheme(page: string, theme: Theme): string {
  let html = page.replace(TOKEN_BLOCK, () => (isSlides(page) ? theme.slideTokens : theme.tokens));
  html = html.replace(/\/\* theme rules: [\s\S]*?\/\* end theme rules \*\/\n?/g, "");
  if (theme.rules) html = html.replace("</style>", () => `${theme.rules}\n</style>`);
  html = html.replace(/<link\b[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>\n?/g, "");
  if (theme.links.length) html = html.replace(/<title>[^<]*<\/title>\n?/, (t) => `${t.trimEnd()}\n${theme.links.join("\n")}\n`);
  return html;
}

const command = Command.make(
  "apply-theme.ts",
  { args: Argument.String("theme in.html [out.html]").pipe(Argument.variadic(), Argument.withDescription("A theme, the page to change, and where to write it (default: the page)")) },
  Effect.fnUntraced(function* ({ args }) {
    const fs = yield* FileSystem.FileSystem;
    const [name, input, output] = args;
    const die = (msg: string, code = 1) => stop(`apply-theme: ${msg}`, code);
    if (!name || !input) return yield* die(`usage: node apply-theme.ts <${(yield* themeNames).join("|")}> <in.html> [out.html]`, 2);
    const theme = yield* readTheme(name);
    if (!theme) return yield* die(`no theme "${name}" (have: ${(yield* themeNames).join(", ")})`);

    const html = yield* readText(input).pipe(Effect.catchTag("PlatformError", (e) => die(`cannot read ${input} (${failureCode(e)})`)));
    if (!TOKEN_BLOCK.test(html)) return yield* die(`${input} has no :root token block`);
    if (!html.includes("</style>")) return yield* die(`${input} has no </style>`);

    const to = output ?? input;
    yield* fs.writeFileString(to, applyTheme(html, theme));
    yield* Console.log(`apply-theme: ${name} on ${to}`);
  }),
).pipe(Command.withDescription("Put a plan theme on a plan page"));

if (import.meta.main) main(Command.run(command, { version: "0.1.0" }));
