#!/usr/bin/env node
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, FileSystem, Option, Path, Schema, Stdio, Stream } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { diffCss } from "./css.ts";
import { embedDiffs } from "./embed.ts";
import { renderPng } from "./png.ts";
import { renderFragment, renderPage, renderSvg } from "./render.ts";
import type { RenderOptions } from "./spec.ts";
import { THEME_NAMES, type Mode } from "./themes.ts";

const FORMATS = ["html", "svg", "png", "fragment"] as const;
const VIEWS = ["both", "summary", "hunks"] as const;
const LAYOUTS = ["unified", "split"] as const;
const MODES = ["light", "dark", "auto", "both"] as const;

class UsageError extends Schema.TaggedError<UsageError>()("UsageError", { message: Schema.String }) {}

const formatsFlag = Flag.String("formats").pipe(
  Flag.withAlias("f"),
  Flag.withDefault("html,svg,png"),
  Flag.withDescription("html (a page), svg and png (still pictures), fragment (markup and stylesheet for a page of yours)"),
);

const viewFlag = Flag.Literals("view", VIEWS).pipe(
  Flag.withAlias("v"),
  Flag.optional,
  Flag.withDescription("both (summary bars + code hunks), summary (file +/- bars only), or hunks (code hunks only)"),
);

const layoutFlag = Flag.Literals("layout", LAYOUTS).pipe(
  Flag.withAlias("l"),
  Flag.withDefault("unified" as const),
  Flag.withDescription("unified (single column) or split (side-by-side before and after)"),
);

const focalFlag = Flag.String("focal").pipe(
  Flag.optional,
  Flag.withDescription("File path (or filename suffix) highlighted in the theme's focal accent"),
);

const eyebrowFlag = Flag.String("eyebrow").pipe(
  Flag.optional,
  Flag.withDescription("Uppercase kicker above the title (default: GIT DIFF · N FILES CHANGED)"),
);

const noLegendFlag = Flag.Boolean("no-legend").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Omit the bottom legend strip"),
);

const maxLinesFlag = Flag.Int("max-lines").pipe(
  Flag.optional,
  Flag.withDescription("Cap hunk lines shown per file (with an omitted-lines note)"),
);

const readSource = Effect.fnUntraced(function* (file: string) {
  if (file !== "-") return yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(file));
  return yield* Stream.mkString((yield* Stdio.Stdio).stdin.pipe(Stream.decodeText()));
});

const stem = (path: Path.Path, file: string) => path.basename(file).replace(/\.(diff|patch|txt)$/, "");

const buildOptions = (args: {
  readonly view: Option.Option<(typeof VIEWS)[number]>;
  readonly layout: (typeof LAYOUTS)[number];
  readonly title?: Option.Option<string>;
  readonly eyebrow: Option.Option<string>;
  readonly focal: Option.Option<string>;
  readonly dots?: boolean;
  readonly noLegend: boolean;
  readonly framed?: boolean;
  readonly maxLines: Option.Option<number>;
}): Effect.Effect<RenderOptions, UsageError> => {
  const maxLines = Option.getOrUndefined(args.maxLines);
  if (maxLines !== undefined && maxLines < 1) {
    return Effect.fail(new UsageError({ message: "--max-lines must be 1 or more" }));
  }
  return Effect.succeed({
    view: Option.getOrUndefined(args.view),
    layout: args.layout,
    title: args.title === undefined ? undefined : Option.getOrUndefined(args.title),
    eyebrow: Option.getOrUndefined(args.eyebrow),
    focal: Option.getOrUndefined(args.focal),
    dots: args.dots === true,
    showLegend: !args.noLegend,
    framed: args.framed === true,
    maxLines,
  });
};

