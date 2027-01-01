/** Git diffs as one still SVG, adopting arc-diagram and arc-chart visual treatments. */
import type { View } from "effect/ui";
import {
  diffSummaryText,
  fitMonoPath,
  layoutSummary,
  legendItems,
  limitFileHunks,
  lineDigits,
  linePrefix,
  monoWidth,
  round,
  sansWidth,
  statusBadge,
  wrapCodeSpans,
  type LegendItem,
} from "./layout.ts";
import { pairSplitLines } from "./parse.ts";
import type { DiffFile, DiffLine, DiffSpec, RenderOptions } from "./spec.ts";
import { MONO, SANS, type Palette } from "./themes.ts";
import type { H, Marks } from "./view.ts";

const PAD = 24;
const CODE_FONT = 12;
const CHAR_W = CODE_FONT * 0.605;
const LINE_H = 19;
const HUNK_H = 24;
const FILE_HEAD_H = 36;
const SUM_ROW_H = 30;
const CARD_GAP = 14;
const CARD_R = 8;

const textEl = (
  h: H,
  className: string,
  x: number,
  y: number,
  content: string,
  anchor: "start" | "middle" | "end" = "start",
  extra: Readonly<Record<string, string>> = {},
) => h.svgText.attrs({ class: className, x: `${round(x)}`, y: `${round(y)}`, "text-anchor": anchor, ...extra }).children(content);

const rectEl = (
  h: H,
  className: string,
  x: number,
  y: number,
  width: number,
  height: number,
  rx = 0,
  extra: Readonly<Record<string, string>> = {},
) =>
  h.rect.attrs({
    ...(className !== "" ? { class: className } : {}),
    x: `${round(x)}`,
    y: `${round(y)}`,
    width: `${round(Math.max(0, width))}`,
    height: `${round(Math.max(0, height))}`,
    ...(rx > 0 ? { rx: `${round(Math.min(rx, width / 2, height / 2))}` } : {}),
    ...extra,
  });

const lineEl = (h: H, className: string, x1: number, y1: number, x2: number, y2: number) =>
  h.line.attrs({ class: className, x1: `${round(x1)}`, y1: `${round(y1)}`, x2: `${round(x2)}`, y2: `${round(y2)}` });

const renderPill = (h: H, x: number, y: number, width: number, height: number, addShare: number, delShare: number): Marks => {
  const hasAdd = addShare > 0;
  const hasDel = delShare > 0;
  const gap = hasAdd && hasDel ? 1.5 : 0;
  const avail = Math.max(0, width - gap);
  const addW = hasAdd ? Math.max(2, (addShare / 100) * avail) : 0;
  const delW = hasDel ? Math.max(2, (delShare / 100) * avail) : 0;
  const scale = addW + delW > avail && addW + delW > 0 ? avail / (addW + delW) : 1;
  const finalAdd = round(addW * scale);
  const finalDel = round(delW * scale);
  return [
    rectEl(h, "ads-track", x, y, width, height, height / 2),
    ...(finalAdd > 0 ? [rectEl(h, "ads-bar-add", x, y, finalAdd, height, 2)] : []),
    ...(finalDel > 0 ? [rectEl(h, "ads-bar-del", x + finalAdd + gap, y, finalDel, height, 2)] : []),
  ];
};

const renderBadge = (
  h: H,
  x: number,
  y: number,
  label: string,
  tone: "ok" | "bad" | "accent" | "dim" | "warn",
): { readonly marks: Marks; readonly width: number } => {
  const w = Math.max(34, Math.ceil(monoWidth(label, 9.5) + label.length * 0.8 + 12));
  const hgt = 17;
  return {
    width: w,
    marks: [
      rectEl(h, `ads-badge-box ads-t-${tone}`, x, y, w, hgt, 4),
      textEl(h, `ads-badge-text ads-t-${tone}`, x + w / 2, y + 12, label, "middle", { "letter-spacing": "0.08em" }),
    ],
  };
};

const cardBorderClass = (file: DiffFile, isFocal: boolean): string =>
  isFocal
    ? "ads-card-border-focal"
    : file.status === "deleted"
      ? "ads-card-border-deleted"
      : file.status === "renamed"
        ? "ads-card-border-renamed"
        : "ads-card-border";

