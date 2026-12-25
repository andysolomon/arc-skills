import { displayWidth, type Charset } from "../src/text/grid.ts";
import type { TextScene } from "../src/text/scene.ts";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** What is in a printed line from a column on, or nothing if a wide character straddles that column. */
const from = (line: string, col: number): string | undefined => {
  let at = 0;
  let index = 0;
  for (const { segment } of segmenter.segment(line)) {
    if (at >= col) break;
    at += displayWidth(segment);
    index += segment.length;
  }
  return at === col ? line.slice(index) : at < col ? "" : undefined;
};

/**
 * What a reader could not read in a diagram drawn in characters: text drawn over other text, text
 * that is not in the output where the scene says it wrote it, and text of `expected` it never wrote.
 */
export const textProblems = (scene: TextScene, expected: ReadonlyArray<string> = []): ReadonlyArray<string> => {
  const problems: Array<string> = [];
  for (const charset of ["unicode", "ascii"] as const satisfies ReadonlyArray<Charset>) {
    const lines = scene.render({ charset }).split("\n");
    for (const [row, col] of scene.conflicts) problems.push(`${charset}: text over text at row ${row}, column ${col}: ${lines[row]}`);
    for (const w of scene.written) {
      if (from(lines[w.row] ?? "", w.col)?.startsWith(w.text) !== true) {
        problems.push(`${charset}: "${w.text}" is not whole at row ${w.row}, column ${w.col}: ${lines[w.row]}`);
      }
    }
    if (lines.some((l) => l !== l.trimEnd())) problems.push(`${charset}: a line ends in spaces`);
    if (charset === "ascii") {
      const texts = new Set(scene.written.flatMap((w) => [...w.text]));
      const odd = [...new Set(lines.join(""))].filter((ch) => ch.charCodeAt(0) > 126 && !texts.has(ch));
      if (odd.length > 0) problems.push(`ascii: drawn with ${odd.join(" ")}`);
    }
  }
  const all = scene.written.map((w) => w.text);
  for (const text of expected) {
    const want = text.replace(/\s+/g, " ").trim();
    if (want.length > 0 && !all.some((w) => w.includes(want))) problems.push(`"${want}" is not written`);
  }
  return problems;
};
