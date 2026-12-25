import { Effect } from "effect";
import { parseColor } from "./contrast.ts";
import type { DiagramParts } from "./diagrams/shared/parts.ts";
import type { CuratedView } from "./diagrams/shared/svg.ts";
import { CuratedRenderUnsupportedError, DiagramRenderError } from "./errors.ts";
import type { PreparedMermaidDiagram } from "./parser/mermaid.ts";
import type { TextScene } from "./text/scene.ts";
import { PaletteTokensSchema, type ColorMode, type PaletteTokens, type ResolvedTheme, type ThemeDefinition } from "./themes.ts";

/**
 * How arc-diagram learns to draw a diagram type, or gets a theme.
 *
 * An extension is one TypeScript file whose default export takes this API. The built-in types and
 * themes come in the same way: see `src/diagrams/<type>/extension.ts`.
 *
 * ```ts
 * // ~/.config/arc-diagram/extensions/midnight.ts
 * import type { Extension } from "arc-diagram";
 *
 * export default ((arc) => {
 *   arc.registerTheme({ name: "midnight", label: "Midnight", ... });
 *   arc.registerDiagram({ name: "git", types: ["gitGraph"], draw: (req) => ... });
 * }) satisfies Extension;
 * ```
 *
 * Where it is read from, the later one winning when two register the same name:
 * 1. `~/.config/arc-diagram/extensions/`, on every run.
 * 2. `.arc-diagram/extensions/` in the project the diagram is in, once the project is trusted with
 *    `cli.ts extensions trust`.
 * 3. `--extension <file>`, for one run.
 *
 * In a folder, an extension is a `.ts` file or a folder with an `index.ts`. `arc-diagram` and
 * `effect` import from anywhere, and are always the ones that are drawing. Any other package comes
 * from a `node_modules` next to the extension. Node runs the file as it is, so it can't use enums
 * or other TypeScript that needs compiling.
 *
 * An extension runs with your permissions, as any program does. One that can't be loaded is left
 * out with a warning. One that fails while drawing leaves the diagram to Mermaid.
 */
export type Extension = (arc: ArcDiagramApi) => void | Promise<void>;

export interface ArcDiagramApi {
  /** Draws a type of Mermaid diagram, in place of Mermaid or of an earlier extension. */
  readonly registerDiagram: (diagram: DiagramDefinition) => void;
  /** Adds a theme for `--theme <name>` and `%% @arc theme: <name>`. */
  readonly registerTheme: (theme: ThemeInput) => void;
}

/**
 * `extensions/git-graph.ts` is a whole one, in one file. To write another, read
 * `req.prepared.model`, which is what Mermaid's parser made of the source, lay it out, and return
 * the picture. Text widths, the 4px grid, ELK, the dot pattern, the draw.io cells and `selectorOf`
 * are all exports of `arc-diagram`.
 * If the type fits the flowchart's model, `flowDiagram` needs only a normalizer, as in
 * `src/diagrams/state/extension.ts`.
 */
export interface DiagramDefinition {
  /** Lower case. The engine is reported as `curated-<name>`. */
  readonly name: string;
  /** Mermaid's names for the type. `render --engine mermaid --json` prints it as `diagramType`. */
  readonly types: ReadonlyArray<string>;
  /** Fail with `CuratedRenderUnsupportedError` to leave a diagram to Mermaid, and say why. */
  readonly draw: (req: DrawRequest) => Effect.Effect<Drawing, CuratedRenderUnsupportedError | DiagramRenderError>;
}

export interface DrawRequest {
  readonly prepared: PreparedMermaidDiagram;
  readonly theme: ResolvedTheme;
  /** Set when the file follows the reader's system: `theme` is then the light one. */
  readonly adaptiveDarkTheme?: ResolvedTheme | undefined;
  /** What the caller asked for. The source's own are in `prepared.annotations`. */
  readonly title?: string | undefined;
  readonly eyebrow?: string | undefined;
  readonly dots: boolean;
  readonly showLegend?: boolean | undefined;
  /**
   * The caller asked for `--engine curated`: draw where you would otherwise leave the diagram to
   * Mermaid only to keep something you can't draw, such as a flowchart's own styles.
   */
  readonly forced?: boolean | undefined;
}

