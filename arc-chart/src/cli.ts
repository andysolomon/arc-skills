#!/usr/bin/env node
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, FileSystem, Option, Path, Schema, Stdio, Stream } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { chartCss } from "./css.ts";
import { embedCharts } from "./embed.ts";
import { parseChart } from "./mermaid.ts";
import { renderPng } from "./png.ts";
import { renderFragment, renderPage, renderSvg } from "./render.ts";
import { THEME_NAMES } from "./themes.ts";

const FORMATS = ["html", "svg", "png", "fragment"] as const;
class UsageError extends Schema.TaggedError<UsageError>()("UsageError", { message: Schema.String }) {}

const formats = Flag.String("formats").pipe(
  Flag.withAlias("f"),
  Flag.withDefault("html,svg,png"),
  Flag.withDescription("html (a page), svg and png (still pictures), fragment (markup and stylesheet for a page of yours)"),
);

const readSource = Effect.fnUntraced(function* (file: string) {
  if (file !== "-") return yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(file));
  return yield* Stream.mkString((yield* Stdio.Stdio).stdin.pipe(Stream.decodeText()));
});

const stem = (path: Path.Path, file: string) => path.basename(file).replace(/\.(mmd|mermaid)$/, "");

/** Says what the drawing does differently from the source. */
const warn = Effect.fnUntraced(function* (source: string, name?: string) {
  const { warnings } = yield* parseChart(source);
  for (const warning of warnings) yield* Console.error(`arc-chart: ${name === undefined ? "" : `${name}: `}note: ${warning}`);
});

const render = Command.make(
  "render",
  {
    source: Argument.String("source").pipe(Argument.withDescription("The chart's .mmd file, or - for standard input")),
    outDir: Flag.String("out-dir").pipe(Flag.withAlias("o"), Flag.withDefault("."), Flag.withDescription("Where the files go")),
    name: Flag.String("name").pipe(Flag.withAlias("n"), Flag.optional, Flag.withDescription("The files' name (default: the source's)")),
    formats,
    theme: Flag.Literals("theme", THEME_NAMES).pipe(Flag.withAlias("t"), Flag.withDefault("arc" as const), Flag.withDescription("Colours. A fragment takes its page's")),
    mode: Flag.Literals("mode", ["light", "dark", "auto"] as const).pipe(Flag.withAlias("m"), Flag.withDefault("auto" as const), Flag.withDescription("auto follows the reader's system; a png is then light")),
    width: Flag.Int("width").pipe(Flag.withDefault(640), Flag.withDescription("Width of the svg and png, 280 or more; 360 suits a phone")),
  },
  (args) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const wanted = args.formats.split(",").map((name) => name.trim());
      const unknown = wanted.filter((name) => !FORMATS.some((format) => format === name));
      if (unknown.length > 0) return yield* new UsageError({ message: `--formats takes ${FORMATS.join(", ")}, not ${unknown.join(", ")}` });
      if (args.width < 280) return yield* new UsageError({ message: "--width is 280 or more" });
      const source = yield* readSource(args.source);
      yield* warn(source);
      const { theme, mode, width } = args;
      const files: Array<readonly [string, string | Uint8Array]> = [];
      if (wanted.includes("html")) files.push(["html", yield* renderPage(source, { theme, mode })]);
      if (wanted.includes("svg")) files.push(["svg", yield* renderSvg(source, { theme, mode, width })]);
      if (wanted.includes("png")) files.push(["png", yield* renderPng(yield* renderSvg(source, { theme, mode: mode === "dark" ? "dark" : "light", width }))]);
      if (wanted.includes("fragment")) files.push(["fragment.html", `<style>\n${chartCss({ theme: "page", mode: "auto" })}\n</style>\n${yield* renderFragment(source)}\n`]);
      const name = Option.getOrElse(args.name, () => (args.source === "-" ? "chart" : stem(path, args.source)));
      yield* fs.makeDirectory(args.outDir, { recursive: true });
      for (const [extension, body] of files) {
        const file = path.join(args.outDir, `${name}.${extension}`);
        yield* typeof body === "string" ? fs.writeFileString(file, body) : fs.writeFile(file, body);
        yield* Console.log(file);
      }
    }),
).pipe(Command.withDescription("Draw one chart into files"));

const embed = Command.make(
  "embed",
  {
    page: Argument.String("page").pipe(Argument.withDescription("The .html file. <!-- chart:sales --> marks where sales.mmd goes")),
    sources: Argument.String("source").pipe(Argument.variadic({ min: 1 }), Argument.withDescription("The charts' .mmd files")),
  },
  ({ page, sources }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const charts = new Map<string, string>();
      for (const file of sources) {
        const name = stem(path, file);
        if (charts.has(name)) return yield* new UsageError({ message: `two sources are named ${name}` });
        const source = yield* fs.readFileString(file);
        yield* warn(source, name);
        charts.set(name, source);
      }
      yield* fs.writeFileString(page, yield* embedCharts(yield* fs.readFileString(page), charts));
      yield* Console.log(`${page}: ${[...charts.keys()].join(", ")}`);
    }),
).pipe(Command.withDescription("Put charts into a page, or replace the ones it holds"));

const root = Command.make("arc-chart").pipe(Command.withDescription("Draws Mermaid's xychart, pie, radar and quadrantChart"), Command.withSubcommands([render, embed]));

const refuse = ({ message }: { readonly message: string }) =>
  Effect.andThen(Console.error(`arc-chart: ${message}`), Effect.sync(() => void (process.exitCode = 2)));

Command.run(root, { version: "0.1.0" }).pipe(
  // What the caller can put right is one line and exit 2. Anything else is a fault in the tool.
  Effect.catchTags({ ChartSourceError: refuse, SlotError: refuse, UsageError: refuse, PlatformError: refuse }),
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain,
);
