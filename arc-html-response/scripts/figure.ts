#!/usr/bin/env node
/**
 * One command for a page with a figure: renders a Mermaid source with arc-diagram (arc theme,
 * auto light/dark, system fonts), puts the SVG into the page's diagram slot, puts charts drawn
 * by arc-chart into theirs, runs lint.ts,
 * check-layout.ts and check-tokens.ts, and writes one combined screenshot to look at.
 * The combined screenshot page is built with Effect UI.
 *
 *   node figure.ts <page.html> --diagram <source.mmd> [--slot main]
 *   node figure.ts <page.html> --chart <sales.mmd> [--chart <trend.mmd>]
 *   node figure.ts <page.html>                      (hand-drawn figure: check it only)
 *
 * Options:
 *   --diagram <file.mmd>   render and embed with arc-diagram
 *   --chart <file.mmd>     draw with arc-chart; sales.mmd goes where <!-- chart:sales --> is
 *   --slot <name>          which [data-diagram] slot (default main; else first .dd-wrap)
 *   --arc-diagram <dir>    arc-diagram skill folder (default ../arc-diagram)
 *   --shots <dir>          screenshots folder (default <page dir>/shots)
 *   --root <dir>           workspace root for checking path:line citations (default cwd)
 *   --scripted             lint a scripted-rung page
 */
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, FileSystem, Option, Path, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { Html, HtmlServer } from "effect/ui/html";
import { findBrowser, markFailed, reportFailure, runCommand, skillDirectory, type RunResult } from "./lib.ts";

interface Embedded {
  readonly width: number;
  readonly height: number;
  readonly wide: boolean;
}

interface SheetImage {
  readonly label: string;
  readonly src: string;
  readonly width: number;
  readonly height: number;
}

const stripEffectUiMarkers = (html: string): string =>
  html.replace(/<!--\[\/[^>]+-->/g, "").replace(/<!--\]\/[^>]+-->/g, "").trim();

const prefixIds = (svg: string, prefix: string): string => {
  const ids = new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]!));
  const map = new Map([...ids].map((id) => [id, `${prefix}${id}`]));
  return svg
    .replace(/\bid="([^"]+)"/g, (_whole, id: string) => `id="${map.get(id) ?? id}"`)
    .replace(/(url\(#|href="#)([^)"']+)/g, (_whole, pre: string, id: string) => `${pre}${map.get(id) ?? id}`)
    .replace(
      /\baria-labelledby="([^"]+)"/g,
      (_whole, value: string) => `aria-labelledby="${value.split(/\s+/).map((token) => map.get(token) ?? token).join(" ")}"`,
    );
};

const renderReport = (stdout: string): { readonly warnings?: ReadonlyArray<string> | undefined } => {
  const start = stdout.indexOf("{");
  if (start < 0) return {};
  try {
    const parsed: unknown = JSON.parse(stdout.slice(start, stdout.lastIndexOf("}") + 1));
    if (typeof parsed !== "object" || parsed === null || !("warnings" in parsed)) return {};
    const warnings = (parsed as { readonly warnings?: unknown }).warnings;
    return Array.isArray(warnings) && warnings.every((w) => typeof w === "string")
      ? { warnings: warnings as ReadonlyArray<string> }
      : {};
  } catch {
    return {};
  }
};

