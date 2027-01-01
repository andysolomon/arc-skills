/** Unified git diff and numstat parser, plus intra-line word diffing and split-row pairing. */
import { Effect } from "effect";
import {
  DiffSourceError,
  type DiffFile,
  type DiffHunk,
  type DiffLine,
  type DiffSpec,
  type FileStatus,
  type InlineSpan,
  type SplitRow,
} from "./spec.ts";

const fail = (message: string) => Effect.fail(new DiffSourceError({ message }));

const unquoteGitPath = (raw: string): string => {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('"') || !trimmed.endsWith('"')) return trimmed;
  return trimmed
    .slice(1, -1)
    .replace(/\\([\\nrt"])/g, (_, ch: string) => ({ "\\": "\\", n: "\n", r: "\r", t: "\t", '"': '"' })[ch] ?? ch);
};

const stripPrefix = (raw: string): string => {
  const withoutTab = raw.split("\t")[0] ?? raw;
  const cleaned = unquoteGitPath(withoutTab);
  if (cleaned === "/dev/null") return "/dev/null";
  if (cleaned.startsWith("a/") || cleaned.startsWith("b/")) return cleaned.slice(2);
  return cleaned;
};

const parseDiffGitHeader = (line: string): readonly [string, string] | undefined => {
  const rest = line.slice("diff --git ".length).trim();
  const quoted = /^"((?:[^"\\]|\\.)+)"\s+"((?:[^"\\]|\\.)+)"$/.exec(rest);
  if (quoted) return [stripPrefix(`"${quoted[1]!}"`), stripPrefix(`"${quoted[2]!}"`)];
  const spaced = /^(a\/.+?)\s+(b\/.+)$/.exec(rest);
  if (spaced) return [stripPrefix(spaced[1]!), stripPrefix(spaced[2]!)];
  const parts = rest.split(/\s+/);
  if (parts.length >= 2) return [stripPrefix(parts[0]!), stripPrefix(parts[parts.length - 1]!)];
  return undefined;
};

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

const tokenize = (text: string): ReadonlyArray<string> => text.match(/[A-Za-z0-9_]+|\s+|./gu) ?? [];

const coalesce = (spans: ReadonlyArray<InlineSpan>): ReadonlyArray<InlineSpan> => {
  const out: Array<InlineSpan> = [];
  for (const span of spans) {
    if (span.text === "") continue;
    const prev = out.at(-1);
    if (prev !== undefined && prev.changed === span.changed) {
      out[out.length - 1] = { text: prev.text + span.text, changed: prev.changed };
    } else {
      out.push(span);
    }
  }
  return out;
};

const prefixSuffixDiff = (
  a: ReadonlyArray<string>,
  b: ReadonlyArray<string>,
): readonly [ReadonlyArray<InlineSpan>, ReadonlyArray<InlineSpan>] => {
  let pre = 0;
  const minLen = Math.min(a.length, b.length);
  while (pre < minLen && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < minLen - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const left = coalesce([
    { text: a.slice(0, pre).join(""), changed: false },
    { text: a.slice(pre, a.length - suf).join(""), changed: true },
    { text: a.slice(a.length - suf).join(""), changed: false },
  ]);
  const right = coalesce([
    { text: b.slice(0, pre).join(""), changed: false },
    { text: b.slice(pre, b.length - suf).join(""), changed: true },
    { text: b.slice(b.length - suf).join(""), changed: false },
  ]);
  return [left, right];
};

/** Compute token-level inline highlights for one deleted/added line pair. */
export const computeInlineDiff = (
  oldText: string,
  newText: string,
): readonly [ReadonlyArray<InlineSpan>, ReadonlyArray<InlineSpan>] => {
  if (oldText === newText) {
    const same: ReadonlyArray<InlineSpan> = oldText === "" ? [] : [{ text: oldText, changed: false }];
    return [same, same];
  }
  const a = tokenize(oldText);
  const b = tokenize(newText);
  if (a.length === 0 || b.length === 0) {
    return [
      oldText === "" ? [] : [{ text: oldText, changed: false }],
      newText === "" ? [] : [{ text: newText, changed: false }],
    ];
  }

  let leftSpans: ReadonlyArray<InlineSpan>;
  let rightSpans: ReadonlyArray<InlineSpan>;

  if (a.length * b.length > 40_000) {
    [leftSpans, rightSpans] = prefixSuffixDiff(a, b);
  } else {
    const m = a.length;
    const n = b.length;
    const stride = n + 1;
    const dp = new Uint32Array((m + 1) * stride);
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i * stride + j] =
          a[i] === b[j]
            ? dp[(i + 1) * stride + (j + 1)]! + 1
            : Math.max(dp[(i + 1) * stride + j]!, dp[i * stride + (j + 1)]!);
      }
    }
    const leftRaw: Array<InlineSpan> = [];
    const rightRaw: Array<InlineSpan> = [];
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) {
        leftRaw.push({ text: a[i]!, changed: false });
        rightRaw.push({ text: b[j]!, changed: false });
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j]! >= dp[i * stride + (j + 1)]!) {
        leftRaw.push({ text: a[i]!, changed: true });
        i++;
      } else {
        rightRaw.push({ text: b[j]!, changed: true });
        j++;
      }
    }
    while (i < m) leftRaw.push({ text: a[i++]!, changed: true });
    while (j < n) rightRaw.push({ text: b[j++]!, changed: true });
    leftSpans = coalesce(leftRaw);
    rightSpans = coalesce(rightRaw);
  }

  // Only show inline token boxes when the two lines share enough unchanged structure.
  const unchangedChars = leftSpans.filter((s) => !s.changed).reduce((sum, s) => sum + s.text.length, 0);
  const maxChars = Math.max(oldText.length, newText.length, 1);
  if (unchangedChars / maxChars < 0.3) {
    return [[{ text: oldText, changed: false }], [{ text: newText, changed: false }]];
  }
  return [leftSpans, rightSpans];
};

