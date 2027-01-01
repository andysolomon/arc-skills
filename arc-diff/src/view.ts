/** Git diffs as zero-script HTML using Effect UI, adopting Arc card, focal, and legend treatments. */
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { diffSummaryText, layoutSummary, legendItems, limitFileHunks, linePrefix, statusBadge } from "./layout.ts";
import { pairSplitLines } from "./parse.ts";
import type { DiffFile, DiffHunk, DiffLine, DiffSpec, RenderOptions } from "./spec.ts";

export type H = Html.H<never>;
export type Marks = ReadonlyArray<View.Content<never>>;
type Children = ReadonlyArray<string | View.Content<never>>;

const renderSpans = (h: H, line: DiffLine): Children => {
  if (line.spans.length === 0) return ["\u00a0"];
  const hlClass = line.kind === "add" ? "ad-hl-add" : line.kind === "del" ? "ad-hl-del" : undefined;
  return line.spans.map((span) =>
    span.changed && hlClass !== undefined ? h.mark.class(hlClass).children(span.text) : span.text,
  );
};

const pill = (h: H, addShare: number, delShare: number) =>
  h.span.class("ad-pill").attrs({ "aria-hidden": "true" }).children(
    ...(addShare > 0 ? [h.span.class("ad-pill-add").attrs({ style: `--a:${addShare}` })] : []),
    ...(delShare > 0 ? [h.span.class("ad-pill-del").attrs({ style: `--d:${delShare}` })] : []),
  );

const counts = (h: H, file: DiffFile) =>
  file.binary
    ? h.span.class("ad-counts").children(h.span.class("ad-zero").children("binary"))
    : h.span.class("ad-counts").children(
        h.span.class(file.additions > 0 ? "ad-add-c" : "ad-zero").children(`+${file.additions}`),
        h.span.class(file.deletions > 0 ? "ad-del-c" : "ad-zero").children(`−${file.deletions}`),
      );

const unifiedRows = (h: H, hunks: ReadonlyArray<DiffHunk>): Marks =>
  hunks.flatMap((hunk) => [
    h.tr.class("ad-hunk-row").children(
      h.td.attrs({ colspan: "4" }).children(
        h.span.children(`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`),
        ...(hunk.context === "" ? [] : [h.span.class("ad-hunk-ctx").children(hunk.context)]),
      ),
    ),
    ...hunk.lines.map((line) => {
      const rowClass = line.kind === "add" ? "ad-row-add" : line.kind === "del" ? "ad-row-del" : "ad-row-ctx";
      return h.tr.class(rowClass).children(
        h.td.class("ad-num").children(line.oldLine === undefined ? "" : String(line.oldLine)),
        h.td.class("ad-num").children(line.newLine === undefined ? "" : String(line.newLine)),
        h.td.class("ad-sign").children(linePrefix(line)),
        h.td.class("ad-code").children(...renderSpans(h, line)),
      );
    }),
  ]);

const splitSideCells = (h: H, line: DiffLine | undefined, side: "left" | "right"): Marks => {
  const div = side === "right" ? " ad-split-div" : "";
  if (line === undefined) {
    return [
      h.td.class(`ad-num ad-empty-cell${div}`).children(""),
      h.td.class("ad-sign ad-empty-cell").children(""),
      h.td.class("ad-code ad-empty-cell").children("\u00a0"),
    ];
  }
  const num = side === "left" ? line.oldLine : line.newLine;
  const rowCls = line.kind === "add" ? "ad-row-add" : line.kind === "del" ? "ad-row-del" : "ad-row-ctx";
  return [
    h.td.class(`ad-num ${rowCls}${div}`).children(num === undefined ? "" : String(num)),
    h.td.class(`ad-sign ${rowCls}`).children(linePrefix(line)),
    h.td.class(`ad-code ${rowCls}`).children(...renderSpans(h, line)),
  ];
};

const splitRows = (h: H, hunks: ReadonlyArray<DiffHunk>): Marks =>
  hunks.flatMap((hunk) => [
    h.tr.class("ad-hunk-row").children(
      h.td.attrs({ colspan: "6" }).children(
        h.span.children(`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`),
        ...(hunk.context === "" ? [] : [h.span.class("ad-hunk-ctx").children(hunk.context)]),
      ),
    ),
    ...pairSplitLines(hunk.lines).map(({ left, right }) =>
      h.tr.children(
        ...splitSideCells(h, left, "left"),
        ...splitSideCells(h, right, "right"),
      ),
    ),
  ]);

