import { Console, Effect, FileSystem, Option, Path } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { checkAllThemesContrast } from "./contrast.ts";
import { extractArcAnnotations } from "./parser/annotations.ts";
import {
  ALL_FORMATS,
  CURATED_FORMATS,
  TEXT_FORMATS,
  renderDiagram,
  resolveRequestedModeOption,
  writeDiagramArtifacts,
  type OutputFormat,
} from "./pipeline.ts";
import { linkCmd, reviewCmd } from "./remote/commands.ts";
import { THEMES, THEME_NAMES, type FontSource, type ModeOption } from "./themes.ts";

const VALID_FORMATS = new Set<string>([...ALL_FORMATS, ...CURATED_FORMATS]);
const FORMAT_ALIASES: Readonly<Record<string, OutputFormat>> = { drawio: "drawio.svg", txt: "ascii", text: "ascii", ans: "ansi", parts: "parts.json" };

const parseFormats = (raw: string): ReadonlyArray<OutputFormat> => {
  const parts = raw
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter((p) => p.length > 0);
  if (parts.length === 0) return ALL_FORMATS;
  if (parts.includes("all")) return [...ALL_FORMATS, ...CURATED_FORMATS];
  const resolved: Array<OutputFormat> = [];
  for (const part of parts) {
    const alias = FORMAT_ALIASES[part];
    if (alias !== undefined) {
      resolved.push(alias);
    } else if (VALID_FORMATS.has(part)) {
      resolved.push(part as OutputFormat);
    }
  }
  return resolved.length > 0 ? [...new Set(resolved)] : ALL_FORMATS;
};

const readStdin = (): Effect.Effect<string> =>
  Effect.promise(
    () =>
      new Promise<string>((resolve, reject) => {
        const chunks: Array<Buffer> = [];
        process.stdin.on("data", (chunk: Buffer | string) => {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        });
        process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        process.stdin.on("error", reject);
      }),
  );

/** Says which formats were asked for and not written, which happens when Mermaid drew the diagram. */
const reportSkipped = (asked: ReadonlyArray<OutputFormat>, written: ReadonlyArray<{ readonly format: OutputFormat }>) => {
  const skipped = TEXT_FORMATS.filter((f) => asked.includes(f) && !written.some((w) => w.format === f));
  return Effect.gen(function* () {
    if (skipped.length > 0) yield* Console.log(`  [${skipped.join(", ")}] not written: only a curated renderer draws a diagram in characters`);
    if (asked.includes("parts.json") && !written.some((w) => w.format === "parts.json")) {
      yield* Console.log("  [parts.json] not written: only a curated renderer lists a diagram's parts");
    }
  });
};

