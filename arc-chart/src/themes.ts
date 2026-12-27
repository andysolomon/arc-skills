/**
 * The colours of a chart. The five themes are arc-diagram's, value for value, plus three status colours from
 * arc-design; tests/themes.test.ts fails when they drift apart or lose contrast.
 */
export const THEME_NAMES = ["arc", "chalk", "amber", "cobalt", "ink"] as const;
export type ThemeName = (typeof THEME_NAMES)[number];
export type Mode = "light" | "dark" | "auto";

export interface Palette {
  readonly paper: string;
  readonly ink: string;
  readonly dim: string;
  readonly line: string;
  readonly accent: string;
  readonly ok: string;
  readonly bad: string;
  readonly warn: string;
}

const light = { ok: "#127f45", bad: "#c62f34", warn: "#946800" };
const dark = { ok: "#3ddc84", bad: "#ff5a5f", warn: "#ffd23f" };
export const THEMES: Readonly<Record<ThemeName, { readonly light: Palette; readonly dark: Palette }>> = {
  arc: {
    light: { paper: "#fbfaf7", ink: "#141416", dim: "#5d5d66", line: "#e4e2dc", accent: "#d1006b", ...light },
    dark: { paper: "#000000", ink: "#ffffff", dim: "#a1a1aa", line: "#27272a", accent: "#ff2e93", ...dark },
  },
  chalk: {
    light: { paper: "#f6f7f5", ink: "#18201b", dim: "#47564d", line: "#cfd6d1", accent: "#0f766e", ...light },
    dark: { paper: "#111714", ink: "#eef2ef", dim: "#a8b8ae", line: "#2a3830", accent: "#2dd4bf", ...dark },
  },
  amber: {
    light: { paper: "#f8f5ef", ink: "#231d16", dim: "#5c5042", line: "#d5cbbd", accent: "#9a5200", ...light },
    dark: { paper: "#141210", ink: "#f5efe6", dim: "#bdb3a4", line: "#332e27", accent: "#f5a524", ...dark },
  },
  cobalt: {
    light: { paper: "#f5f7fa", ink: "#121c2d", dim: "#42526b", line: "#c4d0e0", accent: "#2553c4", ...light },
    dark: { paper: "#0d1320", ink: "#edf2fa", dim: "#a7b6cc", line: "#27354d", accent: "#6b9eff", ...dark },
  },
  ink: {
    light: { paper: "#f9f9f7", ink: "#1a1a1a", dim: "#4c4c4c", line: "#cccccc", accent: "#000000", ...light },
    dark: { paper: "#121212", ink: "#f4f4f4", dim: "#b8b8b8", line: "#333333", accent: "#ffffff", ...dark },
  },
};

export const SANS = `"Geist",ui-sans-serif,system-ui,-apple-system,"Segoe UI","Liberation Sans",sans-serif`;
export const MONO = `"Geist Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace`;
