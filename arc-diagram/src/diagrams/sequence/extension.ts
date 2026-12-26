import { Effect } from "effect";
import type { ArcDiagramApi, DiagramDefinition } from "../../extension.ts";
import { buildSequenceMxFile } from "./drawio.ts";
import { layoutSequenceDiagram } from "./layout.ts";
import { normalizeSequenceModel } from "./normalize.ts";
import { sequenceParts } from "./parts.ts";
import { sequenceTextScene } from "./text.ts";
import { buildSequenceDarkCss, renderSequenceSvgView, type SequenceSvgProps } from "./view.ts";

const sequence: DiagramDefinition = {
  name: "sequence",
  types: ["sequence"],
  draw: (req) =>
    Effect.gen(function* () {
      const { title, eyebrow, theme } = req;
      const model = yield* normalizeSequenceModel(req.prepared.model, req.prepared.annotations, { title, eyebrow });
      const warnings: Array<string> = [];
      const layout = layoutSequenceDiagram(model, { showLegend: req.showLegend, legendNames: req.prepared.annotations.legendNames, warnings });
      const svgProps: SequenceSvgProps = {
        model,
        layout,
        theme,
        adaptiveDarkTheme: req.adaptiveDarkTheme,
        dots: req.dots,
        mermaidSource: req.prepared.source,
      };
      return {
        title: model.title,
        eyebrow: model.eyebrow,
        description: model.description,
        width: layout.width,
        height: layout.height,
        view: {
          componentName: "ArcSequenceSvg",
          render: (h) => renderSequenceSvgView(h, svgProps),
          darkCss: buildSequenceDarkCss,
        },
        parts: sequenceParts(layout),
        drawio: buildSequenceMxFile(model, layout, theme),
        text: () => sequenceTextScene(layout, theme),
        warnings,
      };
    }),
};

export default (arc: ArcDiagramApi): void => arc.registerDiagram(sequence);
