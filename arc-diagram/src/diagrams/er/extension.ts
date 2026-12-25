import { Effect } from "effect";
import type { ArcDiagramApi, DiagramDefinition } from "../../extension.ts";
import { buildErMxFile } from "./drawio.ts";
import { layoutErDiagram } from "./layout.ts";
import { normalizeErModel } from "./normalize.ts";
import { erParts } from "./parts.ts";
import { erTextScene } from "./text.ts";
import { erCuratedView } from "./view.ts";

const er: DiagramDefinition = {
  name: "er",
  types: ["er"],
  draw: (req) =>
    Effect.gen(function* () {
      const { title, eyebrow, forced, theme } = req;
      const model = yield* normalizeErModel(req.prepared.model, req.prepared.annotations, { title, eyebrow, forced });
      const layout = yield* layoutErDiagram(model, { showLegend: req.showLegend });
      return {
        title: model.title,
        eyebrow: model.eyebrow,
        description: model.description,
        width: layout.width,
        height: layout.height,
        view: erCuratedView({ model, layout, theme, adaptiveDarkTheme: req.adaptiveDarkTheme, dots: req.dots }),
        parts: erParts(layout),
        drawio: buildErMxFile(model, layout, theme),
        text: () => erTextScene(layout, theme),
        warnings: model.warnings,
      };
    }),
};

export default (arc: ArcDiagramApi): void => arc.registerDiagram(er);
