import { Effect } from "effect";
import type { ArcDiagramApi, DiagramDefinition } from "../../extension.ts";
import { buildTreeViewMxFile } from "./drawio.ts";
import { layoutTreeView } from "./layout.ts";
import { normalizeTreeViewModel, type MermaidTreeViewConfig } from "./normalize.ts";
import { treeViewParts } from "./parts.ts";
import { treeViewTextScene } from "./text.ts";
import { treeViewCuratedView } from "./view.ts";

const treeview: DiagramDefinition = {
  name: "treeview",
  types: ["treeView"],
  draw: (req) =>
    Effect.gen(function* () {
      const { title, eyebrow, theme } = req;
      const treeViewConfig = (
        req.prepared.prepared.config as { readonly treeView?: MermaidTreeViewConfig }
      ).treeView;
      const model = yield* normalizeTreeViewModel(req.prepared.model, req.prepared.annotations, {
        title,
        eyebrow,
        config: treeViewConfig,
      });
      const warnings = [...model.warnings];
      const layout = layoutTreeView(model, {
        showLegend: req.showLegend,
        legendNames: req.prepared.annotations.legendNames,
        warnings,
      });
      return {
        title: model.title,
        eyebrow: model.eyebrow,
        description: model.description,
        width: layout.width,
        height: layout.height,
        view: treeViewCuratedView({
          model,
          layout,
          theme,
          adaptiveDarkTheme: req.adaptiveDarkTheme,
          dots: req.dots,
        }),
        parts: treeViewParts(layout),
        drawio: buildTreeViewMxFile(model, layout, theme),
        text: () => treeViewTextScene(model, layout, theme),
        warnings,
      };
    }),
};

export default (arc: ArcDiagramApi): void => arc.registerDiagram(treeview);
