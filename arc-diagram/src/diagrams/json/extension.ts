import { Effect } from "effect";
import type { ArcDiagramApi, DiagramDefinition } from "../../extension.ts";
import { buildDocumentMxFile } from "./drawio.ts";
import { layoutDocument } from "./layout.ts";
import { normalizeDocument, type NormalizeDocumentOptions } from "./normalize.ts";
import { documentParts } from "./parts.ts";
import { documentTextScene } from "./text.ts";
import { documentCuratedView } from "./view.ts";

/** Draws a nested document as cards. Mermaid reads JSON and YAML into the same model. */
export const documentDiagram = (name: "json" | "yaml"): DiagramDefinition => ({
  name,
  types: [name],
  draw: (req) =>
    Effect.gen(function* () {
      const { title, eyebrow, forced, theme } = req;
      const { annotations, model: raw, prepared } = req.prepared;
      // Mermaid keeps the settings of both under `json`
      const { json: config } = prepared.config as { readonly json?: NormalizeDocumentOptions["config"] };
      const model = yield* normalizeDocument(raw, annotations, { language: name.toUpperCase(), title, eyebrow, forced, config });
      const warnings = [...model.warnings];
      const layout = layoutDocument(model, { showLegend: req.showLegend, legendNames: annotations.legendNames, warnings });
      return {
        title: model.title,
        eyebrow: model.eyebrow,
        description: model.description,
        width: layout.width,
        height: layout.height,
        view: documentCuratedView({ name, model, layout, theme, adaptiveDarkTheme: req.adaptiveDarkTheme, dots: req.dots }),
        parts: documentParts(layout),
        drawio: buildDocumentMxFile(model, layout, theme),
        text: () => documentTextScene(layout, theme),
        warnings,
      };
    }),
});

export default (arc: ArcDiagramApi): void => arc.registerDiagram(documentDiagram("json"));
