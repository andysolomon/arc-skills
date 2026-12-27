/** The palettes: the same as the ones they are copied from, and readable. */
import { registerHooks } from "node:module";
import { Effect, FileSystem, Path } from "effect";
import { equals, isTrue } from "effect/testing/Assert";
import { THEMES } from "../src/themes.ts";
import { all, it } from "./helpers.ts";

const beside = Effect.fnUntraced(function* (file: string) {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path];
  const at = path.join(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))), "../..", file);
  return { url: (yield* path.toFileUrl(at)).href, text: yield* fs.readFileString(at) };
});

it("the themes are arc-diagram's", () =>
  Effect.gen(function* () {
    const { url } = yield* beside("arc-diagram/src/themes.ts");
    // arc-diagram's own packages may not be installed, and its themes need only `effect`.
    registerHooks({ resolve: (name, context, next) => next(name, name === "effect" ? { ...context, parentURL: import.meta.url } : context) });
    const theirs = (yield* Effect.promise(() => import(url))) as { readonly THEMES: Record<string, Record<"light" | "dark", Record<string, unknown>>> };
    equals(Object.keys(THEMES), Object.keys(theirs.THEMES));
    for (const [name, { light, dark }] of Object.entries(THEMES)) {
      for (const [mode, ours] of [["light", light], ["dark", dark]] as const) {
        const from = theirs.THEMES[name]![mode];
        equals([name, mode, ours.paper, ours.ink, ours.dim, ours.line, ours.accent], [name, mode, from.paper, from.ink, from.muted, from.ruleSolid, from.accent]);
      }
    }
  }));

it("the status colours, and arc's others, are arc-design's", () =>
  Effect.gen(function* () {
    const { text } = yield* beside("arc-design/tokens.css");
    const [dark, light] = text.split(/@media \(prefers-color-scheme: light\)/);
    for (const [css, palette] of [[dark!, THEMES.arc.dark], [light!, THEMES.arc.light]] as const) {
      const token = (name: string) => all(new RegExp(`--${name}:\\s*([^;]+);`, "g"), css)[0]?.[1]?.match(/#[0-9a-f]{3,6}/i)?.[0].replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3");
      for (const [name, ours] of [["bg", palette.paper], ["fg", palette.ink], ["dim", palette.dim], ["line", palette.line], ["hi", palette.accent], ["ok", palette.ok], ["bad", palette.bad], ["warn", palette.warn]] as const) equals([name, token(name)], [name, ours]);
    }
  }));

const light = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: string, b: string) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

it("text is 4.5:1 on every paper, and a coloured mark is 3:1", () =>
  Effect.sync(() => {
    for (const [name, modes] of Object.entries(THEMES)) {
      for (const [mode, c] of Object.entries(modes)) {
        for (const text of ["ink", "dim", "accent"] as const) isTrue(contrast(c[text], c.paper) >= 4.5, `${name} ${mode} ${text}: ${contrast(c[text], c.paper)}`);
        for (const mark of ["ok", "bad", "warn"] as const) isTrue(contrast(c[mark], c.paper) >= 3, `${name} ${mode} ${mark}: ${contrast(c[mark], c.paper)}`);
      }
    }
  }));