const renderUnifiedCard = (
  h: H,
  file: DiffFile,
  x: number,
  topY: number,
  cardW: number,
  addShare: number,
  delShare: number,
  isFocal: boolean,
  maxLines: number | undefined,
  clipId: string,
  clips: Array<View.Content<never>>,
): { readonly marks: Marks; readonly bottom: number } => {
  const inner: Array<View.Content<never>> = [];
  const badge = statusBadge(file);
  const { hunks, omitted } = limitFileHunks(file, maxLines);
  const digits = lineDigits(file);
  const numColW = Math.max(30, digits * 7.5 + 14);
  const signW = 18;
  const gutterW = numColW * 2 + signW;
  const codeLeft = x + gutterW + 6;
  const codeAvailW = Math.max(60, x + cardW - 10 - codeLeft);
  const maxCols = Math.max(10, Math.floor(codeAvailW / CHAR_W));

  interface RowEntry {
    readonly kind: "hunk" | "code" | "note";
    readonly hunkText?: string;
    readonly hunkCtx?: string;
    readonly line?: DiffLine;
    readonly wrappedText?: string;
    readonly highlights?: ReadonlyArray<{ readonly startCol: number; readonly cols: number }>;
    readonly isContinuation?: boolean;
    readonly note?: string;
  }
  const rows: Array<RowEntry> = [];
  if (file.binary) {
    rows.push({ kind: "note", note: "Binary file changed (no text hunks)." });
  } else if (hunks.length === 0) {
    rows.push({ kind: "note", note: "File mode or name changed (no content hunks)." });
  } else {
    for (const hunk of hunks) {
      rows.push({
        kind: "hunk",
        hunkText: `@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`,
        hunkCtx: hunk.context,
      });
      for (const line of hunk.lines) {
        const wrapped = wrapCodeSpans(line.spans, maxCols);
        wrapped.forEach((seg, idx) => {
          rows.push({
            kind: "code",
            line,
            wrappedText: seg.text,
            highlights: seg.highlights,
            isContinuation: idx > 0,
          });
        });
      }
    }
    if (omitted > 0) {
      rows.push({ kind: "note", note: `… ${omitted} more ${omitted === 1 ? "line" : "lines"} omitted` });
    }
  }

  const bodyH = rows.reduce((sum, r) => sum + (r.kind === "hunk" ? HUNK_H : r.kind === "note" ? 26 : LINE_H), 0);
  const cardH = FILE_HEAD_H + bodyH;
  clips.push(h.clipPath.attrs({ id: clipId }).children(rectEl(h, "", x, topY, cardW, cardH, CARD_R)));

  inner.push(rectEl(h, "ads-card", x, topY, cardW, cardH));
  inner.push(rectEl(h, isFocal ? "ads-card-head-focal" : "ads-card-head", x, topY, cardW, FILE_HEAD_H));
  inner.push(lineEl(h, isFocal ? "ads-rule-focal" : "ads-rule", x, topY + FILE_HEAD_H, x + cardW, topY + FILE_HEAD_H));

  const badgeLabel = isFocal ? `FOCAL · ${badge.label}` : badge.label;
  const badgeDrawn = renderBadge(h, x + 12, topY + 9.5, badgeLabel, isFocal ? "accent" : badge.tone);
  inner.push(...badgeDrawn.marks);

  const pillW = 46;
  const delStr = `−${file.deletions}`;
  const addStr = `+${file.additions}`;
  const statRight = x + cardW - 12;
  let pathRight = statRight - 10;
  if (file.binary) {
    inner.push(textEl(h, "ads-dim ads-mono-sm", statRight, topY + 22, "binary", "end"));
    pathRight = statRight - monoWidth("binary", 12) - 12;
  } else {
    const pillX = statRight - pillW;
    inner.push(...renderPill(h, pillX, topY + 14.5, pillW, 7, addShare, delShare));
    const delX = pillX - 10;
    const addX = delX - monoWidth(delStr, 12) - 8;
    inner.push(
      textEl(h, file.deletions > 0 ? "ads-del-c ads-mono-sm" : "ads-dim ads-mono-sm", delX, topY + 22, delStr, "end"),
      textEl(h, file.additions > 0 ? "ads-add-c ads-mono-sm" : "ads-dim ads-mono-sm", addX, topY + 22, addStr, "end"),
    );
    pathRight = addX - monoWidth(addStr, 12) - 12;
  }

  const pathX = x + 12 + badgeDrawn.width + 8;
  const fittedPath = fitMonoPath(file.path, 12.5, Math.max(40, pathRight - pathX));
  inner.push(textEl(h, isFocal ? "ads-path ads-bold" : "ads-path", pathX, topY + 22, fittedPath));

  let y = topY + FILE_HEAD_H;
  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx]!;
    if (row.kind === "hunk") {
      inner.push(rectEl(h, "ads-hunk-bg", x, y, cardW, HUNK_H));
      if (idx > 0) inner.push(lineEl(h, "ads-rule", x, y, x + cardW, y));
      inner.push(lineEl(h, "ads-rule", x, y + HUNK_H, x + cardW, y + HUNK_H));
      const fullHunk = row.hunkCtx ? `${row.hunkText} ${row.hunkCtx}` : (row.hunkText ?? "");
      inner.push(textEl(h, "ads-hunk", x + 12, y + 16, fitMonoPath(fullHunk, 11.5, cardW - 24)));
      y += HUNK_H;
    } else if (row.kind === "note") {
      inner.push(rectEl(h, "ads-hunk-bg", x, y, cardW, 26));
      if (idx > 0) inner.push(lineEl(h, "ads-rule", x, y, x + cardW, y));
      inner.push(textEl(h, "ads-dim ads-mono-sm", x + 12, y + 17, fitMonoPath(row.note ?? "", 12, cardW - 24)));
      y += 26;
    } else if (row.line !== undefined) {
      const line = row.line;
      const isAdd = line.kind === "add";
      const isDel = line.kind === "del";
      if (isAdd || isDel) {
        inner.push(rectEl(h, isAdd ? "ads-row-add" : "ads-row-del", x, y, cardW, LINE_H));
        inner.push(rectEl(h, isAdd ? "ads-gutter-add" : "ads-gutter-del", x, y, gutterW, LINE_H));
        inner.push(rectEl(h, isAdd ? "ads-stripe-add" : "ads-stripe-del", x, y, 3, LINE_H));
      }
      inner.push(lineEl(h, "ads-rule-soft", x + numColW, y, x + numColW, y + LINE_H));
      inner.push(lineEl(h, "ads-rule-soft", x + numColW * 2, y, x + numColW * 2, y + LINE_H));

      if (!row.isContinuation) {
        if (line.oldLine !== undefined) inner.push(textEl(h, "ads-num", x + numColW - 6, y + 13.5, String(line.oldLine), "end"));
        if (line.newLine !== undefined) inner.push(textEl(h, "ads-num", x + numColW * 2 - 6, y + 13.5, String(line.newLine), "end"));
        inner.push(
          textEl(
            h,
            isAdd ? "ads-sign ads-add-c" : isDel ? "ads-sign ads-del-c" : "ads-sign ads-dim",
            x + numColW * 2 + signW / 2,
            y + 13.5,
            linePrefix(line),
            "middle",
          ),
        );
      }

      if ((isAdd || isDel) && row.highlights !== undefined) {
        for (const hl of row.highlights) {
          const hx = codeLeft + hl.startCol * CHAR_W;
          const hw = Math.min(hl.cols * CHAR_W, x + cardW - 8 - hx);
          if (hw > 0) inner.push(rectEl(h, isAdd ? "ads-hl-add" : "ads-hl-del", hx - 1, y + 2, hw + 2, LINE_H - 4, 3));
        }
      }
      if (row.wrappedText !== undefined && row.wrappedText !== "") {
        inner.push(textEl(h, "ads-code", codeLeft, y + 13.5, row.wrappedText, "start", { "xml:space": "preserve" }));
      }
      y += LINE_H;
    }
  }

  return {
    marks: [
      h.g.attrs({ "clip-path": `url(#${clipId})` }).children(...inner),
      rectEl(h, cardBorderClass(file, isFocal), x, topY, cardW, cardH, CARD_R),
    ],
    bottom: topY + cardH,
  };
};

