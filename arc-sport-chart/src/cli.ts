#!/usr/bin/env node
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, FileSystem, Option, Path, Schema, Stdio, Stream } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { guide } from "./guide.ts";
import { renderPng } from "./png.ts";
import { renderGallery, renderPage, renderStoryPage, renderStorySvg, renderSvg } from "./render.ts";
import { article, parseChart } from "./spec.ts";
import { THEME_NAMES } from "./themes.ts";
import { isStory, parseStory } from "./story.ts";
import { renderMp4, renderStoryMp4, STORY_SCALE } from "./video.ts";
import { runOf } from "./view.ts";

const FORMATS = ["html", "svg", "png", "mp4"] as const;
class UsageError extends Schema.TaggedError<UsageError>()("UsageError", { message: Schema.String }) {}

const theme = Flag.Literals("theme", THEME_NAMES).pipe(Flag.withAlias("t"), Flag.withDefault("arc" as const), Flag.withDescription("Colours"));
const mode = Flag.Literals("mode", ["light", "dark", "auto"] as const).pipe(Flag.withAlias("m"), Flag.withDefault("auto" as const), Flag.withDescription("auto follows the reader's system; a png or mp4 is then light"));
const outDir = Flag.String("out-dir").pipe(Flag.withAlias("o"), Flag.withDefault("."), Flag.withDescription("Where the files go"));

const readSource = Effect.fnUntraced(function* (file: string) {
  if (file !== "-") return yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(file));
  return yield* Stream.mkString((yield* Stdio.Stdio).stdin.pipe(Stream.decodeText()));
});
const stem = (path: Path.Path, file: string) => path.basename(file).replace(/\.json$/, "");

const render = Command.make(
  "render",
  {
    source: Argument.String("source").pipe(Argument.withDescription("The chart's .json file, or - for standard input")),
    outDir,
    name: Flag.String("name").pipe(Flag.withAlias("n"), Flag.optional, Flag.withDescription("The files' name (default: the source's)")),
    formats: Flag.String("formats").pipe(Flag.withAlias("f"), Flag.withDefault("html,svg,png"), Flag.withDescription("html (a page with the numbers as a table), svg and png (pictures), mp4 (a film of tracks, a surface or a story)")),
    theme,
    mode,
    width: Flag.Int("width").pipe(Flag.withDefault(640), Flag.withDescription("Width of the svg, png and mp4, 320 or more; 360 suits a phone")),
    at: Flag.String("at").pipe(Flag.optional, Flag.withDescription("For tracks, a surface or a story: the second of its film that the svg and png show")),
  },
  (args) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const wanted = args.formats.split(",").map((name) => name.trim());
      const unknown = wanted.filter((name) => !FORMATS.some((format) => format === name));
      if (unknown.length > 0) return yield* new UsageError({ message: `--formats takes ${FORMATS.join(", ")}, not ${unknown.join(", ")}` });
      if (args.width < 320) return yield* new UsageError({ message: "--width is 320 or more" });
      const source = yield* readSource(args.source);
      const { theme, mode, width } = args;
      const still = mode === "dark" ? "dark" : "light";
      const name = Option.getOrElse(args.name, () => (args.source === "-" ? "chart" : stem(path, args.source)));
      const at = Option.match(args.at, { onNone: () => undefined, onSome: Number });
      const write = Effect.fnUntraced(function* (extension: string, body: string | Uint8Array) {
        yield* fs.makeDirectory(args.outDir, { recursive: true });
        const file = path.join(args.outDir, `${name}.${extension}`);
        yield* typeof body === "string" ? fs.writeFileString(file, body) : fs.writeFile(file, body);
        yield* Console.log(file);
      });
      const filmed = <E, R>(make: (file: string) => Effect.Effect<void, E, R>) =>
        Effect.gen(function* () {
          yield* fs.makeDirectory(args.outDir, { recursive: true });
          const file = path.join(args.outDir, `${name}.mp4`);
          yield* make(file);
          yield* Console.log(file);
        });
      if (isStory(source)) {
        // A story's frame has one size: 1280 by 720, and 1920 by 1080 as a png or a film.
        const story = yield* parseStory(source);
        if (at !== undefined && !(at >= 0 && at <= story.total)) return yield* new UsageError({ message: `--at is a number from 0 to ${story.total}, the seconds the story runs` });
        const frame = at === undefined ? {} : { at };
        if (wanted.includes("html")) yield* write("html", yield* renderStoryPage(source, { theme, mode }));
        if (wanted.includes("svg")) yield* write("svg", yield* renderStorySvg(source, { theme, mode, ...frame }));
        if (wanted.includes("png")) yield* write("png", yield* renderPng(yield* renderStorySvg(source, { theme, mode: still, ...frame }), STORY_SCALE));
        if (wanted.includes("mp4")) yield* filmed((file) => renderStoryMp4(source, { theme, mode: still }, file));
        return;
      }
      const spec = yield* parseChart(source);
      for (const warning of spec.warnings) yield* Console.error(`arc-sport-chart: note: ${warning}`);
      const run = runOf(spec);
      if (at !== undefined && run === undefined) return yield* new UsageError({ message: `--at picks a second of tracks, a surface or a story; ${article(spec.kind)} chart holds still` });
      if (at !== undefined && run !== undefined && !(at >= 0 && at <= run)) return yield* new UsageError({ message: `--at is a number from 0 to ${run}, the seconds the chart runs` });
      if (wanted.includes("html")) yield* write("html", yield* renderPage(source, { theme, mode }));
      if (wanted.includes("svg")) yield* write("svg", yield* renderSvg(source, { theme, mode, width, ...(at === undefined ? {} : { at }) }));
      // A png can't move, so without --at a tracks chart shows where everyone ended.
      const frozen = at ?? (spec.kind === "tracks" ? spec.duration : undefined);
      if (wanted.includes("png")) yield* write("png", yield* renderPng(yield* renderSvg(source, { theme, mode: still, width, ...(frozen === undefined ? {} : { at: frozen }) })));
      if (wanted.includes("mp4")) yield* filmed((file) => renderMp4(source, { theme, mode: still, width }, file));
    }),
).pipe(Command.withDescription("Draw one chart into files"));

