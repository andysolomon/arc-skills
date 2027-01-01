/** The palettes and motion tokens match arc-diagram and arc-design, and every diff surface keeps WCAG contrast. */
import { registerHooks } from "node:module";
import { Effect, FileSystem, Path } from "effect";
import { equals, isTrue } from "effect/testing/Assert";
import { MOTION, THEMES } from "../src/themes.ts";
import { all, it } from "./helpers.ts";

const beside = Effect.fnUntraced(function* (file: string) {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path];
  const at = path.join(path.dirname(yield* path.fromFileUrl(new URL(import.meta.url))), "../..", file);
  return { url: (yield* path.toFileUrl(at)).href, text: yield* fs.readFileString(at) };
});

it("the five themes match arc-diagram's palettes and defaults", () =>
  Effect.gen(function* () {
    const { url } = yield* beside("arc-diagram/src/themes.ts");
    registerHooks({ resolve: (name, context, next) => next(name, name === "effect" ? { ...context, parentURL: import.meta.url } : context) });
    const theirs = (yield* Effect.promise(() => import(url))) as {
      readonly THEMES: Record<string, { readonly defaultMode: string; readonly light: Record<string, unknown>; readonly dark: Record<string, unknown> }>;
    };
    equals(Object.keys(THEMES), Object.keys(theirs.THEMES));
    for (const [name, { defaultMode, light, dark }] of Object.entries(THEMES)) {
      equals([name, defaultMode], [name, theirs.THEMES[name]!.defaultMode]);
      for (const [mode, ours] of [["light", light], ["dark", dark]] as const) {
        const from = theirs.THEMES[name]![mode];
        equals(
          [name, mode, ours.paper, ours.paper2, ours.backendFill, ours.ink, ours.dim, ours.soft, ours.line, ours.accent, ours.link],
          [name, mode, from.paper, from.paper2, from.backendFill, from.ink, from.muted, from.soft, from.ruleSolid, from.accent, from.link],
        );
      }
    }
  }));

it("status, surface, accent, and motion tokens match arc-design/tokens.css", () =>
  Effect.gen(function* () {
    const { text } = yield* beside("arc-design/tokens.css");
    const [dark, light] = text.split(/@media \(prefers-color-scheme: light\)/);
    for (const [css, palette] of [[dark!, THEMES.arc.dark], [light!, THEMES.arc.light]] as const) {
      const token = (name: string) =>
        all(new RegExp(`--${name}:\\s*([^;]+);`, "g"), css)[0]?.[1]
          ?.match(/#[0-9a-f]{3,6}/i)?.[0]
          .replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3");
      for (const [name, ours] of [
        ["bg", palette.paper],
        ["surface", palette.paper2],
        ["fg", palette.ink],
        ["dim", palette.dim],
        ["line", palette.line],
        ["hi", palette.accent],
        ["on-hi", palette.onAccent],
        ["link", palette.link],
        ["ok", palette.ok],
        ["bad", palette.bad],
        ["warn", palette.warn],
      ] as const) {
        equals([name, token(name)], [name, ours]);
      }
    }
    const rawToken = (name: string) => all(new RegExp(`--${name}:\\s*([^;]+);`, "g"), dark!)[0]?.[1]?.trim();
    equals(rawToken("ease"), MOTION.ease);
    equals(rawToken("t-micro"), MOTION.micro);
    equals(rawToken("t-state"), MOTION.state);
    equals(rawToken("t-enter"), MOTION.enter);
    equals(rawToken("stagger"), MOTION.stagger);
  }));

const lum = (hex: string) =>
  [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);

const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

it("text, focal, and tinted diff surfaces keep WCAG contrast on every theme and mode", () =>
  Effect.sync(() => {
    for (const [name, { light, dark }] of Object.entries(THEMES)) {
      for (const [mode, c] of [["light", light], ["dark", dark]] as const) {
        for (const text of ["ink", "dim", "accent"] as const) {
          isTrue(contrast(c[text], c.paper) >= 4.5, `${name} ${mode} ${text}: ${contrast(c[text], c.paper)}`);
        }
        isTrue(contrast(c.onAccent, c.accent) >= 4.5, `${name} ${mode} onAccent on accent: ${contrast(c.onAccent, c.accent)}`);
        for (const mark of ["ok", "bad", "warn"] as const) {
          isTrue(contrast(c[mark], c.paper) >= 3, `${name} ${mode} ${mark}: ${contrast(c[mark], c.paper)}`);
        }
        for (const bg of ["paper2", "backendFill", "cardHeader", "focalHeader", "addBg", "delBg", "addHi", "delHi"] as const) {
          isTrue(contrast(c.ink, c[bg]) >= 4.5, `${name} ${mode} ink on ${bg}: ${contrast(c.ink, c[bg])}`);
        }
      }
    }
  }));