const renderSplitCard = (
  h: H,
  file: DiffFile,
  x: number,
  topY: number,
  cardW: number,
  addShare: number,
  delShare: number,
  isFocal: boolean,
  maxLines: number | undefined,
  clipId: string,
  clips: Array<View.Content<never>>,
): { readonly marks: Marks; readonly bottom: number } => {
  const inner: Array<View.Content<never>> = [];
  const badge = statusBadge(file);
  const { hunks, omitted } = limitFileHunks(file, maxLines);
  const halfW = round(cardW / 2);
  const digits = lineDigits(file);
  const numW = Math.max(26, digits * 7.5 + 10);
  const signW = 16;
  const codePad = 5;
  const codeAvailW = Math.max(40, halfW - numW - signW - codePad - 8);
  const maxCols = Math.max(8, Math.floor(codeAvailW / CHAR_W));

  interface SplitEntry {
    readonly kind: "hunk" | "pair" | "note";
    readonly hunkText?: string;
    readonly left?: DiffLine;
    readonly right?: DiffLine;
    readonly leftSeg?: { readonly text: string; readonly highlights: ReadonlyArray<{ readonly startCol: number; readonly cols: number }> };
    readonly rightSeg?: { readonly text: string; readonly highlights: ReadonlyArray<{ readonly startCol: number; readonly cols: number }> };
    readonly isContinuation?: boolean;
    readonly note?: string;
  }
  const rows: Array<SplitEntry> = [];
  if (file.binary) {
    rows.push({ kind: "note", note: "Binary file changed (no text hunks)." });
  } else if (hunks.length === 0) {
    rows.push({ kind: "note", note: "File mode or name changed (no content hunks)." });
  } else {
    for (const hunk of hunks) {
      const hdr = `@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@${hunk.context ? ` ${hunk.context}` : ""}`;
      rows.push({ kind: "hunk", hunkText: hdr });
      for (const pair of pairSplitLines(hunk.lines)) {
        const lWrap = pair.left ? wrapCodeSpans(pair.left.spans, maxCols) : [];
        const rWrap = pair.right ? wrapCodeSpans(pair.right.spans, maxCols) : [];
        const count = Math.max(1, lWrap.length, rWrap.length);
        for (let k = 0; k < count; k++) {
          rows.push({
            kind: "pair",
            ...(pair.left !== undefined ? { left: pair.left } : {}),
            ...(pair.right !== undefined ? { right: pair.right } : {}),
            ...(lWrap[k] !== undefined ? { leftSeg: lWrap[k] } : {}),
            ...(rWrap[k] !== undefined ? { rightSeg: rWrap[k] } : {}),
            isContinuation: k > 0,
          });
        }
      }
    }
    if (omitted > 0) {
      rows.push({ kind: "note", note: `… ${omitted} more ${omitted === 1 ? "line" : "lines"} omitted` });
    }
  }

  const bodyH = rows.reduce((sum, r) => sum + (r.kind === "hunk" ? HUNK_H : r.kind === "note" ? 26 : LINE_H), 0);
  const cardH = FILE_HEAD_H + bodyH;
  clips.push(h.clipPath.attrs({ id: clipId }).children(rectEl(h, "", x, topY, cardW, cardH, CARD_R)));

  inner.push(rectEl(h, "ads-card", x, topY, cardW, cardH));
  inner.push(rectEl(h, isFocal ? "ads-card-head-focal" : "ads-card-head", x, topY, cardW, FILE_HEAD_H));
  inner.push(lineEl(h, isFocal ? "ads-rule-focal" : "ads-rule", x, topY + FILE_HEAD_H, x + cardW, topY + FILE_HEAD_H));

  const badgeLabel = isFocal ? `FOCAL · ${badge.label}` : badge.label;
  const badgeDrawn = renderBadge(h, x + 12, topY + 9.5, badgeLabel, isFocal ? "accent" : badge.tone);
  inner.push(...badgeDrawn.marks);
  const statRight = x + cardW - 12;
  const pillW = 46;
  let pathRight = statRight - 10;
  if (file.binary) {
    inner.push(textEl(h, "ads-dim ads-mono-sm", statRight, topY + 22, "binary", "end"));
    pathRight = statRight - monoWidth("binary", 12) - 12;
  } else {
    const delStr = `−${file.deletions}`;
    const addStr = `+${file.additions}`;
    const pillX = statRight - pillW;
    inner.push(...renderPill(h, pillX, topY + 14.5, pillW, 7, addShare, delShare));
    const delX = pillX - 10;
    const addX = delX - monoWidth(delStr, 12) - 8;
    inner.push(
      textEl(h, file.deletions > 0 ? "ads-del-c ads-mono-sm" : "ads-dim ads-mono-sm", delX, topY + 22, delStr, "end"),
      textEl(h, file.additions > 0 ? "ads-add-c ads-mono-sm" : "ads-dim ads-mono-sm", addX, topY + 22, addStr, "end"),
    );
    pathRight = addX - monoWidth(addStr, 12) - 12;
  }
  const pathX = x + 12 + badgeDrawn.width + 8;
  inner.push(textEl(h, isFocal ? "ads-path ads-bold" : "ads-path", pathX, topY + 22, fitMonoPath(file.path, 12.5, Math.max(40, pathRight - pathX))));

  const drawSide = (
    sx: number,
    sw: number,
    y: number,
    line: DiffLine | undefined,
    seg: { readonly text: string; readonly highlights: ReadonlyArray<{ readonly startCol: number; readonly cols: number }> } | undefined,
    side: "left" | "right",
    isContinuation: boolean,
  ) => {
    if (line === undefined) {
      inner.push(rectEl(h, "ads-hunk-bg", sx, y, sw, LINE_H));
      return;
    }
    const isAdd = line.kind === "add";
    const isDel = line.kind === "del";
    if (isAdd || isDel) {
      inner.push(rectEl(h, isAdd ? "ads-row-add" : "ads-row-del", sx, y, sw, LINE_H));
      inner.push(rectEl(h, isAdd ? "ads-gutter-add" : "ads-gutter-del", sx, y, numW + signW, LINE_H));
      inner.push(rectEl(h, isAdd ? "ads-stripe-add" : "ads-stripe-del", sx, y, 3, LINE_H));
    }
    inner.push(lineEl(h, "ads-rule-soft", sx + numW, y, sx + numW, y + LINE_H));
    if (!isContinuation) {
      const n = side === "left" ? line.oldLine : line.newLine;
      if (n !== undefined) inner.push(textEl(h, "ads-num", sx + numW - 5, y + 13.5, String(n), "end"));
      inner.push(
        textEl(
          h,
          isAdd ? "ads-sign ads-add-c" : isDel ? "ads-sign ads-del-c" : "ads-sign ads-dim",
          sx + numW + signW / 2,
          y + 13.5,
          linePrefix(line),
          "middle",
        ),
      );
    }
    const codeX = sx + numW + signW + codePad;
    if ((isAdd || isDel) && seg !== undefined) {
      for (const hl of seg.highlights) {
        const hx = codeX + hl.startCol * CHAR_W;
        const hw = Math.min(hl.cols * CHAR_W, sx + sw - 6 - hx);
        if (hw > 0) inner.push(rectEl(h, isAdd ? "ads-hl-add" : "ads-hl-del", hx - 1, y + 2, hw + 2, LINE_H - 4, 3));
      }
    }
    if (seg !== undefined && seg.text !== "") {
      inner.push(textEl(h, "ads-code", codeX, y + 13.5, seg.text, "start", { "xml:space": "preserve" }));
    }
  };

  let y = topY + FILE_HEAD_H;
  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx]!;
    if (row.kind === "hunk") {
      inner.push(rectEl(h, "ads-hunk-bg", x, y, cardW, HUNK_H));
      if (idx > 0) inner.push(lineEl(h, "ads-rule", x, y, x + cardW, y));
      inner.push(lineEl(h, "ads-rule", x, y + HUNK_H, x + cardW, y + HUNK_H));
      inner.push(textEl(h, "ads-hunk", x + 12, y + 16, fitMonoPath(row.hunkText ?? "", 11.5, cardW - 24)));
      y += HUNK_H;
    } else if (row.kind === "note") {
      inner.push(rectEl(h, "ads-hunk-bg", x, y, cardW, 26));
      if (idx > 0) inner.push(lineEl(h, "ads-rule", x, y, x + cardW, y));
      inner.push(textEl(h, "ads-dim ads-mono-sm", x + 12, y + 17, fitMonoPath(row.note ?? "", 12, cardW - 24)));
      y += 26;
    } else {
      drawSide(x, halfW, y, row.left, row.leftSeg, "left", row.isContinuation === true);
      drawSide(x + halfW, cardW - halfW, y, row.right, row.rightSeg, "right", row.isContinuation === true);
      inner.push(lineEl(h, "ads-rule", x + halfW, y, x + halfW, y + LINE_H));
      y += LINE_H;
    }
  }

  return {
    marks: [
      h.g.attrs({ "clip-path": `url(#${clipId})` }).children(...inner),
      rectEl(h, cardBorderClass(file, isFocal), x, topY, cardW, cardH, CARD_R),
    ],
    bottom: topY + cardH,
  };
};

