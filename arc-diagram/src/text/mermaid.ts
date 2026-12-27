import { Effect } from "effect";
import { createMermaid, type StyledTextRun, type TextRole } from "mermaid";
import { compositeOver, parseColor, solidOver, type RgbaColor } from "../contrast.ts";
import { DiagramRenderError } from "../errors.ts";
import type { ResolvedTheme } from "../themes.ts";
import { displayWidth, type Charset } from "./grid.ts";

export interface MermaidTextFallbackOptions {
  readonly charset: Charset;
  readonly color: boolean;
  readonly title?: string | undefined;
  readonly maxWidth?: number | undefined;
}

export interface MermaidTextFallbackResult {
  readonly text: string;
  readonly ansi?: string | undefined;
  readonly warnings: ReadonlyArray<string>;
}

const CSS_COLORS: Readonly<Record<string, string>> = {
  aliceblue: "#f0f8ff", antiquewhite: "#faebd7", aqua: "#00ffff", aquamarine: "#7fffd4", azure: "#f0ffff",
  beige: "#f5f5dc", bisque: "#ffe4c4", black: "#000000", blanchedalmond: "#ffebcd", blue: "#0000ff",
  blueviolet: "#8a2be2", brown: "#a52a2a", burlywood: "#deb887", cadetblue: "#5f9ea0", chartreuse: "#7fff00",
  chocolate: "#d2691e", coral: "#ff7f50", cornflowerblue: "#6495ed", cornsilk: "#fff8dc", crimson: "#dc143c",
  cyan: "#00ffff", darkblue: "#00008b", darkcyan: "#008b8b", darkgoldenrod: "#b8860b", darkgray: "#a9a9a9",
  darkgreen: "#006400", darkgrey: "#a9a9a9", darkkhaki: "#bdb76b", darkmagenta: "#8b008b", darkolivegreen: "#556b2f",
  darkorange: "#ff8c00", darkorchid: "#9932cc", darkred: "#8b0000", darksalmon: "#e9967a", darkseagreen: "#8fbc8f",
  darkslateblue: "#483d8b", darkslategray: "#2f4f4f", darkslategrey: "#2f4f4f", darkturquoise: "#00ced1",
  darkviolet: "#9400d3", deeppink: "#ff1493", deepskyblue: "#00bfff", dimgray: "#696969", dimgrey: "#696969",
  dodgerblue: "#1e90ff", firebrick: "#b22222", floralwhite: "#fffaf0", forestgreen: "#228b22", fuchsia: "#ff00ff",
  gainsboro: "#dcdcdc", ghostwhite: "#f8f8ff", gold: "#ffd700", goldenrod: "#daa520", gray: "#808080",
  green: "#008000", greenyellow: "#adff2f", grey: "#808080", honeydew: "#f0fff0", hotpink: "#ff69b4",
  indianred: "#cd5c5c", indigo: "#4b0082", ivory: "#fffff0", khaki: "#f0e68c", lavender: "#e6e6fa",
  lavenderblush: "#fff0f5", lawngreen: "#7cfc00", lemonchiffon: "#fffacd", lightblue: "#add8e6",
  lightcoral: "#f08080", lightcyan: "#e0ffff", lightgoldenrodyellow: "#fafad2", lightgray: "#d3d3d3",
  lightgreen: "#90ee90", lightgrey: "#d3d3d3", lightpink: "#ffb6c1", lightsalmon: "#ffa07a",
  lightseagreen: "#20b2aa", lightskyblue: "#87cefa", lightslategray: "#778899", lightslategrey: "#778899",
  lightsteelblue: "#b0c4de", lightyellow: "#ffffe0", lime: "#00ff00", limegreen: "#32cd32", linen: "#faf0e6",
  magenta: "#ff00ff", maroon: "#800000", mediumaquamarine: "#66cdaa", mediumblue: "#0000cd",
  mediumorchid: "#ba55d3", mediumpurple: "#9370db", mediumseagreen: "#3cb371", mediumslateblue: "#7b68ee",
  mediumspringgreen: "#00fa9a", mediumturquoise: "#48d1cc", mediumvioletred: "#c71585", midnightblue: "#191970",
  mintcream: "#f5fffa", mistyrose: "#ffe4e1", moccasin: "#ffe4b5", navajowhite: "#ffdead", navy: "#000080",
  oldlace: "#fdf5e6", olive: "#808000", olivedrab: "#6b8e23", orange: "#ffa500", orangered: "#ff4500",
  orchid: "#da70d6", palegoldenrod: "#eee8aa", palegreen: "#98fb98", paleturquoise: "#afeeee",
  palevioletred: "#db7093", papayawhip: "#ffefd5", peachpuff: "#ffdab9", peru: "#cd853f", pink: "#ffc0cb",
  plum: "#dda0dd", powderblue: "#b0e0e6", purple: "#800080", rebeccapurple: "#663399", red: "#ff0000",
  rosybrown: "#bc8f8f", royalblue: "#4169e1", saddlebrown: "#8b4513", salmon: "#fa8072", sandybrown: "#f4a460",
  seagreen: "#2e8b57", seashell: "#fff5ee", sienna: "#a0522d", silver: "#c0c0c0", skyblue: "#87ceeb",
  slateblue: "#6a5acd", slategray: "#708090", slategrey: "#708090", snow: "#fffafa", springgreen: "#00ff7f",
  steelblue: "#4682b4", tan: "#d2b48c", teal: "#008080", thistle: "#d8bfd8", tomato: "#ff6347",
  turquoise: "#40e0d0", violet: "#ee82ee", wheat: "#f5deb3", white: "#ffffff", whitesmoke: "#f5f5f5",
  yellow: "#ffff00", yellowgreen: "#9acd32",
};

