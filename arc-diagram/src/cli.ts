import { Console, Effect, FileSystem, Option, Path, Runtime } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { checkAllThemesContrast } from "./contrast.ts";
import { BUILT_IN } from "./diagrams/registry.ts";
import { loadExtensions, projectOf, setTrust, type Extensions } from "./extensions/load.ts";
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
import { THEME_NAMES, type FontSource, type ModeOption } from "./themes.ts";

const VALID_FORMATS = new Set<string>([...ALL_FORMATS, ...CURATED_FORMATS]);
const FORMAT_ALIASES: Readonly<Record<string, OutputFormat>> = {
  drawio: "drawio.svg",
  txt: "ascii",
  text: "ascii",
  unicode: "ascii",
  ans: "ansi",
  parts: "parts.json",
};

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

/** Says which formats were asked for and not written. */
const reportSkipped = (asked: ReadonlyArray<OutputFormat>, written: ReadonlyArray<{ readonly format: OutputFormat }>, byMermaid: boolean) => {
  const skipped = TEXT_FORMATS.filter((f) => asked.includes(f) && !written.some((w) => w.format === f));
  return Effect.gen(function* () {
    if (skipped.length > 0) {
      yield* Console.log(
        `  [${skipped.join(", ")}] not written: ${byMermaid ? "mermaid.js could not draw this diagram in characters" : "this extension doesn't draw a diagram in characters"}`,
      );
    }
    if (asked.includes("parts.json") && !written.some((w) => w.format === "parts.json")) {
      yield* Console.log("  [parts.json] not written: only a curated renderer lists a diagram's parts");
    }
  });
};

const extensionFlags = {
  extension: Flag.String("extension").pipe(
    Flag.withAlias("x"),
    Flag.atLeast(0),
    Flag.withDescription("Load an extension file or folder for this run. Repeat it for more"),
  ),
  noExtensions: Flag.Boolean("no-extensions").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Leave out the extensions in your own and the project's folder"),
  ),
};

const warnAbout = ({ warnings }: Extensions) => Effect.forEach(warnings, (w) => Console.error(`warning: ${w}`), { discard: true });

/** The extensions for a command that isn't about one diagram. */
const loadedHere = (args: { readonly extension: ReadonlyArray<string>; readonly noExtensions: boolean }) =>
  loadExtensions({ files: args.extension, only: args.noExtensions }).pipe(Effect.tap(warnAbout));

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
    theme: Flag.String("theme").pipe(
      Flag.withAlias("t"),
      Flag.optional,
      Flag.withDescription(`Theme: ${THEME_NAMES.join(", ")}, or one from an extension`),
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
      Flag.withDescription("Comma-separated output formats: svg,drawio.svg,html,png, plus unicode/ascii (.txt), ansi (.ans, colored for a terminal) and parts.json (where each node and line is, for other tools), or all"),
    ),
    charset: Flag.Literals("charset", ["unicode", "ascii"] as const).pipe(
      Flag.withDefault("unicode" as const),
      Flag.withDescription("Character set for text and ansi output: unicode (default, box-drawing characters) or ascii (7-bit +, - and | only)"),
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
    ...extensionFlags,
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

      const extensions = yield* loadExtensions({
        files: args.extension,
        only: args.noExtensions,
        near: args.input === "-" ? undefined : path.dirname(args.input),
      });
      if (!args.json) yield* warnAbout(extensions);

      const commonOptions = {
        registry: extensions.registry,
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
                warnings: [...new Set([...extensions.warnings, ...lightArtifacts.warnings, ...darkArtifacts.warnings])],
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
        yield* reportSkipped(selectedFormats, written, lightArtifacts.engine === "mermaid-fallback");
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
              warnings: [...extensions.warnings, ...artifacts.warnings],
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
      yield* reportSkipped(selectedFormats, writeResult.written, artifacts.engine === "mermaid-fallback");
    }),
).pipe(Command.withDescription("Render a Mermaid diagram into SVG, drawio.svg, HTML, PNG, and text"));

const themesCmd = Command.make("themes", extensionFlags, (args) =>
  Effect.gen(function* () {
    const { registry } = yield* loadedHere(args);
    for (const def of registry.themes.values()) {
      yield* Console.log(
        `${def.name.padEnd(14)} default=${def.defaultMode.padEnd(5)} light=${def.light.accent} dark=${def.dark.accent}  ${def.description}`,
      );
    }
  }),
).pipe(Command.withDescription("List the themes"));

const checkContrastCmd = Command.make("check-contrast", extensionFlags, (args) =>
  Effect.gen(function* () {
    const { registry } = yield* loadedHere(args);
    const results = yield* checkAllThemesContrast(registry.themes.values());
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
).pipe(Command.withDescription("Verify WCAG 2.1 contrast thresholds for every theme"));

const folder = Argument.String("project").pipe(Argument.withDefault("."), Argument.withDescription("A folder in the project (default: this one)"));

const trustCmd = (name: string, trust: boolean, about: string) =>
  Command.make(name, { folder }, (args) =>
    Effect.gen(function* () {
      const project = yield* projectOf(args.folder);
      if (project === undefined) return yield* Effect.fail(new Error(`No .arc-diagram/extensions in or above ${args.folder}`));
      yield* setTrust(project, trust);
      yield* Console.log(trust ? `The extensions in ${project} now run whenever you draw a diagram there.` : `The extensions in ${project} no longer run.`);
    }),
  ).pipe(Command.withDescription(about));

const extensionsCmd = Command.make("extensions", extensionFlags, (args) =>
  Effect.gen(function* () {
    const { loaded } = yield* loadedHere(args);
    const types = [...new Set([...BUILT_IN.diagrams.values()].map((d) => d.name))];
    yield* Console.log(`built in: diagrams ${types.join(", ")}; themes ${[...BUILT_IN.themes.keys()].join(", ")}`);
    for (const { path, from, diagrams, themes } of loaded) {
      yield* Console.log(`${path} (${from})`);
      for (const d of diagrams) yield* Console.log(`  diagram ${d.name}: ${d.types.map((t) => (BUILT_IN.diagrams.has(t) ? `${t}, replacing the built-in one` : t)).join(", ")}`);
      for (const t of themes) yield* Console.log(`  theme ${t.name}${BUILT_IN.themes.has(t.name) ? ", replacing the built-in one" : ""}`);
    }
  }),
).pipe(
  Command.withDescription("List what draws the diagrams: the built-in types and themes, and your extensions"),
  Command.withSubcommands([
    trustCmd("trust", true, "Let the extensions in a project's .arc-diagram/extensions run, with your permissions"),
    trustCmd("untrust", false, "Stop a project's extensions from running"),
  ]),
);

export const rootCommand = Command.make("arc-diagram").pipe(
  Command.withDescription(
    "Mermaid-first curated diagram renderer (Effect TS + Effect UI) exporting SVG, drawio.svg, HTML, PNG, and text",
  ),
  Command.withSubcommands([renderCmd, reviewCmd, linkCmd, themesCmd, checkContrastCmd, extensionsCmd]),
);

const program = Command.run(rootCommand, {
  version: "0.1.0",
});

/**
 * A run that fails ends with `process.exit`, which drops what a slow reader of a pipe hasn't taken
 * yet, such as the failed lines of `check-contrast`. So wait for both streams first.
 */
const teardown: Runtime.Teardown = (exit, onExit) =>
  Runtime.defaultTeardown(exit, (code) => {
    if (code === 0) onExit(code);
    else process.stdout.write("", () => process.stderr.write("", () => onExit(code)));
  });

program.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain({ teardown }));
