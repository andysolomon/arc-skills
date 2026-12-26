import { Effect } from "effect";
import type { ArcDiagramApi, DiagramDefinition } from "../../extension.ts";
import { pinErLayout, pinWarnings } from "../../pinned-layout.ts";
import { readPositions } from "../../positions.ts";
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
      const warnings = [...model.warnings];
      const automatic = yield* layoutErDiagram(model, { showLegend: req.showLegend, legendNames: req.prepared.annotations.legendNames, warnings });
      const pinned = pinErLayout(model, automatic, readPositions(req.prepared.source).pins);
      const { layout } = pinned;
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
        warnings: [...warnings, ...pinWarnings(pinned)],
      };
    }),
};

export default (arc: ArcDiagramApi): void => arc.registerDiagram(er);