const clampByte = (value: number): number => Math.max(0, Math.min(255, Math.round(value)));

const toHex = (c: RgbaColor): string =>
  `#${[c.r, c.g, c.b].map((v) => clampByte(v).toString(16).padStart(2, "0")).join("")}`;

const rgbTuple = (hexColor: string): readonly [number, number, number] => [
  Number.parseInt(hexColor.slice(1, 3), 16),
  Number.parseInt(hexColor.slice(3, 5), 16),
  Number.parseInt(hexColor.slice(5, 7), 16),
];

const parseAlpha = (raw: string): number => {
  const trimmed = raw.trim();
  if (trimmed.endsWith("%")) {
    const pct = Number(trimmed.slice(0, -1));
    return Number.isFinite(pct) ? Math.max(0, Math.min(1, pct / 100)) : 1;
  }
  const n = Number(trimmed);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1;
};

const hslToRgba = (h: number, sPct: number, lPct: number, a: number): RgbaColor => {
  const hue = ((h % 360) + 360) % 360;
  const s = Math.max(0, Math.min(1, sPct / 100));
  const l = Math.max(0, Math.min(1, lPct / 100));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  const [r1, g1, b1] =
    hue < 60 ? [c, x, 0] :
    hue < 120 ? [x, c, 0] :
    hue < 180 ? [0, c, x] :
    hue < 240 ? [0, x, c] :
    hue < 300 ? [x, 0, c] :
    [c, 0, x];
  return { r: clampByte((r1 + m) * 255), g: clampByte((g1 + m) * 255), b: clampByte((b1 + m) * 255), a };
};

/** Parses CSS colors Mermaid styles may emit (`#hex`, `rgb()`, `hsl()`, or named colors), returning undefined if unusable. */
const parseCssColor = (input: string | undefined): RgbaColor | undefined => {
  if (input === undefined) return undefined;
  const trimmed = input.trim().toLowerCase();
  if (trimmed === "" || trimmed === "none" || trimmed === "transparent") return undefined;

  const named = CSS_COLORS[trimmed];
  if (named !== undefined) return parseColor(named);

  if (trimmed.startsWith("#")) {
    const hex = trimmed.slice(1);
    if (hex.length === 4 && /^[0-9a-f]{4}$/.test(hex)) {
      return {
        r: Number.parseInt(`${hex[0]}${hex[0]}`, 16),
        g: Number.parseInt(`${hex[1]}${hex[1]}`, 16),
        b: Number.parseInt(`${hex[2]}${hex[2]}`, 16),
        a: Number.parseInt(`${hex[3]}${hex[3]}`, 16) / 255,
      };
    }
    if (hex.length === 8 && /^[0-9a-f]{8}$/.test(hex)) {
      return {
        r: Number.parseInt(hex.slice(0, 2), 16),
        g: Number.parseInt(hex.slice(2, 4), 16),
        b: Number.parseInt(hex.slice(4, 6), 16),
        a: Number.parseInt(hex.slice(6, 8), 16) / 255,
      };
    }
  }

  try {
    return parseColor(trimmed);
  } catch {
    // Fall through to space-separated rgb() or hsl() syntax.
  }

  const rgbSpace = /^rgba?\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.%]+))?\s*\)$/.exec(trimmed);
  if (rgbSpace !== null) {
    return {
      r: clampByte(Number(rgbSpace[1])),
      g: clampByte(Number(rgbSpace[2])),
      b: clampByte(Number(rgbSpace[3])),
      a: rgbSpace[4] !== undefined ? parseAlpha(rgbSpace[4]) : 1,
    };
  }

  const hslMatch = /^hsla?\(\s*(-?[\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:\s*[,/]\s*([\d.%]+))?\s*\)$/.exec(trimmed);
  if (hslMatch !== null) {
    return hslToRgba(
      Number(hslMatch[1]),
      Number(hslMatch[2]),
      Number(hslMatch[3]),
      hslMatch[4] !== undefined ? parseAlpha(hslMatch[4]) : 1,
    );
  }

  return undefined;
};

