#!/usr/bin/env node
/**
 * Lint an HTML response page against this skill's static page contract and motion rules.
 * The contract is what Postplan 0.0.4 required; publishing uses postplan@0.0.6, whose checker
 * allows more; this script does not. Local and offline; run `postplan check` before upload.
 *
 *   node lint.ts [--scripted] <file.html> [more.html ...]
 *
 * Exit 0 when no FAIL, 1 on any FAIL, 2 on bad usage.
 * --scripted checks a page on level 1's scripted rung instead: one plain inline <script>
 * is allowed, with no network, no storage, no eval and no animation API.
 */
import { Console, Effect, FileSystem, Path } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { failureCode, main, markFailed, readText, skillDirectory, stop } from "./lib.ts";

const MAX_BYTES = 512 * 1024;
const USAGE = "usage: lint.ts [--scripted] <file.html> [more.html ...]";

const formatLines = (lines: ReadonlyArray<number>): string => lines.slice(0, 5).join(",");

/** 1-indexed line numbers (first 5) where `re` matches anywhere in the document. */
const docLines = (text: string, re: RegExp): string => {
  const hits: Array<number> = [];
  const raw = text.split("\n");
  for (let i = 0; i < raw.length && hits.length < 5; i++) {
    if (re.test(raw[i]!)) hits.push(i + 1);
  }
  return formatLines(hits);
};

/** 1-indexed line numbers (first 5) where `re` matches inside <style>...</style> blocks. */
const cssLines = (text: string, re: RegExp): string => {
  const hits: Array<number> = [];
  const raw = text.split("\n");
  let inStyle = false;
  for (let i = 0; i < raw.length && hits.length < 5; i++) {
    const line = raw[i]!;
    if (/<style\b/i.test(line)) inStyle = true;
    if (inStyle && re.test(line.toLowerCase())) hits.push(i + 1);
    if (/<\/style>/i.test(line)) inStyle = false;
  }
  return formatLines(hits);
};

/** 1-indexed line numbers (first 5) where `re` matches inside <script>...</script> bodies. */
const scriptLines = (text: string, re: RegExp): string => {
  const hits: Array<number> = [];
  const raw = text.split("\n");
  let inScript = false;
  for (let i = 0; i < raw.length && hits.length < 5; i++) {
    let rest = raw[i]!.toLowerCase();
    let hit = false;
    while (rest.length > 0) {
      if (!inScript) {
        const open = rest.indexOf("<script");
        if (open < 0) break;
        const closeOpen = rest.indexOf(">", open);
        if (closeOpen < 0) {
          inScript = true;
          break;
        }
        rest = rest.slice(closeOpen + 1);
        inScript = true;
      }
      const closeTag = rest.indexOf("</script");
      const seg = closeTag >= 0 ? rest.slice(0, closeTag) : rest;
      if (re.test(seg)) hit = true;
      if (closeTag < 0) break;
      inScript = false;
      rest = rest.slice(closeTag + 8);
    }
    if (hit) hits.push(i + 1);
  }
  return formatLines(hits);
};

/** 1-indexed line numbers (first 5) where `re` matches visible prose (outside style/script/svg/pre/code/tags). */
const proseLines = (text: string, re: RegExp): string => {
  const hits: Array<number> = [];
  const raw = text.split("\n");
  let skipTag: string | null = null;
  for (let i = 0; i < raw.length && hits.length < 5; i++) {
    let line = raw[i]!.toLowerCase();
    if (skipTag !== null) {
      const closeRe = new RegExp(`<\\/${skipTag}>`);
      const m = closeRe.exec(line);
      if (!m) continue;
      line = line.slice(m.index + m[0].length);
      skipTag = null;
    }
    line = line.replace(/<(style|script|svg|pre)\b[^>]*>[\s\S]*?<\/\1>/g, "");
    const openMatch = /<(style|script|svg|pre)(?:[\s>]|$)/.exec(line);
    if (openMatch) {
      skipTag = openMatch[1]!;
      line = line.slice(0, openMatch.index);
    }
    line = line.replace(/<code\b[^>]*>[^<]*<\/code>/g, "");
    line = line.replace(/<[^>]+>/g, " ");
    if (re.test(line)) hits.push(i + 1);
  }
  return formatLines(hits);
};

