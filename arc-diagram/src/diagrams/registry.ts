import { Effect } from "effect";
import { CuratedRenderUnsupportedError, DiagramRenderError } from "../errors.ts";
import type { CuratedEngine } from "../engine.ts";
import { renderDiagramHtml } from "../export/html.ts";
import { renderCuratedSvgString } from "../export/svg.ts";
import type { PreparedMermaidDiagram } from "../parser/mermaid.ts";
import type { ResolvedTheme } from "../themes.ts";
import { buildSequenceMxFile } from "./sequence/drawio.ts";
import { layoutSequenceDiagram } from "./sequence/layout.ts";
import { normalizeSequenceModel } from "./sequence/normalize.ts";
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

/**
 * Extensible registry of curated diagram renderers.
 * Start with `sequence`; add `flowchart`, `state`, `er`, etc. here as each style is curated.
 * Any unregistered diagram type automatically falls back to mermaid.js.
 */
export const CURATED_RENDERERS: ReadonlyMap<string, DiagramRenderer> = new Map<
  string,
  DiagramRenderer
>([[sequenceDiagramRenderer.diagramType, sequenceDiagramRenderer]]);