export interface Drawing {
  readonly title: string;
  readonly eyebrow: string;
  /** What the picture shows, for someone who can't see it. */
  readonly description: string;
  readonly width: number;
  readonly height: number;
  readonly view: CuratedView;
  /** Every node and line, where it is, and how to find it in the SVG. */
  readonly parts: DiagramParts;
  /** The page draw.io opens, from `mxFile`. Without it, the page holds the Mermaid source. */
  readonly drawio?: string | undefined;
  /** The drawing in characters. Without it, there is no `ascii` or `ansi` output. */
  readonly text?: (() => TextScene) | undefined;
  /** What the drawing left out, for the `--json` report. */
  readonly warnings?: ReadonlyArray<string> | undefined;
}

type Rgb = "inkRgb" | "mutedRgb" | "accentRgb";
/** Colors as `#rgb`, `#rrggbb` or `rgba(r,g,b,a)`. `check-contrast` tells which are too faint. */
export type PaletteInput = Omit<PaletteTokens, Rgb>;
export interface ThemeInput {
  /** Lower case letters, digits and hyphens. */
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly defaultMode: ColorMode;
  readonly light: PaletteInput;
  readonly dark: PaletteInput;
}

/** What one extension registered. */
export interface Contribution {
  readonly diagrams: ReadonlyArray<DiagramDefinition>;
  readonly themes: ReadonlyArray<ThemeDefinition>;
}

const NAME = /^[a-z][a-z0-9-]*$/;
const COLORS = Object.keys(PaletteTokensSchema.fields).filter((k) => !k.endsWith("Rgb")) as ReadonlyArray<keyof PaletteInput>;

const named = (what: string, name: unknown): void => {
  if (typeof name !== "string" || !NAME.test(name)) {
    throw new Error(`a ${what}'s name is lower case letters, digits and hyphens, not ${JSON.stringify(name)}`);
  }
};

const paletteOf = (theme: string, mode: ColorMode, input: PaletteInput | undefined): PaletteTokens => {
  const channels = (token: "ink" | "muted" | "accent"): readonly [number, number, number] => {
    const { r, g, b } = parseColor(input![token]);
    return [r, g, b];
  };
  for (const token of COLORS) {
    try {
      parseColor(input?.[token] as string);
    } catch {
      throw new Error(`theme "${theme}" needs a color for ${mode}.${token}, not ${JSON.stringify(input?.[token])}`);
    }
  }
  return { ...input!, inkRgb: channels("ink"), mutedRgb: channels("muted"), accentRgb: channels("accent") };
};

/** An API that keeps what is registered through it. A mistake throws, at the line that made it. */
export const recorder = (): { readonly api: ArcDiagramApi; readonly contribution: Contribution } => {
  const diagrams: Array<DiagramDefinition> = [];
  const themes: Array<ThemeDefinition> = [];
  return {
    contribution: { diagrams, themes },
    api: {
      registerDiagram: (diagram) => {
        named("diagram", diagram?.name);
        const { name, types, draw } = diagram;
        if (!Array.isArray(types) || types.length === 0 || !types.every((t) => typeof t === "string" && t !== "")) {
          throw new Error(`diagram "${name}" needs the Mermaid types it draws, such as types: ["gitGraph"]`);
        }
        if (typeof draw !== "function") throw new Error(`diagram "${name}" needs a draw function`);
        diagrams.push(diagram);
      },
      registerTheme: (theme) => {
        named("theme", theme?.name);
        const { name, defaultMode } = theme;
        if (defaultMode !== "light" && defaultMode !== "dark") {
          throw new Error(`theme "${name}" needs a defaultMode of "light" or "dark"`);
        }
        themes.push({
          name,
          label: theme.label ?? name,
          description: theme.description ?? "",
          defaultMode,
          light: paletteOf(name, "light", theme.light),
          dark: paletteOf(name, "dark", theme.dark),
        });
      },
    },
  };
};