const renderCmd = Command.make(
  "render",
  {
    input: Argument.String("input").pipe(
      Argument.withDescription("Path to a Mermaid file (.mmd) or '-' to read from stdin"),
    ),
    outDir: Flag.String("out-dir").pipe(
      Flag.withAlias("o"),
      Flag.withDefault("."),
      Flag.withDescription("Output directory for generated files"),
    ),
    name: Flag.String("name").pipe(
      Flag.withAlias("n"),
      Flag.optional,
      Flag.withDescription("Output filename stem (defaults to input filename stem or 'diagram')"),
    ),
    theme: Flag.Literals("theme", THEME_NAMES).pipe(
      Flag.withAlias("t"),
      Flag.optional,
      Flag.withDescription("Built-in arc-diagram theme"),
    ),
    mode: Flag.Literals("mode", ["light", "dark", "auto", "both"] as const).pipe(
      Flag.withAlias("m"),
      Flag.optional,
      Flag.withDescription(
        "Color mode: light, dark, auto (system prefers-color-scheme in SVG/HTML), or both (-light and -dark files)",
      ),
    ),
    fonts: Flag.Literals("fonts", ["embed", "system", "web"] as const).pipe(
      Flag.withDefault("embed" as FontSource),
      Flag.withDescription("Fonts in SVG and HTML: embed (inside the file), system (the reader's own), or web (Google Fonts link, HTML only)"),
    ),
    formats: Flag.String("formats").pipe(
      Flag.withAlias("f"),
      Flag.withDefault("svg,drawio.svg,html,png"),
      Flag.withDescription("Comma-separated output formats: svg,drawio.svg,html,png, plus ascii (.txt), ansi (.ans, colored for a terminal) and parts.json (where each node and line is, for other tools), or all"),
    ),
    charset: Flag.Literals("charset", ["unicode", "ascii"] as const).pipe(
      Flag.withDefault("unicode" as const),
      Flag.withDescription("What ascii and ansi draw with: unicode (box-drawing characters) or ascii (+, - and | only)"),
    ),
    title: Flag.String("title").pipe(
      Flag.optional,
      Flag.withDescription("Override diagram title"),
    ),
    eyebrow: Flag.String("eyebrow").pipe(
      Flag.optional,
      Flag.withDescription("Override header eyebrow text"),
    ),
    dots: Flag.Boolean("dots").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Enable 22x22 dot-grid paper pattern"),
    ),
    framed: Flag.Boolean("framed").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Wrap HTML diagram canvas in a secondary paper-2 frame"),
    ),
    noLegend: Flag.Boolean("no-legend").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Hide the bottom legend strip"),
    ),
    engine: Flag.Literals("engine", ["auto", "curated", "mermaid"] as const).pipe(
      Flag.withAlias("e"),
      Flag.withDefault("auto" as const),
      Flag.withDescription("Rendering engine: auto (curated with mermaid fallback), curated, or mermaid"),
    ),
    scale: Flag.Int("scale").pipe(
      Flag.withDefault(2),
      Flag.withDescription("PNG rasterization scale factor (default 2)"),
    ),
    json: Flag.Boolean("json").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Print machine-readable JSON summary"),
    ),
  },
  (args) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      const source =
        args.input === "-" ? yield* readStdin() : yield* fs.readFileString(args.input);

      const defaultBaseName =
        args.input === "-"
          ? "diagram"
          : path.basename(args.input, path.extname(args.input)) || "diagram";
      const baseName = Option.getOrElse(args.name, () => defaultBaseName);
      const selectedFormats = parseFormats(args.formats);
      const annotations = extractArcAnnotations(source);
      const effectiveModeOption = resolveRequestedModeOption(
        Option.getOrUndefined(args.mode) as ModeOption | undefined,
        annotations.mode,
      );

      const commonOptions = {
        theme: Option.getOrUndefined(args.theme),
        fonts: args.fonts,
        title: Option.getOrUndefined(args.title),
        eyebrow: Option.getOrUndefined(args.eyebrow),
        dots: args.dots ? true : undefined,
        framed: args.framed,
        legend: args.noLegend ? false : undefined,
        engine: args.engine,
        formats: selectedFormats,
        pngScale: args.scale,
        charset: args.charset,
      };

      if (effectiveModeOption === "both") {
        const lightArtifacts = yield* renderDiagram(source, { ...commonOptions, mode: "light" });
        const darkArtifacts = yield* renderDiagram(source, { ...commonOptions, mode: "dark" });
        // Plain text has no colors, so it is one file for both modes.
        const colored = selectedFormats.filter((f) => f !== "ascii");
        const plainWrite = yield* writeDiagramArtifacts(
          lightArtifacts,
          args.outDir,
          baseName,
          selectedFormats.filter((f) => f === "ascii"),
        );
        const lightWrite = yield* writeDiagramArtifacts(lightArtifacts, args.outDir, `${baseName}-light`, colored);
        const darkWrite = yield* writeDiagramArtifacts(darkArtifacts, args.outDir, `${baseName}-dark`, colored);

        const written = [...plainWrite.written, ...lightWrite.written, ...darkWrite.written];
        if (args.json) {
          yield* Console.log(
            JSON.stringify(
              {
                diagramType: lightArtifacts.diagramType,
                engine: lightArtifacts.engine,
                fallbackReason: lightArtifacts.fallbackReason ?? null,
                title: lightArtifacts.title,
                theme: lightArtifacts.theme.name,
                mode: "both",
                width: lightArtifacts.width,
                height: lightArtifacts.height,
                warnings: [...new Set([...lightArtifacts.warnings, ...darkArtifacts.warnings])],
                written,
              },
              null,
              2,
            ),
          );
          return;
        }

        yield* Console.log(
          `Rendered ${lightArtifacts.diagramType} via ${lightArtifacts.engine} (${lightArtifacts.theme.name}/both, ${lightArtifacts.width}x${lightArtifacts.height})`,
        );
        if (lightArtifacts.fallbackReason !== undefined) {
          yield* Console.log(`Fallback reason: ${lightArtifacts.fallbackReason}`);
        }
        for (const file of written) {
          yield* Console.log(`  [${file.format}] ${file.path}`);
        }
        yield* reportSkipped(selectedFormats, written);
        return;
      }

      const artifacts = yield* renderDiagram(source, {
        ...commonOptions,
        mode: effectiveModeOption,
      });

      const writeResult = yield* writeDiagramArtifacts(
        artifacts,
        args.outDir,
        baseName,
        selectedFormats,
      );

      if (args.json) {
        yield* Console.log(
          JSON.stringify(
            {
              diagramType: artifacts.diagramType,
              engine: artifacts.engine,
              fallbackReason: artifacts.fallbackReason ?? null,
              title: artifacts.title,
              theme: artifacts.theme.name,
              mode: artifacts.mode,
              width: artifacts.width,
              height: artifacts.height,
              warnings: artifacts.warnings,
              written: writeResult.written,
            },
            null,
            2,
          ),
        );
        return;
      }

      yield* Console.log(
        `Rendered ${artifacts.diagramType} via ${artifacts.engine} (${artifacts.theme.name}/${artifacts.mode}, ${artifacts.width}x${artifacts.height})`,
      );
      if (artifacts.fallbackReason !== undefined) {
        yield* Console.log(`Fallback reason: ${artifacts.fallbackReason}`);
      }
      for (const file of writeResult.written) {
        yield* Console.log(`  [${file.format}] ${file.path}`);
      }
      yield* reportSkipped(selectedFormats, writeResult.written);
    }),
).pipe(Command.withDescription("Render a Mermaid diagram into SVG, drawio.svg, HTML, PNG, and text"));

