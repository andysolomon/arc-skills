import { Effect } from "effect";
import type { RenderEngine } from "../engine.ts";
import { CuratedRenderUnsupportedError, DiagramRenderError } from "../errors.ts";
import { buildFallbackMxFile } from "../export/drawio.ts";
import { renderDiagramHtml } from "../export/html.ts";
import { renderCuratedSvgString } from "../export/svg.ts";
import { recorder, type ArcDiagramApi, type Contribution, type DiagramDefinition, type DrawRequest } from "../extension.ts";
import type { Charset } from "../text/grid.ts";
import { THEMES, type ThemeDefinition } from "../themes.ts";
import classDiagram from "./class/extension.ts";
import er from "./er/extension.ts";
import flowchart, { NOT_A_STACK } from "./flowchart/extension.ts";
import gantt from "./gantt/extension.ts";
import json from "./json/extension.ts";
import sequence from "./sequence/extension.ts";
import type { DiagramParts } from "./shared/parts.ts";
import type { CuratedView } from "./shared/svg.ts";
import state from "./state/extension.ts";
import treeview from "./treeview/extension.ts";
import yaml from "./yaml/extension.ts";

export interface CuratedRenderRequest extends DrawRequest {
  readonly framed: boolean;
}

export interface TextOptions {
  readonly charset: Charset;
  readonly color: boolean;
}

export interface CuratedRenderOutput {
  readonly engine: Exclude<RenderEngine, "mermaid-fallback">;
  readonly title: string;
  readonly eyebrow: string;
  readonly width: number;
  readonly height: number;
  readonly svg: string;
  readonly mxFileXml: string;
  readonly html: string;
  /**
   * The diagram in characters, in the theme's colors (as ANSI escapes) when `color` is set. A title
   * the source or the caller gave goes on a line above it; one made up from the type does not.
   */
  readonly text?: ((options: TextOptions) => string) | undefined;
  readonly parts: DiagramParts;
  readonly warnings?: ReadonlyArray<string> | undefined;
}

export interface DiagramRenderer {
  readonly name: string;
  readonly render: (
    req: CuratedRenderRequest,
  ) => Effect.Effect<CuratedRenderOutput, CuratedRenderUnsupportedError | DiagramRenderError>;
}

/**
 * Turns what a type draws into every output. Whatever goes wrong in there comes back as a failure,
 * so the caller can let Mermaid draw the diagram.
 */
const rendererOf = ({ name, draw }: DiagramDefinition): DiagramRenderer => ({
  name,
  render: (req) =>
    Effect.gen(function* () {
      const { theme, adaptiveDarkTheme, prepared } = req;
      const mermaidSource = prepared.source;
      const drawing = yield* draw({ ...req, showLegend: req.showLegend ?? prepared.annotations.legend });
      const { title, eyebrow, width, height, parts, text } = drawing;
      const unread = [
        ...prepared.annotations.unread.map((body) => `couldn't read "%% @arc ${body}"`),
        ...(prepared.annotations.view !== undefined && name !== "flowchart" ? [`${NOT_A_STACK}: only a flowchart has that view`] : []),
      ];
      if (!(width > 0 && height > 0 && width < Infinity && height < Infinity)) throw new Error(`the drawing is ${width} by ${height}`);
      if (!Array.isArray(parts?.nodes) || !Array.isArray(parts.edges)) throw new Error("the drawing doesn't list its parts");

      const engine = `curated-${name}` as const;
      // Effect UI logs what a view throws and carries on with an empty page
      let thrown: { readonly cause: unknown } | undefined;
      const view: CuratedView = {
        ...drawing.view,
        render: (h) => {
          try {
            return drawing.view.render(h);
          } catch (cause) {
            thrown = { cause };
            return h.svg();
          }
        },
      };
      const svg = yield* renderCuratedSvgString({ view, engine, title, description: drawing.description, mermaidSource, adaptiveDarkTheme });
      if (thrown !== undefined) throw thrown.cause;
      if (!svg.startsWith("<svg")) throw new Error("the view doesn't draw an <svg>");
      const html = yield* renderDiagramHtml({ title, eyebrow, theme, adaptiveDarkTheme, framed: req.framed, engine, mermaidSource, curated: view });
      const { paper, ink } = theme.tokens;
      let scene: ReturnType<NonNullable<typeof text>> | undefined;
      return {
        engine,
        title,
        eyebrow,
        width,
        height,
        svg,
        html,
        mxFileXml: drawing.drawio ?? buildFallbackMxFile({ title, width, height, mermaidSource, theme }),
        text:
          text &&
          (({ charset, color }: TextOptions) =>
            (scene ??= text()).render({ charset, title: req.title ?? prepared.annotations.title, ...(color ? { color: { paper, ink } } : {}) })),
        parts,
        warnings: [...unread, ...(drawing.warnings ?? [])],
      };
    }).pipe(
      Effect.catchDefect((cause) =>
        Effect.fail(new DiagramRenderError({ stage: "layout", message: `the ${name} renderer broke: ${cause instanceof Error ? cause.message : String(cause)}`, cause })),
      ),
    ),
});

/** Everything arc-diagram can draw with. */
export interface Registry {
  /** By Mermaid's name for the type. A type that isn't here is drawn by Mermaid. */
  readonly diagrams: ReadonlyMap<string, DiagramRenderer>;
  readonly themes: ReadonlyMap<string, ThemeDefinition>;
}

/** Adds what extensions registered, the later one winning. */
export const extend = (base: Registry, contributions: ReadonlyArray<Contribution>): Registry => {
  const diagrams = new Map(base.diagrams);
  const themes = new Map(base.themes);
  for (const contribution of contributions) {
    for (const diagram of contribution.diagrams) {
      const renderer = rendererOf(diagram);
      for (const type of diagram.types) diagrams.set(type, renderer);
    }
    for (const theme of contribution.themes) themes.set(theme.name, theme);
  }
  return { diagrams, themes };
};

const themes = (arc: ArcDiagramApi): void => {
  for (const theme of Object.values(THEMES)) arc.registerTheme(theme);
};

/**
 * What arc-diagram draws without any extension. To add a type here, write its `extension.ts`, as
 * `src/extension.ts` says, with an example in `examples/` that `test/parts.test.ts` checks.
 */
export const BUILT_IN: Registry = extend(
  { diagrams: new Map(), themes: new Map() },
  [themes, sequence, flowchart, state, er, classDiagram, gantt, treeview, json, yaml].map((register) => {
    const { api, contribution } = recorder();
    register(api);
    return contribution;
  }),
);

export const CURATED_RENDERERS = BUILT_IN.diagrams;