const embedSvg = Effect.fn("embedSvg")(function* (page: string, svgText: string, slot: string) {
  const fs = yield* FileSystem.FileSystem;
  const svg = prefixIds(svgText, `${slot.replace(/[^a-zA-Z0-9_-]/g, "-")}-`)
    .replace(/\n?<!-- arc-diagram-engine:[\s\S]*?-->/, "")
    .replace(/\n?<!-- arc-diagram-mermaid-source\n[\s\S]*?\n-->/, "")
    .trim();
  const size = /<svg\b[^>]*\bwidth="([\d.]+)"[^>]*\bheight="([\d.]+)"/.exec(svg);
  const width = size?.[1] !== undefined ? Number(size[1]) : 0;
  const height = size?.[2] !== undefined ? Number(size[2]) : 0;
  const wide = width > 360;
  let html = yield* fs.readFileString(page);
  const findSlot = (pattern: RegExp) => {
    const match = pattern.exec(html);
    if (match === null) return undefined;
    let open = match[0].slice(0, match[0].indexOf(">") + 1);
    open = open.replace(/\sdata-wide="[^"]*"/, "");
    if (wide) open = open.replace(/>$/, ' data-wide="true">');
    if (!/\btabindex=/.test(open)) open = open.replace(/>$/, ' tabindex="0">');
    if (!/\brole=/.test(open)) open = open.replace(/>$/, ' role="region">');
    if (!/\baria-label=/.test(open)) open = open.replace(/>$/, ` aria-label="${slot} diagram">`);
    const close = match[0].slice(match[0].lastIndexOf("</"));
    return { whole: match[0], next: `${open}\n${svg}\n${close}` };
  };
  const found =
    findSlot(new RegExp(`<([a-z][a-z0-9-]*)\\b[^>]*\\bdata-diagram="${slot}"[^>]*>[\\s\\S]*?<\\/\\1>`, "i")) ??
    findSlot(/<div\b[^>]*\bclass="[^"]*\bdd-wrap\b[^"]*"[^>]*>[\s\S]*?<\/div>/i);
  if (found === undefined) {
    yield* reportFailure(
      `<page> has no diagram slot. Add where the diagram goes:\n` +
        `  <div class="dd-wrap" data-diagram="${slot}"><!-- figure:${slot} --></div>\n` +
        `  <p class="note dd-hint">Scroll sideways to see the whole diagram.</p>`,
    );
    return Option.none<Embedded>();
  }
  html = html.replace(found.whole, found.next);
  yield* fs.writeFileString(page, html);
  return Option.some({ width, height, wide } satisfies Embedded);
});

const pngSize = Effect.fn("pngSize")(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  const bytes = yield* fs.readFile(file);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
});

const sheetComponent = (desktop: SheetImage, phone: SheetImage) =>
  Html.component({
    name: "Sheet",
    model: Schema.Struct({}),
    message: Schema.Never,
  }).make({
    init: () => ({}),
    update: ($) => $.model,
    view: (h) =>
      h.div
        .attrs({
          style:
            "display:flex;gap:16px;padding:16px;align-items:flex-start;font:13px ui-monospace,monospace;color:#d4d4d8",
        })
        .children(
          h.div.attrs({ style: "display:flex;flex-direction:column;gap:6px" }).children(
            h.span(desktop.label),
            h.img.attrs({ src: desktop.src, width: String(desktop.width), height: String(desktop.height) }),
          ),
          h.div.attrs({ style: "display:flex;flex-direction:column;gap:6px" }).children(
            h.span(phone.label),
            h.img.attrs({ src: phone.src, width: String(phone.width), height: String(phone.height) }),
          ),
        ),
  });

const renderSheet = Effect.fn("renderSheet")(function* (shots: string, desktop: SheetImage, phone: SheetImage) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const page = yield* HtmlServer.renderToHtml(sheetComponent(desktop, phone), {}, { static: true });
  const html =
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<style>html,body{margin:0;background:#18181b}</style></head>` +
    `<body>${stripEffectUiMarkers(page.html)}</body></html>`;
  const sheetHtml = path.join(shots, "sheet.html");
  yield* fs.writeFileString(sheetHtml, html);
  const browser = yield* findBrowser();
  if (browser === undefined) {
    yield* Console.log(`screenshots: ${shots} (no Chromium for a combined sheet)`);
    return true;
  }
  const width = 16 + desktop.width + 16 + phone.width + 16;
  const height = 16 + desktop.height + 16;
  const sheet = path.join(shots, "sheet.png");
  const url = (yield* path.toFileUrl(sheetHtml)).href;
  const res = yield* runCommand(browser, [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    `--window-size=${width},${height}`,
    `--screenshot=${sheet}`,
    url,
  ]);
  if (res.code === 0 && (yield* fs.exists(sheet))) {
    yield* Console.log(`screenshot: ${sheet} (728 dark | 390 dark)`);
    return true;
  }
  yield* Console.log(`screenshot: FAIL ${(res.stderr || res.stdout).trim().split("\n").slice(-2).join(" ")}`);
  return false;
});