const gallery = Command.make(
  "gallery",
  {
    sources: Argument.String("source").pipe(Argument.variadic({ min: 0 }), Argument.withDescription("The charts' .json files (default: the skill's examples)")),
    outDir,
    title: Flag.String("title").pipe(Flag.withDefault("Sport charts"), Flag.withDescription("The page's heading")),
    theme,
    mode,
  },
  ({ sources, outDir, title, theme, mode }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const examples = path.join(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))), "../examples");
      const files = sources.length > 0 ? sources : (yield* fs.readDirectory(examples)).filter((file) => file.endsWith(".json")).sort().map((file) => path.join(examples, file));
      const read = yield* Effect.forEach(files, (file) => Effect.map(fs.readFileString(file), (source) => ({ name: stem(path, file), source })));
      // A story is drawn on its own, so the examples' page leaves it out. One that is asked for by name is refused, and says so.
      const charts = sources.length > 0 ? read : read.filter(({ source }) => !isStory(source));
      yield* fs.makeDirectory(outDir, { recursive: true });
      const file = path.join(outDir, "index.html");
      yield* fs.writeFileString(file, yield* renderGallery(charts, { theme, mode }, title));
      yield* Console.log(file);
    }),
).pipe(Command.withDescription("Draw many charts on one page, each over its source"));

const kinds = Command.make("kinds", {}, () => Console.log(guide())).pipe(Command.withDescription("Say what each kind of chart takes, and how each ground is measured"));

const root = Command.make("arc-sport-chart").pipe(Command.withDescription("Draws a game's events on its field, court or rink, and its numbers over its clock"), Command.withSubcommands([render, gallery, kinds]));

const refuse = ({ message }: { readonly message: string }) =>
  Effect.andThen(Console.error(`arc-sport-chart: ${message}`), Effect.sync(() => void (process.exitCode = 2)));

Command.run(root, { version: "0.1.0" }).pipe(
  // What the caller can put right is one line and exit 2. Anything else is a fault in the tool.
  Effect.catchTags({ ChartSourceError: refuse, UsageError: refuse, PlatformError: refuse, VideoError: refuse, PngError: refuse }),
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain,
);