const renderLegend = (
  h: H,
  items: ReadonlyArray<LegendItem>,
  x: number,
  topY: number,
  maxW: number,
): { readonly marks: Marks; readonly bottom: number } => {
  const marks: Array<View.Content<never>> = [
    lineEl(h, "ads-legend-sep", x, topY, x + maxW, topY),
    textEl(h, "ads-legend-eyebrow", x, topY + 18, "LEGEND", "start", { "letter-spacing": "0.14em" }),
  ];
  let cx = x;
  let cy = topY + 36;
  const swW = 16;
  const swH = 10;
  for (const item of items) {
    const labelW = sansWidth(item.label, 12);
    const itemW = swW + 7 + labelW;
    if (cx > x && cx + itemW > x + maxW) {
      cx = x;
      cy += 20;
    }
    const swClass = `ads-sw-${item.kind}`;
    marks.push(rectEl(h, swClass, cx, cy - 9, swW, swH, 3));
    marks.push(textEl(h, "ads-legend-label", cx + swW + 7, cy, item.label));
    cx += itemW + 20;
  }
  return { marks, bottom: cy + 6 };
};

export const stillView = (h: H, spec: DiffSpec, width: number, options: RenderOptions = {}) => {
  const view = options.view ?? (spec.hasHunks ? "both" : "summary");
  const layout = options.layout ?? "unified";
  const title = options.title ?? spec.title;
  const summary = layoutSummary(spec, options.focal);
  const showSummary = view === "both" || view === "summary";
  const showHunks = (view === "both" || view === "hunks") && spec.files.length > 0;
  const innerW = width - PAD * 2;
  const marks: Array<View.Content<never>> = [];
  const defs: Array<View.Content<never>> = [];

  if (options.dots === true) {
    defs.push(
      h.pattern
        .attrs({ id: "ad-dots", width: "22", height: "22", patternUnits: "userSpaceOnUse" })
        .children(h.circle.attrs({ class: "ads-dot", cx: "1", cy: "1", r: "0.9" })),
    );
  }

  let y = PAD;
  const fileCount = spec.files.length;
  const eyebrow = options.eyebrow ?? `GIT DIFF · ${fileCount} ${fileCount === 1 ? "FILE" : "FILES"} CHANGED`;
  const totalAdd = `+${spec.totalAdditions}`;
  const totalDel = `−${spec.totalDeletions}`;
  const pillW = summary.totalChanges > 0 ? 58 : 0;

  // Eyebrow kicker + total +/- pill on the right.
  marks.push(textEl(h, "ads-eyebrow", PAD, y + 10, fitMonoPath(eyebrow, 10.5, innerW - 150), "start", { "letter-spacing": "0.14em" }));
  const statRight = PAD + innerW;
  let statX = statRight;
  if (pillW > 0) {
    statX -= pillW;
    marks.push(...renderPill(h, statX, y + 2, pillW, 8, summary.totalAddShare, summary.totalDelShare));
    statX -= 10;
  }
  marks.push(textEl(h, "ads-del-c ads-mono-sm", statX, y + 10, totalDel, "end"));
  statX -= monoWidth(totalDel, 12) + 8;
  marks.push(textEl(h, "ads-add-c ads-mono-sm", statX, y + 10, totalAdd, "end"));
  y += 20;

  if (title !== undefined) {
    marks.push(textEl(h, "ads-title", PAD, y + 15, fitMonoPath(title, 16, innerW)));
    y += 26;
  } else {
    y += 4;
  }

  // File +/- summary bar card (on raised backendFill surface, clipped to rounded corners).
  if (showSummary && summary.rows.length > 0) {
    const sumH = summary.rows.length * SUM_ROW_H;
    const sumClipId = "ad-clip-summary";
    defs.push(h.clipPath.attrs({ id: sumClipId }).children(rectEl(h, "", PAD, y, innerW, sumH, CARD_R)));
    const sumInner: Array<View.Content<never>> = [rectEl(h, "ads-card", PAD, y, innerW, sumH)];

    const maxCountW = Math.max(
      52,
      ...summary.rows.map((r) =>
        r.file.binary ? monoWidth("binary", 12) : monoWidth(`+${r.file.additions}  −${r.file.deletions}`, 12),
      ),
    );
    const countColW = Math.min(130, maxCountW + 8);
    const trackW = Math.max(56, Math.min(196, round(innerW * 0.28)));
    const trackX = PAD + innerW - 12 - countColW - 12 - trackW;
    const pathX = PAD + 12 + 34 + 8;
    const pathMaxW = Math.max(40, trackX - 12 - pathX);

    summary.rows.forEach((row, idx) => {
      const ry = y + idx * SUM_ROW_H;
      if (row.isFocal) {
        sumInner.push(rectEl(h, "ads-card-head-focal", PAD, ry, innerW, SUM_ROW_H));
        sumInner.push(rectEl(h, "ads-stripe-focal", PAD, ry, 3, SUM_ROW_H));
      }
      if (idx > 0) sumInner.push(lineEl(h, "ads-rule", PAD, ry, PAD + innerW, ry));
      const badge = statusBadge(row.file);
      sumInner.push(...renderBadge(h, PAD + 12, ry + 6.5, badge.label, row.isFocal ? "accent" : badge.tone).marks);
      sumInner.push(textEl(h, row.isFocal ? "ads-path ads-bold" : "ads-path", pathX, ry + 19, fitMonoPath(row.file.path, 12.5, pathMaxW)));

      const hasAdd = row.file.additions > 0;
      const hasDel = row.file.deletions > 0;
      const addW = hasAdd ? Math.max(2, round((row.addPct / 100) * trackW)) : 0;
      const delW = hasDel ? Math.max(2, round((row.delPct / 100) * trackW)) : 0;
      const gap = hasAdd && hasDel && addW + delW + 1.5 <= trackW ? 1.5 : 0;
      const clampDel = hasDel ? Math.min(delW, Math.max(0, trackW - addW - gap)) : 0;

      sumInner.push(rectEl(h, "ads-track", trackX, ry + 9, trackW, 12, 4));
      if (addW > 0) sumInner.push(rectEl(h, "ads-bar-add", trackX, ry + 9, Math.min(addW, trackW), 12, 3));
      if (clampDel > 0) sumInner.push(rectEl(h, "ads-bar-del", trackX + addW + gap, ry + 9, clampDel, 12, 3));

      const rightEdge = PAD + innerW - 12;
      if (row.file.binary) {
        sumInner.push(textEl(h, "ads-dim ads-mono-sm", rightEdge, ry + 19, "binary", "end"));
      } else {
        const delStr = `−${row.file.deletions}`;
        const addStr = `+${row.file.additions}`;
        const delWText = monoWidth(delStr, 12);
        sumInner.push(
          textEl(h, row.file.deletions > 0 ? "ads-del-c ads-mono-sm" : "ads-dim ads-mono-sm", rightEdge, ry + 19, delStr, "end"),
          textEl(
            h,
            row.file.additions > 0 ? "ads-add-c ads-mono-sm" : "ads-dim ads-mono-sm",
            rightEdge - delWText - 8,
            ry + 19,
            addStr,
            "end",
          ),
        );
      }
    });

    marks.push(h.g.attrs({ "clip-path": `url(#${sumClipId})` }).children(...sumInner));
    marks.push(rectEl(h, "ads-card-border", PAD, y, innerW, sumH, CARD_R));
    y += sumH + (showHunks ? CARD_GAP : 0);
  }

  // Code hunk cards.
  if (showHunks) {
    summary.rows.forEach((row, idx) => {
      const clipId = `ad-clip-${idx}`;
      const drawn =
        layout === "split"
          ? renderSplitCard(h, row.file, PAD, y, innerW, row.fileAddShare, row.fileDelShare, row.isFocal, options.maxLines, clipId, defs)
          : renderUnifiedCard(h, row.file, PAD, y, innerW, row.fileAddShare, row.fileDelShare, row.isFocal, options.maxLines, clipId, defs);
      marks.push(...drawn.marks);
      y = drawn.bottom + (idx < summary.rows.length - 1 ? CARD_GAP : 0);
    });
  }

  // Bottom Arc legend strip.
  const legend = options.showLegend === false ? [] : legendItems(spec, showHunks, summary.hasFocal);
  if (legend.length > 0) {
    const drawn = renderLegend(h, legend, PAD, y + 14, innerW);
    marks.push(...drawn.marks);
    y = drawn.bottom;
  }

  const height = Math.max(80, Math.ceil(y + PAD));
  return h.svg
    .attrs({
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: `0 0 ${width} ${height}`,
      width: `${width}`,
      height: `${height}`,
      role: "img",
      "aria-label": diffSummaryText(spec, title),
      "data-arc-diff": view,
      "data-arc-layout": layout,
    })
    .children(
      ...(defs.length > 0 ? [h.defs.children(...defs)] : []),
      rectEl(h, "ads-paper", 0, 0, width, height),
      ...(options.dots === true ? [rectEl(h, "", 0, 0, width, height, 0, { fill: "url(#ad-dots)", opacity: "0.55" })] : []),
      ...marks,
    );
};

