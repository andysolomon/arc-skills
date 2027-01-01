/**
 * The five Arc themes, copied value for value from arc-diagram/src/themes.ts and
 * arc-design/tokens.css, plus semantic diff surface tints derived over each theme's card fill.
 */
export const THEME_NAMES = ["arc", "chalk", "amber", "cobalt", "ink"] as const;
export type ThemeName = (typeof THEME_NAMES)[number];
export type ColorMode = "light" | "dark";
export type Mode = "light" | "dark" | "auto";
export type ModeOption = "light" | "dark" | "auto" | "both";

/** Motion tokens from arc-design/tokens.css. */
export const MOTION = {
  ease: "cubic-bezier(.2,.7,.2,1)",
  micro: "160ms",
  state: "220ms",
  enter: "500ms",
  stagger: "60ms",
} as const;

export interface Palette {
  readonly paper: string;
  /** Raised secondary surface (`--surface` / `paper2`). */
  readonly paper2: string;
  /** Default card fill (`backendFill`). */
  readonly backendFill: string;
  /** Card header tint laid over `backendFill` (`ink @ 0.05`). */
  readonly cardHeader: string;
  readonly ink: string;
  readonly inkRgb: readonly [number, number, number];
  readonly inkStrong: string;
  /** Secondary text (`--dim` / `muted`). */
  readonly dim: string;
  readonly mutedRgb: readonly [number, number, number];
  readonly soft: string;
  readonly rule: string;
  /** Hairline border (`--line` / `ruleSolid`). */
  readonly line: string;
  /** The one focal accent (`--hi` / `accent`). */
  readonly accent: string;
  readonly accentRgb: readonly [number, number, number];
  readonly accentTint: string;
  /** Text rendered directly on top of `accent` (`--on-hi`). */
  readonly onAccent: string;
  readonly link: string;
  /** Status colours from arc-design/tokens.css. */
  readonly ok: string;
  readonly bad: string;
  readonly warn: string;
  /** Soft row background for added/deleted code lines (blended over `backendFill`). */
  readonly addBg: string;
  readonly delBg: string;
  /** Stronger inline token highlight for exact changed spans. */
  readonly addHi: string;
  readonly delHi: string;
  /** Gutter tint behind line numbers and +/- sign. */
  readonly addGutter: string;
  readonly delGutter: string;
  /** Subtle focal header tint (blended over `backendFill`). */
  readonly focalHeader: string;
  /** Dot grid mark colour (`ink @ 0.10`). */
  readonly dot: string;
  /** Legend hairline separator (`ink @ 0.10`). */
  readonly legendSep: string;
}

export interface ThemeDefinition {
  readonly name: ThemeName;
  readonly label: string;
  readonly defaultMode: ColorMode;
  readonly light: Palette;
  readonly dark: Palette;
}

const lightStatus = { ok: "#127f45", bad: "#c62f34", warn: "#946800" };
const darkStatus = { ok: "#3ddc84", bad: "#ff5a5f", warn: "#ffd23f" };

const hexToRgb = (hex: string): readonly [number, number, number] => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

export const rgba = (rgb: readonly [number, number, number], alpha: number): string =>
  `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;

/** Blend `fg` onto `bg` at `alpha` (0..1) and return a 6-digit hex color for SVG/PNG parity. */
export const mixHex = (fg: string, bg: string, alpha: number): string => {
  const [fr, fgC, fb] = hexToRgb(fg);
  const [br, bgC, bb] = hexToRgb(bg);
  const ch = (a: number, b: number) => Math.round(a * alpha + b * (1 - alpha)).toString(16).padStart(2, "0");
  return `#${ch(fr, br)}${ch(fgC, bgC)}${ch(fb, bb)}`;
};

interface RawBase {
  readonly paper: string;
  readonly paper2: string;
  readonly backendFill: string;
  readonly ink: string;
  readonly inkRgb: readonly [number, number, number];
  readonly inkStrong: string;
  readonly dim: string;
  readonly mutedRgb: readonly [number, number, number];
  readonly soft: string;
  readonly rule: string;
  readonly line: string;
  readonly accent: string;
  readonly accentRgb: readonly [number, number, number];
  readonly accentTint: string;
  readonly onAccent: string;
  readonly link: string;
}

