#!/usr/bin/env node
// Capture one pose of a Hairline figure as a static SVG for the kit's `hairline` shell. The
// figure's page (hairline-<name>.html, from the hairline-create skill) is opened in headless
// Chrome, held still, and its <svg> copied out with ids prefixed and a title and desc added.
// No script ships: the page's CSS gives the strokes their colours (see the kit's hairline block).
//
//   node hairline.ts --page hairline-funnel.html --slug funnel \
//                     --title "Sales funnel" --desc "Four trays step down, each narrower ..." \
//                     [--at 220,120] [--hairline <hairline-create dir>] --out <dir>/funnel.svg
//
// --page      the figure's built page, hairline-<name>.html.
// --slug      prefixes every id (<slug>-…) and names the title and desc ids.
// --title     a short name for the figure: the svg's <title>.
// --desc      one sentence on what the pose shows: the svg's <desc>.
// --at        a viewBox point (400 x 320) to hold the pointer on, so the pose shows the figure
//             answering. Take it from look.mjs, which prints one for --answer. Without it, the
//             rest pose is captured: rest is the figure's thumbnail (Hairline's rule 05).
// --hairline  the installed hairline-create skill folder. playwright-core and the browser come
//             from its look.mjs, so this script has no dependencies of its own. Default:
//             ~/.claude/skills/hairline-create, then ~/.agents/skills/hairline-create.
// --out       writes the <svg> there. Prints the read-out, the size and warnings to stderr.
// Needs Chrome, or the Chromium of the playwright-core that look.mjs installs. Exits 2 on bad
// input or a failed capture, with the reason on stderr.

import { homedir } from "node:os";
import { Console, Effect, FileSystem, Path, Scope } from "effect";
import { Command, Flag } from "effect/cli";
import { headerHelp, main, readText, stop } from "./lib.ts";

/** The parts of Playwright and of hairline-create's look.mjs that this script uses. */
interface Tab {
  readonly goto: (url: string) => Promise<unknown>;
  readonly waitForTimeout: (ms: number) => Promise<void>;
  readonly evaluate: <A>(fn: () => A) => Promise<A>;
  readonly on: (event: "pageerror", listener: (e: { readonly message: string }) => void) => void;
}
interface Browser {
  readonly newPage: (options: { readonly viewport: { readonly width: number; readonly height: number } }) => Promise<Tab>;
  readonly close: () => Promise<void>;
}
interface Playwright {
  readonly chromium: { readonly launch: (options: { readonly executablePath: string }) => Promise<Browser> };
  readonly cli: string;
}
interface Look {
  readonly cacheDir: () => string;
  readonly playwright: (dir: string) => Playwright;
  readonly launch: (pw: Playwright) => Promise<Browser>;
}

/** What the figure's page showed once it held still. */
interface Grab {
  readonly svg: string;
  readonly read: string;
}

const escText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Prefix every id and every reference to one, so two figures (or a figure and the kit) can share a page.
/** The figure's svg with every id (and every reference to one) prefixed by the slug, and a title and desc added. */
export const finishSvg = (captured: string, slug: string, title: string, desc: string): string => {
  let svg = captured;
  const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);
  for (const id of ids) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    svg = svg.replace(new RegExp(`(\\sid=")${escaped}"`, "g"), `$1${slug}-${id}"`)
      .replace(new RegExp(`url\\(#${escaped}\\)`, "g"), `url(#${slug}-${id})`)
      .replace(new RegExp(`(href=")#${escaped}"`, "g"), `$1#${slug}-${id}"`);
  }
  return svg.replace(/^<svg\b([^>]*)>/, (_, attrs: string) => {
    const kept = attrs.replace(/\s(aria-hidden|role|aria-label|aria-labelledby|class|style)="[^"]*"/g, "");
    return `<svg${kept} role="img" aria-labelledby="${slug}-title ${slug}-desc"><title id="${slug}-title">${escText(title)}</title><desc id="${slug}-desc">${escText(desc)}</desc>`;
  });
};

/** The point --at asks for, or null when it is not one inside the 400 x 320 viewBox. */
const viewBoxPoint = (raw: string): ReadonlyArray<number> | null => {
  const at = raw.split(",").map(Number);
  return at.length === 2 && at.every(Number.isFinite) && at[0]! >= 0 && at[0]! <= 400 && at[1]! >= 0 && at[1]! <= 320 ? at : null;
};

/** Holds the figure's page still and takes the svg out of it. The browser is closed when the scope ends. */
const capture = Effect.fnUntraced(function* (page: string, at: ReadonlyArray<number> | null, look: Look, pw: Playwright) {
  const path = yield* Path.Path;
  const launched = yield* Effect.promise(() => (process.env.CHROME_PATH ? pw.chromium.launch({ executablePath: process.env.CHROME_PATH }) : look.launch(pw)).catch(() => null));
  if (!launched) return yield* stop(`hairline.ts: no Chrome and no Playwright Chromium; set CHROME_PATH, or run: node "${pw.cli}" install chromium`);
  const browser = yield* Effect.acquireRelease(Effect.succeed(launched), (b) => Effect.promise(() => b.close().catch(() => undefined)));
  const wait = (ms: number) => Effect.promise(() => tab.waitForTimeout(ms));
  const tab = yield* Effect.promise(() => browser.newPage({ viewport: { width: 900, height: 900 } }));
  const errors: Array<string> = [];
  tab.on("pageerror", (e) => errors.push(e.message));
  const url = (yield* path.toFileUrl(page)).href + (at ? `?at=${at.join(",")}` : "");
  yield* Effect.promise(() => tab.goto(url));
  yield* wait(1500); // strokes fade in 260ms, tweens take 700ms, springs about a second
  const grab = Effect.promise(() => tab.evaluate((): Grab | null => {
    const s = document.querySelector("[data-hairline] svg");
    return s ? { svg: s.outerHTML, read: document.querySelector("#read")?.textContent?.trim() ?? "" } : null;
  }));
  let last = yield* grab;
  let stillSince = Date.now();
  const end = Date.now() + 5000;
  while (last && Date.now() < end && Date.now() - stillSince < 250) {
    yield* wait(50);
    const now = yield* grab;
    if (now?.svg !== last.svg) {
      last = now;
      stillSince = Date.now();
    }
  }
  if (!last) return yield* stop(`hairline.ts: no [data-hairline] svg on the page${errors.length ? `; the page threw: ${errors[0]}` : ""}`);
  if (Date.now() - stillSince < 250) yield* Console.error("hairline.ts: warning: the drawing never held still for 250ms in 5s; the pose may be mid-move");
  return last;
});

