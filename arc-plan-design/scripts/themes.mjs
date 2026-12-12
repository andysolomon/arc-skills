// Reads the plan themes in themes/. Used by apply-theme.mjs and lint.mjs.
//
// A theme file is themes/<name>.css: optional `/* link: <link ...> */` lines, a
// `/* ---- theme tokens ---- */` part holding one :root block, an optional
// `/* ---- theme tokens: slides ---- */` part for the slides layout, and an optional
// `/* ---- theme rules ---- */` part that ends with `/* end theme rules */`.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_THEME = 'arc';
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'themes');
export const themeNames = () => readdirSync(dir).filter((f) => f.endsWith('.css')).map((f) => f.slice(0, -4)).sort();

// { links, tokens, slideTokens, rules } as text, or null when there is no such theme.
export function readTheme(name) {
  const file = join(dir, `${name}.css`);
  if (!/^[a-z][a-z0-9-]*$/.test(name) || !existsSync(file)) return null;
  const css = readFileSync(file, 'utf8');
  const parts = new Map();
  for (const chunk of css.split(/^\/\* ---- (?=theme )/m).slice(1)) {
    const [, key, body] = /^(theme [a-z: ]+?) ---- \*\/\n([\s\S]*)$/.exec(chunk);
    parts.set(key, body.trim());
  }
  const tokens = parts.get('theme tokens');
  return {
    links: [...css.matchAll(/^\/\* link: (<link [^>]+>) \*\/$/gm)].map((m) => m[1]),
    tokens,
    slideTokens: parts.get('theme tokens: slides') ?? tokens,
    rules: parts.get('theme rules') ?? '',
  };
}

// The declarations of the first :root block, name to value.
export function rootTokens(css) {
  const root = /:root\s*\{([^}]*)\}/.exec(css.replace(/\/\*[\s\S]*?\*\//g, ''))?.[1] ?? '';
  return Object.fromEntries([...root.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

// The theme a page carries. A page written before themes existed has only the
// "look: arc-plan-design" comment, and is paper. Null when it names none.
export const pageTheme = (html) =>
  /\/\*\s*theme:\s*([a-z][a-z0-9-]*)/.exec(html)?.[1] ?? (/\/\*\s*look:\s*arc-plan-design/.test(html) ? 'paper' : null);

export const isSlides = (html) => /layout:\s*slides/i.test(/<style[^>]*>([\s\S]*?)<\/style>/i.exec(html)?.[1] ?? '');
