/** The palettes are arc-chart's, so a sport chart beside another chart reads as one system. */
import { Effect, FileSystem, Path } from "effect";
import { equals } from "effect/testing/Assert";
import { THEMES } from "../src/themes.ts";
import { it } from "./helpers.ts";

it("the themes are arc-chart's, value for value", () =>
  Effect.gen(function* () {
    const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path];
    const file = path.join(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))), "../../arc-chart/src/themes.ts");
    if (!(yield* fs.exists(file))) return;
    const theirs = (yield* Effect.promise(() => import(file))) as { readonly THEMES: typeof THEMES };
    equals(THEMES, theirs.THEMES);
  }));