const fileCard = (
  h: H,
  file: DiffFile,
  fileId: string,
  addShare: number,
  delShare: number,
  isFocal: boolean,
  layout: "unified" | "split",
  maxLines: number | undefined,
) => {
  const badge = statusBadge(file);
  const { hunks, omitted } = limitFileHunks(file, maxLines);
  const colSpan = layout === "split" ? "6" : "4";
  const body = file.binary
    ? h.p.class("ad-bin-note").children("Binary file changed (no text hunks).")
    : hunks.length === 0
      ? h.p.class("ad-bin-note").children("File mode or name changed (no content hunks).")
      : h.div.class("ad-scroll").children(
          h.table.class("ad-table").children(
            ...(layout === "split"
              ? [
                  h.colgroup.children(
                    h.col.attrs({ style: "width:44px" }),
                    h.col.attrs({ style: "width:22px" }),
                    h.col,
                    h.col.attrs({ style: "width:44px" }),
                    h.col.attrs({ style: "width:22px" }),
                    h.col,
                  ),
                ]
              : [
                  h.colgroup.children(
                    h.col.attrs({ style: "width:46px" }),
                    h.col.attrs({ style: "width:46px" }),
                    h.col.attrs({ style: "width:22px" }),
                    h.col,
                  ),
                ]),
            h.tbody.children(
              ...(layout === "split" ? splitRows(h, hunks) : unifiedRows(h, hunks)),
              ...(omitted > 0
                ? [
                    h.tr.class("ad-note-row").children(
                      h.td.attrs({ colspan: colSpan }).children(`… ${omitted} more ${omitted === 1 ? "line" : "lines"} omitted`),
                    ),
                  ]
                : []),
            ),
          ),
        );

  const cardClasses = [
    "ad-file",
    isFocal && "is-focal",
    !isFocal && file.status === "deleted" && "is-deleted",
    !isFocal && file.status === "renamed" && "is-renamed",
  ]
    .filter(Boolean)
    .join(" ");

  return h.details.class(cardClasses).attrs({ id: fileId, open: "" }).children(
    h.summary.children(
      h.span.class("ad-file-id").children(
        h.span.class("ad-chev").attrs({ "aria-hidden": "true" }).children("▸"),
        h.span.class(`ad-badge is-${isFocal ? "accent" : badge.tone}`).children(isFocal ? `FOCAL · ${badge.label}` : badge.label),
        h.span.class("ad-path").attrs({ title: file.path }).children(file.path),
      ),
      h.span.class("ad-file-stat").children(counts(h, file), pill(h, addShare, delShare)),
    ),
    body,
  );
};

export const diffView = (h: H, spec: DiffSpec, id: string, options: RenderOptions = {}, includeRaw = false) => {
  const view = options.view ?? (spec.hasHunks ? "both" : "summary");
  const layout = options.layout ?? "unified";
  const title = options.title ?? spec.title;
  const summary = layoutSummary(spec, options.focal);
  const showSummary = view === "both" || view === "summary";
  const showHunks = (view === "both" || view === "hunks") && spec.files.length > 0;
  const fileCount = spec.files.length;
  const eyebrow = options.eyebrow ?? `GIT DIFF · ${fileCount} ${fileCount === 1 ? "FILE" : "FILES"} CHANGED`;
  const legend = options.showLegend === false ? [] : legendItems(spec, showHunks, summary.hasFocal);

  return h.figure
    .class("arc-diff")
    .attrs({ "data-arc-diff": view, "data-arc-layout": layout, role: "region", "aria-label": diffSummaryText(spec, title) })
    .children(
      h.div.class("ad-head").children(
        h.p.class("ad-eyebrow").children(eyebrow),
        h.div.class("ad-head-row").children(
          ...(title === undefined ? [] : [h.figcaption.class("ad-title").children(title)]),
          h.div.class("ad-meta").children(
            h.span.class("ad-add-c ad-mono").children(`+${spec.totalAdditions}`),
            h.span.class("ad-del-c ad-mono").children(`−${spec.totalDeletions}`),
            ...(summary.totalChanges > 0 ? [pill(h, summary.totalAddShare, summary.totalDelShare)] : []),
          ),
        ),
      ),
      ...(showSummary
        ? [
            h.div.class("ad-summary").children(
              h.div.class("ad-sum-list").children(
                summary.rows.map((row) => {
                  const badge = statusBadge(row.file);
                  const hasAdd = row.file.additions > 0;
                  const hasDel = row.file.deletions > 0;
                  const attrs = {
                    class: row.isFocal ? "ad-sum-row is-focal" : "ad-sum-row",
                    style: `--i:${row.index};--add:${row.addPct};--del:${row.delPct}`,
                    ...(showHunks ? { href: `#${id}-file-${row.index}` } : {}),
                  };
                  const cells = [
                    h.span.class(`ad-badge is-${row.isFocal ? "accent" : badge.tone}`).children(badge.label),
                    h.span.class("ad-path").attrs({ title: row.file.path }).children(row.file.path),
                    h.div.class("ad-track").attrs({ "aria-hidden": "true" }).children(
                      h.span.class(`ad-seg-add${hasAdd ? "" : " is-zero"}${hasAdd && !hasDel ? " is-only" : ""}`),
                      h.span.class(`ad-seg-del${hasDel ? "" : " is-zero"}${hasDel && !hasAdd ? " is-only" : ""}`),
                    ),
                    counts(h, row.file),
                  ];
                  return showHunks ? h.a.attrs(attrs).children(...cells) : h.div.attrs(attrs).children(...cells);
                }),
              ),
            ),
          ]
        : []),
      ...(showHunks
        ? [
            h.div.class("ad-files").children(
              summary.rows.map((row) =>
                fileCard(h, row.file, `${id}-file-${row.index}`, row.fileAddShare, row.fileDelShare, row.isFocal, layout, options.maxLines),
              ),
            ),
          ]
        : []),
      ...(legend.length > 0
        ? [
            h.div.class("ad-legend").attrs({ "aria-hidden": "true" }).children(
              h.p.class("ad-legend-eyebrow").children("LEGEND"),
              h.div.class("ad-legend-items").children(
                legend.map((item) =>
                  h.span.class("ad-legend-item").children(
                    h.i.class(`ad-sw ad-sw-${item.kind}`),
                    h.span(item.label),
                  ),
                ),
              ),
            ),
          ]
        : []),
      ...(includeRaw
        ? [
            h.details.class("ad-raw").children(
              h.summary.children("Raw diff source"),
              h.pre(h.code(spec.source)),
            ),
          ]
        : []),
    );
};