const command = Command.make(
  "hairline.ts",
  {
    page: Flag.String("page").pipe(Flag.optional, Flag.withDescription("The figure's built page, hairline-<name>.html")),
    slug: Flag.String("slug").pipe(Flag.optional, Flag.withDescription("Prefixes every id and names the title and desc ids")),
    title: Flag.String("title").pipe(Flag.optional, Flag.withDescription("A short name for the figure: the svg's <title>")),
    desc: Flag.String("desc").pipe(Flag.optional, Flag.withDescription("One sentence on what the pose shows: the svg's <desc>")),
    at: Flag.String("at").pipe(Flag.optional, Flag.withDescription("A viewBox point (400 x 320) to hold the pointer on")),
    hairline: Flag.String("hairline").pipe(Flag.optional, Flag.withDescription("The installed hairline-create skill folder")),
    out: Flag.String("out").pipe(Flag.optional, Flag.withDescription("Writes the <svg> there")),
    help: Flag.Boolean("help").pipe(Flag.withAlias("h"), Flag.withDefault(false), Flag.withDescription("Print the help")),
  },
  Effect.fnUntraced(function* (args) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const die = (msg: string) => stop(`hairline.ts: ${msg}`);
    const noArgs = process.argv.length <= 2;
    if (noArgs || args.help) {
      yield* Console.log(yield* headerHelp(import.meta.url));
      if (noArgs) process.exitCode = 2;
      return;
    }
    const need = (value: { readonly _tag: string; readonly value?: string }, name: string) => (value._tag === "Some" ? Effect.succeed(value.value as string) : die(`--${name} is required`));
    const pageArg = yield* need(args.page, "page");
    const slug = yield* need(args.slug, "slug");
    const title = yield* need(args.title, "title");
    const desc = yield* need(args.desc, "desc");
    const out = yield* need(args.out, "out");
    const page = path.resolve(pageArg);
    if (!/^[a-z][a-z0-9-]*$/.test(slug)) return yield* die("--slug must be lowercase letters, digits and hyphens, starting with a letter");
    let at: ReadonlyArray<number> | null = null;
    if (args.at._tag === "Some") {
      at = viewBoxPoint(args.at.value);
      if (!at) return yield* die("--at must be a viewBox point x,y within 400 x 320");
    }
    if (!(yield* fs.exists(page))) return yield* die(`no page at ${page}; build it with the hairline-create skill's build.mjs`);
    if (!/data-hairline|hairline\(/.test(yield* readText(page))) return yield* die(`${page} is not a Hairline page`);

    const candidates = [args.hairline._tag === "Some" ? args.hairline.value : undefined, path.join(homedir(), ".claude/skills/hairline-create"), path.join(homedir(), ".agents/skills/hairline-create")].filter((d): d is string => Boolean(d));
    let hlDir: string | undefined;
    for (const d of candidates.map((c) => path.resolve(c))) {
      if (yield* fs.exists(path.join(d, "look.mjs"))) {
        hlDir = d;
        break;
      }
    }
    if (!hlDir) return yield* die(`no hairline-create skill with look.mjs in ${candidates.join(" or ")}; install it: npx skills add lucasmarkes/hairline`);
    const lookUrl = (yield* path.toFileUrl(path.join(hlDir, "look.mjs"))).href;
    const look = (yield* Effect.promise(() => import(lookUrl))) as Look;
    const pw = yield* Effect.try({ try: () => look.playwright(look.cacheDir()), catch: (e) => e }).pipe(
      Effect.catch((e) => die(`couldn't get playwright-core: ${e instanceof Error ? e.message : String(e)}`)),
    );
    const grabbed = yield* Effect.scoped(capture(page, at, look, pw));
    const { read } = grabbed;
    const svg = finishSvg(grabbed.svg, slug, title, desc);
    if (/<script|\son[a-z]+=/i.test(svg)) return yield* die("the captured svg holds a script or a handler; refusing to write it");

    yield* fs.writeFileString(out, svg + "\n");
    const bytes = new TextEncoder().encode(svg).length;
    const kb = (bytes / 1024).toFixed(1);
    yield* Console.error(`hairline.ts: ${at ? `pose at ${at.join(",")}` : "rest pose"}, read-out "${read || "none"}", ${kb} KiB -> ${out}`);
    if (at && read === "rest") yield* Console.error('hairline.ts: warning: the read-out still says "rest", so --at misses the part; take the point look.mjs prints for --answer');
    if (bytes > 80 * 1024) yield* Console.error("hairline.ts: warning: over 80 KiB; simplify the figure (fewer solids or ring samples)");
  }),
).pipe(Command.withDescription("Capture one pose of a Hairline figure as a static SVG"));

if (import.meta.main) main(Command.run(command, { version: "0.1.0" }), (message) => `hairline.ts: ${message}`);