const paint = (p: Palette): string =>
  [
    `.ads-paper{fill:${p.paper}}`,
    `.ads-dot{fill:${p.dot}}`,
    `.ads-card{fill:${p.backendFill}}`,
    `.ads-card-head,.ads-hunk-bg{fill:${p.cardHeader}}`,
    `.ads-card-head-focal{fill:${p.focalHeader}}`,
    `.ads-stripe-focal{fill:${p.accent}}`,
    `.ads-card-border,.ads-rule,.ads-rule-soft{stroke:${p.line}}`,
    `.ads-card-border-focal,.ads-rule-focal{stroke:${p.accent}}`,
    `.ads-card-border-deleted{stroke:${p.dim}}`,
    `.ads-card-border-renamed{stroke:${p.accent}}`,
    `.ads-legend-sep{stroke:${p.legendSep}}`,
    `.ads-track{fill:${p.line};fill-opacity:.55}`,
    `.ads-bar-add,.ads-stripe-add,.ads-add-c,.ads-badge-text.ads-t-ok,.ads-sw-add{fill:${p.ok}}`,
    `.ads-bar-del,.ads-stripe-del,.ads-del-c,.ads-badge-text.ads-t-bad,.ads-sw-del{fill:${p.bad}}`,
    `.ads-sw-inline{fill:${p.addHi};stroke:${p.ok}}`,
    `.ads-sw-focal{fill:${p.focalHeader};stroke:${p.accent}}`,
    `.ads-sw-deleted-file{fill:${p.backendFill};stroke:${p.dim}}`,
    `.ads-sw-renamed-file{fill:${p.backendFill};stroke:${p.accent}}`,
    `.ads-row-add{fill:${p.addBg}}`,
    `.ads-row-del{fill:${p.delBg}}`,
    `.ads-gutter-add{fill:${p.addGutter}}`,
    `.ads-gutter-del{fill:${p.delGutter}}`,
    `.ads-hl-add{fill:${p.addHi}}`,
    `.ads-hl-del{fill:${p.delHi}}`,
    `.ads-title,.ads-path,.ads-code{fill:${p.ink}}`,
    `.ads-hunk,.ads-dim,.ads-eyebrow,.ads-legend-eyebrow,.ads-legend-label,.ads-badge-text.ads-t-dim{fill:${p.dim}}`,
    `.ads-num{fill:${p.soft}}`,
    `.ads-badge-text.ads-t-accent{fill:${p.accent}}`,
    `.ads-badge-text.ads-t-warn{fill:${p.warn}}`,
    `.ads-badge-box.ads-t-ok{stroke:${p.ok}}`,
    `.ads-badge-box.ads-t-bad{stroke:${p.bad}}`,
    `.ads-badge-box.ads-t-accent{stroke:${p.accent}}`,
    `.ads-badge-box.ads-t-dim{stroke:${p.dim}}`,
    `.ads-badge-box.ads-t-warn{stroke:${p.warn}}`,
  ].join("");