const makePalette = (base: RawBase, mode: ColorMode): Palette => {
  const status = mode === "dark" ? darkStatus : lightStatus;
  const isDark = mode === "dark";
  return {
    ...base,
    ...status,
    cardHeader: mixHex(base.ink, base.backendFill, 0.05),
    focalHeader: mixHex(base.accent, base.backendFill, isDark ? 0.14 : 0.08),
    addBg: mixHex(status.ok, base.backendFill, isDark ? 0.13 : 0.09),
    delBg: mixHex(status.bad, base.backendFill, isDark ? 0.14 : 0.09),
    addHi: mixHex(status.ok, base.backendFill, isDark ? 0.30 : 0.23),
    delHi: mixHex(status.bad, base.backendFill, isDark ? 0.32 : 0.23),
    addGutter: mixHex(status.ok, base.backendFill, isDark ? 0.20 : 0.15),
    delGutter: mixHex(status.bad, base.backendFill, isDark ? 0.21 : 0.15),
    dot: rgba(base.inkRgb, 0.1),
    legendSep: rgba(base.inkRgb, 0.1),
  };
};

export const THEMES: Readonly<Record<ThemeName, ThemeDefinition>> = {
  arc: {
    name: "arc",
    label: "Arc",
    defaultMode: "dark",
    light: makePalette(
      {
        paper: "#fbfaf7",
        paper2: "#ffffff",
        backendFill: "#ffffff",
        ink: "#141416",
        inkRgb: [20, 20, 22],
        inkStrong: "#ffffff",
        dim: "#5d5d66",
        mutedRgb: [93, 93, 102],
        soft: "#6a6a73",
        rule: "rgba(20,20,22,0.12)",
        line: "#e4e2dc",
        accent: "#d1006b",
        accentRgb: [209, 0, 107],
        accentTint: "rgba(209,0,107,0.08)",
        onAccent: "#ffffff",
        link: "#1a62bd",
      },
      "light",
    ),
    dark: makePalette(
      {
        paper: "#000000",
        paper2: "#0e0e11",
        backendFill: "#0e0e11",
        ink: "#ffffff",
        inkRgb: [255, 255, 255],
        inkStrong: "#ffffff",
        dim: "#a1a1aa",
        mutedRgb: [161, 161, 170],
        soft: "#8e8e99",
        rule: "rgba(255,255,255,0.14)",
        line: "#27272a",
        accent: "#ff2e93",
        accentRgb: [255, 46, 147],
        accentTint: "rgba(255,46,147,0.12)",
        onAccent: "#000000",
        link: "#4f9dff",
      },
      "dark",
    ),
  },
  chalk: {
    name: "chalk",
    label: "Chalk",
    defaultMode: "light",
    light: makePalette(
      {
        paper: "#f6f7f5",
        paper2: "#ecefe9",
        backendFill: "#ffffff",
        ink: "#18201b",
        inkRgb: [24, 32, 27],
        inkStrong: "#ffffff",
        dim: "#47564d",
        mutedRgb: [71, 86, 77],
        soft: "#58695f",
        rule: "rgba(24,32,27,0.12)",
        line: "#cfd6d1",
        accent: "#0f766e",
        accentRgb: [15, 118, 110],
        accentTint: "rgba(15,118,110,0.08)",
        onAccent: "#ffffff",
        link: "#1d5fa7",
      },
      "light",
    ),
    dark: makePalette(
      {
        paper: "#111714",
        paper2: "#19221d",
        backendFill: "#19221d",
        ink: "#eef2ef",
        inkRgb: [238, 242, 239],
        inkStrong: "#0b1411",
        dim: "#a8b8ae",
        mutedRgb: [168, 184, 174],
        soft: "#8c9e93",
        rule: "rgba(238,242,239,0.12)",
        line: "#2a3830",
        accent: "#2dd4bf",
        accentRgb: [45, 212, 191],
        accentTint: "rgba(45,212,191,0.11)",
        onAccent: "#0b1411",
        link: "#60a5fa",
      },
      "dark",
    ),
  },
  amber: {
    name: "amber",
    label: "Amber",
    defaultMode: "dark",
    light: makePalette(
      {
        paper: "#f8f5ef",
        paper2: "#ede8dd",
        backendFill: "#fffdf9",
        ink: "#231d16",
        inkRgb: [35, 29, 22],
        inkStrong: "#ffffff",
        dim: "#5c5042",
        mutedRgb: [92, 80, 66],
        soft: "#6e6050",
        rule: "rgba(35,29,22,0.12)",
        line: "#d5cbbd",
        accent: "#9a5200",
        accentRgb: [154, 82, 0],
        accentTint: "rgba(154,82,0,0.08)",
        onAccent: "#ffffff",
        link: "#7a4c1d",
      },
      "light",
    ),
    dark: makePalette(
      {
        paper: "#141210",
        paper2: "#1f1c18",
        backendFill: "#1f1c18",
        ink: "#f5efe6",
        inkRgb: [245, 239, 230],
        inkStrong: "#141210",
        dim: "#bdb3a4",
        mutedRgb: [189, 179, 164],
        soft: "#9e9384",
        rule: "rgba(245,239,230,0.12)",
        line: "#332e27",
        accent: "#f5a524",
        accentRgb: [245, 165, 36],
        accentTint: "rgba(245,165,36,0.11)",
        onAccent: "#141210",
        link: "#eab676",
      },
      "dark",
    ),
  },
  cobalt: {
    name: "cobalt",
    label: "Cobalt",
    defaultMode: "light",
    light: makePalette(
      {
        paper: "#f5f7fa",
        paper2: "#e7edf5",
        backendFill: "#ffffff",
        ink: "#121c2d",
        inkRgb: [18, 28, 45],
        inkStrong: "#ffffff",
        dim: "#42526b",
        mutedRgb: [66, 82, 107],
        soft: "#526480",
        rule: "rgba(18,28,45,0.12)",
        line: "#c4d0e0",
        accent: "#2553c4",
        accentRgb: [37, 83, 196],
        accentTint: "rgba(37,83,196,0.08)",
        onAccent: "#ffffff",
        link: "#0e6b8a",
      },
      "light",
    ),
    dark: makePalette(
      {
        paper: "#0d1320",
        paper2: "#162033",
        backendFill: "#162033",
        ink: "#edf2fa",
        inkRgb: [237, 242, 250],
        inkStrong: "#0d1320",
        dim: "#a7b6cc",
        mutedRgb: [167, 182, 204],
        soft: "#8b9cb5",
        rule: "rgba(237,242,250,0.12)",
        line: "#27354d",
        accent: "#6b9eff",
        accentRgb: [107, 158, 255],
        accentTint: "rgba(107,158,255,0.12)",
        onAccent: "#0d1320",
        link: "#38bdf8",
      },
      "dark",
    ),
  },
  ink: {
    name: "ink",
    label: "Ink",
    defaultMode: "light",
    light: makePalette(
      {
        paper: "#f9f9f7",
        paper2: "#efefef",
        backendFill: "#ffffff",
        ink: "#1a1a1a",
        inkRgb: [26, 26, 26],
        inkStrong: "#ffffff",
        dim: "#4c4c4c",
        mutedRgb: [76, 76, 76],
        soft: "#5f5f5f",
        rule: "rgba(26,26,26,0.12)",
        line: "#cccccc",
        accent: "#000000",
        accentRgb: [0, 0, 0],
        accentTint: "rgba(0,0,0,0.07)",
        onAccent: "#ffffff",
        link: "#1a1a1a",
      },
      "light",
    ),
    dark: makePalette(
      {
        paper: "#121212",
        paper2: "#1e1e1e",
        backendFill: "#1e1e1e",
        ink: "#f4f4f4",
        inkRgb: [244, 244, 244],
        inkStrong: "#121212",
        dim: "#b8b8b8",
        mutedRgb: [184, 184, 184],
        soft: "#9a9a9a",
        rule: "rgba(244,244,244,0.12)",
        line: "#333333",
        accent: "#ffffff",
        accentRgb: [255, 255, 255],
        accentTint: "rgba(255,255,255,0.10)",
        onAccent: "#121212",
        link: "#e5e5e5",
      },
      "dark",
    ),
  },
};

export const SANS = `"Geist",ui-sans-serif,system-ui,-apple-system,"Segoe UI","Liberation Sans",sans-serif`;
export const SERIF = `"Newsreader",ui-serif,Georgia,"Liberation Serif","Times New Roman",serif`;
export const MONO = `"Geist Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace`;
