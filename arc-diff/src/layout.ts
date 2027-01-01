/** Deterministic layout math: shared +/- bar scaling, tab expansion, and canvas-safe wrapping. */
import type { DiffFile, DiffHunk, DiffLine, DiffSpec, FileStatus, InlineSpan } from "./spec.ts";

export const round = (n: number, places = 2): number => Math.round(n * 10 ** places) / 10 ** places || 0;

/** Expand tabs to 2 spaces so SVG and HTML column math always agree. */
export const expandTabs = (text: string): string => text.replaceAll("\t", "  ");

/** Width in monospace columns (CJK/emoji count as 2, ASCII as 1). */
export const isWideChar = (ch: string): boolean => {
  const cp = ch.codePointAt(0) ?? 0;
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    cp >= 0x1f300
  );
};

export const monoCols = (text: string): number => {
  let cols = 0;
  for (const ch of expandTabs(text)) cols += isWideChar(ch) ? 2 : 1;
  return cols;
};

/** Approximate proportional sans width in px at `size`. */
export const sansWidth = (text: string, size: number, bold = false): number => {
  let units = 0;
  for (const ch of text) {
    if (isWideChar(ch)) units += 1.0;
    else if ("ilI1.,:;|!`' ".includes(ch)) units += 0.34;
    else if ("mwMW@#%&".includes(ch)) units += 0.86;
    else if (/[A-Z]/.test(ch)) units += 0.68;
    else units += 0.56;
  }
  return units * size * (bold ? 1.06 : 1);
};

export const monoWidth = (text: string, size: number): number => monoCols(text) * size * 0.605;

/** Middle-truncate a file path to fit within `maxWidth` px in monospace `size`. */
export const fitMonoPath = (text: string, size: number, maxWidth: number): string => {
  const clean = expandTabs(text);
  if (monoWidth(clean, size) <= maxWidth) return clean;
  const chars = [...clean];
  const budgetCols = Math.max(4, Math.floor(maxWidth / (size * 0.605)) - 1);
  const tailCols = Math.max(2, Math.ceil(budgetCols * 0.62));
  const headCols = Math.max(1, budgetCols - tailCols);
  let head = "";
  let used = 0;
  for (const ch of chars) {
    const w = isWideChar(ch) ? 2 : 1;
    if (used + w > headCols) break;
    head += ch;
    used += w;
  }
  let tail = "";
  used = 0;
  for (let i = chars.length - 1; i >= 0; i--) {
    const ch = chars[i]!;
    const w = isWideChar(ch) ? 2 : 1;
    if (used + w > tailCols) break;
    tail = ch + tail;
    used += w;
  }
  return `${head}…${tail}`;
};

export interface SummaryRow {
  readonly file: DiffFile;
  readonly index: number;
  readonly total: number;
  readonly isFocal: boolean;
  /** Percent of the shared track width (0..100). */
  readonly addPct: number;
  readonly delPct: number;
  /** Proportional share within this file's own changes (0..100). */
  readonly fileAddShare: number;
  readonly fileDelShare: number;
}

export interface SummaryLayout {
  readonly maxFileTotal: number;
  readonly totalChanges: number;
  readonly totalAddShare: number;
  readonly totalDelShare: number;
  readonly hasFocal: boolean;
  readonly rows: ReadonlyArray<SummaryRow>;
}

/** True when `focal` matches a file's path, new/old path, or trailing path segment. */
export const isFocalFile = (file: DiffFile, focal: string | undefined): boolean => {
  if (focal === undefined || focal.trim() === "") return false;
  const target = focal.trim();
  const candidates = [file.path, file.newPath, file.oldPath];
  return candidates.some((c) => c === target || c.endsWith(`/${target}`));
};

/** Scale every file's + and - bars on one shared horizontal scale. */
export const layoutSummary = (spec: DiffSpec, focal?: string): SummaryLayout => {
  const maxFileTotal = Math.max(1, ...spec.files.map((f) => f.additions + f.deletions));
  const totalChanges = spec.totalAdditions + spec.totalDeletions;
  const totalAddShare = totalChanges === 0 ? 0 : round((spec.totalAdditions / totalChanges) * 100, 3);
  const totalDelShare = totalChanges === 0 ? 0 : round((spec.totalDeletions / totalChanges) * 100, 3);
  const rows: ReadonlyArray<SummaryRow> = spec.files.map((file, index) => {
    const total = file.additions + file.deletions;
    return {
      file,
      index,
      total,
      isFocal: isFocalFile(file, focal),
      addPct: round((file.additions / maxFileTotal) * 100, 3),
      delPct: round((file.deletions / maxFileTotal) * 100, 3),
      fileAddShare: total === 0 ? 0 : round((file.additions / total) * 100, 3),
      fileDelShare: total === 0 ? 0 : round((file.deletions / total) * 100, 3),
    };
  });
  return {
    maxFileTotal,
    totalChanges,
    totalAddShare,
    totalDelShare,
    hasFocal: rows.some((r) => r.isFocal),
    rows,
  };
};

export type LegendKind = "add" | "del" | "inline" | "focal" | "deleted-file" | "renamed-file";
export interface LegendItem {
  readonly kind: LegendKind;
  readonly label: string;
}

