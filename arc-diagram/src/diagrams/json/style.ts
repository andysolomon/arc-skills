import { contrastRatio, parseColor } from "../../contrast.ts";
import type { OwnStyle } from "./model.ts";

/** Color names people give a fill or a border. Any other name leaves the diagram to Mermaid. */
const NAMED: Readonly<Record<string, string>> = {
  black: "#000000", white: "#ffffff", gray: "#808080", grey: "#808080", lightgray: "#d3d3d3", lightgrey: "#d3d3d3",
  silver: "#c0c0c0", red: "#ff0000", crimson: "#dc143c", pink: "#ffc0cb", orange: "#ffa500", gold: "#ffd700",
  yellow: "#ffff00", lightyellow: "#ffffe0", green: "#008000", lightgreen: "#90ee90", lime: "#00ff00", teal: "#008080",
  cyan: "#00ffff", blue: "#0000ff", lightblue: "#add8e6", navy: "#000080", purple: "#800080", brown: "#a52a2a",
};

const colorOf = (value: string): string | undefined => {
  const lower = value.toLowerCase();
  const named = Object.hasOwn(NAMED, lower) ? NAMED[lower] : undefined;
  if (named !== undefined) return named;
  if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$|^rgba?\(/.test(lower)) return undefined;
  try {
    parseColor(lower);
    return lower;
  } catch {
    return undefined;
  }
};

export interface ReadStyle {
  readonly style: OwnStyle;
  /** The declarations that can't be drawn here. */
  readonly unread: ReadonlyArray<string>;
}

/** Reads declarations such as `fill:#fff5ad`, a later one winning. Mermaid splits them at every comma, also one that is escaped or inside `rgb(1,2,3)`. */
export const readStyle = (pieces: ReadonlyArray<string>): ReadStyle => {
  const declarations = pieces.join(",").split(/(?<!\\),(?![^()]*\))/).map((d) => d.replaceAll("\\,", ",").trim());
  const style: { -readonly [K in keyof OwnStyle]: OwnStyle[K] } = {};
  const unread: Array<string> = [];
  for (const declaration of declarations) {
    if (declaration === "") continue;
    const at = declaration.indexOf(":");
    const name = declaration.slice(0, at).trim().toLowerCase();
    const value = declaration.slice(at + 1).replace(/!important$/i, "").trim();
    const color = name === "fill" || name === "stroke" || name === "color" ? colorOf(value) : undefined;
    const width = name === "stroke-width" ? /^(\d+(?:\.\d+)?)(?:px)?$/.exec(value)?.[1] : undefined;
    if (color !== undefined) style[name as "fill" | "stroke" | "color"] = color;
    else if (width !== undefined && Number(width) <= 6) style.strokeWidth = Number(width);
    else if (name === "stroke-dasharray" && /^\d+(?:\.\d+)?(?:px)?(?:[\s,]+\d+(?:\.\d+)?(?:px)?)*$/.test(value)) {
      style.dash = value.replaceAll("px", "").split(/[\s,]+/).join(",");
    } else unread.push(declaration);
  }
  return { style, unread };
};

/** Black or white, whichever reads better on a fill the source chose without a text color. */
export const readableOn = (fill: string): string =>
  contrastRatio("#141416", fill) >= contrastRatio("#ffffff", fill) ? "#141416" : "#ffffff";