const reportCheck = (label: string, res: RunResult): Effect.Effect<number> =>
  Effect.gen(function* () {
    const text = `${res.stdout}${res.stderr}`.trim();
    if (res.code === 0) {
      yield* Console.log(`${label}: ${text.split("\n")[0] ?? "ok"}`);
      return 0;
    }
    yield* Console.log(`${label}: FAIL`);
    for (const line of text.split("\n").slice(0, 25)) yield* Console.log(`  ${line}`);
    return 1;
  });

const REF_PATTERN = /^([^\s:<>`]+):(\d+)(?:-(\d+))?$/;
const FILE_LIKE = /\/|\.[A-Za-z][\w-]*$/;
const SECRET_REF = /(?:^|\/)(?:\.env(?!\.(?:example|sample|template)$)|\.git\/|\.ssh\/|\.aws\/|id_(?:rsa|dsa|ecdsa|ed25519))/i;

/** Checks repo-relative `path:line` citations in `<code>` and `.at` spans against baseDir. */
const checkWorkspaceRefs = Effect.fn("checkWorkspaceRefs")(function* (page: string, baseDir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const raw = yield* fs.readFileString(page);
  const cleaned = raw
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const candidates = new Set<string>();
  for (const m of cleaned.matchAll(/<(?:code\b[^>]*|span\b[^>]*\bclass="[^"]*\bat\b[^"]*"[^>]*)>([^<]+)<\/(?:code|span)>/gi)) {
    const text = m[1]!.trim();
    if (text) candidates.add(text);
  }
  const warnings: Array<string> = [];
  const checked = new Map<string, { readonly missing?: boolean; readonly dir?: boolean; readonly lines?: number } | null>();
  let verifiedCount = 0;

  for (const cand of candidates) {
    const m = REF_PATTERN.exec(cand);
    if (!m) continue;
    const refPath = m[1]!;
    if (!FILE_LIKE.test(refPath) || path.isAbsolute(refPath) || /^[~\\]/.test(refPath) || refPath.includes("\\")) continue;
    if (SECRET_REF.test(refPath)) continue;
    const from = Number(m[2]);
    const to = m[3] !== undefined ? Number(m[3]) : from;

    if (!checked.has(refPath)) {
      const full = path.resolve(baseDir, refPath);
      const rel = path.relative(baseDir, full);
      if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
        checked.set(refPath, null);
      } else if (!(yield* fs.exists(full))) {
        const top = refPath.split("/")[0]!;
        const topExists = refPath.includes("/") && (yield* fs.exists(path.join(baseDir, top)));
        checked.set(refPath, topExists ? { missing: true } : null);
      } else {
        const info = yield* fs.stat(full).pipe(Effect.catch(() => Effect.succeed(undefined)));
        if (info?.type === "Directory") {
          checked.set(refPath, { dir: true });
        } else if (info?.type === "File") {
          const text = yield* fs.readFileString(full).pipe(Effect.catch(() => Effect.succeed("")));
          const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").length;
          checked.set(refPath, { lines });
        } else {
          checked.set(refPath, null);
        }
      }
    }

    const file = checked.get(refPath);
    if (!file) continue;
    verifiedCount += 1;
    if (from < 1) warnings.push(`\`${cand}\`: lines start at 1`);
    else if (to < from) warnings.push(`\`${cand}\`: reversed range (write ${refPath}:${to}-${from})`);
    else if (file.missing) warnings.push(`\`${cand}\`: file not found in ${baseDir}`);
    else if (file.dir) warnings.push(`\`${cand}\`: is a directory, not a file`);
    else if (file.lines !== undefined && to > file.lines) {
      warnings.push(`\`${cand}\`: exceeds file length (${file.lines} lines)`);
    }
  }

  if (warnings.length > 0) {
    yield* Console.log(`refs: ${warnings.length} warning(s)`);
    for (const w of warnings) yield* Console.log(`  WARN ${w}`);
  } else if (verifiedCount > 0) {
    yield* Console.log(`refs: ok (${verifiedCount} verified)`);
  }
});