const render = Command.make(
  "render",
  {
    source: Argument.String("source").pipe(Argument.withDescription("The .diff/.patch file, or - for standard input")),
    outDir: Flag.String("out-dir").pipe(Flag.withAlias("o"), Flag.withDefault("."), Flag.withDescription("Where the files go")),
    name: Flag.String("name").pipe(Flag.withAlias("n"), Flag.optional, Flag.withDescription("The files' name (default: the source's)")),
    formats: formatsFlag,
    view: viewFlag,
    layout: layoutFlag,
    title: Flag.String("title").pipe(Flag.optional, Flag.withDescription("Heading above the diff (default: commit subject if present)")),
    eyebrow: eyebrowFlag,
    focal: focalFlag,
    dots: Flag.Boolean("dots").pipe(Flag.withDefault(false), Flag.withDescription("Add the Arc dot pattern to the SVG/PNG paper")),
    framed: Flag.Boolean("framed").pipe(Flag.withDefault(false), Flag.withDescription("Frame the diff inside a raised shell in standalone HTML")),
    noLegend: noLegendFlag,
    maxLines: maxLinesFlag,
    theme: Flag.Literals("theme", THEME_NAMES).pipe(Flag.withAlias("t"), Flag.withDefault("arc" as const), Flag.withDescription("Arc theme slug: arc, chalk, amber, cobalt, or ink")),
    mode: Flag.Literals("mode", MODES).pipe(Flag.withAlias("m"), Flag.withDefault("auto" as const), Flag.withDescription("light, dark, auto (follows system; png is light), or both (-light and -dark files)")),
    width: Flag.Int("width").pipe(Flag.withDefault(720), Flag.withDescription("Width of the svg and png, 320 or more")),
  },
  (args) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const wanted = args.formats.split(",").map((name) => name.trim());
      const unknown = wanted.filter((name) => !FORMATS.some((format) => format === name));
      if (unknown.length > 0) return yield* new UsageError({ message: `--formats takes ${FORMATS.join(", ")}, not ${unknown.join(", ")}` });
      if (args.width < 320) return yield* new UsageError({ message: "--width is 320 or more" });
      const opts = yield* buildOptions(args);
      const source = yield* readSource(args.source);
      const { theme, width } = args;
      const baseName = Option.getOrElse(args.name, () => (args.source === "-" ? "diff" : stem(path, args.source)));
      const runs: ReadonlyArray<{ readonly suffix: string; readonly mode: Mode }> =
        args.mode === "both"
          ? [
              { suffix: "-light", mode: "light" },
              { suffix: "-dark", mode: "dark" },
            ]
          : [{ suffix: "", mode: args.mode }];

      yield* fs.makeDirectory(args.outDir, { recursive: true });
      for (const { suffix, mode } of runs) {
        const files: Array<readonly [string, string | Uint8Array]> = [];
        if (wanted.includes("html")) files.push(["html", yield* renderPage(source, { theme, mode, ...opts })]);
        if (wanted.includes("svg")) files.push(["svg", yield* renderSvg(source, { theme, mode, width, ...opts })]);
        if (wanted.includes("png")) {
          const still = yield* renderSvg(source, { theme, mode: mode === "dark" ? "dark" : "light", width, ...opts });
          files.push(["png", yield* renderPng(still)]);
        }
        if (wanted.includes("fragment")) {
          files.push([
            "fragment.html",
            `<style>\n${diffCss({ theme: "page", mode: "auto" })}\n</style>\n${yield* renderFragment(source, opts)}\n`,
          ]);
        }
        for (const [extension, body] of files) {
          const file = path.join(args.outDir, `${baseName}${suffix}.${extension}`);
          yield* typeof body === "string" ? fs.writeFileString(file, body) : fs.writeFile(file, body);
          yield* Console.log(file);
        }
      }
    }),
).pipe(Command.withDescription("Render one git diff into files"));

const embed = Command.make(
  "embed",
  {
    page: Argument.String("page").pipe(Argument.withDescription("The .html file. <!-- diff:fix --> marks where fix.diff goes")),
    sources: Argument.String("source").pipe(Argument.variadic({ min: 1 }), Argument.withDescription("The .diff/.patch files")),
    view: viewFlag,
    layout: layoutFlag,
    eyebrow: eyebrowFlag,
    focal: focalFlag,
    noLegend: noLegendFlag,
    maxLines: maxLinesFlag,
  },
  (args) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const opts = yield* buildOptions(args);
      const diffs = new Map<string, string>();
      for (const file of args.sources) {
        const name = stem(path, file);
        if (diffs.has(name)) return yield* new UsageError({ message: `two sources are named ${name}` });
        diffs.set(name, yield* fs.readFileString(file));
      }
      yield* fs.writeFileString(args.page, yield* embedDiffs(yield* fs.readFileString(args.page), diffs, opts));
      yield* Console.log(`${args.page}: ${[...diffs.keys()].join(", ")}`);
    }),
).pipe(Command.withDescription("Put diffs into an HTML page, or replace the ones it holds"));

const root = Command.make("arc-diff").pipe(
  Command.withDescription("Renders git diffs with file +/- summary bars and code hunks"),
  Command.withSubcommands([render, embed]),
);

const refuse = ({ message }: { readonly message: string }) =>
  Effect.andThen(Console.error(`arc-diff: ${message}`), Effect.sync(() => void (process.exitCode = 2)));

Command.run(root, { version: "0.1.0" }).pipe(
  Effect.catchTags({ DiffSourceError: refuse, SlotError: refuse, UsageError: refuse, PlatformError: refuse }),
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain,
);