/** Opening line numbers (first 5) of non-decorative SVGs missing a <title> or <desc>. */
const unnamedSvgs = (text: string): string => {
  const hits: Array<number> = [];
  const raw = text.split("\n");
  let openLine = 0;
  let hidden = false;
  let hasTitle = false;
  let hasDesc = false;
  for (let i = 0; i < raw.length && hits.length < 5; i++) {
    const line = raw[i]!;
    if (/<svg\b/i.test(line)) {
      openLine = i + 1;
      hidden = /aria-hidden="true"/i.test(line);
      hasTitle = false;
      hasDesc = false;
    }
    if (openLine > 0) {
      if (/<title\b/i.test(line)) hasTitle = true;
      if (/<desc\b/i.test(line)) hasDesc = true;
      if (/<\/svg>/i.test(line)) {
        if (!hidden && !(hasTitle && hasDesc)) hits.push(openLine);
        openLine = 0;
      }
    }
  }
  return formatLines(hits);
};

/** Theme name declared inside the page's <style> block, or null. */
const detectTheme = (text: string): string | null => {
  const raw = text.split("\n");
  let inStyle = false;
  for (const line of raw) {
    if (/<style\b/i.test(line)) inStyle = true;
    if (inStyle) {
      const m = /\/\*\s*theme:\s*([a-z][a-z0-9-]*)/.exec(line);
      if (m) return m[1]!;
    }
    if (/<\/style>/i.test(line)) inStyle = false;
  }
  return null;
};

/** Font <link> tags permitted by a theme file (`/* link: <link ...> *\/`). */
const parseAllowedLinks = (themeCss: string): ReadonlyArray<string> => {
  const out: Array<string> = [];
  for (const line of themeCss.split("\n")) {
    const m = /^\/\* link: (<link [^>]*>) \*\/$/.exec(line.trim());
    if (m) out.push(m[1]!);
  }
  return out;
};

export interface LintResult {
  readonly fails: ReadonlyArray<string>;
  readonly warns: ReadonlyArray<string>;
}

export interface LintOptions {
  readonly scripted: boolean;
  readonly bytes: number;
  readonly themeCss: string | null;
  readonly themeName: string | null;
}

