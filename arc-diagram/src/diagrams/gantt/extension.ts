import { Effect } from "effect";
import type { ArcDiagramApi, DiagramDefinition } from "../../extension.ts";
import { buildGanttMxFile } from "./drawio.ts";
import { layoutGanttDiagram } from "./layout.ts";
import { normalizeGanttModel, type NormalizeGanttOptions } from "./normalize.ts";
import { ganttParts } from "./parts.ts";
import { ganttTextScene } from "./text.ts";
import { ganttCuratedView } from "./view.ts";

const gantt: DiagramDefinition = {
  name: "gantt",
  types: ["gantt"],
  draw: (req) =>
    Effect.gen(function* () {
      const { title, eyebrow, forced, theme } = req;
      const ganttConfig = (req.prepared.prepared.config as { readonly gantt?: NormalizeGanttOptions["config"] }).gantt;
      const model = yield* normalizeGanttModel(req.prepared.model, req.prepared.annotations, {
        title,
        eyebrow,
        forced,
        config: ganttConfig,
      });
      const warnings = [...model.warnings];
      const layout = layoutGanttDiagram(model, { showLegend: req.showLegend, legendNames: req.prepared.annotations.legendNames, warnings });
      return {
        title: model.title,
        eyebrow: model.eyebrow,
        description: model.description,
        width: layout.width,
        height: layout.height,
        view: ganttCuratedView({
          model,
          layout,
          theme,
          adaptiveDarkTheme: req.adaptiveDarkTheme,
          dots: req.dots,
        }),
        parts: ganttParts(layout),
        drawio: buildGanttMxFile(model, layout, theme),
        text: () => ganttTextScene(model, layout, theme),
        warnings,
      };
    }),
};

export default (arc: ArcDiagramApi): void => arc.registerDiagram(gantt);
