import { Effect } from "effect";
import { CuratedRenderUnsupportedError, DiagramRenderError } from "../errors.ts";
import type { CuratedEngine } from "../engine.ts";
import { renderDiagramHtml } from "../export/html.ts";
import { buildFallbackMxFile } from "../export/drawio.ts";
import { renderCuratedSvgString } from "../export/svg.ts";
import type { PreparedMermaidDiagram } from "../parser/mermaid.ts";
import type { ResolvedTheme } from "../themes.ts";
import { buildSequenceMxFile } from "./sequence/drawio.ts";
import { layoutSequenceDiagram } from "./sequence/layout.ts";
import { normalizeSequenceModel } from "./sequence/normalize.ts";
import { layoutFlowchart } from "./flowchart/layout.ts";
import { normalizeFlowchartModel } from "./flowchart/normalize.ts";
import { flowchartCuratedView } from "./flowchart/view.ts";
import {
  buildSequenceDarkCss,
  renderSequenceSvgView,
  type SequenceSvgProps,
} from "./sequence/view.ts";
import type { CuratedView } from "./shared/svg.ts";

export interface CuratedRenderRequest {
  readonly prepared: PreparedMermaidDiagram;
  readonly theme: ResolvedTheme;
  readonly adaptiveDarkTheme?: ResolvedTheme | undefined;
  readonly title?: string | undefined;
  readonly eyebrow?: string | undefined;
  readonly dots: boolean;
  readonly framed: boolean;
  readonly showLegend?: boolean | undefined;
  /**
   * The caller asked for `--engine curated`: draw curated where the renderer would otherwise
   * fall back only to keep something it can't draw, such as a flowchart's own styles.
   */
  readonly forced?: boolean | undefined;
}

export interface CuratedRenderOutput {
  readonly engine: CuratedEngine;
  readonly title: string;
  readonly eyebrow: string;
  readonly width: number;
  readonly height: number;
  readonly svg: string;
  readonly mxFileXml: string;
  readonly html: string;
  /** What the curated drawing left out, for the `--json` report. */
  readonly warnings?: ReadonlyArray<string> | undefined;
}

export interface DiagramRenderer {
  readonly diagramType: string;
  readonly render: (
    req: CuratedRenderRequest,
  ) => Effect.Effect<CuratedRenderOutput, CuratedRenderUnsupportedError | DiagramRenderError>;
}

export const sequenceDiagramRenderer: DiagramRenderer = {
  diagramType: "sequence",
  render: (req) =>
    Effect.gen(function* () {
      const model = yield* normalizeSequenceModel(
        req.prepared.model,
        req.prepared.annotations,
        {
          title: req.title,
          eyebrow: req.eyebrow,
        },
      );
      const layout = layoutSequenceDiagram(model, {
        showLegend: req.showLegend ?? req.prepared.annotations.legend,
      });

      const svgProps: SequenceSvgProps = {
        model,
        layout,
        theme: req.theme,
        adaptiveDarkTheme: req.adaptiveDarkTheme,
        dots: req.dots,
        mermaidSource: req.prepared.source,
      };

      const view: CuratedView = {
        componentName: "ArcSequenceSvg",
        render: (h) => renderSequenceSvgView(h, svgProps),
        darkCss: buildSequenceDarkCss,
      };
      const svg = yield* renderCuratedSvgString({
        view,
        engine: "curated-sequence",
        title: model.title,
        description: model.description,
        mermaidSource: req.prepared.source,
        adaptiveDarkTheme: req.adaptiveDarkTheme,
      });
      const mxFileXml = buildSequenceMxFile(model, layout, req.theme);
      const html = yield* renderDiagramHtml({
        title: model.title,
        eyebrow: model.eyebrow,
        theme: req.theme,
        adaptiveDarkTheme: req.adaptiveDarkTheme,
        framed: req.framed,
        engine: "curated-sequence",
        mermaidSource: req.prepared.source,
        curated: view,
      });

      return {
        engine: "curated-sequence" as const,
        title: model.title,
        eyebrow: model.eyebrow,
        width: layout.width,
        height: layout.height,
        svg,
        mxFileXml,
        html,
      };
    }),
};

export const flowchartDiagramRenderer: DiagramRenderer = {
  diagramType: "flowchart-v2",
  render: (req) =>
    Effect.gen(function* () {
      const model = yield* normalizeFlowchartModel(req.prepared.model, req.prepared.annotations, {
        title: req.title,
        eyebrow: req.eyebrow,
        forced: req.forced,
      });
      const layout = yield* layoutFlowchart(model, {
        showLegend: req.showLegend ?? req.prepared.annotations.legend,
      });
      const view = flowchartCuratedView({
        model,
        layout,
        theme: req.theme,
        adaptiveDarkTheme: req.adaptiveDarkTheme,
        dots: req.dots,
      });
      const svg = yield* renderCuratedSvgString({
        view,
        engine: "curated-flowchart",
        title: model.title,
        description: model.description,
        mermaidSource: req.prepared.source,
        adaptiveDarkTheme: req.adaptiveDarkTheme,
      });
      const html = yield* renderDiagramHtml({
        title: model.title,
        eyebrow: model.eyebrow,
        theme: req.theme,
        adaptiveDarkTheme: req.adaptiveDarkTheme,
        framed: req.framed,
        engine: "curated-flowchart",
        mermaidSource: req.prepared.source,
        curated: view,
      });
      // Real draw.io shapes come in phase 5; until then the file holds the Mermaid source.
      const mxFileXml = buildFallbackMxFile({
        title: model.title,
        width: layout.width,
        height: layout.height,
        mermaidSource: req.prepared.source,
        theme: req.theme,
      });

      return {
        engine: "curated-flowchart" as const,
        title: model.title,
        eyebrow: model.eyebrow,
        width: layout.width,
        height: layout.height,
        svg,
        mxFileXml,
        html,
        warnings: model.warnings,
      };
    }),
};

/**
 * Extensible registry of curated diagram renderers.
 * `sequence` and `flowchart-v2` so far; add `state`, `er`, etc. here as each style is curated.
 * Any unregistered diagram type automatically falls back to mermaid.js.
 */
export const CURATED_RENDERERS: ReadonlyMap<string, DiagramRenderer> = new Map<
  string,
  DiagramRenderer
>([
  [sequenceDiagramRenderer.diagramType, sequenceDiagramRenderer],
  [flowchartDiagramRenderer.diagramType, flowchartDiagramRenderer],
]);