const SECRET_RE =
  /[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s:@/"'<>`]*:[^\s:@/"'<>`]+@|-----BEGIN ([A-Z ]+ )?PRIVATE KEY-----|sk-ant-[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9]{32,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[abeprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|whsec_[A-Za-z0-9_-]{12,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\./;

const FILLER_RE =
  /(^|[^a-z])(utiliz(e|es|ed|ing)|prior to|in order to|leverag(e|es|ed|ing)|commenc(e|es|ed)|facilitat(e|es|ed)|it is important to note)([^a-z]|$)/;

/** Pure HTML response linter. */
export const lintHtml = (text: string, opts: LintOptions): LintResult => {
  const fails: Array<string> = [];
  const warns: Array<string> = [];
  const fail = (msg: string) => fails.push(msg);
  const warn = (msg: string) => warns.push(msg);

  if (opts.bytes > MAX_BYTES) fail(`size: ${opts.bytes} bytes, budget is ${MAX_BYTES} (512 KiB)`);

  if (!opts.scripted) {
    const at = docLines(text, /<script/i);
    if (at) fail(`<script> at line ${at}; draw it in SVG/CSS, or build a scripted page and lint it with --scripted`);
  } else {
    const count = (text.match(/<script/gi) ?? []).length;
    if (count === 0) warn("no <script>; a page without one is a static page, lint it without --scripted");
    if (count > 1) fail(`${count} <script> tags; a scripted page has one`);
    let at = docLines(text, /<script\s[^>]*src\s*=/i);
    if (at) fail(`<script src> at line ${at}; inline the script (Postplan rejects src, and pages load nothing)`);
    at = docLines(text, /<script\s/i);
    if (at) fail(`<script> with attributes at line ${at}; use a plain <script>`);
    at = scriptLines(text, /fetch\s*\(|xmlhttprequest|websocket|eventsource|sendbeacon|import\s*\(|rtcpeerconnection/);
    if (at) fail(`network call at line ${at}; a scripted page sends nothing (that is a level 2 app)`);
    at = scriptLines(text, /localstorage|sessionstorage|indexeddb|document\.cookie|caches\./);
    if (at) fail(`storage at line ${at}; a scripted page keeps nothing (that is a level 2 app)`);
    at = scriptLines(text, /eval\s*\(|new\s+function|innerhtml|outerhtml|insertadjacenthtml|document\.write/);
    if (at) fail(`code or markup from a string at line ${at}; build nodes with createElement and textContent`);
    at = scriptLines(text, /window\.(open|top|parent|opener)|postmessage/);
    if (at) fail(`reaches outside its frame at line ${at}; a scripted page talks to nothing`);
    at = scriptLines(text, /\.animate\s*\(/);
    if (at) fail(`animate() at line ${at}; motion stays CSS on a page, so toggle a class or attribute`);
    if (!/<[a-z][^>]*\shidden(?:[\s>=]|$)/i.test(text)) {
      warn("nothing starts hidden; controls the script wires up should start hidden, so the page reads without the script");
    }
  }

  let at = docLines(text, /<[a-z][^>]*\son[a-z]+\s*=/i);
  if (at) fail(`on*= handler at line ${at}`);
  at = docLines(text, /(href|src)=["']?\s*javascript:/i);
  if (at) fail(`javascript: URL at line ${at}`);

  // Theme <link> allowlist.
  const allowedLinks = opts.themeCss !== null ? parseAllowedLinks(opts.themeCss) : [];
  if (opts.themeName !== null && opts.themeCss === null) {
    fail(`theme "${opts.themeName}" has no themes/${opts.themeName}.css`);
  }
  const allowedSet = new Set(allowedLinks);
  const badLinkLines: Array<number> = [];
  const rawLines = text.split("\n");
  for (let i = 0; i < rawLines.length && badLinkLines.length < 5; i++) {
    let rest = rawLines[i]!;
    while (rest.length > 0) {
      const m = /<link[\s>/]/i.exec(rest);
      if (!m) break;
      const from = rest.slice(m.index);
      const end = from.indexOf(">");
      const tag = end >= 0 ? from.slice(0, end + 1) : from;
      if (!allowedSet.has(tag)) {
        badLinkLines.push(i + 1);
        break;
      }
      rest = end >= 0 ? from.slice(end + 1) : "";
    }
  }
  if (badLinkLines.length > 0) {
    const lineList = formatLines(badLinkLines);
    if (allowedLinks.length > 0 && opts.themeName) {
      fail(`<link> at line ${lineList} is not one of the ${opts.themeName} theme's font links; apply-theme.ts adds them`);
    } else {
      fail(`<link> is blocked, line ${lineList}; inline the CSS`);
    }
  } else if (allowedLinks.length > 0 && opts.themeName) {
    const lastLink = allowedLinks[allowedLinks.length - 1]!;
    if (!text.includes(lastLink)) warn(`${opts.themeName} theme without its font links; readers see the fallback fonts`);
  }

  at = docLines(text, /<(form|iframe|embed|object|applet|base)[\s>/]/i);
  if (at) fail(`blocked tag at line ${at}`);
  at = docLines(text, /http-equiv=["']?refresh/i);
  if (at) fail(`meta refresh at line ${at}`);
  at = docLines(text, /(href|src)=["']?file:/i);
  if (at) fail(`file: URL at line ${at}`);

  // Images must come from https: or data:
  const badImgLines: Array<number> = [];
  for (let i = 0; i < rawLines.length && badImgLines.length < 5; i++) {
    for (const m of rawLines[i]!.matchAll(/<img[^>]*\bsrc=["']?([^"'\s>]+)/gi)) {
      if (!/^(https:|data:)/i.test(m[1]!)) {
        badImgLines.push(i + 1);
        break;
      }
    }
  }
  if (badImgLines.length > 0) fail(`image not from https: or data: at line ${formatLines(badImgLines)}; local images do not load`);

  at = cssLines(text, /@import/);
  if (at) fail(`@import at line ${at}; external CSS does not load`);
  at = cssLines(text, /@font-face/);
  if (at) fail(`@font-face at line ${at}; use system font stacks`);

  // Privacy: Postplan pages are public to anyone with the link.
  at = docLines(text, /\/home\/|\/Users\/|\/tmp\/|\/private\/var\//i);
  if (at) fail(`local path at line ${at}; use repo-relative paths`);
  at = docLines(text, SECRET_RE);
  if (at) fail(`possible secret or credential at line ${at}; redact keys, tokens and password URLs`);

  // Motion rules.
  if (cssLines(text, /animation(?:-name)?\s*:\s*[^n;}]/) && !cssLines(text, /prefers-reduced-motion/)) {
    fail("animation without a prefers-reduced-motion guard");
  }
  at = cssLines(text, /animation-timeline/);
  if (at) fail(`scroll-driven animation at line ${at}; content stays hidden in T3's frame`);

  // Diagrams and charts.
  const badBarsLines: Array<number> = [];
  for (let i = 0; i < rawLines.length && badBarsLines.length < 5; i++) {
    for (const m of rawLines[i]!.matchAll(/<[a-z]+[^>]*\bclass="(?:bars|[^"]* bars)(?: [^"]*)?"[^>]*>/g)) {
      const tag = m[0]!;
      if (!(/role="img"[^>]*aria-label/.test(tag) || /aria-label[^>]*role="img"/.test(tag))) {
        badBarsLines.push(i + 1);
        break;
      }
    }
  }
  if (badBarsLines.length > 0) {
    fail(`bar chart at line ${formatLines(badBarsLines)} needs role="img" and an aria-label that says what it shows`);
  }
  at = unnamedSvgs(text);
  if (at) fail(`<svg> at line ${at} needs a <title> and a <desc> (or aria-hidden="true" if decorative)`);

  // Motion taste warnings.
  at = cssLines(text, /transition(?:-property)?\s*:(?:[^;}]*[ ,])?\s*all(?:[ ;,}]|$)/);
  if (at) warn(`transition: all at line ${at}; list the exact properties`);
  at = cssLines(text, /ease-in(?:[^-]|$)/);
  if (at) warn(`ease-in at line ${at}; use ease-out (or the template's --ease)`);

  // Links, dates and leftovers.
  const bareLinkLines: Array<number> = [];
  for (let i = 0; i < rawLines.length && bareLinkLines.length < 5; i++) {
    for (const m of rawLines[i]!.matchAll(/<a[^>]*href="https?:\/\/[^>]*>/gi)) {
      const tag = m[0]!;
      if (!(/target="_blank"[^>]*rel="[^"]*noopener/i.test(tag) || /rel="[^"]*noopener[^>]*target="_blank"/i.test(tag))) {
        bareLinkLines.push(i + 1);
        break;
      }
    }
  }
  if (bareLinkLines.length > 0) {
    fail(`external link without target="_blank" rel="noopener noreferrer" at line ${formatLines(bareLinkLines)}`);
  }
  if (/<title>Two To Four Words<\/title>/i.test(text)) warn("the template's placeholder title is still there");
  at = docLines(text, /[0-9]+ (?:minutes?|hours?|days?|weeks?|months?) ago/i);
  if (at) warn(`relative date at line ${at}; write the absolute date, the page outlives today`);

  // House style and metadata.
  if (!/<title>[^<]+<\/title>/i.test(text)) warn("no <title>");
  if (!/name=["']?viewport/i.test(text)) warn("no viewport meta");
  at = docLines(text, /—/);
  if (at) warn(`em dash at line ${at}; house style avoids them`);
  at = proseLines(text, FILLER_RE);
  if (at) warn(`wordy filler at line ${at}; prefer plain words (use, before, to, start)`);

  return { fails, warns };
};

const lintFile = Effect.fn("lintFile")(function* (file: string, scripted: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* Console.log(file);
  if (!(yield* fs.exists(file))) {
    yield* Console.log("  FAIL no such file");
    return false;
  }
  const rawBytes = yield* fs
    .readFile(file)
    .pipe(Effect.catchTag("PlatformError", (e) => Effect.as(Console.log(`  FAIL cannot read (${failureCode(e)})`), null)));
  if (rawBytes === null) return false;
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(rawBytes);
  const themeName = detectTheme(text);
  let themeCss: string | null = null;
  if (themeName !== null) {
    const themePath = path.join(yield* skillDirectory, "themes", `${themeName}.css`);
    if (yield* fs.exists(themePath)) themeCss = yield* readText(themePath);
  }
  const { fails, warns } = lintHtml(text, { scripted, bytes: rawBytes.byteLength, themeCss, themeName });
  for (const f of fails) yield* Console.log(`  FAIL ${f}`);
  for (const w of warns) yield* Console.log(`  WARN ${w}`);
  if (fails.length === 0) {
    yield* Console.log(`  PASS (${warns.length} warning(s), ${rawBytes.byteLength} bytes)`);
    return true;
  }
  return false;
});

const command = Command.make(
  "lint.ts",
  {
    files: Argument.String("file.html").pipe(Argument.variadic(), Argument.withDescription("HTML pages to lint")),
    scripted: Flag.Boolean("scripted").pipe(Flag.withDefault(false), Flag.withDescription("Check a scripted-rung page")),
    help: Flag.Boolean("help").pipe(Flag.withAlias("h"), Flag.withDefault(false), Flag.withDescription("Print usage")),
  },
  ({ files, scripted, help }) =>
    Effect.gen(function* () {
      if (help) return yield* Console.log(USAGE);
      if (files.length === 0) return yield* stop(USAGE, 2);
      let failed = false;
      for (const f of files) {
        if (!(yield* lintFile(f, scripted))) failed = true;
      }
      if (failed) yield* markFailed(1);
    }),
).pipe(Command.withDescription("Lint an arc-html-response page"));

if (import.meta.main) main(Command.run(command, { version: "0.1.0" }), (m) => `${m}\n${USAGE}`);
