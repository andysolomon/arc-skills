#!/usr/bin/env node
/**
 * Lints a plan page against arc-plan-design: its theme's look (tokens, fonts, rules; the
 * theme is the one its `theme: <name>.` comment names), the state rules, and the
 * parts of the postplan@0.0.6 HTML policy a static page needs.
 * Local and offline; run `postplan check` (or `miniplan check`) before upload.
 *
 *   node lint.ts <page.html> [more.html ...]
 *
 * Exit 0 when no FAIL, 1 on any FAIL, 2 on bad usage. Each problem prints as
 * "FAIL <file>: <message>" or "WARN <file>: <message>"; a clean file prints "PASS <file>".
 */
import { Console, Effect, FileSystem } from "effect";
import { Argument, Command } from "effect/cli";
import { failureCode, main, readText, stop, Stop } from "./lib.ts";
import { DEFAULT_THEME, isSlides, pageTheme, readTheme, rootTokens, themeNames, type Theme } from "./themes.ts";

const MAX_BYTES = 512 * 1024;

const norm = (v: string) => v.replace(/\s+/g, " ").trim().toLowerCase();
const tight = (v: string) => v.replace(/\s+/g, "").toLowerCase();
const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length;

const linkKey = (attrs: string) => {
  const rel = norm(/\brel\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1] ?? "");
  const href = (/\bhref\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? "").replace(/&amp;/g, "&");
  return `${rel} ${href}`;
};

/** Remove the bodies of @media (prefers-reduced-motion: no-preference) blocks. */
export function stripGuardedMotion(css: string): string {
  let out = "";
  let i = 0;
  const re = /@media\s*\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)\s*\{/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    out += css.slice(i, m.index);
    let depth = 1;
    let j = re.lastIndex;
    while (j < css.length && depth > 0) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
      j++;
    }
    i = j;
    re.lastIndex = j;
  }
  return out + css.slice(i);
}

/** The themes a page needs checked against: all the names, the theme it names, and the default. */
export interface ThemeSet {
  readonly names: ReadonlyArray<string>;
  /** The theme the page names, or null when it names none or there is no such theme. */
  readonly named: Theme | null;
  readonly fallback: Theme;
}

export interface Findings {
  readonly fails: Array<string>;
  readonly warns: Array<string>;
}