const annotateInlineDiffs = (lines: ReadonlyArray<DiffLine>): ReadonlyArray<DiffLine> => {
  const result = lines.slice();
  let i = 0;
  while (i < result.length) {
    if (result[i]!.kind !== "del") {
      i++;
      continue;
    }
    const delStart = i;
    while (i < result.length && result[i]!.kind === "del") i++;
    const delEnd = i;
    const addStart = i;
    while (i < result.length && result[i]!.kind === "add") i++;
    const addEnd = i;
    const pairs = Math.min(delEnd - delStart, addEnd - addStart);
    for (let k = 0; k < pairs; k++) {
      const delLine = result[delStart + k]!;
      const addLine = result[addStart + k]!;
      const [delSpans, addSpans] = computeInlineDiff(delLine.text, addLine.text);
      result[delStart + k] = { ...delLine, spans: delSpans };
      result[addStart + k] = { ...addLine, spans: addSpans };
    }
  }
  return result;
};

/** Pair hunk lines for side-by-side split view: deletions on left, additions on right. */
export const pairSplitLines = (lines: ReadonlyArray<DiffLine>): ReadonlyArray<SplitRow> => {
  const rows: Array<SplitRow> = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.kind === "context") {
      rows.push({ left: line, right: line });
      i++;
      continue;
    }
    const dels: Array<DiffLine> = [];
    const adds: Array<DiffLine> = [];
    while (i < lines.length && lines[i]!.kind === "del") dels.push(lines[i++]!);
    while (i < lines.length && lines[i]!.kind === "add") adds.push(lines[i++]!);
    const count = Math.max(dels.length, adds.length);
    for (let k = 0; k < count; k++) {
      rows.push({ left: dels[k], right: adds[k] });
    }
  }
  return rows;
};

/** Extract a commit subject from `git show` or `git format-patch` preamble if present. */
const extractPreambleTitle = (preamble: ReadonlyArray<string>): string | undefined => {
  for (const line of preamble) {
    const subject = /^Subject:\s*(?:\[PATCH[^\]]*\]\s*)?(.+)$/.exec(line);
    if (subject?.[1]?.trim()) return subject[1].trim();
  }
  let sawDate = false;
  for (const line of preamble) {
    if (/^Date:\s+/.test(line)) {
      sawDate = true;
      continue;
    }
    if (sawDate && /^\s{4}\S/.test(line)) return line.trim();
  }
  return undefined;
};

interface DraftFile {
  oldPath: string;
  newPath: string;
  status: FileStatus;
  binary: boolean;
  hunks: Array<DiffHunk>;
}

const finalizeFile = (draft: DraftFile): DiffFile => {
  let status = draft.status;
  if (status === "modified") {
    if (draft.oldPath === "/dev/null" && draft.newPath !== "/dev/null") status = "added";
    else if (draft.newPath === "/dev/null" && draft.oldPath !== "/dev/null") status = "deleted";
    else if (draft.oldPath !== "" && draft.newPath !== "" && draft.oldPath !== draft.newPath) status = "renamed";
  }
  const activePath =
    status === "renamed"
      ? `${draft.oldPath} -> ${draft.newPath}`
      : status === "deleted"
        ? draft.oldPath
        : draft.newPath !== "/dev/null" && draft.newPath !== ""
          ? draft.newPath
          : draft.oldPath;
  let additions = 0;
  let deletions = 0;
  for (const hunk of draft.hunks) {
    for (const line of hunk.lines) {
      if (line.kind === "add") additions++;
      else if (line.kind === "del") deletions++;
    }
  }
  return {
    oldPath: draft.oldPath,
    newPath: draft.newPath,
    path: activePath,
    status,
    binary: draft.binary,
    additions,
    deletions,
    hunks: draft.hunks,
  };
};

