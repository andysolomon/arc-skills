/** SVG to PNG with resvg. It draws text in arc-diagram's Geist when that skill is installed beside this one. */
import { Resvg } from "@resvg/resvg-js";
import { Effect, FileSystem, Path, Schema } from "effect";

export class PngError extends Schema.TaggedError<PngError>()("PngError", { message: Schema.String }) {}

/** The fonts a picture is drawn with, found once and used for every frame. */
export const fontsBeside = Effect.fn("fontsBeside")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const here = path.dirname(yield* path.fromFileUrl(new URL(import.meta.url)));
  const folder = path.join(here, "../../arc-diagram/assets/fonts");
  return yield* Effect.filter(["Geist-Regular.ttf", "Geist-SemiBold.ttf", "GeistMono-Regular.ttf"].map((file) => path.join(folder, file)), (file) => fs.exists(file));
});

export const pngOf = (svg: string, fontFiles: ReadonlyArray<string>, scale = 2) =>
  Effect.try({
    try: () => new Resvg(svg, { fitTo: { mode: "zoom", value: scale }, font: { loadSystemFonts: true, fontFiles: [...fontFiles], sansSerifFamily: process.platform === "darwin" ? "Helvetica Neue" : process.platform === "win32" ? "Arial" : "Liberation Sans", monospaceFamily: "Liberation Mono" } }).render().asPng(),
    catch: (cause) => new PngError({ message: `resvg: ${String(cause)}` }),
  });

export const renderPng = Effect.fn("renderPng")(function* (svg: string, scale = 2) {
  return yield* pngOf(svg, yield* fontsBeside(), scale);
});
