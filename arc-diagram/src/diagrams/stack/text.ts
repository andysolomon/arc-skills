import { solidOver } from "../../contrast.ts";
import { TextScene } from "../../text/scene.ts";
import type { ResolvedTheme } from "../../themes.ts";
import type { StackLayout } from "./layout.ts";
import type { StackModel } from "./model.ts";
import { isAccented, solidPaint } from "./view.ts";

/** The stack in characters: a box for each layer with its text inside, one on the other. */
export const stackTextScene = (model: StackModel, layout: StackLayout, theme: ResolvedTheme): TextScene => {
  const t = theme.tokens;
  const scene = new TextScene({ cellWidth: 10, cellHeight: 22, maxGap: { columns: 6, rows: 1 } });
  const most = Math.max(...layout.layers.flatMap((l) => l.text.map((r) => r.text.length)));
  const at = (i: number) => ({ x: 0, y: i * 200, width: (most + 6) * 10, height: 100 });
  const boxes = layout.layers.map(({ layer, text }, i) => {
    const paint = solidPaint(theme, layer.role);
    return scene.box(at(i), {
      stroke: layer.role === "focal" ? "heavy" : paint.dash !== undefined ? "dashed" : "light",
      paint: { fg: paint.stroke },
      fill: paint.top,
      fitX: "span",
      ...(layer.tag !== undefined ? { title: { text: layer.tag, paint: { fg: solidOver(isAccented(layer.role) ? t.accent : t.soft, paint.top) } } } : {}),
      lines: text
        .filter((r) => r.kind !== "tag")
        .map((r) => ({ text: r.text, align: "left" as const, paint: r.kind === "name" ? { fg: t.ink, bold: true } : { fg: t.muted } })),
    });
  });
  model.links.forEach((_, i) => {
    const { x, width, y, height } = at(i);
    const middle = x + width / 2;
    scene.line([{ x: middle, y: y + height }, { x: middle, y: at(i + 1).y }], { stroke: "dashed", paint: { fg: t.muted }, start: { attach: boxes[i]!, tee: false }, end: { attach: boxes[i + 1]!, tee: false } });
  });
  return scene;
};
