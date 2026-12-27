/**
 * Reads the plan themes in themes/. Used by apply-theme.ts and lint.ts.
 *
 * A theme file is themes/<name>.css: optional `/* link: <link ...> *\/` lines, a
 * `/* ---- theme tokens ---- *\/` part holding one :root block, an optional
 * `/* ---- theme tokens: slides ---- *\/` part for the slides layout, and an optional
 * `/* ---- theme rules ---- *\/` part that ends with `/* end theme rules *\/`.
 */
import { NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Option, Path, Schema } from "effect";
import { readText, skillFolder } from "./lib.ts";

export const DEFAULT_THEME = "arc";

/** A theme as text. `rules` is empty when the theme has none. */
export const Theme = Schema.Struct({
  links: Schema.Array(Schema.String),
  tokens: Schema.String,
  slideTokens: Schema.String,
  rules: Schema.String,
});
export type Theme = typeof Theme.Type;

const themeName = /^[a-z][a-z0-9-]*$/;
const decodeTheme = Schema.decodeUnknownOption(Theme);

const themeFolder = Effect.gen(function* () {
  const path = yield* Path.Path;
  return path.join(yield* skillFolder, "themes");
});

export const themeNames = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const names = yield* fs.readDirectory(yield* themeFolder);
  return names.filter((f) => f.endsWith(".css")).map((f) => f.slice(0, -4)).sort();
});

/** A theme file's text as a Theme, or none when it lacks the tokens part. Pure. */
export const parseTheme = (css: string): Option.Option<Theme> => {
  const parts = new Map<string, string>();
  for (const chunk of css.split(/^\/\* ---- (?=theme )/m).slice(1)) {
    const found = /^(theme [a-z: ]+?) ---- \*\/\n([\s\S]*)$/.exec(chunk);
    if (found?.[1] !== undefined && found[2] !== undefined) parts.set(found[1], found[2].trim());
  }
  const tokens = parts.get("theme tokens");
  return decodeTheme({
    links: [...css.matchAll(/^\/\* link: (<link [^>]+>) \*\/$/gm)].map((m) => m[1]),
    tokens,
    slideTokens: parts.get("theme tokens: slides") ?? tokens,
    rules: parts.get("theme rules") ?? "",
  });
};

/** The theme called `name`, or null when there is no such theme. */
export const readTheme = Effect.fnUntraced(function* (name: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(yield* themeFolder, `${name}.css`);
  if (!themeName.test(name) || !(yield* fs.exists(file))) return null;
  return yield* Option.match(parseTheme(yield* readText(file)), {
    onNone: () => Effect.die(new Error(`${file} has no "theme tokens" part`)),
    onSome: Effect.succeed,
  });
});

/** The declarations of the first :root block, name to value. */
export function rootTokens(css: string): Record<string, string> {
  const root = /:root\s*\{([^}]*)\}/.exec(css.replace(/\/\*[\s\S]*?\*\//g, ""))?.[1] ?? "";
  return Object.fromEntries([...root.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1] ?? "", (m[2] ?? "").trim()]));
}

/**
 * The theme a page carries. A page written before themes existed has only the
 * "look: arc-plan-design" comment, and is paper. Null when it names none.
 */
export const pageTheme = (html: string): string | null =>
  /\/\*\s*theme:\s*([a-z][a-z0-9-]*)/.exec(html)?.[1] ?? (/\/\*\s*look:\s*arc-plan-design/.test(html) ? "paper" : null);

export const isSlides = (html: string): boolean => /layout:\s*slides/i.test(/<style[^>]*>([\s\S]*?)<\/style>/i.exec(html)?.[1] ?? "");

/** readTheme for code that is not an Effect program: a test script, say. */
export const readThemeNow = (name: string): Promise<Theme | null> =>
  Effect.runPromise(readTheme(name).pipe(Effect.provide(NodeServices.layer)));