const compositeHex = (color: string | undefined, under: string): string | undefined => {
  const parsed = parseCssColor(color);
  if (parsed === undefined || parsed.a <= 0) return undefined;
  return toHex(compositeOver(parsed, parseColor(under)));
};

const sanitizePlain = (text: string): string => text.replace(/[^\P{Cc}\n]/gu, "\uFFFD");
const sanitizeRun = (text: string): string => text.replace(/\p{Cc}/gu, "\uFFFD");

const normalizeWarnings = (warnings: ReadonlyArray<unknown> | undefined): ReadonlyArray<string> =>
  (warnings ?? []).map((w) => {
    if (typeof w === "string") return w;
    if (w !== null && typeof w === "object" && "message" in w) {
      return String((w as { readonly message: unknown }).message);
    }
    return String(w);
  });

const firstNonEmptyLine = (text: string): string | undefined => {
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length > 0) return trimmed;
  }
  return undefined;
};

const shouldPrependTitle = (bodyText: string, title: string | undefined): title is string => {
  if (title === undefined) return false;
  const trimmed = title.trim();
  if (trimmed.length === 0) return false;
  return firstNonEmptyLine(bodyText) !== trimmed;
};

/**
 * Turns Mermaid 13's semantic styled text runs into a 24-bit ANSI terminal drawing using the
 * active arc-diagram theme, framed with the same paper margin as `TextGrid.print`.
 */
