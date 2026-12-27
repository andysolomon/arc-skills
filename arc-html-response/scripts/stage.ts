#!/usr/bin/env node
// Capture a Stageshow still as static HTML and CSS for the kit's `stage` shell. The demo is
// rendered in headless Chrome from Stageshow's own playground (or any page that mounts it),
// then the laid-out DOM is copied out with only the CSS rules it uses, scoped under the shell.
// No script ships: the result passes the page contract like any other block.
//
//   node stage.ts --stageshow <stageshow dir> --url "http://127.0.0.1:5173/?capture=static-card&still=1" \
//                  --slug billing --label "Customers list with Jackson Hot Yoga selected" --out <dir>/billing \
//                  [--select .ss-fit] [--theme light|dark|both] [--compact 358]
//
// --stageshow  the installed stageshow skill folder, after `npm install` there. playwright-core
//              is loaded from it, not from this skill's packages.
// --url        a page that renders one still. For the playground, run `npm run dev` in the
//              stageshow folder and use ?capture=<example>&still=1. A host app's route works too.
// --select     the element to copy (default .ss-fit, the stage root).
// --slug       names the shell class (.stage-<slug>) and prefixes every id.
// --label      what the still shows, in one sentence: the aria-label screen readers get.
// --theme      light (default), dark, or both. both captures twice and switches with
//              prefers-color-scheme, so the page's dark and light modes each get a matching UI.
// --compact    phone column width for the compact design (default 358). Skipped when the
//              stage has no compact design; it then scrolls inside its shell on narrow screens.
// --out        writes <out>.css (paste into the page's <style>, after the kit's stage block)
//              and <out>.html (paste into the page). Prints sizes and warnings to stderr.
// Needs Chrome: CHROME_PATH, else the installed Chrome channel. Exits 2 on bad input or a
// failed capture, with the reason on stderr.

import { createRequire } from "node:module";
import { Console, Effect, FileSystem, Path } from "effect";
import { Command, Flag } from "effect/cli";
import { headerHelp, main, stop } from "./lib.ts";

/** A CSS rule kept from the page, with the at-rules around it. */
interface Entry {
  readonly wrap: ReadonlyArray<string>;
  text: string;
}
/** What collect() copies out of the page. */
interface Collected {
  html: string;
  readonly entries: Array<Entry>;
  readonly warnings: ReadonlyArray<string>;
  readonly layout: string;
  readonly width: number;
}
interface Variant extends Collected {
  readonly key: string;
  readonly t: string;
  readonly size: "wide" | "compact";
}

