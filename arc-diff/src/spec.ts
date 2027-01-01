/** What a diff holds once its unified patch or numstat input is read. */
import { Schema } from "effect";

export class DiffSourceError extends Schema.TaggedError<DiffSourceError>()("DiffSourceError", {
  message: Schema.String,
}) {}

export type DiffView = "both" | "summary" | "hunks";
export type DiffLayout = "unified" | "split";
export type FileStatus = "modified" | "added" | "deleted" | "renamed";
export type LineKind = "context" | "add" | "del";

/** One segment of a diff line, marked when an intra-line edit changed it. */
export interface InlineSpan {
  readonly text: string;
  readonly changed: boolean;
}

export interface DiffLine {
  readonly kind: LineKind;
  readonly text: string;
  readonly oldLine: number | undefined;
  readonly newLine: number | undefined;
  readonly spans: ReadonlyArray<InlineSpan>;
  /** True when the original file lacked a trailing newline right after this line. */
  readonly noNewline?: boolean;
}

export interface DiffHunk {
  readonly header: string;
  readonly oldStart: number;
  readonly oldCount: number;
  readonly newStart: number;
  readonly newCount: number;
  readonly context: string;
  readonly lines: ReadonlyArray<DiffLine>;
}

export interface DiffFile {
  readonly oldPath: string;
  readonly newPath: string;
  /** Display path: `old -> new` for renames, otherwise the active path. */
  readonly path: string;
  readonly status: FileStatus;
  readonly binary: boolean;
  readonly additions: number;
  readonly deletions: number;
  readonly hunks: ReadonlyArray<DiffHunk>;
}

export interface DiffSpec {
  readonly source: string;
  readonly title: string | undefined;
  readonly files: ReadonlyArray<DiffFile>;
  readonly totalAdditions: number;
  readonly totalDeletions: number;
  readonly hasHunks: boolean;
}

export interface SplitRow {
  readonly left: DiffLine | undefined;
  readonly right: DiffLine | undefined;
}

export interface RenderOptions {
  readonly view?: DiffView | undefined;
  readonly layout?: DiffLayout | undefined;
  readonly title?: string | undefined;
  readonly eyebrow?: string | undefined;
  /** File path (exact or suffix match) highlighted with the theme's focal accent (`--hi`). */
  readonly focal?: string | undefined;
  readonly dots?: boolean | undefined;
  readonly showLegend?: boolean | undefined;
  readonly framed?: boolean | undefined;
  readonly maxLines?: number | undefined;
}
