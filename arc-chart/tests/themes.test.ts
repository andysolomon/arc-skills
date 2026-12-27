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
        for (const mark of ["ok", "bad", "warn", "s2", "s3", "s4", "s5", "s6"] as const) isTrue(contrast(c[mark], c.paper) >= 3, `${name} ${mode} ${mark}: ${contrast(c[mark], c.paper)}`);
      }
    }
  }));

/** Distance in OKLab, times 100, as someone sees it whose eyes mix up red and green (Machado et al. 2009). */
const EYES = {
  usual: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
};
const times = (m: ReadonlyArray<number>, v: ReadonlyArray<number>) => [0, 3, 6].map((row) => v.reduce((sum, n, i) => sum + n * m[row + i]!, 0));
const lab = (hex: string, eye: ReadonlyArray<number>) => {
  const rgb = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const cones = times([0.4122214708, 0.5363325363, 0.0514459929, 0.2119034982, 0.6806995451, 0.1073969566, 0.0883024619, 0.2817188376, 0.6299787005], times(eye, rgb).map((c) => Math.min(1, Math.max(0, c)))).map(Math.cbrt);
  return times([0.2104542553, 0.793617785, -0.0040720468, 1.9779984951, -2.428592205, 0.4505937099, 0.0259040371, 0.7827717662, -0.808675766], cones);
};
const apart = (a: string, b: string, eye: ReadonlyArray<number>) => 100 * Math.hypot(...lab(a, eye).map((n, i) => n - lab(b, eye)[i]!));

it("neighbouring series can be told apart, red and green mixed up or not", () =>
  Effect.sync(() => {
    for (const [name, modes] of Object.entries(THEMES)) {
      for (const [mode, c] of Object.entries(modes)) {
        const series = [c.accent, c.s2, c.s3, c.s4, c.s5, c.s6];
        // The last slice of a ring lies beside the first.
        series.forEach((colour, i) => {
          const next = series[(i + 1) % series.length]!;
          for (const [eye, least] of [["usual", 15], ["protan", 8], ["deutan", 8]] as const) isTrue(apart(colour, next, EYES[eye]) >= least, `${name} ${mode} ${colour} and ${next}, ${eye}: ${apart(colour, next, EYES[eye])}`);
        });
      }
    }
  }));