const themesCmd = Command.make("themes", {}, () =>
  Effect.gen(function* () {
    for (const name of THEME_NAMES) {
      const def = THEMES[name];
      yield* Console.log(
        `${def.name.padEnd(14)} default=${def.defaultMode.padEnd(5)} light=${def.light.accent} dark=${def.dark.accent}  ${def.description}`,
      );
    }
  }),
).pipe(Command.withDescription("List built-in arc-diagram themes"));

const checkContrastCmd = Command.make("check-contrast", {}, () =>
  Effect.gen(function* () {
    const results = yield* checkAllThemesContrast();
    const failures = results.filter((r) => !r.pass);
    for (const r of results) {
      const status = r.pass ? "PASS" : "FAIL";
      yield* Console.log(
        `${status} ${r.theme.padEnd(13)} ${r.mode.padEnd(5)} ${r.token.padEnd(19)} ${r.ratio.toFixed(2)}:1 (min ${r.minimum}:1)`,
      );
    }
    if (failures.length > 0) {
      return yield* Effect.fail(
        new Error(`${failures.length} contrast check(s) failed WCAG minimum thresholds`),
      );
    }
    yield* Console.log(`All ${results.length} theme contrast checks passed.`);
  }),
).pipe(Command.withDescription("Verify WCAG 2.1 contrast thresholds for every curated theme"));

export const rootCommand = Command.make("arc-diagram").pipe(
  Command.withDescription(
    "Mermaid-first curated diagram renderer (Effect TS + Effect UI) exporting SVG, drawio.svg, HTML, PNG, and text",
  ),
  Command.withSubcommands([renderCmd, reviewCmd, linkCmd, themesCmd, checkContrastCmd]),
);

const program = Command.run(rootCommand, {
  version: "0.1.0",
});

program.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