/** The parts of Playwright that this script uses. */
interface Page {
  readonly goto: (url: string, options: { readonly waitUntil: "networkidle"; readonly timeout: number }) => Promise<unknown>;
  readonly waitForSelector: (selector: string, options: { readonly timeout: number }) => Promise<unknown>;
  readonly waitForTimeout: (ms: number) => Promise<void>;
  readonly addInitScript: (fn: () => void) => Promise<void>;
  readonly evaluate: <A, B = undefined>(fn: (arg: B) => A | Promise<A>, arg?: B) => Promise<A>;
  readonly close: () => Promise<void>;
}
interface Browser {
  readonly newPage: (options: { readonly viewport: { readonly width: number; readonly height: number }; readonly reducedMotion: "reduce"; readonly colorScheme: "dark" | "light" }) => Promise<Page>;
  readonly close: () => Promise<void>;
}
interface Playwright {
  readonly chromium: { readonly launch: (options: { readonly executablePath: string } | { readonly channel: string }) => Promise<Browser> };
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** playwright-core as the stageshow folder installed it. */
const loadPlaywright = Effect.fnUntraced(function* (ssDir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const die = (msg: string) => stop(`stage.ts: ${msg}`);
  const notInstalled = () => die(`playwright-core is not installed in ${ssDir}; run npm install there first`);
  // Resolve playwright-core from this folder only. Node's normal lookup walks up to
  // parent node_modules, so a machine that already has playwright-core would look
  // installed when `npm install` was never run in the stageshow folder.
  const pwPkg = path.resolve(ssDir, "node_modules", "playwright-core", "package.json");
  if (!(yield* fs.exists(pwPkg))) return yield* notInstalled();
  return yield* Effect.try({ try: () => createRequire(pwPkg)("playwright-core") as Playwright, catch: (e) => e }).pipe(Effect.catch(notInstalled));
});

// Runs in the page: copy the element's DOM and the CSS rules that reach it.
function collect({ select, scope, prefix }: { readonly select: string; readonly scope: string; readonly prefix: string }): Collected | { readonly error: string } {
  const root = document.querySelector(select);
  if (!root) return { error: `nothing matches ${select}` };
  const warnings: Array<string> = [];
  const inRoot = (sel: string) => {
    try { return [...document.querySelectorAll(sel)].some(e => root === e || root.contains(e)); } catch { return false; }
  };
  // Probe class on the parent stands in for the shell, to test that a scoped selector still matches.
  const probe = 'stage-capture-probe';
  root.parentElement!.classList.add(probe);
  const DYNAMIC = /:(hover|focus|focus-visible|focus-within|active|visited|target)\b/;
  const PSEUDO_EL = /::?(before|after|placeholder|marker|selection|backdrop|first-letter|first-line|-webkit-[\w-]+|-moz-[\w-]+)(\([^)]*\))?/g;
  const splitList = (text: string) => {
    const parts: Array<string> = []; let depth = 0, cur = '';
    for (const ch of text) {
      if (ch === '(' || ch === '[') depth++;
      if (ch === ')' || ch === ']') depth--;
      if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts;
  };
  const scopeSel = (sel: string): string | null => {
    if (DYNAMIC.test(sel)) return null; // a still has no hover or focus
    const bare = sel.replace(PSEUDO_EL, '') || '*';
    if (!inRoot(bare)) return null;
    // A leading :root, html or body holds tokens the stage reads: move them onto the shell.
    const lifted = sel.replace(/^(:root|html|body)(?=$|[\s>~+])/, '');
    if (lifted !== sel) {
      const rest = lifted.trim();
      return rest ? `${scope} ${rest.replace(/^[>~+]\s*/, '')}` : scope;
    }
    const bareTest = `.${probe} ${bare}`;
    const viaShell = inRoot(bareTest) || inRoot(`.${probe} > ${bare}`);
    if (!viaShell && /#example\b/.test(sel)) return null; // the playground's own frame
    if (!viaShell) { warnings.push(`dropped a rule that depends on context outside the stage: ${sel}`); return null; }
    return `${scope} ${sel}`;
  };
  const cleanDecls = (text: string) => text.replace(/(^|;)\s*(animation|transition)[\w-]*\s*:[^;]*(?=;|$)/g, '$1').replace(/^;\s*/, '').replace(/;\s*;/g, ';').trim();
  // Each kept rule is one entry with the at-rule preludes around it, so variants can be merged
  // rule by rule and regrouped without breaking a block.
  const entries: Array<Entry> = [];
  const walk = (rules: CSSRuleList, wrap: ReadonlyArray<string>): void => {
    for (const r of rules) {
      if (r instanceof CSSStyleRule) {
        const sels = splitList(r.selectorText).map(scopeSel).filter(Boolean);
        if (!sels.length) continue;
        const decls = cleanDecls(r.style.cssText);
        const nested = r.cssRules && r.cssRules.length ? [...r.cssRules].map((n) => n.cssText).join('') : '';
        if (decls || nested) entries.push({ wrap, text: `${sels.join(',')}{${decls}${nested}}` });
      } else if (typeof CSSLayerBlockRule !== 'undefined' && r instanceof CSSLayerBlockRule) {
        // Kept as a layer: Stageshow layers its kit so a demo's own rules always win, and keeps
        // only its host-page guards unlayered. The capture keeps that order.
        walk(r.cssRules, [...wrap, `@layer ${r.name}`]);
      } else if (r instanceof CSSMediaRule) {
        if (/prefers-reduced-motion:\s*no-preference/.test(r.conditionText)) continue; // motion only
        walk(r.cssRules, [...wrap, `@media ${r.conditionText}`]);
      } else if (r instanceof CSSSupportsRule) {
        walk(r.cssRules, [...wrap, `@supports ${r.conditionText}`]);
      } else if (typeof CSSContainerRule !== 'undefined' && r instanceof CSSContainerRule) {
        walk(r.cssRules, [...wrap, `@container ${r.conditionText}`]);
      }
      // @keyframes, @font-face, @import, @property and layer statements are left out: a still
      // doesn't move, and the page contract allows no web fonts or imports.
    }
  };
  for (const sheet of document.styleSheets) {
    try { walk(sheet.cssRules, []); } catch { warnings.push(`couldn't read a stylesheet (${sheet.href || 'inline'})`); }
  }
  root.parentElement!.classList.remove(probe);

  const clone = root.cloneNode(true) as Element;
  clone.querySelectorAll('script,style,link,iframe,object,embed,noscript').forEach(n => n.remove());
  // The frame is one role="img" with the capture's label, so the icons inside are decoration.
  clone.querySelectorAll('svg').forEach(n => { n.setAttribute('aria-hidden', 'true'); n.setAttribute('focusable', 'false'); });
  const ids = new Map<string, string>();
  clone.querySelectorAll('[id]').forEach(n => { const next = `${prefix}${n.id.replace(/[^\w-]/g, '')}`; ids.set(n.id, next); n.id = next; });
  for (const n of [clone, ...clone.querySelectorAll('*')]) {
    for (const a of [...n.attributes]) {
      if (/^on/i.test(a.name)) { n.removeAttribute(a.name); continue; }
      let v = a.value;
      for (const [from, to] of ids) {
        v = v.split(`url(#${from})`).join(`url(#${to})`).split(`url("#${from}")`).join(`url(#${to})`);
        if ((a.name === 'href' || a.name === 'xlink:href') && v === `#${from}`) v = `#${to}`;
        if (/^aria-(labelledby|describedby|controls)$|^for$/.test(a.name)) v = v.split(/\s+/).map(t => t === from ? to : t).join(' ');
      }
      if (v !== a.value) n.setAttribute(a.name, v);
    }
  }
  const layout = root.querySelector<HTMLElement>('.ss-stage')?.dataset.layout || (root as HTMLElement).dataset.layout || 'wide';
  return { html: clone.outerHTML, entries, warnings, layout, width: root.getBoundingClientRect().width };
}


// Local images and CSS url()s become data: URIs (pages load images from https: and data: only).
const inlineAssets = Effect.fnUntraced(function* (page: Page, original: string) {
  let text = original;
  const refs = new Set<string>();
  for (const m of text.matchAll(/(?:src|href)="([^"]+)"|url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
    const ref = (m[1] || m[2])!.replace(/&amp;/g, "&");
    if (/^(data:|https:|#)/.test(ref)) continue;
    refs.add(ref);
  }
  for (const ref of refs) {
    const dataUrl = yield* Effect.promise(() =>
      page.evaluate(async (ref: string) => {
        const res = await fetch(ref);
        if (!res.ok) return null;
        const blob = await res.blob();
        return await new Promise<string | null>((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result as string); fr.readAsDataURL(blob); });
      }, ref).catch(() => null),
    );
    if (!dataUrl) {
      yield* Console.error(`stage.ts: warning: couldn't inline ${ref}; it won't load on the page`);
      continue;
    }
    text = text.split(ref).join(dataUrl);
  }
  return text;
});

/** One look at the page: one browser window width, in the light or the dark theme. The window is closed when the scope ends. */
const capture = (browser: Browser, url: string, select: string, scope: string, { width, dark, prefix }: { readonly width: number; readonly dark: boolean; readonly prefix: string }) =>
  Effect.scoped(Effect.gen(function* () {
    const page = yield* Effect.acquireRelease(
      Effect.promise(() => browser.newPage({ viewport: { width, height: 1000 }, reducedMotion: "reduce", colorScheme: dark ? "dark" : "light" })),
      (p) => Effect.promise(() => p.close().catch(() => undefined)),
    );
    // Stageshow's film hook: renders every stage in the dark theme.
    if (dark) yield* Effect.promise(() => page.addInitScript(() => { (window as unknown as { __stageshow: object }).__stageshow = { ...((window as unknown as { __stageshow?: object }).__stageshow || {}), theme: "dark" }; }));
    const failed = (e: unknown) => stop(`stage.ts: capture failed at ${url} (width ${width}): ${errorText(e).split("\n")[0]}`);
    const step = <A>(run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: (e) => e }).pipe(Effect.catch(failed));
    yield* step(() => page.goto(url, { waitUntil: "networkidle", timeout: 30000 }));
    yield* step(() => page.waitForSelector(select, { timeout: 15000 }));
    yield* step(() => page.evaluate(() => document.fonts.ready));
    yield* step(() => page.waitForTimeout(400)); // let the stage measure and place its scene
    const got = yield* step(() => page.evaluate(collect, { select, scope, prefix }));
    if ("error" in got) return yield* stop(`stage.ts: ${got.error}`);
    got.html = yield* inlineAssets(page, got.html);
    for (const e of got.entries) e.text = yield* inlineAssets(page, e.text);
    return got;
  }));

const RUNGS = [0.95, 0.9, 0.85, 0.8, 0.75];

/** What goes in the two files, and what to warn about. */
const build = (variants: ReadonlyArray<Variant>, themes: ReadonlyArray<string>, slug: string, label: string) => {
  const scope = `.stage-${slug}`;
  // Union of rules across variants, in first-seen order, then regrouped under their at-rules.
  const seen = new Set<string>();
  const merged: Array<Entry> = [];
  for (const v of variants) for (const e of v.entries) {
    const k = e.wrap.join("\u0000") + "\u0001" + e.text;
    if (!seen.has(k)) { seen.add(k); merged.push(e); }
  }
  let css = "";
  for (let i = 0; i < merged.length;) {
    const wrap = merged[i]!.wrap;
    const group: Array<string> = [];
    while (i < merged.length && merged[i]!.wrap.join("\u0000") === wrap.join("\u0000")) group.push(merged[i++]!.text);
    css += wrap.reduceRight((inner, at) => `${at}{\n${inner}\n}`, group.join("\n")) + "\n";
  }

  const hasCompact = variants.some((v) => v.size === "compact");
  const widthOf = (size: string) => Math.round(variants.find((v) => v.size === size)!.width);
  const designW = widthOf("wide");
  // Every rule only hides, and the default is shown, so the size and theme rules never fight.
  // Size follows the frame's own width (a container query), not the window's, so the same
  // still fits a 728px T3 thread and a full-width Postplan page.
  const sel = (attrs: string, tail = "") => `${scope} .stage-v${attrs}${tail}`;
  let switches = `${scope} .stage-frame{container-type:inline-size}\n`;
  if (themes.length === 2) {
    switches += `@media not (prefers-color-scheme: light){${sel('[data-tone="light"]')}{display:none}}\n`;
    switches += `@media (prefers-color-scheme: light){${sel('[data-tone="dark"]')}{display:none}}\n`;
  }
  // Stageshow scales a stage down to fit its slot. CSS can't divide widths, so the capture
  // steps the zoom in 5% rungs instead, down to 75% before the compact design takes over.
  const ladder = (size: string, w: number, floor: number) => {
    let rungs = "";
    let top = w - 1;
    for (const k of RUNGS) {
      if (k < floor) break;
      const min = Math.ceil(w * k);
      rungs += `@container (min-width:${min}px) and (max-width:${top}px){${sel(`[data-size="${size}"]`, " .ss-fit")}{zoom:${k}}}\n`;
      top = min - 1;
    }
    return { css: rungs, cut: top + 1 };
  };
  const wide = ladder("wide", designW, 0.75);
  switches += wide.css;
  let below = wide.cut;
  if (hasCompact) {
    switches += `@container (min-width:${wide.cut}px){${sel('[data-size="compact"]')}{display:none}}\n`;
    switches += `@container (max-width:${wide.cut - 1}px){${sel('[data-size="wide"]')}{display:none}}\n`;
    const c = ladder("compact", widthOf("compact"), 0.75);
    switches += c.css;
    below = c.cut;
    switches += `@container (max-width:${c.cut - 1}px){${sel('[data-size="compact"]', " .ss-fit")}{zoom:0.75}}\n`;
  } else {
    switches += `@container (max-width:${wide.cut - 1}px){${sel('[data-size="wide"]', " .ss-fit")}{zoom:0.75}}\n`;
  }

  const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const head = `/* stage: ${slug} (captured from Stageshow by scripts/stage.ts; MIT, Benji Taylor) */\n`;
  const html = `<figure class="stage stage-${slug}">\n  <div class="stage-frame" role="img" aria-label="${esc(label)}">\n` +
    variants.map((v) => `    <div class="stage-v" data-size="${v.size}" data-tone="${v.t}">${v.html}</div>`).join("\n") +
    `\n  </div>\n  <figcaption>${esc(label)}</figcaption>\n</figure>\n`;
  return { css: head + switches + css, html, hasCompact, below, designW, warnings: [...new Set(variants.flatMap((v) => v.warnings))] };
};

const command = Command.make(
  "stage.ts",
  {
    stageshow: Flag.String("stageshow").pipe(Flag.optional, Flag.withDescription("The installed stageshow skill folder, after npm install there")),
    url: Flag.String("url").pipe(Flag.optional, Flag.withDescription("A page that renders one still")),
    slug: Flag.String("slug").pipe(Flag.optional, Flag.withDescription("Names the shell class (.stage-<slug>) and prefixes every id")),
    label: Flag.String("label").pipe(Flag.optional, Flag.withDescription("What the still shows, in one sentence: the aria-label")),
    out: Flag.String("out").pipe(Flag.optional, Flag.withDescription("Writes <out>.css and <out>.html")),
    select: Flag.String("select").pipe(Flag.withDefault(".ss-fit"), Flag.withDescription("The element to copy")),
    theme: Flag.String("theme").pipe(Flag.withDefault("light"), Flag.withDescription("light (default), dark, or both")),
    compact: Flag.String("compact").pipe(Flag.withDefault("358"), Flag.withDescription("Phone column width for the compact design")),
    help: Flag.Boolean("help").pipe(Flag.withAlias("h"), Flag.withDefault(false), Flag.withDescription("Print the help")),
  },
  Effect.fnUntraced(function* (args) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const die = (msg: string) => stop(`stage.ts: ${msg}`);
    const noArgs = process.argv.length <= 2;
    if (noArgs || args.help) {
      yield* Console.log(yield* headerHelp(import.meta.url));
      if (noArgs) process.exitCode = 2;
      return;
    }
    const need = (value: { readonly _tag: string; readonly value?: string }, name: string) => (value._tag === "Some" ? Effect.succeed(value.value as string) : die(`--${name} is required`));
    const ssDir = path.resolve(yield* need(args.stageshow, "stageshow"));
    const url = yield* need(args.url, "url");
    const slug = yield* need(args.slug, "slug");
    const label = yield* need(args.label, "label");
    const out = yield* need(args.out, "out");
    const { select, theme } = args;
    const compactW = Number(args.compact);
    if (!/^[a-z][a-z0-9-]*$/.test(slug)) return yield* die("--slug must be lowercase letters, digits and hyphens, starting with a letter");
    if (!["light", "dark", "both"].includes(theme)) return yield* die("--theme must be light, dark or both");
    if (!Number.isFinite(compactW) || compactW < 240) return yield* die("--compact must be a width of 240 or more");
    if (!(yield* fs.exists(path.resolve(ssDir, "package.json")))) return yield* die(`no package.json in ${ssDir}; pass the stageshow skill folder`);

    const pw = yield* loadPlaywright(ssDir);
    const themes = theme === "both" ? ["light", "dark"] : [theme];
    const variants = yield* Effect.scoped(Effect.gen(function* () {
      const executable = process.env.CHROME_PATH;
      const browser = yield* Effect.acquireRelease(
        Effect.tryPromise({ try: () => pw.chromium.launch(executable ? { executablePath: executable } : { channel: "chrome" }), catch: (e) => e }).pipe(
          Effect.catch(() => die(`couldn't start Chrome${executable ? ` at ${executable}` : ""}; install Chrome or set CHROME_PATH to a Chrome or Chromium binary`)),
        ),
        (b) => Effect.promise(() => b.close().catch(() => undefined)),
      );
      const found: Array<Variant> = [];
      for (const t of themes) {
        const wide = yield* capture(browser, url, select, `.stage-${slug}`, { width: 1400, dark: t === "dark", prefix: `${slug}-${t}-w-` });
        found.push({ key: `wide-${t}`, t, size: "wide", ...wide });
        const narrow = yield* capture(browser, url, select, `.stage-${slug}`, { width: compactW, dark: t === "dark", prefix: `${slug}-${t}-c-` });
        if (narrow.layout === "compact") found.push({ key: `compact-${t}`, t, size: "compact", ...narrow });
      }
      return found;
    }));

    const built = build(variants, themes, slug, label);
    yield* fs.writeFileString(`${out}.css`, built.css);
    yield* fs.writeFileString(`${out}.html`, built.html);
    for (const w of built.warnings) yield* Console.error(`stage.ts: warning: ${w}`);
    if (!built.hasCompact) yield* Console.error(`stage.ts: warning: no compact design; in a frame under ${built.below}px the stage scrolls inside its shell. Stageshow asks for a compact design for any demo that can sit in a phone column.`);
    const kb = (n: number) => (n / 1024).toFixed(1);
    const bytes = (text: string) => new TextEncoder().encode(text).length;
    const cssB = bytes(built.css);
    const htmlB = bytes(built.html);
    yield* Console.error(`stage.ts: ${variants.map((v) => v.key).join(", ")} · design width ${built.designW}px · css ${kb(cssB)} KiB · html ${kb(htmlB)} KiB`);
    if (cssB + htmlB > 150 * 1024) yield* Console.error("stage.ts: warning: over 150 KiB; the page budget is 512 KiB");
  }),
).pipe(Command.withDescription("Capture a Stageshow still as static HTML and CSS"));

if (import.meta.main) main(Command.run(command, { version: "0.1.0" }), (message) => `stage.ts: ${message}`);
