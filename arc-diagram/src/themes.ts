import { Effect, Schema } from "effect";
import { ThemeNotFoundError } from "./errors.ts";

/**
 * Curated diagram themes adapted from diagram-design's MIT-licensed style guide
 * (Copyright (c) 2025 Cathryn Lavery, https://github.com/cathrynlavery/diagram-design)
 * plus Arc Postplan tokens.
 */

export const ThemeNameSchema = Schema.Literals([
  "editorial",
  "blueprint",
  "graphite",
  "mono-print",
  "arc-postplan",
  "terminal",
]);
export type ThemeName = typeof ThemeNameSchema.Type;

export const ColorModeSchema = Schema.Literals(["light", "dark"]);
export type ColorMode = typeof ColorModeSchema.Type;

export const ModeOptionSchema = Schema.Literals(["light", "dark", "auto", "both"]);
export type ModeOption = typeof ModeOptionSchema.Type;

export const FontSourceSchema = Schema.Literals(["system", "web"]);
export type FontSource = typeof FontSourceSchema.Type;

export const ActorRoleSchema = Schema.Literals([
  "focal",
  "backend",
  "store",
  "external",
  "input",
  "optional",
  "security",
]);
export type ActorRole = typeof ActorRoleSchema.Type;

export const PaletteTokensSchema = Schema.Struct({
  paper: Schema.String,
  paper2: Schema.String,
  ink: Schema.String,
  inkRgb: Schema.Tuple([Schema.Number, Schema.Number, Schema.Number]),
  inkStrong: Schema.String,
  muted: Schema.String,
  mutedRgb: Schema.Tuple([Schema.Number, Schema.Number, Schema.Number]),
  soft: Schema.String,
  rule: Schema.String,
  ruleSolid: Schema.String,
  accent: Schema.String,
  accentRgb: Schema.Tuple([Schema.Number, Schema.Number, Schema.Number]),
  accentTint: Schema.String,
  link: Schema.String,
  backendFill: Schema.String,
});
export type PaletteTokens = typeof PaletteTokensSchema.Type;

export interface ThemeDefinition {
  readonly name: ThemeName;
  readonly label: string;
  readonly description: string;
  readonly defaultMode: ColorMode;
  readonly light: PaletteTokens;
  readonly dark: PaletteTokens;
}

export interface FontStacks {
  readonly sans: string;
  readonly serif: string;
  readonly mono: string;
  readonly webStylesheetUrl: string | undefined;
}

export interface NodeTreatment {
  readonly fill: string;
  readonly stroke: string;
  readonly strokeDasharray: string | undefined;
  readonly tagStroke: string;
  readonly tagFill: string;
}

export interface ResolvedTheme {
  readonly name: ThemeName;
  readonly label: string;
  readonly description: string;
  readonly mode: ColorMode;
  readonly tokens: PaletteTokens;
  readonly fonts: FontStacks;
}

export const GOOGLE_FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500;600&display=swap";

export const resolveFonts = (fontSource: FontSource): FontStacks => ({
  sans: "'Geist', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', 'Liberation Sans', sans-serif",
  serif: "'Instrument Serif', ui-serif, Georgia, 'Liberation Serif', 'Times New Roman', serif",
  mono: "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
  webStylesheetUrl: fontSource === "web" ? GOOGLE_FONTS_URL : undefined,
});

