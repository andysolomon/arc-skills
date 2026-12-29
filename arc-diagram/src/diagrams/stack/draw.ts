import { Effect } from "effect";
import type { Drawing, DrawRequest } from "../../extension.ts";
import { normalizeFlowchartModel } from "../flowchart/normalize.ts";
import { buildStackMxFile } from "./drawio.ts";
import { layoutStack } from "./layout.ts";
import { stackOf } from "./model.ts";
import { stackParts } from "./parts.ts";
import { stackTextScene } from "./text.ts";
import { stackCuratedView } from "./view.ts";

/**
 * Draws a flowchart with `%% @arc view: exploded` as plates one over the other, pulled apart: the
 * layers of a system, or of a change split into stacked pull requests. A view of a flowchart, not a
 * type of its own, so that the source stays Mermaid that any other renderer draws as a chain.
 * Returns the reason instead when the flowchart isn't a stack.
 */
export const drawStack = (req: DrawRequest): Effect.Effect<Drawing | string> =>
  Effect.gen(function* () {
    const { prepared, title, eyebrow, forced, theme, adaptiveDarkTheme, dots } = req;
    const { annotations } = prepared;
    const flowchart = yield* normalizeFlowchartModel(prepared.model, annotations, { title, eyebrow, forced, groupsAsNodes: true });
    const model = stackOf(flowchart, prepared.model as Parameters<typeof stackOf>[1], annotations, { title, eyebrow });
    if (typeof model === "string") return model;
    const warnings = [...model.warnings];
    const layout = layoutStack(model, { showLegend: req.showLegend, legendNames: annotations.legendNames, warnings });
    return {
      title: model.title,
      eyebrow: model.eyebrow,
      description: model.description,
      width: layout.width,
      height: layout.height,
      view: stackCuratedView({ model, layout, theme, adaptiveDarkTheme, dots }),
      parts: stackParts(layout),
      drawio: buildStackMxFile(model, layout, theme),
      text: () => stackTextScene(model, layout, theme),
      warnings,
    };
  }).pipe(Effect.catch((cause) => Effect.succeed(cause.reason)));
