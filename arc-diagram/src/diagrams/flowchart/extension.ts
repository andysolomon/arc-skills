import { Effect } from "effect";
import { CuratedRenderUnsupportedError } from "../../errors.ts";
import type { ArcDiagramApi, DiagramDefinition } from "../../extension.ts";
import { pinFlowchartLayout, pinWarnings } from "../../pinned-layout.ts";
import { readPositions } from "../../positions.ts";
import { buildFlowchartMxFile } from "./drawio.ts";
import { drawStack } from "../stack/draw.ts";
import { layoutComparison } from "./compare.ts";
import { layoutFlowchart } from "./layout.ts";
import { normalizeFlowchartModel } from "./normalize.ts";
import { flowchartParts } from "./parts.ts";
import { flowchartTextScene } from "./text.ts";
import { flowchartCuratedView } from "./view.ts";

/** How a warning starts when a source asks for an exploded stack and gets another drawing. */
export const NOT_A_STACK = "didn't draw it as an exploded stack";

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
      // Why the source's `view: exploded` wasn't drawn. Only a flowchart has that view: see `rendererOf`.
      let unstacked: { readonly reason: string; readonly warning: string } | undefined;
      if (name === "flowchart" && req.prepared.annotations.view === "exploded") {
        const stack = yield* drawStack(req);
        if (typeof stack !== "string") return stack;
        unstacked = { reason: stack, warning: `${NOT_A_STACK}: ${stack}` };
      }
      const said = unstacked;
      const model = yield* normalize(req.prepared.model, req.prepared.annotations, { title, eyebrow, forced }).pipe(
        // A flowchart can't be drawn either, for one more reason or for the same one
        Effect.mapError((cause) =>
          said === undefined || cause.reason === said.reason
            ? cause
            : new CuratedRenderUnsupportedError({ diagramType: cause.diagramType, reason: `${said.warning}; as a flowchart, ${cause.reason}` }),
        ),
      );
      const warnings = [...(unstacked !== undefined ? [unstacked.warning] : []), ...model.warnings];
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