export const THEMES: Readonly<Record<ThemeName, ThemeDefinition>> = {
  editorial: {
    name: "editorial",
    label: "Editorial",
    description:
      "White-smoke and jet-black editorial paper with a burnt-tangerine accent and blue-slate muted ink.",
    defaultMode: "light",
    light: {
      paper: "#f5f5f5",
      paper2: "#ececec",
      ink: "#2d3142",
      inkRgb: [45, 49, 66],
      inkStrong: "#111111",
      muted: "#4f5d75",
      mutedRgb: [79, 93, 117],
      soft: "#5a6580",
      rule: "rgba(45,49,66,0.12)",
      ruleSolid: "#bfc0c0",
      accent: "#bf4520",
      accentRgb: [191, 69, 32],
      accentTint: "rgba(191,69,32,0.08)",
      link: "#2e5aa8",
      backendFill: "#ffffff",
    },
    dark: {
      paper: "#2d3142",
      paper2: "#393e53",
      ink: "#f5f5f5",
      inkRgb: [245, 245, 245],
      inkStrong: "#111111",
      muted: "#bfc0c0",
      mutedRgb: [191, 192, 192],
      soft: "#949eb2",
      rule: "rgba(245,245,245,0.12)",
      ruleSolid: "rgba(191,192,192,0.25)",
      accent: "#f08a59",
      accentRgb: [240, 138, 89],
      accentTint: "rgba(240,138,89,0.10)",
      link: "#739fdf",
      backendFill: "#393e53",
    },
  },
  blueprint: {
    name: "blueprint",
    label: "Blueprint",
    description:
      "Cool white paper and navy ink with one blueprint-blue accent for specifications, protocols, and systems.",
    defaultMode: "light",
    light: {
      paper: "#f4f7fb",
      paper2: "#e8eef5",
      ink: "#1a2744",
      inkRgb: [26, 39, 68],
      inkStrong: "#ffffff",
      muted: "#3d4f72",
      mutedRgb: [61, 79, 114],
      soft: "#4a6285",
      rule: "rgba(26,39,68,0.12)",
      ruleSolid: "#b7c3d4",
      accent: "#1b4f9c",
      accentRgb: [27, 79, 156],
      accentTint: "rgba(27,79,156,0.08)",
      link: "#1b4f9c",
      backendFill: "#ffffff",
    },
    dark: {
      paper: "#1b2436",
      paper2: "#243044",
      ink: "#f4f7fb",
      inkRgb: [244, 247, 251],
      inkStrong: "#111111",
      muted: "#b7c3d4",
      mutedRgb: [183, 195, 212],
      soft: "#8fa0b8",
      rule: "rgba(244,247,251,0.12)",
      ruleSolid: "rgba(183,195,212,0.25)",
      accent: "#7eb3f0",
      accentRgb: [126, 179, 240],
      accentTint: "rgba(126,179,240,0.10)",
      link: "#7eb3f0",
      backendFill: "#243044",
    },
  },
  graphite: {
    name: "graphite",
    label: "Graphite",
    description:
      "Bone paper in light mode and warm charcoal in dark mode with one warm copper accent for slides and dark documentation.",
    defaultMode: "dark",
    light: {
      paper: "#f3f1ec",
      paper2: "#e8e4db",
      ink: "#1c1b19",
      inkRgb: [28, 27, 25],
      inkStrong: "#111111",
      muted: "#4f4b44",
      mutedRgb: [79, 75, 68],
      soft: "#6b665c",
      rule: "rgba(28,27,25,0.12)",
      ruleSolid: "#c4bfb4",
      accent: "#a2572c",
      accentRgb: [162, 87, 44],
      accentTint: "rgba(162,87,44,0.08)",
      link: "#8a4a24",
      backendFill: "#fbfaf7",
    },
    dark: {
      paper: "#1c1b19",
      paper2: "#2a2824",
      ink: "#f3f1ec",
      inkRgb: [243, 241, 236],
      inkStrong: "#111111",
      muted: "#c8c3b8",
      mutedRgb: [200, 195, 184],
      soft: "#a39e92",
      rule: "rgba(243,241,236,0.12)",
      ruleSolid: "rgba(196,191,180,0.25)",
      accent: "#e89a5c",
      accentRgb: [232, 154, 92],
      accentTint: "rgba(232,154,92,0.10)",
      link: "#e8a070",
      backendFill: "#2a2824",
    },
  },
  "mono-print": {
    name: "mono-print",
    label: "Mono Print",
    description:
      "Print off-white and print black paper with heavy-ink accents for grayscale and PDF printing.",
    defaultMode: "light",
    light: {
      paper: "#f7f7f4",
      paper2: "#ecece8",
      ink: "#2b2b2b",
      inkRgb: [43, 43, 43],
      inkStrong: "#ffffff",
      muted: "#4a4a4a",
      mutedRgb: [74, 74, 74],
      soft: "#5c5c5c",
      rule: "rgba(26,26,26,0.12)",
      ruleSolid: "#b0b0b0",
      accent: "#111111",
      accentRgb: [17, 17, 17],
      accentTint: "rgba(17,17,17,0.08)",
      link: "#111111",
      backendFill: "#ffffff",
    },
    dark: {
      paper: "#1c1c1c",
      paper2: "#262626",
      ink: "#f2f2f0",
      inkRgb: [242, 242, 240],
      inkStrong: "#111111",
      muted: "#c8c8c8",
      mutedRgb: [200, 200, 200],
      soft: "#9a9a9a",
      rule: "rgba(242,242,240,0.12)",
      ruleSolid: "rgba(176,176,176,0.25)",
      accent: "#f0f0f0",
      accentRgb: [240, 240, 240],
      accentTint: "rgba(240,240,240,0.10)",
      link: "#f0f0f0",
      backendFill: "#262626",
    },
  },
  "arc-postplan": {
    name: "arc-postplan",
    label: "Arc Postplan",
    description:
      "Warm off-white light paper and true black dark paper with one magenta-pink accent from Arc Design.",
    defaultMode: "dark",
    light: {
      paper: "#fbfaf7",
      paper2: "#ffffff",
      ink: "#141416",
      inkRgb: [20, 20, 22],
      inkStrong: "#ffffff",
      muted: "#5d5d66",
      mutedRgb: [93, 93, 102],
      soft: "#6a6a73",
      rule: "rgba(20,20,22,0.12)",
      ruleSolid: "#e4e2dc",
      accent: "#d1006b",
      accentRgb: [209, 0, 107],
      accentTint: "rgba(209,0,107,0.08)",
      link: "#1a62bd",
      backendFill: "#ffffff",
    },
    dark: {
      paper: "#000000",
      paper2: "#0e0e11",
      ink: "#ffffff",
      inkRgb: [255, 255, 255],
      inkStrong: "#ffffff",
      muted: "#a1a1aa",
      mutedRgb: [161, 161, 170],
      soft: "#8e8e99",
      rule: "rgba(255,255,255,0.14)",
      ruleSolid: "#27272a",
      accent: "#ff2e93",
      accentRgb: [255, 46, 147],
      accentTint: "rgba(255,46,147,0.12)",
      link: "#4f9dff",
      backendFill: "#0e0e11",
    },
  },
  terminal: {
    name: "terminal",
    label: "Terminal",
    description:
      "Dark command line register using #141414 paper and #ff5a36 coral accent for developer documentation.",
    defaultMode: "dark",
    light: {
      paper: "#f5f4f2",
      paper2: "#eae8e4",
      ink: "#141414",
      inkRgb: [20, 20, 20],
      inkStrong: "#ffffff",
      muted: "#4f4f4f",
      mutedRgb: [79, 79, 79],
      soft: "#636363",
      rule: "rgba(20,20,20,0.12)",
      ruleSolid: "#cccccc",
      accent: "#c83718",
      accentRgb: [200, 55, 24],
      accentTint: "rgba(200,55,24,0.08)",
      link: "#c83718",
      backendFill: "#ffffff",
    },
    dark: {
      paper: "#141414",
      paper2: "#1b1b1b",
      ink: "#f5f5f5",
      inkRgb: [245, 245, 245],
      inkStrong: "#111111",
      muted: "#9a9a9a",
      mutedRgb: [154, 154, 154],
      soft: "#8f8f8f",
      rule: "rgba(245,245,245,0.12)",
      ruleSolid: "#2b2b2b",
      accent: "#ff5a36",
      accentRgb: [255, 90, 54],
      accentTint: "rgba(255,90,54,0.12)",
      link: "#ff7e61",
      backendFill: "#1b1b1b",
    },
  },
};