const runChecks = Effect.fn("runChecks")(function* (skillDir: string, page: string, shots: string, rootDir: string, scripted: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  let failures = 0;
  const lintArgs = scripted ? ["--scripted", page] : [page];
  failures += yield* reportCheck(
    "lint",
    yield* runCommand(process.execPath, [path.join(skillDir, "scripts", "lint.ts"), ...lintArgs]),
  );
  yield* checkWorkspaceRefs(page, rootDir);
  yield* fs.makeDirectory(shots, { recursive: true });
  failures += yield* reportCheck(
    "layout",
    yield* runCommand(process.execPath, [path.join(skillDir, "scripts", "check-layout.ts"), page, "--shots", shots]),
  );
  const tokensScript = path.resolve(skillDir, "..", "arc-design", "scripts", "check-tokens.ts");
  if (yield* fs.exists(tokensScript)) {
    const designDir = path.dirname(path.dirname(tokensScript));
    if (yield* fs.exists(path.join(designDir, "node_modules", "effect"))) {
      failures += yield* reportCheck("tokens", yield* runCommand(process.execPath, [tokensScript, page]));
    } else {
      yield* Console.log("tokens: FAIL");
      yield* Console.log(`  arc-design needs its packages: cd ${designDir} && npm install`);
      failures += 1;
    }
  }
  return failures;
});