const parseNumstat = (source: string, rawLines: ReadonlyArray<string>): DiffSpec | undefined => {
  const nonEmpty = rawLines.map((l) => l.trimEnd()).filter((l) => l.trim() !== "");
  if (nonEmpty.length === 0) return undefined;
  const files: Array<DiffFile> = [];
  for (const line of nonEmpty) {
    const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
    if (!m) return undefined;
    const binary = m[1] === "-" && m[2] === "-";
    const additions = binary ? 0 : Number(m[1]);
    const deletions = binary ? 0 : Number(m[2]);
    const rawPath = m[3]!.trim();
    const renamed = rawPath.includes(" => ");
    const displayPath = renamed
      ? rawPath.replace(/\{([^{}]*)\s+=>\s+([^{}]*)\}/g, "$1 -> $2").replace(/\s+=>\s+/g, " -> ")
      : rawPath;
    const status: FileStatus = renamed ? "renamed" : "modified";
    files.push({
      oldPath: rawPath,
      newPath: rawPath,
      path: displayPath,
      status,
      binary,
      additions,
      deletions,
      hunks: [],
    });
  }
  return {
    source,
    title: undefined,
    files,
    totalAdditions: files.reduce((sum, f) => sum + f.additions, 0),
    totalDeletions: files.reduce((sum, f) => sum + f.deletions, 0),
    hasHunks: false,
  };
};