const SHAPE = [
  `.ads-card-border,.ads-card-border-deleted,.ads-card-border-renamed{fill:none;stroke-width:1}`,
  `.ads-card-border-focal{fill:none;stroke-width:1.5}`,
  `.ads-card-border-deleted{stroke-dasharray:5,4}`,
  `.ads-card-border-renamed{stroke-dasharray:2,3}`,
  `.ads-rule,.ads-rule-focal,.ads-legend-sep{stroke-width:1}`,
  `.ads-rule-soft{stroke-width:1;opacity:.6}`,
  `.ads-title,.ads-sans-sm,.ads-legend-label{font-family:${SANS}}`,
  `.ads-mono-sm,.ads-path,.ads-hunk,.ads-num,.ads-sign,.ads-code,.ads-badge-text,.ads-eyebrow,.ads-legend-eyebrow{font-family:${MONO}}`,
  `.ads-title{font-size:16px;font-weight:600}`,
  `.ads-bold{font-weight:600}`,
  `.ads-eyebrow{font-size:10.5px;font-weight:500}`,
  `.ads-legend-eyebrow{font-size:10px;font-weight:500}`,
  `.ads-legend-label{font-size:12px}`,
  `.ads-sans-sm{font-size:13px}`,
  `.ads-mono-sm{font-size:12px}`,
  `.ads-path{font-size:12.5px;font-weight:500}`,
  `.ads-hunk{font-size:11.5px}`,
  `.ads-num{font-size:11px}`,
  `.ads-sign{font-size:12px;font-weight:700}`,
  `.ads-code{font-size:12px}`,
  `.ads-add-c,.ads-del-c{font-weight:600}`,
  `.ads-badge-box{fill:none;stroke-width:1}`,
  `.ads-badge-text{font-size:9.5px;font-weight:600}`,
  `.ads-sw-inline{stroke-width:1}`,
  `.ads-sw-focal{stroke-width:1.5}`,
  `.ads-sw-deleted-file{stroke-width:1;stroke-dasharray:4,3}`,
  `.ads-sw-renamed-file{stroke-width:1;stroke-dasharray:2,2}`,
].join("");

export const stillCss = ({ palette, dark }: { readonly palette: Palette; readonly dark: Palette | undefined }): string =>
  `${SHAPE}${paint(palette)}${dark === undefined ? "" : `@media (prefers-color-scheme:dark){${paint(dark)}}`}`;
