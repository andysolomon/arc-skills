import { Effect, FileSystem, Path } from "effect";
import { BUILT_IN, type Registry } from "./diagrams/registry.ts";
import { partColors, type DiagramParts } from "./diagrams/shared/parts.ts";
import type { RenderEngine } from "./engine.ts";
import {
  CuratedRenderUnsupportedError,
  DiagramRenderError,
  MermaidParseError,
  ThemeNotFoundError,
} from "./errors.ts";
import { buildFallbackMxFile, embedDrawioContent } from "./export/drawio.ts";
import { embedSvgFonts } from "./export/fonts.ts";
import type { Charset } from "./text/grid.ts";
import { renderMermaidTextFallback } from "./text/mermaid.ts";
import { renderDiagramHtml } from "./export/html.ts";
import { renderSvgToPng } from "./export/png.ts";
import { enrichSvgAccessibilityAndSource } from "./export/svg.ts";
import {
  buildMermaidFallbackDarkCss,
  prepareMermaid,
  renderMermaidFallback,
} from "./parser/mermaid.ts";
import {
  resolveTheme,
  type ColorMode,
  type FontSource,
  type ModeOption,
  type ResolvedTheme,
  type ThemeName,
} from "./themes.ts";

export type OutputFormat = "svg" | "drawio.svg" | "html" | "png" | "ascii" | "ansi" | "parts.json";
/** The formats written when none are asked for. */
export const ALL_FORMATS: ReadonlyArray<OutputFormat> = ["svg", "drawio.svg", "html", "png"];
/**
 * The diagram in characters: `ascii` is a plain `.txt`, `ansi` an `.ans` in the theme's colors
 * for a terminal. Both default to Unicode box-drawing characters (`--charset ascii` uses `+`,
 * `-` and `|` only), drawn by the curated renderer or Mermaid's text renderer on fallback.
 */
export const TEXT_FORMATS: ReadonlyArray<OutputFormat> = ["ascii", "ansi"];
/**
 * Optional formats written only on request (or with `--formats all`).
 * `parts.json` lists a curated drawing's parts for another tool to build on: see `DiagramParts`.
 */
export const CURATED_FORMATS: ReadonlyArray<OutputFormat> = [...TEXT_FORMATS, "parts.json"];

export type RenderEngineChoice = "auto" | "curated" | "mermaid";
export type SingleRenderMode = ColorMode | "auto";

export interface RenderDiagramOptions {
  readonly theme?: ThemeName | string | undefined;
  readonly mode?: SingleRenderMode | undefined;
  readonly fonts?: FontSource | undefined;
  readonly title?: string | undefined;
  readonly eyebrow?: string | undefined;
  readonly dots?: boolean | undefined;
  readonly framed?: boolean | undefined;
  readonly legend?: boolean | undefined;
  readonly engine?: RenderEngineChoice | undefined;
  readonly formats?: ReadonlyArray<OutputFormat> | undefined;
  readonly pngScale?: number | undefined;
  /** What the text formats draw with: box-drawing characters, or `+`, `-` and `|` only. */
  readonly charset?: Charset | undefined;
  /** The diagram types and themes to draw with, when extensions add to the built-in ones. */
  readonly registry?: Registry | undefined;
}

export interface RenderedDiagramArtifacts {
  readonly diagramType: string;
  readonly engine: RenderEngine;
  readonly fallbackReason?: string | undefined;
  readonly title: string;
  readonly theme: ResolvedTheme;
  readonly mode: SingleRenderMode;
  readonly width: number;
  readonly height: number;
  readonly mermaidSource: string;
  readonly warnings: ReadonlyArray<string>;
  readonly svg: string;
  readonly drawioSvg?: string | undefined;
  readonly html?: string | undefined;
  readonly png?: Uint8Array | undefined;
  readonly ascii?: string | undefined;
  readonly ansi?: string | undefined;
  /** The drawing's nodes and lines. Absent when Mermaid drew it. */
  readonly parts?: DiagramParts | undefined;
}

/**
 * End-to-end Effect pipeline:
 * 1. Parse Mermaid source with `mermaid.prepare()`.
 * 2. Resolve theme & polarity (CLI overrides `%% @arc` annotations, which override defaults).
 * 3. Attempt curated renderer from the registry (unless `engine === "mermaid"`).
 * 4. Automatically fall back to `mermaid.render()` if diagram type is unsupported or curated renderer declines.
 * 5. Emit requested outputs (`svg`, `drawio.svg`, `html`, `png`, `ascii`, `ansi`, and from a curated renderer `parts.json`).
 */
export const renderDiagram = (
  source: string,
  options: RenderDiagramOptions = {},
): Effect.Effect<
  RenderedDiagramArtifacts,
  MermaidParseError | ThemeNotFoundError | DiagramRenderError