/** Legend items matching only the visual treatments present in this diff. */
export const legendItems = (spec: DiffSpec, showHunks: boolean, hasFocal: boolean): ReadonlyArray<LegendItem> => {
  const items: Array<LegendItem> = [];
  if (spec.totalAdditions > 0) items.push({ kind: "add", label: "Added" });
  if (spec.totalDeletions > 0) items.push({ kind: "del", label: "Removed" });
  const hasInline =
    showHunks &&
    spec.files.some((f) => f.hunks.some((h) => h.lines.some((l) => l.spans.some((s) => s.changed))));
  if (hasInline) items.push({ kind: "inline", label: "Inline edit" });
  if (hasFocal) items.push({ kind: "focal", label: "Focal file" });
  if (showHunks && spec.files.some((f) => f.status === "deleted")) items.push({ kind: "deleted-file", label: "Deleted file" });
  if (showHunks && spec.files.some((f) => f.status === "renamed")) items.push({ kind: "renamed-file", label: "Renamed" });
  return items;
};

export interface WrappedHighlight {
  readonly startCol: number;
  readonly cols: number;
}

export interface WrappedCodeLine {
  readonly text: string;
  readonly highlights: ReadonlyArray<WrappedHighlight>;
}

/** Wrap a code line's inline spans to at most `maxCols` monospace columns, preferring word boundaries. */
export const wrapCodeSpans = (spans: ReadonlyArray<InlineSpan>, maxCols: number): ReadonlyArray<WrappedCodeLine> => {
  const limit = Math.max(8, maxCols);
  interface Cell {
    readonly ch: string;
    readonly w: number;
    readonly changed: boolean;
  }
  const cells: Array<Cell> = [];
  for (const span of spans) {
    for (const ch of expandTabs(span.text)) {
      cells.push({ ch, w: isWideChar(ch) ? 2 : 1, changed: span.changed });
    }
  }
  if (cells.length === 0) return [{ text: "", highlights: [] }];

  const toRow = (slice: ReadonlyArray<Cell>): WrappedCodeLine => {
    let text = "";
    let col = 0;
    const highlights: Array<WrappedHighlight> = [];
    for (const cell of slice) {
      text += cell.ch;
      if (cell.changed) {
        const last = highlights.at(-1);
        if (last !== undefined && last.startCol + last.cols === col) {
          highlights[highlights.length - 1] = { startCol: last.startCol, cols: last.cols + cell.w };
        } else {
          highlights.push({ startCol: col, cols: cell.w });
        }
      }
      col += cell.w;
    }
    return { text, highlights };
  };

  const rows: Array<WrappedCodeLine> = [];
  let start = 0;
  while (start < cells.length) {
    let end = start;
    let cols = 0;
    let lastBreak = -1;
    while (end < cells.length) {
      const cell = cells[end]!;
      if (cols + cell.w > limit && end > start) break;
      cols += cell.w;
      end++;
      if (cols >= Math.floor(limit * 0.45) && /[\s,;(\[{=/:]/.test(cell.ch)) {
        lastBreak = end;
      }
    }
    if (end < cells.length && lastBreak > start) {
      end = lastBreak;
    }
    rows.push(toRow(cells.slice(start, end)));
    start = end;
  }
  return rows;
};

export const statusBadge = (file: DiffFile): { readonly label: string; readonly tone: "ok" | "bad" | "accent" | "dim" | "warn" } => {
  if (file.binary) return { label: "BIN", tone: "warn" };
  const map: Record<FileStatus, { readonly label: string; readonly tone: "ok" | "bad" | "accent" | "dim" }> = {
    added: { label: "NEW", tone: "ok" },
    deleted: { label: "DEL", tone: "bad" },
    renamed: { label: "REN", tone: "accent" },
    modified: { label: "MOD", tone: "dim" },
  };
  return map[file.status];
};

export const lineDigits = (file: DiffFile): number => {
  let maxNum = 9;
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.oldLine !== undefined && line.oldLine > maxNum) maxNum = line.oldLine;
      if (line.newLine !== undefined && line.newLine > maxNum) maxNum = line.newLine;
    }
  }
  return Math.max(2, String(maxNum).length);
};

export interface TrimmedHunks {
  readonly hunks: ReadonlyArray<DiffHunk>;
  readonly omitted: number;
}

/** Cap rendered hunk lines for a file when `maxLines` is set, counting how many were omitted. */
export const limitFileHunks = (file: DiffFile, maxLines: number | undefined): TrimmedHunks => {
  if (maxLines === undefined) return { hunks: file.hunks, omitted: 0 };
  const totalLines = file.hunks.reduce((sum, h) => sum + h.lines.length, 0);
  if (totalLines <= maxLines) return { hunks: file.hunks, omitted: 0 };
  const kept: Array<DiffHunk> = [];
  let remaining = maxLines;
  for (const hunk of file.hunks) {
    if (remaining <= 0) break;
    if (hunk.lines.length <= remaining) {
      kept.push(hunk);
      remaining -= hunk.lines.length;
    } else {
      kept.push({ ...hunk, lines: hunk.lines.slice(0, remaining) });
      remaining = 0;
    }
  }
  return { hunks: kept, omitted: totalLines - maxLines };
};

export const diffSummaryText = (spec: DiffSpec, title: string | undefined): string => {
  const count = spec.files.length;
  const head = title ? `${title}. ` : "";
  const filesWord = count === 1 ? "1 file" : `${count} files`;
  return `${head}Git diff: ${filesWord} changed, +${spec.totalAdditions} additions, -${spec.totalDeletions} deletions.`;
};

export const linePrefix = (line: DiffLine): string => (line.kind === "add" ? "+" : line.kind === "del" ? "-" : " ");
