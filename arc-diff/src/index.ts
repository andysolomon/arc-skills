/** The part a server can import: no files, no process. `png.ts` needs Node and the resvg binary. */
export { diffCss, type Look } from "./css.ts";
export { embedDiffs, SlotError } from "./embed.ts";
export { isFocalFile, layoutSummary, legendItems, type LegendItem, type LegendKind, type SummaryLayout, type SummaryRow } from "./layout.ts";
export { computeInlineDiff, pairSplitLines, parseDiff } from "./parse.ts";
export { renderFragment, renderPage, renderSvg } from "./render.ts";
export {
  DiffSourceError,
  type DiffFile,
  type DiffHunk,
  type DiffLayout,
  type DiffLine,
  type DiffSpec,
  type DiffView,
  type FileStatus,
  type InlineSpan,
  type RenderOptions,
  type SplitRow,
} from "./spec.ts";
export {
  MONO,
  MOTION,
  SANS,
  SERIF,
  THEME_NAMES,
  THEMES,
  type ColorMode,
  type Mode,
  type ModeOption,
  type Palette,
  type ThemeDefinition,
  type ThemeName,
} from "./themes.ts";
