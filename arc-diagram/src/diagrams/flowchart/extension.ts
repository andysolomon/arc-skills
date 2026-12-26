import { Effect } from "effect";
import type { ArcDiagramApi, DiagramDefinition } from "../../extension.ts";
import { pinFlowchartLayout, pinWarnings } from "../../pinned-layout.ts";
import { readPositions } from "../../positions.ts";
import { buildFlowchartMxFile } from "./drawio.ts";
import { layoutComparison } from "./compare.ts";
import { layoutFlowchart } from "./layout.ts";
import { normalizeFlowchartModel } from "./normalize.ts";
import { flowchartParts } from "./parts.ts";
import { flowchartTextScene } from "./text.ts";
import { flowchartCuratedView } from "./view.ts";

/** A type drawn with the flowchart's layout, view and exports, as state and class diagrams are. */
export const flowDiagram = (
  name: string,
  types: ReadonlyArray<string>,
  normalize: typeof normalizeFlowchartModel,
): DiagramDefinition => ({
  name,
  types,
  draw: (req) =>
    Effect.gen(function* () {
      const { title, eyebrow, forced, theme } = req;
      const model = yield* normalize(req.prepared.model, req.prepared.annotations, { title, eyebrow, forced });
      const warnings = [...model.warnings];
      const options = { showLegend: req.showLegend, legendNames: req.prepared.annotations.legendNames, warnings };
      const automatic = yield* layoutComparison(model, options).pipe(
        Effect.catch((cause) => {
          if (model.comparison !== undefined) {
            warnings.push(`drew the two sides without lining them up: ${cause.reason}`);
            return layoutFlowchart(model, options);
          }
          if (model.bands === undefined) return Effect.fail(cause);
          warnings.push(`drew the diagram without its bands: ${cause.reason}`);
          return layoutFlowchart({ ...model, bands: undefined }, options);
        }),
      );
      // The web app has no way to move a class, so nothing says where one should be
      const { pins, pads } = name === "class" ? { pins: {}, pads: {} } : readPositions(req.prepared.source);
      const pinned = pinFlowchartLayout(model, automatic, pins, { pads });
      const { layout } = pinned;
      warnings.push(...pinWarnings(pinned));
      return {
        title: model.title,
        eyebrow: model.eyebrow,
        description: model.description,
        width: layout.width,
        height: layout.height,
        view: flowchartCuratedView({ model, layout, theme, adaptiveDarkTheme: req.adaptiveDarkTheme, dots: req.dots }),
        parts: flowchartParts(model, layout),
        drawio: buildFlowchartMxFile(model, layout, theme),
        text: () => flowchartTextScene(model, layout, theme),
        warnings,
      };
    }),
});

export default (arc: ArcDiagramApi): void =>
  arc.registerDiagram(flowDiagram("flowchart", ["flowchart-v2", "flowchart", "flowchart-elk"], normalizeFlowchartModel));