/** Parse unified diff text (from `git diff`, `git show`, `diff -u`) or `git diff --numstat`. */
export const parseDiff = Effect.fn("parseDiff")(function* (source: string) {
  const normalized = source.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (normalized.trim() === "") {
    return yield* fail("the diff input is empty. Pipe `git diff` or pass a .diff/.patch file.");
  }
  const rawLines = normalized.split("\n");
  if (rawLines.at(-1) === "") rawLines.pop();

  const drafts: Array<DraftFile> = [];
  const preamble: Array<string> = [];
  let current: DraftFile | undefined;
  let currentHunk:
    | {
        header: string;
        oldStart: number;
        oldCount: number;
        newStart: number;
        newCount: number;
        context: string;
        oldCur: number;
        newCur: number;
        oldRem: number;
        newRem: number;
        lines: Array<DiffLine>;
      }
    | undefined;

  const flushHunk = () => {
    if (current !== undefined && currentHunk !== undefined) {
      current.hunks.push({
        header: currentHunk.header,
        oldStart: currentHunk.oldStart,
        oldCount: currentHunk.oldCount,
        newStart: currentHunk.newStart,
        newCount: currentHunk.newCount,
        context: currentHunk.context,
        lines: annotateInlineDiffs(currentHunk.lines),
      });
    }
    currentHunk = undefined;
  };

  const flushFile = () => {
    flushHunk();
    if (current !== undefined) drafts.push(current);
    current = undefined;
  };

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]!;

    if (line.startsWith("diff --git ")) {
      flushFile();
      const pair = parseDiffGitHeader(line);
      current = {
        oldPath: pair?.[0] ?? "",
        newPath: pair?.[1] ?? "",
        status: "modified",
        binary: false,
        hunks: [],
      };
      continue;
    }

    // Bare unified diff without `diff --git` header: `--- old` followed by `+++ new`.
    if (
      line.startsWith("--- ") &&
      i + 1 < rawLines.length &&
      rawLines[i + 1]!.startsWith("+++ ") &&
      (current === undefined || currentHunk !== undefined || current.hunks.length > 0)
    ) {
      flushFile();
      current = {
        oldPath: stripPrefix(line.slice(4)),
        newPath: stripPrefix(rawLines[i + 1]!.slice(4)),
        status: "modified",
        binary: false,
        hunks: [],
      };
      i++;
      continue;
    }

    if (current === undefined) {
      preamble.push(line);
      continue;
    }

    // Inside an active hunk: consume hunk lines while counts remain (or line begins with +, -, space, or \).
    if (currentHunk !== undefined) {
      const hunkHeader = HUNK_RE.exec(line);
      if (hunkHeader) {
        flushHunk();
        const oldStart = Number(hunkHeader[1]);
        const oldCount = hunkHeader[2] === undefined ? 1 : Number(hunkHeader[2]);
        const newStart = Number(hunkHeader[3]);
        const newCount = hunkHeader[4] === undefined ? 1 : Number(hunkHeader[4]);
        currentHunk = {
          header: line,
          oldStart,
          oldCount,
          newStart,
          newCount,
          context: hunkHeader[5]?.trim() ?? "",
          oldCur: oldStart,
          newCur: newStart,
          oldRem: oldCount,
          newRem: newCount,
          lines: [],
        };
        continue;
      }

      if (line.startsWith("\\ No newline")) {
        const last = currentHunk.lines.at(-1);
        if (last !== undefined) {
          currentHunk.lines[currentHunk.lines.length - 1] = { ...last, noNewline: true };
        }
        continue;
      }

      const expectsMore = currentHunk.oldRem > 0 || currentHunk.newRem > 0;
      if (expectsMore) {
        if (line.startsWith("+")) {
          const text = line.slice(1);
          currentHunk.lines.push({
            kind: "add",
            text,
            oldLine: undefined,
            newLine: currentHunk.newCur++,
            spans: text === "" ? [] : [{ text, changed: false }],
          });
          currentHunk.newRem = Math.max(0, currentHunk.newRem - 1);
          continue;
        }
        if (line.startsWith("-")) {
          const text = line.slice(1);
          currentHunk.lines.push({
            kind: "del",
            text,
            oldLine: currentHunk.oldCur++,
            newLine: undefined,
            spans: text === "" ? [] : [{ text, changed: false }],
          });
          currentHunk.oldRem = Math.max(0, currentHunk.oldRem - 1);
          continue;
        }
        if (line.startsWith(" ") || line === "") {
          const text = line === "" ? "" : line.slice(1);
          currentHunk.lines.push({
            kind: "context",
            text,
            oldLine: currentHunk.oldCur++,
            newLine: currentHunk.newCur++,
            spans: text === "" ? [] : [{ text, changed: false }],
          });
          currentHunk.oldRem = Math.max(0, currentHunk.oldRem - 1);
          currentHunk.newRem = Math.max(0, currentHunk.newRem - 1);
          continue;
        }
      }
      // If a trailing line doesn't belong to the hunk (e.g., `-- ` format-patch footer), close the hunk.
      flushHunk();
    }

    // File-level metadata lines before/between hunks.
    if (line.startsWith("new file mode ")) {
      current.status = "added";
    } else if (line.startsWith("deleted file mode ")) {
      current.status = "deleted";
    } else if (line.startsWith("rename from ")) {
      current.status = "renamed";
      current.oldPath = unquoteGitPath(line.slice("rename from ".length));
    } else if (line.startsWith("rename to ")) {
      current.status = "renamed";
      current.newPath = unquoteGitPath(line.slice("rename to ".length));
    } else if (line.startsWith("--- ")) {
      current.oldPath = stripPrefix(line.slice(4));
    } else if (line.startsWith("+++ ")) {
      current.newPath = stripPrefix(line.slice(4));
    } else if (/^Binary files .* differ$/.test(line) || line === "GIT binary patch") {
      current.binary = true;
    } else {
      const hunkHeader = HUNK_RE.exec(line);
      if (hunkHeader) {
        const oldStart = Number(hunkHeader[1]);
        const oldCount = hunkHeader[2] === undefined ? 1 : Number(hunkHeader[2]);
        const newStart = Number(hunkHeader[3]);
        const newCount = hunkHeader[4] === undefined ? 1 : Number(hunkHeader[4]);
        currentHunk = {
          header: line,
          oldStart,
          oldCount,
          newStart,
          newCount,
          context: hunkHeader[5]?.trim() ?? "",
          oldCur: oldStart,
          newCur: newStart,
          oldRem: oldCount,
          newRem: newCount,
          lines: [],
        };
      }
    }
  }
  flushFile();

  if (drafts.length === 0) {
    const numstat = parseNumstat(normalized, rawLines);
    if (numstat !== undefined) return numstat;
    return yield* fail(
      "the source is not a unified git diff or --numstat table. Pipe `git diff`, `git show`, or `git diff --numstat`.",
    );
  }

  const files = drafts.map(finalizeFile);
  return {
    source: normalized,
    title: extractPreambleTitle(preamble),
    files,
    totalAdditions: files.reduce((sum, f) => sum + f.additions, 0),
    totalDeletions: files.reduce((sum, f) => sum + f.deletions, 0),
    hasHunks: files.some((f) => f.hunks.length > 0),
  } satisfies DiffSpec;
});