> =>
  Effect.gen(function* () {
    const prepared = yield* prepareMermaid(source);
    const ann = prepared.annotations;

    const registry = options.registry ?? BUILT_IN;
    const warnings = [...prepared.warnings];
    let themeName = options.theme ?? ann.theme ?? "arc";
    // A diagram may name a theme that only its author has
    if (options.theme === undefined && !registry.themes.has(themeName)) {
      warnings.push(`Drew it in arc: the diagram asks for the theme "${themeName}", which isn't here.`);
      themeName = "arc";
    }
    const annMode: SingleRenderMode | undefined =
      ann.mode === "both" ? undefined : ann.mode;
    const requestedMode: SingleRenderMode | undefined = options.mode ?? annMode;
    const fonts = options.fonts ?? "embed";

    const isAuto = requestedMode === "auto";
    const theme = yield* resolveTheme(themeName, isAuto ? "light" : requestedMode, fonts, registry.themes);
    const adaptiveDarkTheme = isAuto ? yield* resolveTheme(themeName, "dark", fonts, registry.themes) : undefined;
    const effectiveMode: SingleRenderMode = isAuto ? "auto" : theme.mode;

    const dots = options.dots ?? ann.dots ?? false;
    const framed = options.framed ?? false;
    const formats = new Set<OutputFormat>(options.formats ?? ALL_FORMATS);
    const engineChoice = options.engine ?? "auto";

    const curatedRenderer =
      engineChoice !== "mermaid" ? registry.diagrams.get(prepared.diagramType) : undefined;

    let engine: RenderEngine = "mermaid-fallback";
    let fallbackReason: string | undefined;
    let title = options.title ?? ann.title ?? `${prepared.diagramType} diagram`;
    let eyebrow = options.eyebrow ?? ann.eyebrow ?? `${prepared.diagramType} · Arc Diagram`;
    let width = 800;
    let height = 480;
    let svg = "";
    let mxFileXml = "";
    let html: string | undefined;
    let ascii: string | undefined;
    let ansi: string | undefined;
    let parts: DiagramParts | undefined;
    const charset = options.charset ?? "unicode";

    if (curatedRenderer !== undefined) {
      const curatedAttempt = yield* curatedRenderer
        .render({
          prepared,
          theme,
          adaptiveDarkTheme,
          title: options.title,
          eyebrow: options.eyebrow,
          dots,
          framed,
          showLegend: options.legend,
          forced: engineChoice === "curated",
        })
        .pipe(
          Effect.flatMap((res) =>
            Effect.try({
              try: () => ({
                res,
                ascii: formats.has("ascii") ? res.text?.({ charset, color: false }) : undefined,
                ansi: formats.has("ansi") ? res.text?.({ charset, color: true }) : undefined,
              }),
              catch: (cause) => new DiagramRenderError({ stage: "layout", message: `the ${curatedRenderer.name} renderer broke: ${String(cause)}`, cause }),
            }),
          ),
          Effect.result,
        );

      if (curatedAttempt._tag === "Success") {
        const { res } = curatedAttempt.success;
        ({ ascii, ansi } = curatedAttempt.success);
        engine = res.engine;
        title = res.title;
        eyebrow = res.eyebrow;
        width = res.width;
        height = res.height;
        svg = res.svg;
        mxFileXml = res.mxFileXml;
        html = formats.has("html") ? res.html : undefined;
        parts = res.parts;
        warnings.push(...(res.warnings ?? []));
      } else if (
        engineChoice === "curated" &&
        !(curatedAttempt.failure instanceof CuratedRenderUnsupportedError)
      ) {
        return yield* Effect.fail(curatedAttempt.failure);
      } else {
        fallbackReason =
          curatedAttempt.failure instanceof CuratedRenderUnsupportedError
            ? curatedAttempt.failure.reason
            : curatedAttempt.failure.message;
        warnings.push(`Fell back to mermaid.js: ${fallbackReason}`);
      }
    } else {
      fallbackReason =
        engineChoice === "mermaid"
          ? "requested mermaid engine"
          : `no curated renderer yet for diagram type "${prepared.diagramType}"`;
    }

    let textFallbackError: string | undefined;
    if (engine === "mermaid-fallback") {
      if (formats.has("parts.json")) warnings.push("No parts.json output: only a curated renderer lists a diagram's parts.");
      const fallback = yield* renderMermaidFallback(prepared.source, theme);
      width = fallback.width;
      height = fallback.height;
      warnings.push(...fallback.warnings);

      svg = enrichSvgAccessibilityAndSource(fallback.svg, {
        title,
        description: `Mermaid ${fallback.diagramType} diagram rendered with ${theme.name} (${effectiveMode}) fallback theme.`,
        mermaidSource: prepared.source,
        engine: "mermaid-fallback",
        embeddedCss:
          adaptiveDarkTheme !== undefined
            ? buildMermaidFallbackDarkCss(adaptiveDarkTheme)
            : undefined,
      });

      mxFileXml = buildFallbackMxFile({
        title,
        width,
        height,
        mermaidSource: prepared.source,
        theme,
      });

      if (formats.has("html")) {
        html = yield* renderDiagramHtml({
          title,
          eyebrow,
          theme,
          adaptiveDarkTheme,
          framed,
          engine: "mermaid-fallback",
          mermaidSource: prepared.source,
          fallbackReason,
          fallbackSvg: fallback.svg,
        });
      }

      if (formats.has("ascii") || formats.has("ansi")) {
        const textFallback = yield* renderMermaidTextFallback(prepared.source, theme, {
          charset,
          color: formats.has("ansi"),
          title: options.title ?? ann.title,
        }).pipe(Effect.result);

        if (textFallback._tag === "Success") {
          if (formats.has("ascii")) ascii = textFallback.success.text;
          if (formats.has("ansi")) ansi = textFallback.success.ansi;
          for (const w of textFallback.success.warnings) {
            if (!warnings.includes(w)) warnings.push(w);
          }
        } else {
          textFallbackError = textFallback.failure.message;
        }
      }
    }

    const skipped = TEXT_FORMATS.filter((f) => formats.has(f) && (f === "ascii" ? ascii : ansi) === undefined);
    if (skipped.length > 0) {
      const reason =
        engine === "mermaid-fallback"
          ? `mermaid.js could not draw "${prepared.diagramType}" in characters${textFallbackError !== undefined ? `: ${textFallbackError}` : ""}`
          : `the ${curatedRenderer?.name} extension doesn't draw a diagram in characters`;
      warnings.push(`No ${skipped.join(" or ")} output: ${reason}.`);
    }

    // The rasterizer reads the bundled font files itself, so it gets the SVG without them.
    const png = formats.has("png")
      ? yield* renderSvgToPng(svg, { scale: options.pngScale })
      : undefined;
    if (theme.fonts.embedded) svg = embedSvgFonts(svg);

    const drawioSvg = formats.has("drawio.svg")
      ? yield* embedDrawioContent(svg, mxFileXml)
      : undefined;

    return {
      diagramType: prepared.diagramType,
      engine,
      fallbackReason,
      title,
      theme,
      mode: effectiveMode,
      width,
      height,
      mermaidSource: prepared.source,
      warnings,
      svg,
      drawioSvg,
      html,
      png,
      ascii,
      ansi,
      parts,
    };
  });

