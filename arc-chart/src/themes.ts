/**
 * The colours of a chart. The five themes are arc-diagram's, value for value, plus three status colours from
 * arc-design; tests/themes.test.ts fails when they drift apart or lose contrast. The series colours are picked so
 * that neighbours differ to readers who mix up red and green too, and each has its own order for that.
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
  /** The second to the sixth series. The first is the accent. */
  readonly s2: string;
  readonly s3: string;
  readonly s4: string;
  readonly s5: string;
  readonly s6: string;
}

const light = { ok: "#127f45", bad: "#c62f34", warn: "#946800" };
const dark = { ok: "#3ddc84", bad: "#ff5a5f", warn: "#ffd23f" };
export const THEMES: Readonly<Record<ThemeName, { readonly light: Palette; readonly dark: Palette }>> = {
  arc: {
    light: { paper: "#fbfaf7", ink: "#141416", dim: "#5d5d66", line: "#e4e2dc", accent: "#d1006b", s2: "#6a4ce2", s3: "#c2560f", s4: "#0b7fa8", s5: "#a87400", s6: "#1f6fd1", ...light },
    dark: { paper: "#000000", ink: "#ffffff", dim: "#a1a1aa", line: "#27272a", accent: "#ff2e93", s2: "#9080ec", s3: "#e76624", s4: "#1ba3cf", s5: "#c98a05", s6: "#338ced", ...dark },
  },
  chalk: {
    light: { paper: "#f6f7f5", ink: "#18201b", dim: "#47564d", line: "#cfd6d1", accent: "#0f766e", s2: "#6a4ce2", s3: "#c93f86", s4: "#a87400", s5: "#0b7fa8", s6: "#c2560f", ...light },
    dark: { paper: "#111714", ink: "#eef2ef", dim: "#a8b8ae", line: "#2a3830", accent: "#2dd4bf", s2: "#9080ec", s3: "#e24d8b", s4: "#c98a05", s5: "#1ba3cf", s6: "#e76624", ...dark },
  },
  amber: {
    light: { paper: "#f8f5ef", ink: "#231d16", dim: "#5c5042", line: "#d5cbbd", accent: "#9a5200", s2: "#6a4ce2", s3: "#a87400", s4: "#0b7fa8", s5: "#c2560f", s6: "#0f8a7e", ...light },
    dark: { paper: "#141210", ink: "#f5efe6", dim: "#bdb3a4", line: "#332e27", accent: "#f5a524", s2: "#9080ec", s3: "#c98a05", s4: "#1ba3cf", s5: "#e76624", s6: "#00a888", ...dark },
  },
  cobalt: {
    light: { paper: "#f5f7fa", ink: "#121c2d", dim: "#42526b", line: "#c4d0e0", accent: "#2553c4", s2: "#0f8a7e", s3: "#6a4ce2", s4: "#c2560f", s5: "#0b7fa8", s6: "#2f7d1f", ...light },
    dark: { paper: "#0d1320", ink: "#edf2fa", dim: "#a7b6cc", line: "#27354d", accent: "#6b9eff", s2: "#00a888", s3: "#9080ec", s4: "#e76624", s5: "#1ba3cf", s6: "#0aac23", ...dark },
  },
  ink: {
    light: { paper: "#f9f9f7", ink: "#1a1a1a", dim: "#4c4c4c", line: "#cccccc", accent: "#000000", s2: "#c2560f", s3: "#0f8a7e", s4: "#6a4ce2", s5: "#2f7d1f", s6: "#0b7fa8", ...light },
    dark: { paper: "#121212", ink: "#f4f4f4", dim: "#b8b8b8", line: "#333333", accent: "#ffffff", s2: "#e76624", s3: "#00a888", s4: "#9080ec", s5: "#0aac23", s6: "#1ba3cf", ...dark },
  },
};

export const SANS = `"Geist",ui-sans-serif,system-ui,-apple-system,"Segoe UI","Liberation Sans",sans-serif`;
export const MONO = `"Geist Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace`;
