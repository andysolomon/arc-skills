/** SVG to PNG with resvg. Uses arc-diagram's bundled Geist fonts when that skill is installed beside this one. */
import { Resvg } from "@resvg/resvg-js";
import { Effect, FileSystem, Path, Schema } from "effect";

export class PngError extends Schema.TaggedError<PngError>()("PngError", { message: Schema.String }) {}

export const renderPng = Effect.fn("renderPng")(function* (svg: string, scale = 2) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const here = path.dirname(yield* path.fromFileUrl(new URL(import.meta.url)));
  const folder = path.join(here, "../../arc-diagram/assets/fonts");
  const fontFiles = yield* Effect.filter(
    ["Geist-Regular.ttf", "Geist-SemiBold.ttf", "GeistMono-Regular.ttf"].map((file) => path.join(folder, file)),
    (file) => fs.exists(file),
  );
  return yield* Effect.try({
    try: () =>
      new Resvg(svg, {
        fitTo: { mode: "zoom", value: scale },
        font: {
          loadSystemFonts: true,
          fontFiles,
          sansSerifFamily: process.platform === "darwin" ? "Helvetica Neue" : process.platform === "win32" ? "Arial" : "Liberation Sans",
          monospaceFamily: process.platform === "darwin" ? "Menlo" : "Liberation Mono",
        },
      })
        .render()
        .asPng(),
    catch: (cause) => new PngError({ message: `resvg: ${String(cause)}` }),
  });
});