export const THEME_NAMES: ReadonlyArray<ThemeName> = Object.keys(THEMES) as ReadonlyArray<ThemeName>;

export const resolveTheme = (
  themeName: string,
  mode?: ColorMode,
  fontSource: FontSource = "system",
): Effect.Effect<ResolvedTheme, ThemeNotFoundError> => {
  const found = (THEMES as Readonly<Record<string, ThemeDefinition | undefined>>)[themeName];
  if (found === undefined) {
    return Effect.fail(
      new ThemeNotFoundError({
        theme: themeName,
        available: THEME_NAMES,
      }),
    );
  }
  const effectiveMode: ColorMode = mode ?? found.defaultMode;
  return Effect.succeed({
    name: found.name,
    label: found.label,
    description: found.description,
    mode: effectiveMode,
    tokens: effectiveMode === "dark" ? found.dark : found.light,
    fonts: resolveFonts(fontSource),
  });
};

export const rgba = (rgb: readonly [number, number, number], alpha: number): string =>
  `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;

export const actorTreatment = (theme: ResolvedTheme, role: ActorRole): NodeTreatment => {
  const t = theme.tokens;
  switch (role) {
    case "focal":
      return {
        fill: t.accentTint,
        stroke: t.accent,
        strokeDasharray: undefined,
        tagStroke: rgba(t.accentRgb, 0.5),
        tagFill: t.accent,
      };
    case "backend":
      return {
        fill: t.backendFill,
        stroke: t.ink,
        strokeDasharray: undefined,
        tagStroke: rgba(t.inkRgb, 0.28),
        tagFill: t.soft,
      };
    case "store":
      return {
        fill: rgba(t.inkRgb, 0.05),
        stroke: t.muted,
        strokeDasharray: undefined,
        tagStroke: rgba(t.inkRgb, 0.25),
        tagFill: t.soft,
      };
    case "external":
      return {
        fill: rgba(t.inkRgb, 0.03),
        stroke: rgba(t.inkRgb, 0.34),
        strokeDasharray: undefined,
        tagStroke: rgba(t.inkRgb, 0.22),
        tagFill: t.soft,
      };
    case "input":
      return {
        fill: rgba(t.mutedRgb, 0.1),
        stroke: t.soft,
        strokeDasharray: undefined,
        tagStroke: rgba(t.mutedRgb, 0.4),
        tagFill: t.soft,
      };
    case "optional":
      return {
        fill: rgba(t.inkRgb, 0.02),
        stroke: rgba(t.inkRgb, 0.26),
        strokeDasharray: "4,3",
        tagStroke: rgba(t.inkRgb, 0.22),
        tagFill: t.soft,
      };
    case "security":
      return {
        fill: rgba(t.accentRgb, 0.05),
        stroke: rgba(t.accentRgb, 0.55),
        strokeDasharray: "4,4",
        tagStroke: rgba(t.accentRgb, 0.45),
        tagFill: t.accent,
      };
  }
};

export const toMermaidThemeVariables = (theme: ResolvedTheme): Record<string, string | boolean> => {
  const t = theme.tokens;
  return {
    darkMode: theme.mode === "dark",
    background: t.paper,
    fontFamily: theme.fonts.sans,
    fontSize: "13px",
    primaryColor: t.paper2,
    primaryTextColor: t.ink,
    primaryBorderColor: t.muted,
    secondaryColor: t.paper2,
    secondaryTextColor: t.ink,
    secondaryBorderColor: t.ruleSolid,
    tertiaryColor: t.paper,
    tertiaryTextColor: t.muted,
    tertiaryBorderColor: t.ruleSolid,
    lineColor: t.muted,
    textColor: t.ink,
    mainBkg: t.backendFill,
    nodeBorder: t.muted,
    clusterBkg: t.paper2,
    clusterBorder: t.ruleSolid,
    titleColor: t.ink,
    edgeLabelBackground: t.paper,
    actorBkg: t.backendFill,
    actorBorder: t.ink,
    actorTextColor: t.ink,
    actorLineColor: t.muted,
    signalColor: t.muted,
    signalTextColor: t.ink,
    labelBoxBkgColor: t.paper,
    labelBoxBorderColor: t.ruleSolid,
    labelTextColor: t.muted,
    loopTextColor: t.muted,
    noteBkgColor: t.paper2,
    noteTextColor: t.ink,
    noteBorderColor: t.ruleSolid,
    activationBkgColor: t.paper2,
    activationBorderColor: t.muted,
    sequenceNumberColor: t.accent,
  };
};