export const ansiFromMermaidStyledRows = (
  rows: ReadonlyArray<ReadonlyArray<StyledTextRun>>,
  theme: ResolvedTheme,
  title?: string,
): string => {
  if (rows.length === 0) return "";
  const t = theme.tokens;
  const paper = solidOver(t.paper, "#000000");
  const ink = solidOver(t.ink, paper);
  const muted = solidOver(t.muted, paper);
  const soft = solidOver(t.soft, paper);
  const accent = solidOver(t.accent, paper);
  const link = solidOver(t.link, paper);
  const isDark = theme.mode === "dark";

  const seriesPalette: ReadonlyArray<string> = [
    accent,
    link,
    isDark ? "#2dd4bf" : "#0f766e",
    isDark ? "#fbbf24" : "#b45309",
    isDark ? "#a78bfa" : "#6d28d9",
    muted,
  ];

  const roleColor: Readonly<Record<TextRole, string>> = {
    label: ink,
    border: muted,
    connector: link,
    axis: soft,
    series: accent,
    fill: ink,
  };

  const cleanRows = rows.map((row) =>
    row
      .map((run) => ({ run, text: sanitizeRun(run.text) }))
      .filter(({ text }) => text.length > 0),
  );

  const rowWidths = cleanRows.map((row) => row.reduce((sum, { text }) => sum + displayWidth(text), 0));
  const titleText = title !== undefined && title.trim().length > 0 ? title.trim() : undefined;
  const contentWidth = Math.max(0, ...rowWidths, titleText !== undefined ? displayWidth(titleText) : 0);
  const totalWidth = contentWidth + 4;
  const paperBg = `48;2;${rgbTuple(paper).join(";")}`;
  const inkFg = `38;2;${rgbTuple(ink).join(";")}`;

  const blankRow = `\u001b[${paperBg}m${" ".repeat(totalWidth)}\u001b[0m`;
  const lines: Array<string> = [];

  if (titleText !== undefined) {
    const titlePad = Math.max(0, totalWidth - 2 - displayWidth(titleText));
    lines.push(`\u001b[1;${inkFg};${paperBg}m${" ".repeat(totalWidth)}\u001b[0m`);
    lines.push(`\u001b[1;${inkFg};${paperBg}m  ${titleText}${" ".repeat(titlePad)}\u001b[0m`);
  }

  lines.push(blankRow);

  for (let r = 0; r < cleanRows.length; r += 1) {
    const row = cleanRows[r]!;
    let out = `\u001b[${paperBg}m  `;
    let [bold, italic, fg, bg] = [false, false, "", paper];
    let usedWidth = 0;

    for (const { run, text } of row) {
      const nextBg = compositeHex(run.style?.background, paper) ?? paper;
      const spacesOnly = /^ +$/.test(text);
      const nextBold = spacesOnly ? bold : run.style?.bold === true;
      const nextItalic = spacesOnly ? italic : run.style?.italic === true;
      const seriesFg =
        run.series !== undefined && Number.isSafeInteger(run.series) && run.series >= 0
          ? seriesPalette[run.series % seriesPalette.length]!
          : undefined;
      const fallbackFg = seriesFg ?? (run.role !== undefined ? roleColor[run.role] : undefined) ?? ink;
      const nextFg = spacesOnly ? fg : (compositeHex(run.style?.foreground, nextBg) ?? fallbackFg);

      const codes: Array<string> = [];
      if (nextBold !== bold) codes.push(nextBold ? "1" : "22");
      if (nextItalic !== italic) codes.push(nextItalic ? "3" : "23");
      if (nextFg !== fg) codes.push(`38;2;${rgbTuple(nextFg).join(";")}`);
      if (nextBg !== bg) codes.push(`48;2;${rgbTuple(nextBg).join(";")}`);
      if (codes.length > 0) out += `\u001b[${codes.join(";")}m`;
      [bold, italic, fg, bg] = [nextBold, nextItalic, nextFg, nextBg];
      out += text;
      usedWidth += displayWidth(text);
    }

    const trailing = Math.max(0, contentWidth - usedWidth) + 2;
    if (bg !== paper) out += `\u001b[${paperBg}m`;
    out += `${" ".repeat(trailing)}\u001b[0m`;
    lines.push(out);
  }

  lines.push(blankRow);
  return `${lines.join("\n")}\n`;
};

/**
 * Renders any Mermaid diagram to plain Unicode/ASCII text (and optionally themed 24-bit ANSI)
 * using mermaid.js's built-in text renderer. Used whenever a diagram renders via Mermaid fallback.
 */
export const renderMermaidTextFallback = (
  source: string,
  theme: ResolvedTheme,
  options: MermaidTextFallbackOptions,
  diagramId = "arc-mermaid-text-fallback",
): Effect.Effect<MermaidTextFallbackResult, DiagramRenderError> =>
  Effect.tryPromise({
    try: async () => {
      const instance = createMermaid();
      instance.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        deterministicIds: true,
        deterministic: true,
        suppressErrorRendering: true,
      });

      const asciiOpts = {
        charset: options.charset,
        ...(options.maxWidth !== undefined ? { maxWidth: options.maxWidth } : {}),
      };

      if (options.color) {
        const rendered = await instance.render(diagramId, source.trim(), {
          format: "ascii",
          ascii: asciiOpts,
          styled: true,
        });
        const cleanBody = sanitizePlain(rendered.text).replace(/\n+$/, "");
        const prepend = shouldPrependTitle(cleanBody, options.title) ? options.title.trim() : undefined;
        const text = prepend !== undefined ? `${prepend}\n\n${cleanBody}\n` : `${cleanBody}\n`;
        const ansi = ansiFromMermaidStyledRows(rendered.styledRows, theme, prepend);
        return {
          text,
          ansi,
          warnings: normalizeWarnings(rendered.warnings),
        };
      }

      const rendered = await instance.render(diagramId, source.trim(), {
        format: "ascii",
        ascii: asciiOpts,
      });
      const cleanBody = sanitizePlain(rendered.text).replace(/\n+$/, "");
      const prepend = shouldPrependTitle(cleanBody, options.title) ? options.title.trim() : undefined;
      const text = prepend !== undefined ? `${prepend}\n\n${cleanBody}\n` : `${cleanBody}\n`;
      return {
        text,
        warnings: normalizeWarnings(rendered.warnings),
      };
    },
    catch: (cause) =>
      new DiagramRenderError({
        stage: "mermaid-fallback",
        message: cause instanceof Error ? cause.message : String(cause),
        cause,
      }),
  });
