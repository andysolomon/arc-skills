/** Draws a pie chart's sections as a row of boxes: an extension as someone would write it, with only what `arc-diagram` exports. */
import { Effect } from "effect";
import { CuratedRenderUnsupportedError, estimateTextWidth, selectorOf, snap4, TextScene, type Drawing, type Extension } from "arc-diagram";

interface Pie {
  readonly title: string;
  readonly sections: ReadonlyArray<{ readonly label: string; readonly value: number }>;
}

export default ((arc) => {
  arc.registerDiagram({
    name: "pie",
    types: ["pie"],
    draw: (req) => {
      const { title, sections } = req.prepared.model as Pie;
      if (sections.length > 4) {
        return Effect.fail(new CuratedRenderUnsupportedError({ diagramType: "pie", reason: "more than four sections" }));
      }
      const t = req.theme.tokens;
      let x = 24;
      const boxes = sections.map(({ label, value }) => {
        const text = `${label} ${value}`;
        const box = { x, y: 24, width: snap4(estimateTextWidth(text, 13) + 32), height: 48 };
        x += box.width + 16;
        return { id: label, text, box };
      });
      const width = x + 8;
      const height = 96;
      return Effect.succeed({
        title: req.title ?? title,
        eyebrow: req.eyebrow ?? "Pie",
        description: `Pie chart of ${sections.length} sections.`,
        width,
        height,
        view: {
          componentName: "PieSvg",
          darkCss: (dark) => `@media (prefers-color-scheme: dark) { .pie-paper { fill: ${dark.tokens.paper}; } }`,
          render: (h) =>
            h.svg.attrs({ xmlns: "http://www.w3.org/2000/svg", viewBox: `0 0 ${width} ${height}`, width: String(width), height: String(height), role: "img" }).children(
              h.rect.attrs({ class: "pie-paper", width: String(width), height: String(height), fill: t.paper }),
              ...boxes.map(({ id, text, box }) =>
                h.g.attrs({ "data-node-id": id }).children(
                  h.rect.attrs({ x: String(box.x), y: String(box.y), width: String(box.width), height: String(box.height), rx: "6", fill: t.accentTint, stroke: t.accent }),
                  h.svgText.attrs({ x: String(box.x + 16), y: "53", fill: t.ink, "font-size": "13", "font-family": req.theme.fonts.sans }).children(text),
                ),
              ),
            ),
        },
        parts: {
          layout: "graph",
          nodes: boxes.map(({ id, box }) => ({ id, label: id, kind: "node", box, radius: 6, selector: selectorOf(id, "data-node-id") })),
          edges: [],
        },
        text: () => {
          const scene = new TextScene({ cellWidth: 10, cellHeight: 22 });
          for (const { text, box } of boxes) scene.box(box, { lines: [{ text }] });
          return scene;
        },
      } satisfies Drawing);
    },
  });
}) satisfies Extension;
