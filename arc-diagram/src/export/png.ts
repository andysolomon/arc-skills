import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { Effect } from "effect";
import { DiagramRenderError } from "../errors.ts";

export interface PngExportOptions {
  readonly scale?: number | undefined;
  readonly fontFiles?: ReadonlyArray<string> | undefined;
}

const discoverLocalFontFiles = (): ReadonlyArray<string> => {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, "..", "..", "assets", "fonts", "Geist-Regular.ttf"),
    join(here, "..", "..", "assets", "fonts", "Geist-SemiBold.ttf"),
    join(here, "..", "..", "assets", "fonts", "GeistMono-Regular.ttf"),
  ];
  return candidates.filter((file) => existsSync(file));
};

/**
 * Rasterizes an SVG string into a crisp high-DPI PNG buffer using `@resvg/resvg-js`.
 */
export const renderSvgToPng = (
  svg: string,
  options: PngExportOptions = {},
): Effect.Effect<Uint8Array, DiagramRenderError> =>
  Effect.try({
    try: () => {
      const scale = options.scale ?? 2;
      const fontFiles = [...discoverLocalFontFiles(), ...(options.fontFiles ?? [])];
      const resvg = new Resvg(svg, {
        fitTo: { mode: "zoom", value: scale },
        font: {
          loadSystemFonts: true,
          fontFiles,
          defaultFontFamily: "Liberation Sans",
          sansSerifFamily: "Liberation Sans",
          monospaceFamily: "Liberation Mono",
          serifFamily: "Liberation Serif",
        },
      });
      return resvg.render().asPng();
    },
    catch: (cause) =>
      new DiagramRenderError({
        stage: "png",
        message: cause instanceof Error ? cause.message : String(cause),
        cause,
      }),
  });