/** The problems with a page. Pure: it reads no file. */
export function lint(html: string, themes: ThemeSet): Findings {
  const fails: Array<string> = [];
  const warns: Array<string> = [];
  const fail = (msg: string) => fails.push(msg);
  const warn = (msg: string) => warns.push(msg);

  // Placeholders left from a template.
  const ph = html.indexOf("{{");
  if (ph !== -1) fail(`template placeholder left at line ${lineOf(html, ph)} ("{{...}}")`);

  // Code the browser would run.
  if (/<script\b/i.test(html)) fail("<script> is not allowed on a plan page");
  const handler = /<[^>]+\son[a-z]+\s*=/i.exec(html);
  if (handler) fail(`on*= handler attribute at line ${lineOf(html, handler.index)}`);
  if (/javascript:/i.test(html)) fail("javascript: URL");

  // Blocked tags.
  for (const tag of ["form", "iframe", "embed", "object", "base", "button", "select", "textarea"]) {
    const m = new RegExp(`<${tag}\\b`, "i").exec(html);
    if (m) fail(`blocked tag <${tag}> at line ${lineOf(html, m.index)}`);
  }
  if (/<meta[^>]+http-equiv\s*=\s*["']?refresh/i.test(html)) fail("meta refresh");

  // Layout: the slides layout marks its CSS with "layout: slides".
  const slides = isSlides(html);

  // Theme: the page names it on the first line of its token block.
  let name = pageTheme(html);
  if (!name) fail(`no /* theme: <name> */ comment before :root; start from a template or run apply-theme.ts ${DEFAULT_THEME}`);
  else if (!themes.named) {
    fail(`theme "${name}" has no themes/${name}.css (have: ${themes.names.join(", ")})`);
    name = null;
  }
  const theme = (name === null ? null : themes.named) ?? themes.fallback;
  const paper = name === "paper";

  // Inputs: only the slides' light and dark switch, <input type="checkbox" id="flip">.
  for (const m of html.matchAll(/<input\b[^>]*>/gi)) {
    const ok = slides && /\btype\s*=\s*["']?checkbox/i.test(m[0]) && /\bid\s*=\s*["']flip["']/i.test(m[0]);
    if (!ok) fail(`<input> at line ${lineOf(html, m.index)}; the only input is the slides' switch, <input type="checkbox" id="flip">`);
  }

  // Styles: exactly one inline <style>, no @import or @font-face.
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)];
  if (styles.length !== 1) fail(`expected one <style> block, found ${styles.length}`);
  const styleText = styles[0]?.[1] ?? "";
  const css = styleText.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/@import/i.test(css)) fail("@import in <style>");
  if (/@font-face/i.test(css)) fail("@font-face in <style>; fonts come from the Google Fonts <link>");

  // Links: only the theme's font block. Arc has none: Geist where installed, then system fonts.
  const allowed = new Set(theme.links.map(linkKey));
  const links = new Set([...html.matchAll(/<link\b([^>]*)>/gi)].map((m) => linkKey(m[1] ?? "")));
  for (const key of links) {
    if (!allowed.has(key)) fail(`<link> ${key} is not the font block of the ${name ?? DEFAULT_THEME} theme (look.md)`);
  }
  for (const key of allowed) {
    if (key.startsWith("stylesheet ") && !links.has(key)) fail("the Google Fonts stylesheet <link> from look.md is missing");
  }

  // Tokens and theme rules, value for value.
  const root = rootTokens(css);
  for (const [token, value] of Object.entries(rootTokens(slides ? theme.slideTokens : theme.tokens))) {
    const have = root[token];
    if (have === undefined) fail(`token ${token} is missing from :root`);
    else if (tight(have) !== tight(value)) fail(`token ${token} is ${have}, the theme says ${value}`);
  }
  if (theme.rules && !styleText.includes(theme.rules)) {
    fail(`the ${name ?? DEFAULT_THEME} theme's rules block is missing or changed; run apply-theme.ts again`);
  }

  // Paper's sheet and board are light only; its slides switch through light-dark() tokens.
  if (paper && !slides && /prefers-color-scheme/i.test(css)) fail("prefers-color-scheme: the paper sheet and board are light only (only slides switch)");
  if (paper && !slides && /light-dark\(/i.test(css)) fail("light-dark(): the paper sheet and board are light only (only slides switch)");

  // Motion only under prefers-reduced-motion: no-preference.
  const unguarded = stripGuardedMotion(css);
  if (/(^|[;{\s])(animation|transition)\s*:/i.test(unguarded)) fail("animation or transition outside @media (prefers-reduced-motion: no-preference)");

  // Look rules.
  if (/linear-gradient|conic-gradient/i.test(css)) fail("gradient: the look is flat (only the .dots grid is allowed)");
  // Arc rounds its boxes, in its own rules block; a page adds no radius of its own.
  const ownCss = theme.rules ? css.replace(theme.rules.replace(/\/\*[\s\S]*?\*\//g, ""), "") : css;
  const radii = [...ownCss.matchAll(/border-radius\s*:\s*([^;}]+)/gi)].map((m) => (m[1] ?? "").trim());
  if (radii.some((r) => r !== "50%")) fail(paper ? "border-radius: boxes are square (only the terminal dots are round)" : "border-radius: the theme rules set every radius");
  if (/box-shadow\s*:[^;}]*\d+px\s+\d+px\s+[1-9]\d*px/i.test(css)) fail("blurred shadow: neither theme has one");

  const nowRows = (html.match(/class="box lift ph\b/g) ?? []).length;
  if (nowRows > 1) fail(`${nowRows} phase rows in the now state; a plan has one`);
  const nowLane = (html.match(/class="kick now">[^<]*·\s*now/gi) ?? []).length;
  if (nowLane > 1) fail(`${nowLane} lane boxes in the now state; a plan has one`);
  if (/scroll-snap-(type|align)\s*:\s*(?!none)/i.test(css)) fail("scroll snapping: it pulls the reader back mid-scroll; slides scroll freely (look.md)");
  if (slides) {
    html.split(/<section class="slide\b/).slice(1).forEach((part, i) => {
      const lifts = (part.match(/class="box lift\b/g) ?? []).length;
      if (lifts > 1) fail(`slide ${i + 1} has ${lifts} shadowed boxes; one per view`);
    });
  }
  const alerts = (html.match(/class="box alert\b/g) ?? []).length;
  if (alerts > 2) warn(`${alerts} risk boxes; keep one red frame per view`);

  // In-page links point at an id on the page.
  const ids = new Set([...html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]));
  for (const m of html.matchAll(/\bhref\s*=\s*["']#([^"']*)["']/gi)) {
    if (!ids.has(m[1])) fail(`link to #${m[1]}, which is not an id on the page`);
  }

  // Images and private paths.
  for (const m of html.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    if (!/^(https:|data:)/i.test(m[1] ?? "")) fail(`image not from https: or data: (${m[1]})`);
  }
  const local = /(\/home\/|\/Users\/|\/tmp\/|[A-Z]:\\Users\\)/.exec(html.replace(/<style[\s\S]*?<\/style>/gi, ""));
  if (local) fail(`local path at line ${lineOf(html, html.indexOf(local[0]))}`);

  // Soft checks.
  if (!/<title>[^<]+<\/title>/i.test(html)) warn("missing <title>");
  if (!/name=["']viewport["']/i.test(html)) warn("missing viewport meta");
  if (!/<html[^>]*\blang=/i.test(html)) warn("missing lang on <html>");
  const text = html.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  if (/—/.test(text)) warn("em dash in the text");

  return { fails, warns };
}

/** The themes `html` is checked against: the one it names, if it exists, and the default. */
const themesFor = Effect.fnUntraced(function* (html: string) {
  const names = yield* themeNames;
  const name = pageTheme(html);
  const fallback = yield* readTheme(DEFAULT_THEME);
  if (fallback === null) return yield* Effect.die(new Error(`no themes/${DEFAULT_THEME}.css`));
  return { names, named: name === null ? null : yield* readTheme(name), fallback } satisfies ThemeSet;
});

/** Lints each file, printing as it goes. True when none failed. */
const lintFiles = Effect.fnUntraced(function* (files: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem;
  let failed = false;
  for (const file of files) {
    const read = yield* Effect.result(readText(file));
    if (read._tag === "Failure") {
      yield* Console.log(`FAIL ${file}: cannot read (${failureCode(read.failure)})`);
      failed = true;
      continue;
    }
    const html = read.success;
    const { fails, warns } = lint(html, yield* themesFor(html));
    const size = yield* fs.stat(file);
    if (Number(size.size) > MAX_BYTES) fails.push(`over ${MAX_BYTES / 1024} KiB`);
    for (const f of fails) yield* Console.log(`FAIL ${file}: ${f}`);
    for (const w of warns) yield* Console.log(`WARN ${file}: ${w}`);
    if (!fails.length) yield* Console.log(`PASS ${file}`);
    if (fails.length) failed = true;
  }
  return failed;
});

const command = Command.make(
  "lint.ts",
  { pages: Argument.String("page.html").pipe(Argument.variadic(), Argument.withDescription("A plan page to check")) },
  Effect.fnUntraced(function* ({ pages }) {
    if (pages.length === 0) return yield* stop("usage: lint.ts <page.html> [more.html ...]");
    if (yield* lintFiles(pages)) return yield* new Stop({ message: "", code: 1 });
  }),
).pipe(Command.withDescription("Lint plan pages. Exit 0 when no FAIL, 1 on any FAIL, 2 on bad usage"));

if (import.meta.main) main(Command.run(command, { version: "0.1.0" }));