export const resolveRequestedModeOption = (
  cliMode: ModeOption | undefined,
  annotationMode: ModeOption | undefined,
): ModeOption | undefined => cliMode ?? annotationMode;

export interface WriteArtifactsResult {
  readonly written: ReadonlyArray<{ readonly format: OutputFormat; readonly path: string }>;
}

export const writeDiagramArtifacts = (
  artifacts: RenderedDiagramArtifacts,
  outDir: string,
  baseName: string,
  formats: ReadonlyArray<OutputFormat> = ALL_FORMATS,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    yield* fs.makeDirectory(outDir, { recursive: true });
    const written: Array<{ readonly format: OutputFormat; readonly path: string }> = [];

    for (const fmt of formats) {
      switch (fmt) {
        case "svg": {
          const outPath = path.join(outDir, `${baseName}.svg`);
          yield* fs.writeFileString(outPath, artifacts.svg);
          written.push({ format: "svg", path: outPath });
          break;
        }
        case "drawio.svg": {
          if (artifacts.drawioSvg !== undefined) {
            const outPath = path.join(outDir, `${baseName}.drawio.svg`);
            yield* fs.writeFileString(outPath, artifacts.drawioSvg);
            written.push({ format: "drawio.svg", path: outPath });
          }
          break;
        }
        case "html": {
          if (artifacts.html !== undefined) {
            const outPath = path.join(outDir, `${baseName}.html`);
            yield* fs.writeFileString(outPath, artifacts.html);
            written.push({ format: "html", path: outPath });
          }
          break;
        }
        case "png": {
          if (artifacts.png !== undefined) {
            const outPath = path.join(outDir, `${baseName}.png`);
            yield* fs.writeFile(outPath, artifacts.png);
            written.push({ format: "png", path: outPath });
          }
          break;
        }
        case "ascii": {
          if (artifacts.ascii !== undefined) {
            const outPath = path.join(outDir, `${baseName}.txt`);
            yield* fs.writeFileString(outPath, artifacts.ascii);
            written.push({ format: "ascii", path: outPath });
          }
          break;
        }
        case "ansi": {
          if (artifacts.ansi !== undefined) {
            const outPath = path.join(outDir, `${baseName}.ans`);
            yield* fs.writeFileString(outPath, artifacts.ansi);
            written.push({ format: "ansi", path: outPath });
          }
          break;
        }
        case "parts.json": {
          if (artifacts.parts !== undefined) {
            const { diagramType, title, width, height, theme, mode, parts } = artifacts;
            const outPath = path.join(outDir, `${baseName}.parts.json`);
            const file = { diagramType, title, width, height, theme: theme.name, mode, colors: partColors(theme.tokens), ...parts };
            yield* fs.writeFileString(outPath, `${JSON.stringify(file, null, 2)}\n`);
            written.push({ format: "parts.json", path: outPath });
          }
          break;
        }
      }
    }

    return { written } satisfies WriteArtifactsResult;
  });