const figureCommand = Command.make(
  "figure",
  {
    page: Argument.String("page").pipe(Argument.withDescription("HTML page to check, with a data-diagram slot")),
    diagram: Flag.String("diagram").pipe(
      Flag.optional,
      Flag.withDescription("Mermaid source to render and embed with arc-diagram"),
    ),
    chart: Flag.String("chart").pipe(
      Flag.atLeast(0),
      Flag.withDescription("Mermaid chart to draw with arc-chart where <!-- chart:its-name --> is. Repeat it for more"),
    ),
    slot: Flag.String("slot").pipe(
      Flag.withDefault("main"),
      Flag.withDescription("Which data-diagram slot to fill"),
    ),
    arcDiagram: Flag.String("arc-diagram").pipe(
      Flag.optional,
      Flag.withDescription("arc-diagram skill folder (default sibling ../arc-diagram)"),
    ),
    shots: Flag.String("shots").pipe(
      Flag.optional,
      Flag.withDescription("Screenshots folder (default <page dir>/shots)"),
    ),
    root: Flag.String("root").pipe(
      Flag.optional,
      Flag.withDescription("Workspace root for path:line citation checks (default cwd)"),
    ),
    scripted: Flag.Boolean("scripted").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Lint a scripted-rung page"),
    ),
  },
  (args) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const skillDir = yield* skillDirectory;
      const page = path.resolve(args.page);
      if (!(yield* fs.exists(page))) {
        yield* reportFailure("usage: figure.ts <page.html> [--diagram <source.mmd>] [--chart <source.mmd>] [--slot <name>] [--shots <dir>]", 2);
        return;
      }
      const shots = Option.isSome(args.shots) ? path.resolve(args.shots.value) : path.join(path.dirname(page), "shots");
      if (Option.isSome(args.diagram)) {
        const diagramFile = path.resolve(args.diagram.value);
        const arcDir = Option.isSome(args.arcDiagram)
          ? path.resolve(args.arcDiagram.value)
          : path.resolve(skillDir, "..", "arc-diagram");
        const cli = path.join(arcDir, "src", "cli.ts");
        if (!(yield* fs.exists(cli))) {
          yield* reportFailure(`no arc-diagram at ${arcDir} (pass --arc-diagram <dir>, or render by hand)`);
          return;
        }
        if (!(yield* fs.exists(path.join(arcDir, "node_modules")))) {
          yield* reportFailure(`arc-diagram needs its packages: cd ${arcDir} && npm install`);
          return;
        }
        if (!(yield* fs.exists(diagramFile))) {
          yield* reportFailure(`no diagram source at ${diagramFile}`, 2);
          return;
        }
        const embedded = yield* Effect.scoped(
          Effect.gen(function* () {
            const tmp = yield* fs.makeTempDirectoryScoped({ prefix: "figure-" });
            const res = yield* runCommand(process.execPath, [
              cli,
              "render",
              diagramFile,
              "--out-dir",
              tmp,
              "--name",
              "figure",
              "--theme",
              "arc",
              "--mode",
              "auto",
              "--fonts",
              "system",
              "--formats",
              "svg",
              "--json",
            ]);
            if (res.code !== 0) {
              yield* Console.error(`${res.stdout}${res.stderr}`.trim());
              yield* markFailed(1);
              return Option.none<Embedded>();
            }
            const report = renderReport(res.stdout);
            const svg = yield* fs.readFileString(path.join(tmp, "figure.svg"));
            const result = yield* embedSvg(page, svg, args.slot);
            if (Option.isSome(result)) {
              const { width, height, wide } = result.value;
              const fit =
                width > 696
                  ? " (wider than the 696px page column: try the other direction or shorter labels)"
                  : wide
                    ? " (scrolls sideways on phones)"
                    : "";
              yield* Console.log(`embedded ${args.slot}: ${width}x${height} into ${page}${fit}`);
              for (const warning of report.warnings ?? []) yield* Console.log(`arc-diagram warning: ${warning}`);
            }
            return result;
          }),
        );
        if (Option.isNone(embedded)) return;
      }
      if (args.chart.length > 0) {
        const chartDir = path.resolve(skillDir, "..", "arc-chart");
        if (!(yield* fs.exists(path.join(chartDir, "node_modules")))) {
          yield* reportFailure(`arc-chart draws the charts, and its packages are missing: cd ${chartDir} && npm install`);
          return;
        }
        const drawn = yield* runCommand(process.execPath, [path.join(chartDir, "src", "cli.ts"), "embed", page, ...args.chart.map((file) => path.resolve(file))]);
        if (drawn.code !== 0) {
          yield* reportFailure(`${drawn.stdout}${drawn.stderr}`.trim(), drawn.code);
          return;
        }
        yield* Console.log(`charts: ${args.chart.map((file) => path.basename(file, ".mmd")).join(", ")}`);
      }
      const rootDir = Option.isSome(args.root) ? path.resolve(args.root.value) : process.cwd();
      let failures = yield* runChecks(skillDir, page, shots, rootDir, args.scripted);
      const desktopFile = path.join(shots, "728-dark.png");
      const phoneFile = path.join(shots, "390-dark.png");
      if ((yield* fs.exists(desktopFile)) && (yield* fs.exists(phoneFile))) {
        const desktop = yield* pngSize(desktopFile);
        const phone = yield* pngSize(phoneFile);
        const desktopUrl = (yield* path.toFileUrl(desktopFile)).href;
        const phoneUrl = (yield* path.toFileUrl(phoneFile)).href;
        const ok = yield* renderSheet(
          shots,
          { label: "728 dark", src: desktopUrl, width: desktop.width, height: desktop.height },
          { label: "390 dark", src: phoneUrl, width: phone.width, height: phone.height },
        );
        if (!ok) failures += 1;
      }
      if (failures > 0) yield* markFailed(1);
    }),
).pipe(Command.withDescription("Render a figure, embed it in a page, check the page and make one screenshot"));

Command.run(figureCommand, { version: "0.1.0" }).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
